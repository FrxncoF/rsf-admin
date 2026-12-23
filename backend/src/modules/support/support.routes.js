import { Router } from 'express';
import { z } from 'zod';
import { verifyRole, verifyToken, ROLES } from '../../middlewares/auth.js';
import { parse, parseId } from '../../utils/validation.js';
import { CATALOGS, getSetting, setSetting } from '../settings/settings.service.js';
import { bookingSettingsSchema } from '../bookings/bookings.validators.js';
import * as bookings from '../bookings/bookings.service.js';
import { shiftSettingsSchema } from '../daily-logs/dailyLogs.validators.js';
import { emailLayout, mailConfigured, mailMode, sendMail, visitasSender } from '../../utils/mailer.js';
import { env } from '../../config/env.js';
import * as support from './support.service.js';
import { createBackup, listBackups } from './backups.service.js';
import { AppError } from '../../utils/AppError.js';

export const supportRouter = Router();

// Sección técnica: exclusiva del rol SOPORTE
supportRouter.use(verifyToken, verifyRole([ROLES.SOPORTE]));

const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
};

supportRouter.get('/status', async (_req, res) => {
  res.json({ data: await support.getStatus() });
});

supportRouter.get('/errors', async (req, res) => {
  res.json(await support.listErrors(parse(z.object(pageQuery), req.query)));
});

supportRouter.get('/logins', async (req, res) => {
  const schema = z.object({
    ...pageQuery,
    search: z.string().trim().max(100).optional(),
    onlyFailed: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  });
  res.json(await support.listLogins(parse(schema, req.query)));
});

supportRouter.get('/backups', async (_req, res) => {
  res.json({ data: await listBackups() });
});

supportRouter.post('/backups', async (_req, res) => {
  res.status(201).json({ data: await createBackup('manual') });
});

// --- Configuración ---
const bannerSchema = z
  .object({
    enabled: z.boolean(),
    message: z.string().trim().max(300, 'Máximo 300 caracteres').default(''),
    tone: z.enum(['info', 'warning', 'danger', 'success']).default('info'),
    dismissible: z.boolean().default(true),
  })
  .refine((b) => !b.enabled || b.message, { message: 'Escribe el mensaje', path: ['message'] });

const catalogSchema = z
  .array(
    z.object({
      value: z
        .string()
        .trim()
        .regex(/^[A-Z0-9_]{2,30}$/, 'Código inválido'),
      label: z.string().trim().min(1, 'Ingresa el nombre').max(60),
      active: z.boolean().default(true),
      standalone: z.boolean().optional(),
    }),
  )
  .min(1, 'Debe quedar al menos una opción')
  .max(60)
  .refine((items) => new Set(items.map((i) => i.value)).size === items.length, 'Hay códigos repetidos');

supportRouter.get('/settings', async (_req, res) => {
  const [banner, ...catalogs] = await Promise.all([getSetting('banner'), ...CATALOGS.map(getSetting)]);
  res.json({ data: { banner, ...Object.fromEntries(CATALOGS.map((k, i) => [k, catalogs[i]])) } });
});

// --- Correo saliente ---
supportRouter.get('/mail', (_req, res) => {
  // Nunca se exponen las credenciales: solo si están puestas y desde dónde se envía
  const mode = mailMode();
  res.json({
    data: {
      configured: mailConfigured(),
      mode,
      host: mode === 'zoho-api' ? `${env.zoho.mailUrl} (API, HTTPS)` : `${env.smtp.host}:${env.smtp.port} (SMTP)`,
      from: env.smtp.from,
      from_visitas: env.smtp.fromVisitas || env.smtp.from,
      app_url: env.appUrl,
    },
  });
});

supportRouter.post('/mail/test', async (req, res) => {
  try {
    const result = await sendMail({
      to: req.user.email,
      subject: 'Correo de prueba · Residencia San Francisco',
      text: `Este es un correo de prueba del sistema de la residencia.
Si lo recibiste, el envío de correos funciona.

${env.appUrl}`,
      html: emailLayout({
        title: 'Correo de prueba',
        intro: 'Si recibiste este mensaje, el envío de correos del sistema funciona correctamente.',
        buttonText: 'Abrir el sistema',
        buttonUrl: env.appUrl,
        footer: 'Enviado desde Soporte → Configuración.',
      }),
    });
    res.json({ data: { ...result, to: req.user.email } });
  } catch (err) {
    throw AppError.badRequest(`No se pudo enviar: ${err.message}`);
  }
});

supportRouter.get('/settings/shifts', async (_req, res) => {
  res.json({ data: await getSetting('shifts') });
});

supportRouter.put('/settings/shifts', async (req, res) => {
  res.json({ data: await setSetting('shifts', parse(shiftSettingsSchema, req.body), req.user.id) });
});

supportRouter.get('/settings/bookings', async (_req, res) => {
  res.json({ data: await getSetting('bookings') });
});

supportRouter.put('/settings/bookings', async (req, res) => {
  res.json({ data: await setSetting('bookings', parse(bookingSettingsSchema, req.body), req.user.id) });
});

// --- Reservas: dirección de las sedes y correos de visitas que no salieron ---

supportRouter.get('/sites', async (_req, res) => {
  res.json({ data: await bookings.listSitesWithAddress() });
});

supportRouter.put('/sites/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const { address } = parse(
    z.object({ address: z.string().trim().max(200).nullish().transform((v) => v || null) }),
    req.body,
  );
  res.json({ data: await bookings.setSiteAddress(id, address) });
});

supportRouter.get('/booking-emails/failed', async (_req, res) => {
  res.json({ data: await bookings.listFailedEmails() });
});

supportRouter.post('/booking-emails/:id/resend', async (req, res) => {
  res.json({ data: await bookings.resendBookingEmail(parseId(req.params), req.user.id) });
});

// --- Registro de correos de visitas (Soporte → Correos) ---
const EMAIL_KINDS = ['CONFIRMED_AUTO', 'CONFIRMED_TEAM', 'REJECTED', 'CANCELLED'];

supportRouter.get('/email-log', async (req, res) => {
  const schema = z.object({
    ...pageQuery,
    status: z.enum(['SENT', 'FAILED', 'PENDING', 'STUCK']).optional().catch(undefined),
    kind: z.enum([...EMAIL_KINDS, 'CONFIRMED']).optional().catch(undefined),
    search: z.string().trim().max(100).optional(),
    days: z.coerce.number().int().min(1).max(400).optional().catch(undefined),
  });
  res.json(await bookings.listEmailLog(parse(schema, req.query)));
});

supportRouter.get('/email-log/stats', async (_req, res) => {
  res.json({ data: { ...(await bookings.emailStats()), mode: mailMode(), from_visitas: env.smtp.fromVisitas || env.smtp.from } });
});

supportRouter.post('/email-log/:logId/resend', async (req, res) => {
  const { logId } = parse(z.object({ logId: z.coerce.number().int().positive() }), req.params);
  res.json({ data: await bookings.resendLoggedEmail(logId, req.user.id) });
});

// Plantillas: vista previa con datos de ejemplo y envío de prueba al correo de quien está conectado
supportRouter.get('/email-templates/:kind', async (req, res) => {
  const { kind } = parse(z.object({ kind: z.enum(EMAIL_KINDS) }), req.params);
  const { subject, html } = bookings.sampleBookingEmail(kind);
  res.json({ data: { subject, html } });
});

supportRouter.post('/email-templates/:kind/test', async (req, res) => {
  const { kind } = parse(z.object({ kind: z.enum(EMAIL_KINDS) }), req.params);
  const mail = bookings.sampleBookingEmail(kind);
  const result = await sendMail({ ...visitasSender(), to: req.user.email, ...mail, subject: `[Prueba] ${mail.subject}` });
  res.json({ data: { sent: result.sent, mode: result.mode, to: req.user.email } });
});

supportRouter.put('/settings/banner', async (req, res) => {
  res.json({ data: await setSetting('banner', parse(bannerSchema, req.body), req.user.id) });
});

supportRouter.put('/settings/:catalog', async (req, res) => {
  const { catalog } = req.params;
  if (!CATALOGS.includes(catalog)) throw AppError.notFound();
  const items = parse(catalogSchema, req.body);
  // No se pueden quitar códigos existentes (los residentes los usan): solo desactivarlos
  const current = await getSetting(catalog);
  const missing = current.filter((c) => !items.some((i) => i.value === c.value));
  if (missing.length) throw AppError.badRequest(`No se puede quitar "${missing[0].label}": desactívalo en su lugar`);
  res.json({ data: await setSetting(catalog, items, req.user.id) });
});
