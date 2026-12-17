import { Router } from 'express';
import { verifyRole, verifyToken, ROLES } from '../../middlewares/auth.js';
import { parse, parseId } from '../../utils/validation.js';
import { findingStatusSchema, listQuerySchema, saveSchema, summaryQuerySchema } from './dtReports.validators.js';
import * as dt from './dtReports.service.js';

export const dtReportsRouter = Router();

// Informe de Dirección Técnica: lo ven y crean DIRECCION_TECNICA y ADMIN (y SOPORTE, que hereda de ADMIN).
// Ojo: no se usa verifyRole con ENCARGADA/CUIDADORA porque eso abriría el acceso a esos roles.
dtReportsRouter.use(verifyToken, verifyRole([ROLES.ADMIN, ROLES.DIRECCION_TECNICA]));

// Resumen del mes (Panel de Control): solo ADMIN y SOPORTE, no Dirección Técnica
dtReportsRouter.get('/summary', verifyRole([ROLES.ADMIN], { strict: true }), async (req, res) => {
  res.json({ data: await dt.monthSummary(parse(summaryQuerySchema, req.query)) });
});

dtReportsRouter.get('/signer-defaults', async (req, res) => {
  res.json({ data: await dt.signerDefaults(req.user) });
});

dtReportsRouter.get('/', async (req, res) => {
  res.json(await dt.listReports(parse(listQuerySchema, req.query), req.user));
});

dtReportsRouter.post('/', async (req, res) => {
  res.status(201).json({ data: await dt.createReport(parse(saveSchema, req.body), req.user) });
});

dtReportsRouter.patch('/findings/:id', async (req, res) => {
  res.json({ data: await dt.setFindingStatus(parseId(req.params), parse(findingStatusSchema, req.body), req.user) });
});

dtReportsRouter.get('/:id', async (req, res) => {
  res.json({ data: await dt.getReport(parseId(req.params), req.user) });
});

dtReportsRouter.put('/:id', async (req, res) => {
  res.json({ data: await dt.updateReport(parseId(req.params), parse(saveSchema, req.body), req.user) });
});

dtReportsRouter.post('/:id/sign', async (req, res) => {
  res.json({ data: await dt.signReport(parseId(req.params), req.user) });
});

dtReportsRouter.delete('/:id', async (req, res) => {
  await dt.deleteReport(parseId(req.params), req.user);
  res.status(204).end();
});
