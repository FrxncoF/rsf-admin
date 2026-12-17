import { api } from '@/lib/api';

// Catálogos del Informe de Dirección Técnica.
// Deben coincidir con backend/src/modules/dt-reports/dtReports.constants.js (los códigos se guardan en la BD).

export const AREA_GROUPS = [
  {
    label: 'Higiene y sanitarios',
    areas: [
      { key: 'banos_residentes', label: 'Baños de residentes', hint: 'limpieza, barras de apoyo, antideslizante' },
      { key: 'banos_personal', label: 'Baños del personal' },
      { key: 'agua_caliente', label: 'Agua caliente', hint: 'duchas y lavamanos' },
      { key: 'insumos_higiene', label: 'Insumos de higiene', hint: 'jabón, toalla de papel, papel higiénico, alcohol gel' },
    ],
  },
  {
    label: 'Ambiente y seguridad',
    areas: [
      { key: 'aseo', label: 'Aseo y desinfección de espacios' },
      { key: 'ventilacion', label: 'Ventilación y temperatura' },
      { key: 'residuos', label: 'Residuos y basura', hint: 'incluye residuos sanitarios' },
      { key: 'seguridad', label: 'Seguridad', hint: 'extintores vigentes, vías de evacuación despejadas' },
    ],
  },
  {
    label: 'Atención y registros',
    areas: [
      { key: 'medicamentos', label: 'Medicamentos y botiquín', hint: 'almacenamiento, vencimientos, carro de medicación' },
      { key: 'alimentacion', label: 'Alimentación', hint: 'minuta visible, cocina, dietas especiales' },
      { key: 'registros', label: 'Registros', hint: 'libro de visitas, fichas diarias, consentimientos' },
      { key: 'dotacion', label: 'Dotación de personal', hint: 'según lo exigido por nivel de dependencia' },
    ],
  },
];

export const AREAS = AREA_GROUPS.flatMap((g) => g.areas);
export const areaLabel = (key) => AREAS.find((a) => a.key === key)?.label ?? key;

export const STATUS = [
  { value: 'ok', label: 'Conforme', className: 'bg-accent-100 text-accent-800 ring-accent-300', pdf: { fill: '#ebf5c8', color: '#4c600f' } },
  { value: 'obs', label: 'Observación', className: 'bg-amber-50 text-amber-800 ring-amber-300', pdf: { fill: '#fffbeb', color: '#92400e' } },
  { value: 'nc', label: 'No conforme', className: 'bg-red-50 text-red-700 ring-red-300', pdf: { fill: '#fef2f2', color: '#b91c1c' } },
  { value: 'na', label: 'No aplica', className: 'bg-slate-100 text-slate-600 ring-slate-300', pdf: { fill: '#f1f5f9', color: '#475569' } },
];
export const statusOf = (value) => STATUS.find((s) => s.value === value);

export const VISIT_TYPES = [
  { value: 'RUTINA', label: 'Visita de rutina' },
  { value: 'SUPERVISION_SANITARIA', label: 'Supervisión sanitaria' },
  { value: 'REVISION_FICHAS', label: 'Revisión de fichas y protocolos' },
  { value: 'REUNION_EQUIPO', label: 'Reunión de equipo' },
  { value: 'CAPACITACION', label: 'Capacitación al personal' },
  { value: 'ATENCION_FAMILIAS', label: 'Atención a familias' },
  { value: 'FISCALIZACION_SEREMI', label: 'Fiscalización SEREMI' },
];
export const visitTypeLabel = (value) => VISIT_TYPES.find((t) => t.value === value)?.label ?? value;

export const COUNTS = [
  { key: 'cuidadoras', label: 'Cuidadoras en turno' },
  { key: 'tens', label: 'TENS' },
  { key: 'enfermera', label: 'Enfermera' },
  { key: 'residentes', label: 'Residentes presentes' },
  { key: 'dependencia_severa', label: 'Dependencia severa' },
  { key: 'caidas', label: 'Caídas desde la última visita' },
  { key: 'hospitalizaciones', label: 'Hospitalizaciones' },
  { key: 'lesiones_presion', label: 'Lesiones por presión' },
];

/** Resultado de la visita según las áreas: conforme / con observaciones / con no conformidades. */
export function resultOf(checklist = {}) {
  const values = AREAS.map((a) => checklist[a.key]).filter(Boolean);
  const ok = values.filter((v) => v === 'ok').length;
  const obs = values.filter((v) => v === 'obs').length;
  const nc = values.filter((v) => v === 'nc').length;
  const na = values.filter((v) => v === 'na').length;
  const evaluated = ok + obs + nc;
  const pct = evaluated ? Math.round((ok / evaluated) * 100) : 100;
  const level = nc > 0 ? 'nc' : obs > 0 ? 'obs' : 'ok';
  const word = level === 'nc' ? 'Con no conformidades' : level === 'obs' ? 'Conforme con observaciones' : 'Conforme';
  return { ok, obs, nc, na, pct, level, word, missing: AREAS.length - values.length };
}

/** 225 → "3 h 45 min" */
export const durationLabel = (minutes) =>
  minutes == null || minutes <= 0 ? '—' : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;

export const minutesBetween = (from, to) => {
  if (!from || !to) return null;
  const [h1, m1] = from.split(':').map(Number);
  const [h2, m2] = to.split(':').map(Number);
  return h2 * 60 + m2 - (h1 * 60 + m1);
};

/** "2026-12-03" → "03-12-2026" */
export const dmy = (iso) => (iso ? iso.split('-').reverse().join('-') : '—');
export const folioLabel = (report) => `DT-${report.visit_date?.slice(0, 4)}-${String(report.folio).padStart(4, '0')}`;

export const dtReportsApi = {
  list: (params) => api.get('/dt-reports', { params }),
  get: (id) => api.get(`/dt-reports/${id}`).then((r) => r.data),
  create: (body) => api.post('/dt-reports', body).then((r) => r.data),
  update: (id, body) => api.put(`/dt-reports/${id}`, body).then((r) => r.data),
  sign: (id) => api.post(`/dt-reports/${id}/sign`).then((r) => r.data),
  remove: (id) => api.delete(`/dt-reports/${id}`),
  setFinding: (id, status) => api.patch(`/dt-reports/findings/${id}`, { status }).then((r) => r.data),
  signerDefaults: () => api.get('/dt-reports/signer-defaults').then((r) => r.data),
  summary: (params) => api.get('/dt-reports/summary', { params }).then((r) => r.data),
};
