import { env } from '../../config/env.js';

/**
 * Correos de seguimiento de una reserva de visita (3 casos):
 *  · CONFIRMED_AUTO  apoderado registrado que visita a su residente: confirmada al reservar
 *  · CONFIRMED_TEAM  el equipo revisó la solicitud y la confirmó
 *  · REJECTED        el equipo anuló la visita (con el motivo, si lo escribió)
 *  · CANCELLED       la propia familia la canceló con su enlace (comprobante)
 *
 * HTML "de correo": tablas e estilos en línea (Gmail/Outlook ignoran <style> externo y flexbox),
 * ancho máx. 520 px y texto plano equivalente para clientes sin HTML.
 */

const C = {
  page: '#f1f5f9',
  card: '#ffffff',
  text: '#0f172a',
  body: '#334155',
  muted: '#64748b',
  line: '#e2e8f0',
  brand: '#2872b8',
  brandDark: '#1c4c7a',
  brandSoft: '#eef5fc',
  ok: '#607a0c',
  okSoft: '#f6fbe7',
  okLine: '#d8ec94',
  bad: '#b91c1c',
  badSoft: '#fef2f2',
  badLine: '#fecaca',
};

export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const dayFormat = new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** "2026-12-28" → "Lunes 28 de diciembre" */
export function longDay(iso) {
  const s = dayFormat.format(new Date(`${iso}T12:00:00Z`)).replace(',', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Enlace "Agregar a Google Calendar" (no requiere cuenta ni API: abre el evento prellenado).
 * date 'YYYY-MM-DD', start/end 'HH:MM' en hora de Chile.
 */
export function googleCalendarUrl({ title, date, start, end, location, details }) {
  const stamp = (time) => `${date.replaceAll('-', '')}T${time.replace(':', '')}00`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    ctz: 'America/Santiago',
    location,
    details,
  });
  // dates va con la "/" sin codificar, como en los ejemplos de Google
  return `https://calendar.google.com/calendar/render?${params}&dates=${stamp(start)}/${stamp(end)}`;
}

const VARIANTS = {
  CONFIRMED_AUTO: {
    subject: (b) => `Visita confirmada · ${longDay(b.date)}, ${b.start} h`,
    tone: 'ok',
    badge: 'Visita confirmada',
    title: '¡Tu visita está confirmada!',
    intro: (b) =>
      `Hola ${escapeHtml(b.firstName)}: reservaste una visita como apoderado registrado y quedó <strong>confirmada</strong>. Te esperamos.`,
    introText: (b) => `Hola ${b.firstName}: reservaste una visita como apoderado registrado y quedó confirmada. Te esperamos.`,
  },
  CONFIRMED_TEAM: {
    subject: (b) => `Tu visita fue confirmada · ${longDay(b.date)}, ${b.start} h`,
    tone: 'ok',
    badge: 'Confirmada por el equipo',
    title: 'Revisamos tu solicitud: tu visita está confirmada',
    intro: (b) =>
      `Hola ${escapeHtml(b.firstName)}: el equipo de Residencia San Francisco revisó tu solicitud y tu visita quedó <strong>confirmada</strong>. Te esperamos.`,
    introText: (b) =>
      `Hola ${b.firstName}: el equipo de Residencia San Francisco revisó tu solicitud y tu visita quedó confirmada. Te esperamos.`,
  },
  REJECTED: {
    subject: (b) => `Tu visita del ${longDay(b.date).toLowerCase()} fue anulada`,
    tone: 'bad',
    badge: 'Visita anulada',
    title: 'Tu visita fue anulada',
    intro: (b) =>
      `Hola ${escapeHtml(b.firstName)}: lamentamos informarte que el equipo de Residencia San Francisco <strong>anuló</strong> la siguiente visita. Por favor no asistas en este horario.`,
    introText: (b) =>
      `Hola ${b.firstName}: lamentamos informarte que el equipo de Residencia San Francisco anuló la siguiente visita. Por favor no asistas en este horario.`,
  },
  CANCELLED: {
    subject: (b) => `Cancelaste tu visita del ${longDay(b.date).toLowerCase()}`,
    tone: 'bad',
    badge: 'Visita cancelada',
    title: 'Cancelaste tu visita',
    intro: (b) =>
      `Hola ${escapeHtml(b.firstName)}: te confirmamos que <strong>cancelaste</strong> la siguiente visita. El horario quedó libre para otra familia.`,
    introText: (b) => `Hola ${b.firstName}: te confirmamos que cancelaste la siguiente visita. El horario quedó libre para otra familia.`,
  },
};

const TONES = {
  ok: { color: C.ok, soft: C.okSoft, line: C.okLine, icon: '&#10003;' },
  bad: { color: C.bad, soft: C.badSoft, line: C.badLine, icon: '&#10005;' },
};

const CONFIRMED_TIPS = [
  'Llega puntual: la visita es solo dentro del horario reservado.',
  'Se recomienda un máximo de 2 familiares por visita.',
  'Si tienes fiebre o síntomas de resfrío, por favor cancela y reagenda: nuestros residentes son más vulnerables.',
  'Si no puedes venir, cancela con el botón de abajo para liberar el horario a otra familia.',
];

function detailRows(b) {
  const rows = [
    ['Visita a', b.residentLabel],
    ['Sede', b.siteName],
    ...(b.siteAddress ? [['Dirección', b.siteAddress]] : []),
    ['Día', longDay(b.date)],
    ['Horario', `${b.start} – ${b.end} h`],
    ['N° de reserva', b.code],
  ];
  return rows
    .map(
      ([label, value], i) => `
          <tr>
            <td style="font-family:${FONT};padding:10px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-size:13px;color:${C.muted};width:42%">${label}</td>
            <td style="font-family:${FONT};padding:10px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-size:14px;color:${C.text};font-weight:bold;text-align:right">${escapeHtml(value)}</td>
          </tr>`,
    )
    .join('');
}

// Montserrat: se carga de Google Fonts en Apple Mail, iOS y Android; Gmail web y Outlook la ignoran
// y usan Arial, que es la alternativa más parecida.
const FONT = "'Montserrat',Arial,Helvetica,sans-serif";

/** Botón chico y secundario con el ícono de Google Calendar (PNG: Gmail/Outlook no muestran SVG ni WebP). */
const calendarButton = (url) => `
      <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto">
        <tr><td align="center" style="border-radius:8px;border:1px solid ${C.line};background:${C.card}">
          <a href="${url}" style="display:inline-block;padding:7px 14px 7px 10px;font-family:${FONT};font-size:12px;font-weight:600;color:${C.body};text-decoration:none;border-radius:8px">
            <img src="${env.appUrl}/icons/google-calendar.png" alt="" width="16" height="16" style="display:inline-block;width:16px;height:16px;border:0;vertical-align:-3px;margin-right:6px">Agregar a Google Calendar
          </a>
        </td></tr>
      </table>`;

/** "Cancelar mi visita": secundario, en rojo suave (no compite con la información de la visita). */
const cancelButton = (url) => `
      <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto">
        <tr><td align="center" style="border-radius:10px;border:1px solid ${C.badLine};background:${C.card}">
          <a href="${url}" style="display:inline-block;padding:10px 22px;font-family:${FONT};font-size:14px;font-weight:bold;color:${C.bad};text-decoration:none;border-radius:10px">Cancelar mi visita</a>
        </td></tr>
      </table>`;

const button = (url, label, { outline = false } = {}) => `
      <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto">
        <tr><td align="center" style="border-radius:10px;background:${outline ? C.card : C.brand};${outline ? `border:1px solid ${C.brand};` : ''}">
          <a href="${url}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:bold;color:${outline ? C.brand : '#ffffff'};text-decoration:none;border-radius:10px">${label}</a>
        </td></tr>
      </table>`;

/**
 * Arma el correo. `b`: { firstName, residentLabel, siteName, siteAddress, date, start, end, code, cancelUrl, calendarUrl, reason }.
 * Solo se envía con la visita confirmada (o anulada), así que el correo no tiene "ver": solo cancelar.
 * Devuelve { subject, html, text }.
 */
export function buildBookingEmail(kind, b) {
  const v = VARIANTS[kind];
  if (!v) throw new Error(`Tipo de correo desconocido: ${kind}`);
  const tone = TONES[v.tone];
  const rejected = kind === 'REJECTED';
  // Anulada o cancelada: sin calendario ni "cancelar", con "Reservar otro horario"
  const ended = rejected || kind === 'CANCELLED';
  const againText = rejected
    ? 'Si quieres visitar en otro horario, puedes hacer una nueva reserva. Si crees que se trata de un error, comunícate con la residencia.'
    : 'Si no fuiste tú, o quieres visitar en otro horario, puedes hacer una nueva reserva o comunicarte con la residencia.';
  const bookUrl = `${env.appUrl}/reservar`;
  const logo = `${env.appUrl}/icons/logo.png`;

  const reasonBlock =
    rejected && b.reason
      ? `
      <tr><td style="font-family:${FONT};padding:0 28px 20px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.badSoft};border:1px solid ${C.badLine};border-radius:10px">
          <tr><td style="font-family:${FONT};padding:12px 16px;font-size:14px;line-height:1.5;color:${C.body}">
            <span style="display:block;font-size:12px;font-weight:bold;color:${C.bad};text-transform:uppercase;letter-spacing:.04em;padding-bottom:4px">Motivo</span>
            ${escapeHtml(b.reason)}
          </td></tr>
        </table>
      </td></tr>`
      : '';

  const actionBlock = ended
    ? `
      <tr><td style="font-family:${FONT};padding:0 28px 8px;font-size:14px;line-height:1.6;color:${C.body}">
        ${againText}
      </td></tr>
      <tr><td style="font-family:${FONT};padding:12px 28px 24px">${button(bookUrl, 'Reservar otro horario')}</td></tr>`
    : `${
        b.calendarUrl ? `
      <tr><td style="font-family:${FONT};padding:0 28px 20px">${calendarButton(b.calendarUrl)}</td></tr>` : ''
      }
      <tr><td style="font-family:${FONT};padding:0 28px 22px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.brandSoft};border-radius:10px">
          <tr><td style="font-family:${FONT};padding:14px 16px">
            <span style="display:block;font-size:13px;font-weight:bold;color:${C.brandDark};padding-bottom:6px">Antes de venir</span>
            ${CONFIRMED_TIPS.map((t) => `<p style="margin:0 0 6px;font-size:13px;line-height:1.5;color:${C.body}">&bull;&nbsp;${t}</p>`).join('')}
          </td></tr>
        </table>
      </td></tr>
      <tr><td align="center" style="font-family:${FONT};padding:0 28px 6px;font-size:13px;color:${C.muted}">¿No puedes venir?</td></tr>
      <tr><td style="font-family:${FONT};padding:0 28px 26px">${cancelButton(b.cancelUrl)}</td></tr>`;

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escapeHtml(v.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  body, table, td, p, a, span { font-family: ${FONT}; }
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};font-family:${FONT};color:${C.text}">
  <div style="display:none;max-height:0;overflow:hidden">${escapeHtml(`${v.badge}: ${longDay(b.date)}, ${b.start} h · ${b.siteName}`)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}">
    <tr><td align="center" style="padding:24px 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
        <tr><td align="center" style="padding:0 0 18px">
          <img src="${logo}" alt="Residencia San Francisco" width="170" style="display:block;width:170px;max-width:170px;height:auto;border:0">
        </td></tr>
        <tr><td style="font-family:${FONT};background:${C.card};border-radius:14px;border:1px solid ${C.line};overflow:hidden">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="font-family:${FONT};height:6px;background:${tone.color};font-size:0;line-height:0">&nbsp;</td></tr>
            <tr><td style="font-family:${FONT};padding:26px 28px 6px">
              <table role="presentation" cellpadding="0" cellspacing="0"><tr>
                <td style="font-family:${FONT};width:30px;height:30px;border-radius:15px;background:${tone.soft};border:1px solid ${tone.line};color:${tone.color};font-size:15px;font-weight:bold;text-align:center;line-height:30px">${tone.icon}</td>
                <td style="font-family:${FONT};padding-left:10px;font-size:12px;font-weight:bold;color:${tone.color};text-transform:uppercase;letter-spacing:.06em">${v.badge}</td>
              </tr></table>
            </td></tr>
            <tr><td style="font-family:${FONT};padding:10px 28px 8px;font-size:21px;line-height:1.3;font-weight:bold;color:${C.text}">${v.title}</td></tr>
            <tr><td style="font-family:${FONT};padding:0 28px 18px;font-size:15px;line-height:1.6;color:${C.body}">${v.intro(b)}</td></tr>
            <tr><td style="font-family:${FONT};padding:0 28px 20px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.line};border-radius:10px">
                <tr><td style="font-family:${FONT};padding:4px 16px">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${detailRows(b)}
                  </table>
                </td></tr>
              </table>
            </td></tr>${reasonBlock}${actionBlock}
          </table>
        </td></tr>
        <tr><td style="font-family:${FONT};padding:18px 12px 0;font-size:12px;line-height:1.6;color:${C.muted};text-align:center">
          Residencia San Francisco · Cuidamos de ti<br>
          Recibes este correo porque se reservó una visita con tus datos en ${escapeHtml(bookUrl.replace(/^https?:\/\//, ''))}.<br>
          Este correo se envía automáticamente: por favor no lo respondas.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [
    v.introText(b),
    '',
    `Visita a: ${b.residentLabel}`,
    `Sede: ${b.siteName}`,
    ...(b.siteAddress ? [`Dirección: ${b.siteAddress}`] : []),
    `Día: ${longDay(b.date)}`,
    `Horario: ${b.start} – ${b.end} h`,
    `N° de reserva: ${b.code}`,
    ...(rejected && b.reason ? ['', `Motivo: ${b.reason}`] : []),
    '',
    ...(ended
      ? [againText, bookUrl]
      : [
          ...(b.calendarUrl ? ['Agregar a Google Calendar:', b.calendarUrl, ''] : []),
          'Antes de venir:', ...CONFIRMED_TIPS.map((t) => `- ${t}`), '', '¿No puedes venir? Cancela tu visita aquí:', b.cancelUrl]),
    '',
    'Residencia San Francisco · Cuidamos de ti',
  ].join('\n');

  return { subject: v.subject(b), html, text };
}
