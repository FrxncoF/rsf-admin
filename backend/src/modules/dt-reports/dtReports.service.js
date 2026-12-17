import { query, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';
import { hasTopAdminAccess } from '../../middlewares/auth.js';
import { AREAS, AREA_LABELS } from './dtReports.constants.js';

// Minutos en el hogar (salida - llegada)
const MINUTES = `(EXTRACT(EPOCH FROM (r.time_out - r.time_in)) / 60)::int`;

const FINDINGS_JSON = `
  COALESCE((
    SELECT json_agg(json_build_object(
      'id', f.id, 'area', f.area, 'description', f.description, 'responsible', f.responsible,
      'due_date', to_char(f.due_date, 'YYYY-MM-DD'), 'status', f.status, 'resolved_at', f.resolved_at
    ) ORDER BY f.position, f.created_at)
    FROM dt_findings f WHERE f.report_id = r.id
  ), '[]'::json) AS findings`;

const COLUMNS = `
  r.id, r.folio, r.site_id, s.name AS site_name, to_char(r.visit_date, 'YYYY-MM-DD') AS visit_date,
  to_char(r.time_in, 'HH24:MI') AS time_in, to_char(r.time_out, 'HH24:MI') AS time_out, ${MINUTES} AS minutes,
  r.visit_types, r.counts, r.checklist, r.note, r.status, r.signer_run, r.signer_profession,
  r.signed_at, su.full_name AS signer_name,
  r.created_by, u.full_name AS author, r.created_at, r.updated_at, uu.full_name AS updated_by_name,
  ${FINDINGS_JSON}`;

const FROM = `
  FROM dt_reports r
  JOIN sites s ON s.id = r.site_id
  JOIN users u ON u.id = r.created_by
  LEFT JOIN users uu ON uu.id = r.updated_by
  LEFT JOIN users su ON su.id = r.signed_by`;

async function chileToday() {
  const { rows } = await query(`SELECT to_char(now() AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS d`);
  return rows[0].d;
}

/** Borrador: lo corrige quien lo creó (o ADMIN/SOPORTE). Firmado: solo ADMIN/SOPORTE (no Dirección Técnica). */
const canEdit = (report, user) => hasTopAdminAccess(user) || (report.status === 'DRAFT' && report.created_by === user.id);
const decorate = (user) => (report) => ({ ...report, editable: canEdit(report, user) });

async function findReport(id, db = { query }) {
  const { rows } = await db.query(`SELECT ${COLUMNS} ${FROM} WHERE r.id = $1`, [id]);
  if (!rows[0]) throw AppError.notFound('Informe no encontrado');
  return rows[0];
}

export async function getReport(id, user) {
  return decorate(user)(await findReport(id));
}

/** Lista por rango de fechas (por defecto, los últimos 31 días). */
export async function listReports({ site_id: siteId, from, to }, user) {
  const today = await chileToday();
  const params = [];
  const where = [];
  if (from) where.push(`r.visit_date >= $${params.push(from)}`);
  if (to) where.push(`r.visit_date <= $${params.push(to)}`);
  if (!from && !to) where.push(`r.visit_date >= ($${params.push(today)}::date - 31)`);
  if (siteId) where.push(`r.site_id = $${params.push(siteId)}`);
  const { rows } = await query(
    `SELECT ${COLUMNS} ${FROM} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.visit_date DESC, r.time_in DESC
      LIMIT 500`,
    params,
  );
  return { today, data: rows.map(decorate(user)) };
}

async function assertDate(visitDate) {
  const today = await chileToday();
  if (visitDate > today) throw AppError.badRequest('Datos inválidos', { visit_date: 'La visita no puede ser en el futuro' });
}

async function saveFindings(client, reportId, findings) {
  // Se reemplazan (es un borrador); los que ya existían conservan su id y su fecha de resolución
  const keep = findings.map((f) => f.id).filter(Boolean);
  await client.query(`DELETE FROM dt_findings WHERE report_id = $1 AND NOT (id = ANY($2::uuid[]))`, [reportId, keep]);
  for (const [i, f] of findings.entries()) {
    const values = [f.area, f.description, f.responsible, f.due_date, f.status, i];
    if (f.id) {
      await client.query(
        `UPDATE dt_findings SET area = $1, description = $2, responsible = $3, due_date = $4, status = $5::text, position = $6,
                resolved_at = CASE WHEN $5::text = 'RESOLVED' THEN COALESCE(resolved_at, now()) END
          WHERE id = $7 AND report_id = $8`,
        [...values, f.id, reportId],
      );
    } else {
      await client.query(
        `INSERT INTO dt_findings (area, description, responsible, due_date, status, position, report_id, resolved_at)
         VALUES ($1, $2, $3, $4, $5::text, $6, $7, CASE WHEN $5::text = 'RESOLVED' THEN now() END)`,
        [...values, reportId],
      );
    }
  }
}

const reportValues = (input) => [
  input.site_id,
  input.visit_date,
  input.time_in,
  input.time_out,
  input.visit_types,
  input.counts,
  // Solo áreas conocidas
  Object.fromEntries(Object.entries(input.checklist).filter(([k]) => AREAS.includes(k))),
  input.note,
  input.signer_run,
  input.signer_profession,
];

export async function createReport(input, user) {
  await assertDate(input.visit_date);
  const id = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO dt_reports (site_id, visit_date, time_in, time_out, visit_types, counts, checklist, note,
                               signer_run, signer_profession, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) RETURNING id`,
      [...reportValues(input), user.id],
    );
    await saveFindings(client, rows[0].id, input.findings);
    return rows[0].id;
  });
  return getReport(id, user);
}

export async function updateReport(id, input, user) {
  const report = await findReport(id);
  if (!canEdit(report, user)) {
    throw AppError.forbidden(
      report.status === 'SIGNED'
        ? 'Este informe ya está firmado. Solo una administradora puede corregirlo.'
        : 'Solo quien creó el borrador (o una administradora) puede modificarlo.',
    );
  }
  await assertDate(input.visit_date);
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE dt_reports
          SET site_id = $1, visit_date = $2, time_in = $3, time_out = $4, visit_types = $5, counts = $6, checklist = $7,
              note = $8, signer_run = $9, signer_profession = $10, updated_by = $11, updated_at = now()
        WHERE id = $12`,
      [...reportValues(input), user.id, id],
    );
    await saveFindings(client, id, input.findings);
  });
  return getReport(id, user);
}

/** Firmar: todas las áreas deben estar revisadas. Queda cerrado para la Directora Técnica. */
export async function signReport(id, user) {
  const report = await findReport(id);
  if (report.status === 'SIGNED') throw AppError.conflict('El informe ya está firmado.');
  if (!canEdit(report, user)) throw AppError.forbidden('Solo quien creó el borrador (o una administradora) puede firmarlo.');
  if (!report.signer_run) throw AppError.badRequest('Para firmar falta tu RUN (sección Firma).');
  const missing = AREAS.filter((a) => !report.checklist?.[a]);
  if (missing.length) {
    throw AppError.badRequest(
      `Falta revisar ${missing.length === 1 ? 'un área' : `${missing.length} áreas`}: ${missing.map((a) => AREA_LABELS[a]).join(', ')}.`,
    );
  }
  await query(`UPDATE dt_reports SET status = 'SIGNED', signed_by = $2, signed_at = now(), updated_by = $2, updated_at = now() WHERE id = $1`, [
    id,
    user.id,
  ]);
  return getReport(id, user);
}

/** Borrar solo borradores (lo firmado es registro para fiscalización). */
export async function deleteReport(id, user) {
  const report = await findReport(id);
  if (report.status === 'SIGNED') throw AppError.conflict('Un informe firmado no se puede borrar.');
  if (!canEdit(report, user)) throw AppError.forbidden('Solo quien creó el borrador (o una administradora) puede borrarlo.');
  await query('DELETE FROM dt_reports WHERE id = $1', [id]);
}

/** Marcar un hallazgo como resuelto o pendiente (también en informes firmados). */
export async function setFindingStatus(findingId, { status }, user) {
  const { rows } = await query(
    `UPDATE dt_findings
        SET status = $2::text,
            resolved_at = CASE WHEN $2::text = 'RESOLVED' THEN COALESCE(resolved_at, now()) END,
            resolved_by = CASE WHEN $2::text = 'RESOLVED' THEN $3::uuid END
      WHERE id = $1
      RETURNING report_id`,
    [findingId, status, user.id],
  );
  if (!rows[0]) throw AppError.notFound('Hallazgo no encontrado');
  return getReport(rows[0].report_id, user);
}

/** RUN y profesión del último informe de esta persona (para no escribirlos cada vez). */
export async function signerDefaults(user) {
  const { rows } = await query(
    `SELECT signer_run, signer_profession FROM dt_reports
      WHERE created_by = $1 AND (signer_run IS NOT NULL OR signer_profession IS NOT NULL)
      ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  return { name: user.full_name, signer_run: rows[0]?.signer_run ?? null, signer_profession: rows[0]?.signer_profession ?? null };
}

/**
 * Resumen del mes (solo administración): horas y visitas por sede (informes firmados),
 * áreas con más observaciones y hallazgos pendientes (de cualquier mes).
 */
export async function monthSummary({ month, site_id: siteId }) {
  const today = await chileToday();
  const m = month ?? today.slice(0, 7);
  const from = `${m}-01`;
  const params = [from];
  const siteFilter = siteId ? `AND r.site_id = $${params.push(siteId)}` : '';

  const [bySite, areas, pending] = await Promise.all([
    query(
      `SELECT s.id AS site_id, s.name AS site_name,
              COALESCE(SUM(${MINUTES}) FILTER (WHERE r.id IS NOT NULL), 0)::int AS minutes,
              COUNT(r.id)::int AS visits
         FROM sites s
         LEFT JOIN dt_reports r ON r.site_id = s.id AND r.status = 'SIGNED'
                               AND r.visit_date >= $1::date AND r.visit_date < ($1::date + interval '1 month')
        ${siteId ? `WHERE s.id = $2` : ''}
        GROUP BY s.id, s.name ORDER BY s.id`,
      params,
    ),
    query(
      `SELECT c.key AS area,
              COUNT(*) FILTER (WHERE c.value = 'obs')::int AS obs,
              COUNT(*) FILTER (WHERE c.value = 'nc')::int AS nc,
              to_char(MAX(r.visit_date) FILTER (WHERE c.value IN ('obs', 'nc')), 'YYYY-MM-DD') AS last_date
         FROM dt_reports r, jsonb_each_text(r.checklist) c
        WHERE r.status = 'SIGNED' AND r.visit_date >= $1::date AND r.visit_date < ($1::date + interval '1 month') ${siteFilter}
        GROUP BY c.key
       HAVING COUNT(*) FILTER (WHERE c.value IN ('obs', 'nc')) > 0
        ORDER BY COUNT(*) FILTER (WHERE c.value = 'nc') DESC, COUNT(*) FILTER (WHERE c.value = 'obs') DESC`,
      params,
    ),
    query(
      `SELECT f.id, f.area, f.description, f.responsible, to_char(f.due_date, 'YYYY-MM-DD') AS due_date,
              f.due_date < $1::date AS overdue, r.id AS report_id, r.folio, s.name AS site_name,
              to_char(r.visit_date, 'YYYY-MM-DD') AS visit_date
         FROM dt_findings f
         JOIN dt_reports r ON r.id = f.report_id
         JOIN sites s ON s.id = r.site_id
        WHERE f.status = 'PENDING' AND r.status = 'SIGNED' ${siteId ? 'AND r.site_id = $2' : ''}
        ORDER BY f.due_date NULLS LAST, r.visit_date`,
      [today, ...(siteId ? [siteId] : [])],
    ),
  ]);
  return { month: m, today, sites: bySite.rows, areas: areas.rows, pending: pending.rows };
}
