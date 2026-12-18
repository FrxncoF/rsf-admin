import { z } from 'zod';
import { isValidRut, normalizeRut } from '../../utils/rut.js';
import { AREAS, AREA_STATUS, COUNTS, VISIT_TYPES } from './dtReports.constants.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida');
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .nullish()
    .transform((v) => v || null);

const findingSchema = z.object({
  id: z.string().uuid().optional(),
  area: z.enum(AREAS, { message: 'Área inválida' }),
  description: z.string({ message: 'Describe el hallazgo' }).trim().min(1, 'Describe el hallazgo').max(160, 'Máximo 160 caracteres'),
  responsible: optionalText(80),
  // El plazo es opcional: "" (campo vacío) cuenta como sin plazo
  due_date: z.preprocess((v) => (v === '' ? null : v), isoDate.nullish()).transform((v) => v || null),
  status: z.enum(['PENDING', 'RESOLVED']).default('PENDING'),
});

/** Guardar (crear o editar) un borrador. Firmar exige además todas las áreas revisadas (ver servicio). */
export const saveSchema = z
  .object({
    site_id: z.coerce.number({ message: 'Elige la sede' }).int().positive('Elige la sede'),
    visit_date: isoDate,
    time_in: hhmm,
    time_out: hhmm,
    visit_types: z
      .array(z.enum(VISIT_TYPES))
      .min(1, 'Marca al menos un tipo de visita')
      .transform((list) => [...new Set(list)]),
    counts: z
      .object(Object.fromEntries(COUNTS.map((k) => [k, z.coerce.number().int().min(0).max(999).default(0)])))
      .default({}),
    checklist: z.record(z.enum(AREAS), z.enum(AREA_STATUS)).default({}),
    findings: z.array(findingSchema).max(40, 'Máximo 40 hallazgos').default([]),
    note: optionalText(2000),
    // RUN de quien firma: RUT chileno válido (módulo 11), se guarda como 12345678-5
    signer_run: z
      .string()
      .trim()
      .nullish()
      .transform((v) => v || null)
      .refine((v) => v === null || isValidRut(v), 'RUN inválido: revisa los números y el dígito verificador')
      .transform((v) => (v ? normalizeRut(v) : null)),
    signer_profession: optionalText(80),
  })
  .refine((r) => r.time_out > r.time_in, { message: 'La salida debe ser después de la llegada', path: ['time_out'] });

export const listQuerySchema = z.object({
  site_id: z.coerce.number().int().positive().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export const summaryQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido')
    .optional(),
  site_id: z.coerce.number().int().positive().optional(),
});

export const findingStatusSchema = z.object({ status: z.enum(['PENDING', 'RESOLVED']) });
