import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
import { query, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';
import { mailMode, sendMail, visitasSender } from '../../utils/mailer.js';
import { getSetting } from '../settings/settings.service.js';
import { buildBookingEmail, googleCalendarUrl } from './bookingEmails.js';

// Reservas que ocupan cupo
const ACTIVE = `('BOOKED', 'CONFIRMED')`;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O, 1/I/L para dictarlo por teléfono

// --- Utilidades de fecha (todo en hora de Chile) ---

async function chileNow() {
  const { rows } = await query(
    `SELECT to_char(now() AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS date,
            to_char(now() AT TIME ZONE 'America/Santiago', 'HH24:MI') AS time`,
  );
  return rows[0];
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Días que se pueden reservar.
 *  · Público: desde mañana hasta `days_ahead`; el día siguiente cierra a la hora límite de hoy.
 *  · Equipo (staff): desde hoy y sin hora límite (reservas por teléfono).
 */
function bookableDays(settings, now, { staff = false } = {}) {
  const blocked = new Map(settings.blocked_dates.map((d) => [d.date, d.reason]));
  const days = [];
  for (let i = staff ? 0 : 1; i <= settings.days_ahead; i++) {
    const date = addDays(now.date, i);
    let closed = null;
    if (blocked.has(date)) closed = blocked.get(date) || 'Sin visitas este día';
    else if (!staff && i === 1 && now.time >= settings.cutoff_time) closed = `Las reservas para mañana cierran a las ${settings.cutoff_time}`;
    days.push({ date, closed });
  }
  return days;
}

const activeBlocks = (settings) => settings.blocks.filter((b) => b.active);

/** Valida día y bloque contra la configuración; devuelve el bloque. */
function assertSlot(settings, now, date, start, { staff = false } = {}) {
  const day = bookableDays(settings, now, { staff }).find((d) => d.date === date);
  if (!day) {
    throw AppError.badRequest(
      staff
        ? `Solo se puede agendar desde hoy hasta ${settings.days_ahead} días más`
        : `Las visitas se reservan con al menos un día de anticipación (hasta las ${settings.cutoff_time} del día anterior) y hasta ${settings.days_ahead} días más`,
      { date: 'Día no disponible' },
    );
  }
  if (day.closed) throw AppError.badRequest(day.closed, { date: day.closed });
  const block = activeBlocks(settings).find((b) => b.start === start);
  if (!block) throw AppError.badRequest('Ese horario no está disponible', { start: 'Horario no disponible' });
  return block;
}

async function countsBySlot(siteId, from, to, db = { query }) {
  const { rows } = await db.query(
    `SELECT to_char(visit_date, 'YYYY-MM-DD') AS date, to_char(start_time, 'HH24:MI') AS start, count(*)::int AS n
       FROM visit_bookings
      WHERE site_id = $1 AND visit_date BETWEEN $2 AND $3 AND status IN ${ACTIVE}
      GROUP BY 1, 2`,
    [siteId, from, to],
  );
  return new Map(rows.map((r) => [`${r.date} ${r.start}`, r.n]));
}

async function getSettingsOrThrow({ publicSite = false } = {}) {
  const settings = await getSetting('bookings');
  if (publicSite && !settings.enabled) {
    throw new AppError(503, 'Las reservas en línea no están disponibles por ahora. Comunícate con la residencia.');
  }
  return settings;
}

// --- Datos que se muestran en la página pública (mínimos, por la ley de datos personales) ---

const normalizeText = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-zñ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** "María Angélica" + "González Pérez" → "María G." */
export const shortName = (first, last) => `${String(first).trim().split(/\s+/)[0]} ${String(last).trim().charAt(0).toUpperCase()}.`;

/** "juanperez@gmail.com" → "ju*******@g****.com" */
export function maskEmail(email) {
  if (!email) return null;
  const [user, domain] = email.split('@');
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  return `${user.slice(0, Math.min(3, Math.max(1, user.length - 2)))}${'*'.repeat(Math.max(3, user.length - 3))}@${host.charAt(0)}${'*'.repeat(Math.max(3, host.length - 1))}${tld}`;
}

/** "+56912345678" → "+56 9 **** **78" */
export const maskPhone = (phone) => (phone ? `+56 9 **** **${phone.slice(-2)}` : null);

async function findGuardianByDoc({ doc_type: docType, doc_number: docNumber }) {
  if (docType !== 'RUT') return null;
  const { rows } = await query(
    `SELECT g.id, g.full_name, g.email, g.phone,
            COALESCE((
              SELECT json_agg(json_build_object(
                'id', r.id, 'first_name', r.first_name, 'last_name', r.last_name, 'site_id', r.site_id, 'site_name', s.name
              ) ORDER BY r.first_name)
              FROM resident_guardians rg
              JOIN residents r ON r.id = rg.resident_id AND r.is_active
              JOIN sites s ON s.id = r.site_id
              WHERE rg.guardian_id = g.id
            ), '[]'::json) AS residents
       FROM guardians g
      WHERE g.rut = $1 AND g.is_active`,
    [docNumber],
  );
  return rows[0] ?? null;
}

// --- Página pública ---

export async function getPublicConfig() {
  const settings = await getSettingsOrThrow();
  const { rows: sites } = await query('SELECT id, name FROM sites ORDER BY id');
  return { enabled: settings.enabled, cutoff_time: settings.cutoff_time, days_ahead: settings.days_ahead, limits: limitsOf(settings), sites };
}

// --- Límites de la página pública (configurables en Soporte) ---

export const DEFAULT_LIMITS = { per_person_day: 1, per_person_week: 3, per_resident_day: 2, per_resident_week: 3 };
const limitsOf = (settings) => ({ ...DEFAULT_LIMITS, ...(settings.limits ?? {}) });
const RESIDENT_FULL = 'Aforo completo para la fecha elegida. Por favor intenta con otro día o la semana siguiente.';

/**
 * Una "persona" es el mismo documento o el mismo teléfono (así no se esquiva cambiando el pasaporte).
 * Solo cuentan las reservas vigentes; cancelar o que el equipo rechace libera el cupo.
 */
async function assertPublicLimits(client, limits, { now, date, docType, docNumber, phone, residentId }) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`booking-person:${docType}:${docNumber}`]);
  const { rows } = await client.query(
    `SELECT count(*) FILTER (WHERE visit_date = $4)::int AS same_day,
            count(*)::int AS upcoming
       FROM visit_bookings
      WHERE status IN ${ACTIVE} AND visit_date >= $5
        AND ((doc_type = $1 AND doc_number = $2) OR ($3::text IS NOT NULL AND phone = $3))`,
    [docType, docNumber, phone ?? null, date, now.date],
  );
  if (rows[0].same_day >= limits.per_person_day) {
    throw AppError.conflict(
      limits.per_person_day === 1
        ? 'Ya tienes una visita reservada para ese día. Elige otro día.'
        : `Ya tienes el máximo de ${limits.per_person_day} visitas para ese día. Elige otro día.`,
    );
  }
  if (rows[0].upcoming >= limits.per_person_week) {
    throw AppError.conflict(
      `Ya tienes ${limits.per_person_week} visitas reservadas, que es el máximo por semana. Si necesitas otro horario, cancela una primero.`,
    );
  }
  if (residentId) {
    // Por residente (no por persona): cuentan TODAS sus visitas vigentes, las haya pedido quien sea
    // (varios apoderados, varias cuentas, el equipo). La semana va de lunes a domingo de la fecha
    // elegida: el lunes empieza una semana nueva con el cupo completo.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`booking-resident:${residentId}`]);
    const { rows: r } = await client.query(
      `SELECT count(*) FILTER (WHERE visit_date = $2)::int AS same_day,
              count(*)::int AS same_week
         FROM visit_bookings
        WHERE status IN ${ACTIVE} AND resident_id = $1
          AND visit_date >= date_trunc('week', $2::date)::date
          AND visit_date < date_trunc('week', $2::date)::date + 7`,
      [residentId, date],
    );
    // Mensaje genérico, igual para el tope diario y el semanal: no dice que se limita al residente
    // ni cuántas visitas tiene (resguarda a la residencia y a la familia)
    if (r[0].same_day >= limits.per_resident_day || r[0].same_week >= limits.per_resident_week) {
      throw AppError.conflict(RESIDENT_FULL);
    }
  }
}

/** Días y bloques con cupo de una sede. `staff` = vista del equipo (desde hoy, sin hora límite). */
export async function getAvailability(siteId, { staff = false } = {}) {
  const settings = await getSettingsOrThrow({ publicSite: !staff });
  const now = await chileNow();
  const days = bookableDays(settings, now, { staff });
  const counts = await countsBySlot(siteId, days[0].date, days.at(-1).date);
  return {
    today: now.date,
    days: days.map((d) => ({
      ...d,
      slots: d.closed
        ? []
        : activeBlocks(settings).map((b) => ({
            start: b.start,
            end: b.end,
            capacity: b.capacity,
            remaining: Math.max(0, b.capacity - (counts.get(`${d.date} ${b.start}`) ?? 0)),
          })),
    })),
  };
}

/** Si el RUT es de un apoderado registrado devuelve sus datos enmascarados y sus residentes (nombre corto). */
export async function lookupVisitor(doc) {
  await getSettingsOrThrow({ publicSite: true });
  const guardian = await findGuardianByDoc(doc);
  if (!guardian) return { found: false };
  return {
    found: true,
    guardian: {
      display_name: shortName(...splitFullName(guardian.full_name)),
      email: maskEmail(guardian.email),
      phone: maskPhone(guardian.phone),
    },
    residents: guardian.residents.map((r) => ({
      id: r.id,
      label: shortName(r.first_name, r.last_name),
      site_id: r.site_id,
      site_name: r.site_name,
    })),
  };
}

function splitFullName(fullName) {
  const parts = String(fullName).trim().split(/\s+/);
  return [parts[0], parts.slice(1).join(' ') || parts[0]];
}

/** Busca un único residente activo de la sede cuyo nombre contenga todas las palabras escritas. */
async function matchResident(siteId, typed) {
  const words = normalizeText(typed).filter((w) => w.length >= 2);
  if (words.length < 2) return null;
  const { rows } = await query('SELECT id, first_name, last_name FROM residents WHERE site_id = $1 AND is_active', [siteId]);
  const matches = rows.filter((r) => {
    const own = new Set(normalizeText(`${r.first_name} ${r.last_name}`));
    return words.every((w) => own.has(w));
  });
  return matches.length === 1 ? matches[0].id : null;
}

function newCode() {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

/**
 * Inserta con bloqueo por (sede, día, bloque) para que dos personas no tomen el último cupo a la vez.
 * `beforeInsert(client)` corre dentro de la misma transacción (límites por persona / residente).
 */
async function insertBooking(row, block, beforeInsert) {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`booking:${row.site_id}:${row.visit_date}:${block.start}`]);
    if (beforeInsert) await beforeInsert(client);
    const counts = await countsBySlot(row.site_id, row.visit_date, row.visit_date, client);
    if ((counts.get(`${row.visit_date} ${block.start}`) ?? 0) >= block.capacity) {
      throw AppError.conflict('Ese bloque se acaba de llenar. Elige otro horario.');
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newCode();
      try {
        await client.query('SAVEPOINT ins');
        const { rows } = await client.query(
          `INSERT INTO visit_bookings
             (code, site_id, resident_id, resident_name_input, guardian_id, visit_date, start_time, end_time,
              doc_type, doc_number, visitor_name, phone, status, source, created_by, ip, relationship, email)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
           RETURNING id, code`,
          [
            code, row.site_id, row.resident_id, row.resident_name_input, row.guardian_id, row.visit_date, block.start, block.end,
            row.doc_type, row.doc_number, row.visitor_name, row.phone, row.status, row.source, row.created_by ?? null, row.ip ?? null,
            row.relationship ?? null, row.email ?? null,
          ],
        );
        return rows[0];
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT ins');
        if (err.code === '23505' && err.constraint === 'uq_visit_bookings_person_slot') {
          throw AppError.conflict('Ya tienes una reserva en ese día y horario.');
        }
        if (!(err.code === '23505' && err.constraint === 'visit_bookings_code_key')) throw err;
      }
    }
    throw new AppError(500, 'No se pudo generar el código de reserva. Intenta nuevamente.');
  });
}

// --- Enlace personal "Cancelar mi visita" ---
// /reservar/cancelar/<id>.<firma>: la firma es un HMAC del id con una clave derivada de JWT_SECRET,
// así no se guarda nada en la BD y el enlace se puede volver a armar para cada correo.
// (Si se cambia JWT_SECRET, los enlaces ya enviados dejan de funcionar.)
const LINK_KEY = createHmac('sha256', env.jwtSecret).update('visit-booking-links:v1').digest();
const linkSignature = (id) => createHmac('sha256', LINK_KEY).update(id).digest('base64url').slice(0, 32);

export const manageToken = (id) => `${id}.${linkSignature(id)}`;
export const cancelUrl = (id) => `${env.appUrl}/reservar/cancelar/${manageToken(id)}`;

/** Devuelve el id de la reserva si la firma es válida; si no, null. */
function bookingIdFromToken(token) {
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{32})$/.exec(String(token ?? ''));
  if (!m) return null;
  const expected = Buffer.from(linkSignature(m[1]));
  const given = Buffer.from(m[2]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? m[1] : null;
}

// --- Correos de seguimiento ---

/** Datos para el evento "Agregar a Google Calendar" de una visita confirmada. */
function calendarFor(b, id) {
  return googleCalendarUrl({
    title: `Visita a ${b.residentLabel} · Residencia San Francisco`,
    date: b.date,
    start: b.start,
    end: b.end,
    location: b.siteAddress ? `Residencia San Francisco (sede ${b.siteName}), ${b.siteAddress}` : `Residencia San Francisco, sede ${b.siteName}`,
    details: [
      `Visita a ${b.residentLabel} en la sede ${b.siteName}.`,
      `N° de reserva: ${b.code}`,
      'Se recomienda un máximo de 2 familiares por visita.',
      '',
      `¿No puedes venir? Cancela la visita aquí: ${cancelUrl(id)}`,
    ].join('\n'),
  });
}

const MODE_ERROR = 'Correo en modo prueba: sin credenciales de envío (se mostró en el registro)';
const clip = (text, n = 300) => String(text ?? '').slice(0, n);

/** ¿El aviso todavía corresponde al estado de la reserva? (ej. no reenviar una confirmación ya cancelada) */
const kindMatchesStatus = (kind, status) => ({ REJECTED: 'REJECTED', CANCELLED: 'CANCELLED' }[kind] ?? 'CONFIRMED') === status;

async function loadBookingForMail(bookingId) {
  const { rows } = await query(
    `SELECT b.id, b.code, b.email, b.status, b.visitor_name, b.reject_reason, b.resident_name_input,
            to_char(b.visit_date, 'YYYY-MM-DD') AS date, to_char(b.start_time, 'HH24:MI') AS start,
            to_char(b.end_time, 'HH24:MI') AS "end", s.name AS site_name, s.address AS site_address,
            r.first_name AS resident_first_name, r.last_name AS resident_last_name,
            (b.visit_date + b.start_time) > (now() AT TIME ZONE 'America/Santiago') AS upcoming
       FROM visit_bookings b
       JOIN sites s ON s.id = b.site_id
       LEFT JOIN residents r ON r.id = b.resident_id
      WHERE b.id = $1`,
    [bookingId],
  );
  return rows[0] ?? null;
}

function mailFor(b, kind) {
  const data = {
    firstName: String(b.visitor_name).trim().split(/\s+/)[0],
    residentLabel: b.resident_first_name ? shortName(b.resident_first_name, b.resident_last_name) : b.resident_name_input,
    siteName: b.site_name,
    siteAddress: b.site_address,
    date: b.date,
    start: b.start,
    end: b.end,
    code: b.code,
    cancelUrl: cancelUrl(b.id),
    reason: b.reject_reason,
  };
  if (kind === 'CONFIRMED_AUTO' || kind === 'CONFIRMED_TEAM') data.calendarUrl = calendarFor(data, b.id);
  return buildBookingEmail(kind, data);
}

/** Último correo en la reserva (para el aviso "no se pudo enviar" en Visitas). */
const setBookingEmailState = (bookingId, kind, sent, error) =>
  query(`UPDATE visit_bookings SET email_kind = $2, email_sent_at = $3, email_error = $4 WHERE id = $1`, [
    bookingId,
    kind,
    sent ? new Date() : null,
    error ? clip(error) : null,
  ]);

/**
 * Envía un correo de la reserva y lo deja en el registro (booking_emails): la fila se crea antes de
 * enviar (PENDING), así un envío que se corta por un reinicio queda a la vista y se reintenta al arrancar.
 * No lanza errores: el aviso nunca debe romper la reserva. Devuelve { sent, skipped, error, logId }.
 */
async function notify(bookingId, kind, { origin = 'AUTO', requestedBy = null } = {}) {
  let logId = null;
  try {
    const b = await loadBookingForMail(bookingId);
    if (!b?.email) return { sent: false, skipped: 'La reserva no tiene correo' };
    if (!b.upcoming) return { sent: false, skipped: 'La visita ya pasó' };
    const mail = mailFor(b, kind);
    const { rows } = await query(
      `INSERT INTO booking_emails (booking_id, kind, to_email, subject, origin, requested_by, mode)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [b.id, kind, b.email, clip(mail.subject, 200), origin, requestedBy, mailMode()],
    );
    logId = rows[0].id;
    // Remitente visitas@ (MAIL_FROM_VISITAS): soporte@ queda para contraseñas y avisos del sistema
    const result = await sendMail({ ...visitasSender(), to: b.email, ...mail });
    const error = result.sent ? null : MODE_ERROR;
    await query(
      `UPDATE booking_emails SET status = $2, mode = $3, attempts = $4, error = $5, sent_at = $6, updated_at = now() WHERE id = $1`,
      [logId, result.sent ? 'SENT' : 'FAILED', result.mode, result.attempts ?? 0, error, result.sent ? new Date() : null],
    );
    await setBookingEmailState(b.id, kind, result.sent, error);
    return { sent: result.sent, error, logId };
  } catch (err) {
    console.error(`[correo] reserva ${bookingId} (${kind}):`, err.message);
    if (logId) {
      await query(`UPDATE booking_emails SET status = 'FAILED', attempts = $2, error = $3, updated_at = now() WHERE id = $1`, [
        logId,
        err.attempts ?? 1,
        clip(err.message),
      ]).catch(() => {});
    }
    await setBookingEmailState(bookingId, kind, false, err.message).catch(() => {});
    return { sent: false, error: err.message, logId };
  }
}

/**
 * Al arrancar: correos que quedaron PENDING (el servidor se reinició mientras se enviaban).
 * Si la visita aún no ocurre y el aviso sigue correspondiendo, se reenvía; si no, queda como fallido.
 */
export async function recoverPendingEmails() {
  const { rows } = await query(`SELECT id, booking_id, kind, origin, requested_by FROM booking_emails WHERE status = 'PENDING' ORDER BY id`);
  for (const row of rows) {
    const b = await loadBookingForMail(row.booking_id);
    const stillValid = b?.email && b.upcoming && kindMatchesStatus(row.kind, b.status);
    await query(`UPDATE booking_emails SET status = 'FAILED', error = $2, updated_at = now() WHERE id = $1`, [
      row.id,
      stillValid ? 'Se interrumpió el envío (reinicio del servidor): se reintentó al arrancar' : 'Se interrumpió el envío (reinicio del servidor) y ya no corresponde reenviarlo',
    ]);
    if (stillValid) await notify(row.booking_id, row.kind, { origin: 'RECOVERY', requestedBy: row.requested_by });
  }
  if (rows.length) console.log(`[correo] ${rows.length} envío(s) interrumpido(s) revisados al arrancar`);
}

export async function createPublicBooking(input, ip) {
  const settings = await getSettingsOrThrow({ publicSite: true });
  const now = await chileNow();
  const block = assertSlot(settings, now, input.date, input.start);

  const guardian = await findGuardianByDoc(input);
  // Correo de los avisos: el que escribió al reservar o, si es apoderado y no escribió otro, el de su ficha
  const email = input.email || guardian?.email || null;
  if (!email) {
    throw AppError.badRequest('Ingresa tu correo', { email: 'Ingresa tu correo: ahí te avisaremos sobre tu visita' });
  }

  let row;
  let residentLabel;
  if (guardian) {
    const resident = guardian.residents.find((r) => r.id === input.resident_id);
    if (!resident) throw AppError.badRequest('Selecciona a quién visitas', { resident_id: 'Selecciona a quién visitas' });
    row = {
      site_id: resident.site_id,
      resident_id: resident.id,
      resident_name_input: null,
      guardian_id: guardian.id,
      visitor_name: guardian.full_name,
      phone: guardian.phone,
      // Apoderado registrado visitando a su propio residente: queda confirmada sin revisión
      // (el equipo igual puede anularla y se le avisa por correo).
      email,
      status: 'CONFIRMED',
    };
    residentLabel = shortName(resident.first_name, resident.last_name);
  } else {
    const errors = {};
    if (!input.first_name) errors.first_name = 'Ingresa tu nombre';
    if (!input.last_name) errors.last_name = 'Ingresa tu apellido';
    if (!input.phone) errors.phone = 'Ingresa tu teléfono';
    if (!input.site_id) errors.site_id = 'Selecciona la sede';
    if (!input.resident_name || normalizeText(input.resident_name).length < 2) errors.resident_name = 'Escribe el nombre y apellido del residente';
    if (Object.keys(errors).length) throw AppError.badRequest('Datos inválidos', errors);
    const { rowCount } = await query('SELECT 1 FROM sites WHERE id = $1', [input.site_id]);
    if (!rowCount) throw AppError.badRequest('Datos inválidos', { site_id: 'Selecciona la sede' });
    row = {
      site_id: input.site_id,
      // No se le dice al visitante si el residente existe: el equipo lo revisa en el panel
      resident_id: await matchResident(input.site_id, input.resident_name),
      resident_name_input: input.resident_name,
      guardian_id: null,
      visitor_name: `${input.first_name} ${input.last_name}`,
      phone: input.phone,
      email: input.email,
      // Queda por confirmar: el equipo revisa que la visita corresponda y, si confirma, se avisa por correo.
      // Mismo estado (y mismo mensaje en pantalla) coincida o no el residente: no se revela si existe.
      status: 'BOOKED',
    };
    residentLabel = input.resident_name;
  }

  const saved = await insertBooking(
    { ...row, visit_date: input.date, doc_type: input.doc_type, doc_number: input.doc_number, source: 'PUBLIC', ip },
    block,
    (client) =>
      assertPublicLimits(client, limitsOf(settings), {
        now,
        date: input.date,
        docType: input.doc_type,
        docNumber: input.doc_number,
        phone: row.phone,
        // También para visitantes cuyo nombre coincidió con un residente: si no, el límite se esquiva
        // reservando con otro RUT ("multicuentas"). Solo puede revelar que el residente existe a quien ya
        // sabe su nombre y cuando esa semana ya está llena: se acepta a cambio de un límite que se cumpla.
        residentId: row.resident_id,
      }),
  );
  if (row.status === 'CONFIRMED') void notify(saved.id, 'CONFIRMED_AUTO');

  const { rows } = await query('SELECT name, address FROM sites WHERE id = $1', [row.site_id]);
  const view = { residentLabel, siteName: rows[0].name, siteAddress: rows[0].address, date: input.date, start: block.start, end: block.end, code: saved.code };
  return {
    code: saved.code,
    status: row.status,
    date: input.date,
    start: block.start,
    end: block.end,
    site_name: rows[0].name,
    resident_label: residentLabel,
    site_address: rows[0].address,
    // Completo, para que la persona vea a dónde le llegará la confirmación (también si es el de la ficha)
    email: row.email,
    manage_token: manageToken(saved.id),
    // Solo para visitas confirmadas (una por confirmar todavía puede ser anulada)
    calendar_url: row.status === 'CONFIRMED' ? calendarFor(view, saved.id) : null,
  };
}

// --- Enlace personal: cancelar (muestra qué visita es y pide confirmar) ---

async function findByToken(token) {
  const id = bookingIdFromToken(token);
  if (!id) throw AppError.notFound('El enlace no es válido. Revisa que lo hayas copiado completo.');
  const { rows } = await query(
    `SELECT b.id, b.code, b.status, b.reject_reason, b.visitor_name, b.resident_name_input, b.source,
            to_char(b.visit_date, 'YYYY-MM-DD') AS date, to_char(b.start_time, 'HH24:MI') AS start,
            to_char(b.end_time, 'HH24:MI') AS "end", s.name AS site_name, s.address AS site_address,
            r.first_name AS resident_first_name, r.last_name AS resident_last_name,
            (b.guardian_id IS NOT NULL) AS is_guardian,
            (b.visit_date + b.start_time) > (now() AT TIME ZONE 'America/Santiago') AS upcoming
       FROM visit_bookings b
       JOIN sites s ON s.id = b.site_id
       LEFT JOIN residents r ON r.id = b.resident_id
      WHERE b.id = $1 AND b.anonymized_at IS NULL`,
    [id],
  );
  if (!rows[0]) throw AppError.notFound('No encontramos esta reserva.');
  return rows[0];
}

/** Lo que ve el visitante en su enlace: datos mínimos de la visita y si todavía puede cancelarla. */
function toManagedView(b) {
  const residentLabel =
    b.is_guardian && b.resident_first_name ? shortName(b.resident_first_name, b.resident_last_name) : b.resident_name_input ?? '—';
  const canCancel = ['BOOKED', 'CONFIRMED'].includes(b.status) && b.upcoming;
  return {
    code: b.code,
    status: b.status,
    date: b.date,
    start: b.start,
    end: b.end,
    site_name: b.site_name,
    visitor_first_name: String(b.visitor_name).trim().split(/\s+/)[0],
    // Al visitante no registrado se le muestra lo que escribió (no se revela si el residente existe)
    site_address: b.site_address,
    resident_label: residentLabel,
    reject_reason: b.status === 'REJECTED' ? b.reject_reason : null,
    can_cancel: canCancel,
    upcoming: b.upcoming,
  };
}

export async function getManagedBooking(token) {
  return toManagedView(await findByToken(token));
}

/** El visitante cancela desde su enlace, hasta antes de que empiece el bloque. Se le envía el comprobante. */
export async function cancelManagedBooking(token) {
  const booking = await findByToken(token);
  const { rowCount } = await query(
    `UPDATE visit_bookings SET status = 'CANCELLED', cancelled_at = now()
      WHERE id = $1 AND status IN ${ACTIVE} AND (visit_date + start_time) > (now() AT TIME ZONE 'America/Santiago')`,
    [booking.id],
  );
  if (!rowCount) {
    const messages = {
      CANCELLED: 'Esta visita ya estaba cancelada.',
      REJECTED: 'Esta visita fue anulada por la residencia.',
    };
    throw AppError.conflict(messages[booking.status] ?? 'La visita ya comenzó o ya pasó: no se puede cancelar.');
  }
  void notify(booking.id, 'CANCELLED');
  return toManagedView(await findByToken(token));
}

// --- Soporte: dirección de las sedes y correos que no salieron ---

export async function listSitesWithAddress() {
  const { rows } = await query('SELECT id, name, address FROM sites ORDER BY name');
  return rows;
}

export async function setSiteAddress(id, address) {
  const { rows } = await query('UPDATE sites SET address = $2 WHERE id = $1 RETURNING id, name, address', [id, address]);
  if (!rows[0]) throw AppError.notFound('Sede no encontrada');
  return rows[0];
}

/** Correos de visitas que no se pudieron enviar, de visitas que todavía no ocurren (el resto ya no sirve). */
export async function listFailedEmails() {
  const { rows } = await query(
    `SELECT b.id, b.code, b.status, b.email, b.phone, b.visitor_name, b.email_kind, b.email_error, s.name AS site_name,
            to_char(b.visit_date, 'YYYY-MM-DD') AS visit_date, to_char(b.start_time, 'HH24:MI') AS start
       FROM visit_bookings b
       JOIN sites s ON s.id = b.site_id
      WHERE b.email_kind IS NOT NULL AND b.email_sent_at IS NULL AND b.email IS NOT NULL
        AND (b.visit_date + b.start_time) > (now() AT TIME ZONE 'America/Santiago')
      ORDER BY b.visit_date, b.start_time`,
  );
  return rows;
}

async function resend(bookingId, kind, requestedBy) {
  const { rows } = await query('SELECT status FROM visit_bookings WHERE id = $1', [bookingId]);
  if (!rows[0]) throw AppError.notFound('Reserva no encontrada');
  if (!kindMatchesStatus(kind, rows[0].status)) {
    throw AppError.conflict('La reserva cambió de estado desde ese aviso (por ejemplo, la cancelaron): ya no corresponde reenviarlo.');
  }
  const result = await notify(bookingId, kind, { origin: 'RESEND', requestedBy });
  if (result.skipped) throw AppError.conflict(result.skipped);
  if (!result.sent) throw AppError.badRequest(`No se pudo enviar: ${result.error}`);
  return { sent: true };
}

/** Reenvía el último correo de una reserva (tarjeta "Correos sin enviar"). */
export async function resendBookingEmail(id, requestedBy = null) {
  const { rows } = await query('SELECT email_kind FROM visit_bookings WHERE id = $1', [id]);
  if (!rows[0]) throw AppError.notFound('Reserva no encontrada');
  if (!rows[0].email_kind) throw AppError.conflict('Esta reserva no tiene un correo pendiente.');
  return resend(id, rows[0].email_kind, requestedBy);
}

/** Reenvía un correo puntual del registro (Soporte → Correos). */
export async function resendLoggedEmail(logId, requestedBy = null) {
  const { rows } = await query('SELECT booking_id, kind FROM booking_emails WHERE id = $1', [logId]);
  if (!rows[0]) throw AppError.notFound('Correo no encontrado');
  return resend(rows[0].booking_id, rows[0].kind, requestedBy);
}

// --- Registro de correos (Soporte) ---

/** Registro paginado con filtros: estado, tipo, texto (código, correo o nombre) y días hacia atrás. */
export async function listEmailLog({ status, kind, search, days, page, pageSize }) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replaceAll('$?', `$${params.length}`));
  };
  if (status === 'STUCK') where.push(`e.status = 'PENDING' AND e.updated_at < now() - interval '5 minutes'`);
  else if (status) add('e.status = $?', status);
  if (kind === 'CONFIRMED') where.push(`e.kind IN ('CONFIRMED_AUTO', 'CONFIRMED_TEAM')`);
  else if (kind) add('e.kind = $?', kind);
  if (search) add(`(lower(b.code) LIKE $? OR lower(e.to_email) LIKE $? OR lower(b.visitor_name) LIKE $?)`, `%${search.toLowerCase()}%`);
  if (days) add(`e.created_at >= now() - make_interval(days => $?)`, days);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await query(
    `SELECT e.id, e.booking_id, e.kind, e.to_email, e.subject, e.status, e.mode, e.attempts, e.error, e.origin,
            e.created_at, e.updated_at, e.sent_at, u.full_name AS requested_by_name,
            b.code, b.status AS booking_status, b.visitor_name, b.phone, s.name AS site_name,
            to_char(b.visit_date, 'YYYY-MM-DD') AS visit_date, to_char(b.start_time, 'HH24:MI') AS start,
            (b.visit_date + b.start_time) > (now() AT TIME ZONE 'America/Santiago') AS upcoming,
            COUNT(*) OVER() AS total_count
       FROM booking_emails e
       JOIN visit_bookings b ON b.id = e.booking_id
       JOIN sites s ON s.id = b.site_id
       LEFT JOIN users u ON u.id = e.requested_by
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return {
    data: rows.map(({ total_count: _t, ...r }) => ({ ...r, can_resend: r.upcoming && kindMatchesStatus(r.kind, r.booking_status) })),
    meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  };
}

/** Resumen para Soporte: envíos de hoy / 7 / 30 días, intentos y últimos problemas. */
export async function emailStats() {
  const { rows } = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'SENT' AND created_at >= date_trunc('day', now() AT TIME ZONE 'America/Santiago') AT TIME ZONE 'America/Santiago') AS sent_today,
       COUNT(*) FILTER (WHERE status = 'SENT' AND created_at >= now() - interval '7 days') AS sent_7d,
       COUNT(*) FILTER (WHERE status = 'FAILED' AND created_at >= now() - interval '7 days') AS failed_7d,
       COUNT(*) FILTER (WHERE status = 'SENT' AND created_at >= now() - interval '30 days') AS sent_30d,
       COUNT(*) FILTER (WHERE status = 'FAILED' AND created_at >= now() - interval '30 days') AS failed_30d,
       COUNT(*) FILTER (WHERE attempts > 1 AND created_at >= now() - interval '7 days') AS retried_7d,
       COUNT(*) FILTER (WHERE status = 'PENDING' AND updated_at < now() - interval '5 minutes') AS stuck,
       COUNT(*) FILTER (WHERE status = 'PENDING') AS pending,
       MAX(sent_at) AS last_sent_at,
       MAX(updated_at) FILTER (WHERE status = 'FAILED') AS last_failed_at
     FROM booking_emails`,
  );
  const { rows: last } = await query(`SELECT error FROM booking_emails WHERE status = 'FAILED' ORDER BY updated_at DESC LIMIT 1`);
  const { rows: byKind } = await query(
    `SELECT kind, COUNT(*) FILTER (WHERE status = 'SENT') AS sent, COUNT(*) FILTER (WHERE status = 'FAILED') AS failed
       FROM booking_emails WHERE created_at >= now() - interval '30 days' GROUP BY kind`,
  );
  const n = (v) => Number(v ?? 0);
  const r = rows[0];
  return {
    sent_today: n(r.sent_today),
    sent_7d: n(r.sent_7d),
    failed_7d: n(r.failed_7d),
    sent_30d: n(r.sent_30d),
    failed_30d: n(r.failed_30d),
    retried_7d: n(r.retried_7d),
    stuck: n(r.stuck),
    pending: n(r.pending),
    last_sent_at: r.last_sent_at,
    last_failed_at: r.last_failed_at,
    last_error: last[0]?.error ?? null,
    by_kind: Object.fromEntries(byKind.map((k) => [k.kind, { sent: n(k.sent), failed: n(k.failed) }])),
  };
}

/** Datos de ejemplo para ver una plantilla en Soporte (o enviársela a uno mismo). */
export function sampleBookingEmail(kind) {
  const date = new Date(Date.now() + 3 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
  const data = {
    firstName: 'Carolina',
    residentLabel: 'María G.',
    siteName: 'Los Talaveras',
    siteAddress: 'Dirección de la sede',
    date,
    start: '15:00',
    end: '16:00',
    code: 'EJEMPL',
    cancelUrl: `${env.appUrl}/reservar/cancelar/ejemplo`,
    reason: 'Ejemplo de motivo escrito por el equipo.',
  };
  if (kind === 'CONFIRMED_AUTO' || kind === 'CONFIRMED_TEAM') {
    data.calendarUrl = googleCalendarUrl({ title: 'Visita de ejemplo', date, start: '15:00', end: '16:00', location: 'Residencia San Francisco', details: 'Ejemplo' });
  }
  return buildBookingEmail(kind, data);
}

// --- Panel interno ---

const BOOKING_COLUMNS = `
  b.id, b.code, b.site_id, s.name AS site_name, to_char(b.visit_date, 'YYYY-MM-DD') AS visit_date,
  to_char(b.start_time, 'HH24:MI') AS start, to_char(b.end_time, 'HH24:MI') AS "end",
  b.doc_type, b.doc_number, b.visitor_name, b.relationship, b.phone, b.email, b.status, b.source, b.reject_reason,
  b.email_kind, b.email_sent_at, b.email_error,
  b.resident_name_input, b.resident_id, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
  r.room AS resident_room, r.bed AS resident_bed,
  b.guardian_id, rg.relationship AS guardian_relationship,
  b.created_at, b.reviewed_at, ru.full_name AS reviewed_by_name, cu.full_name AS created_by_name,
  CASE WHEN b.guardian_id IS NOT NULL AND rg.guardian_id IS NOT NULL THEN 'GUARDIAN'
       WHEN b.resident_id IS NOT NULL THEN 'MATCHED'
       ELSE 'UNMATCHED' END AS verification`;

const BOOKING_FROM = `
  FROM visit_bookings b
  JOIN sites s ON s.id = b.site_id
  LEFT JOIN residents r ON r.id = b.resident_id
  LEFT JOIN resident_guardians rg ON rg.guardian_id = b.guardian_id AND rg.resident_id = b.resident_id
  LEFT JOIN users ru ON ru.id = b.reviewed_by
  LEFT JOIN users cu ON cu.id = b.created_by`;

export async function listDay({ site_id: siteId, date }) {
  const settings = await getSettingsOrThrow();
  const now = await chileNow();
  const day = date ?? now.date;
  const params = [day];
  let siteFilter = '';
  if (siteId) {
    params.push(siteId);
    siteFilter = `AND b.site_id = $${params.length}`;
  }
  const { rows: bookings } = await query(
    `SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM}
      WHERE b.visit_date = $1 ${siteFilter}
      ORDER BY b.start_time, s.name, (b.status IN ${ACTIVE}) DESC, b.created_at`,
    params,
  );
  // Por revisar desde hoy en adelante (para avisar en otros días)
  const pendingParams = [now.date, ...(siteId ? [siteId] : [])];
  const { rows: pending } = await query(
    `SELECT to_char(visit_date, 'YYYY-MM-DD') AS date, count(*)::int AS n
       FROM visit_bookings b
      WHERE visit_date >= $1 AND status = 'BOOKED' ${siteId ? 'AND site_id = $2' : ''}
      GROUP BY 1 ORDER BY 1`,
    pendingParams,
  );
  const blocked = settings.blocked_dates.find((d) => d.date === day);
  return {
    date: day,
    today: now.date,
    days_ahead: settings.days_ahead,
    blocked: blocked ? blocked.reason || 'Sin visitas este día' : null,
    blocks: activeBlocks(settings).map(({ start, end, capacity }) => ({ start, end, capacity })),
    bookings,
    pending,
  };
}

export async function createStaffBooking(input, user) {
  const settings = await getSettingsOrThrow();
  const now = await chileNow();
  const block = assertSlot(settings, now, input.date, input.start, { staff: true });
  const { rows } = await query('SELECT id, site_id FROM residents WHERE id = $1 AND is_active', [input.resident_id]);
  if (!rows[0]) throw AppError.badRequest('Datos inválidos', { resident_id: 'Selecciona un residente activo' });

  // Apoderado: solo uno de ese residente; se copian sus datos (nombre, teléfono, RUT)
  let visitor = { guardian_id: null, visitor_name: input.visitor_name, relationship: input.relationship, phone: input.phone ?? null, rut: null };
  if (input.guardian_id) {
    const link = await query(
      `SELECT g.id, g.full_name, g.phone, g.rut FROM guardians g JOIN resident_guardians rg ON rg.guardian_id = g.id
        WHERE g.id = $1 AND rg.resident_id = $2`,
      [input.guardian_id, input.resident_id],
    );
    const g = link.rows[0];
    if (!g) throw AppError.badRequest('Ese apoderado no está asociado al residente', { guardian_id: 'Apoderado inválido' });
    visitor = { guardian_id: g.id, visitor_name: g.full_name, relationship: null, phone: g.phone, rut: g.rut };
  }

  const saved = await insertBooking(
    {
      site_id: rows[0].site_id,
      resident_id: rows[0].id,
      resident_name_input: null,
      guardian_id: visitor.guardian_id,
      visit_date: input.date,
      doc_type: visitor.rut ? 'RUT' : 'OTRO',
      doc_number: visitor.rut,
      visitor_name: visitor.visitor_name,
      relationship: visitor.relationship,
      phone: visitor.phone,
      status: 'CONFIRMED',
      source: 'STAFF',
      created_by: user.id,
    },
    block,
  );
  return getBooking(saved.id);
}

export async function getBooking(id) {
  const { rows } = await query(`SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.id = $1`, [id]);
  if (!rows[0]) throw AppError.notFound('Reserva no encontrada');
  return rows[0];
}

export async function confirmBooking(id, user) {
  const { rowCount } = await query(
    `UPDATE visit_bookings SET status = 'CONFIRMED', reviewed_by = $2, reviewed_at = now()
      WHERE id = $1 AND status = 'BOOKED'`,
    [id, user.id],
  );
  if (!rowCount) throw AppError.conflict('La reserva ya no está pendiente de revisión.');
  void notify(id, 'CONFIRMED_TEAM', { requestedBy: user.id });
  return getBooking(id);
}

export async function rejectBooking(id, { reason }, user) {
  const { rowCount } = await query(
    `UPDATE visit_bookings SET status = 'REJECTED', reject_reason = $2, reviewed_by = $3, reviewed_at = now()
      WHERE id = $1 AND status IN ${ACTIVE}`,
    [id, reason, user.id],
  );
  if (!rowCount) throw AppError.conflict('La reserva ya estaba rechazada o cancelada.');
  void notify(id, 'REJECTED', { requestedBy: user.id });
  return getBooking(id);
}

/**
 * Retención (ley de datos personales): a los 12 meses se borran los datos de quienes
 * no son apoderados registrados. Lo llama la limpieza diaria del servidor.
 */
export async function anonymizeOldBookings() {
  await query(
    `UPDATE visit_bookings
        SET visitor_name = 'Anonimizado', phone = NULL, email = NULL, doc_number = NULL, resident_name_input = CASE WHEN resident_id IS NULL THEN '—' END,
            ip = NULL, anonymized_at = now()
      WHERE anonymized_at IS NULL AND guardian_id IS NULL AND visit_date < current_date - interval '12 months'`,
  );
  await query(`UPDATE visit_bookings SET ip = NULL WHERE ip IS NOT NULL AND visit_date < current_date - interval '12 months'`);
  // Registro de correos: el destinatario se borra a los 12 meses (igual que los datos de la reserva)
  await query(`UPDATE booking_emails SET to_email = NULL WHERE to_email IS NOT NULL AND created_at < now() - interval '12 months'`);
}
