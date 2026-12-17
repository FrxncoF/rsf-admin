import { z } from 'zod';

// Áreas (deben coincidir con frontend/src/features/daily-reports/areas.js)
export const AREAS = ['KINESIOLOGIA', 'TERAPIA_OCUPACIONAL', 'ENFERMERIA', 'ENCARGADA_TURNO', 'TURNO_NOCHE'];
// Única área que ven y escriben las cuidadoras; su fecha es la del día en que empieza la noche
export const NIGHT_AREA = 'TURNO_NOCHE';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const area = z.enum(AREAS, { message: 'Área inválida' });
const body = z.string().trim().min(1, 'Escribe el resumen del día').max(10000, 'Máximo 10.000 caracteres');

// Varias áreas separadas por coma: ?areas=KINESIOLOGIA,ENFERMERIA
const areaList = z
  .string()
  .transform((v) => v.split(',').map((a) => a.trim()).filter(Boolean))
  .pipe(z.array(area).max(AREAS.length));

export const listQuerySchema = z
  .object({
    site_id: z.coerce.number().int().positive().optional(),
    date: date.optional(), // un día (por defecto, hoy en Chile)
    from: date.optional(), // o un rango de fechas
    to: date.optional(),
    area: area.optional(),
    areas: areaList.optional(),
    q: z.string().trim().max(100).optional(), // texto en el reporte o nombre de quien lo escribió
    sort: z.enum(['recent', 'oldest', 'site', 'area']).default('recent'),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'La fecha "desde" debe ser anterior a "hasta"', path: ['from'] });

export const createSchema = z.object({
  site_id: z.coerce.number({ message: 'Elige una sede' }).int().positive({ message: 'Elige una sede' }),
  area,
  body,
});

export const updateSchema = z.object({ area: area.optional(), body: body.optional() });
