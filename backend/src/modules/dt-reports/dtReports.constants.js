// Catálogos del Informe de Dirección Técnica.
// Deben coincidir con frontend/src/features/dt-reports/catalog.js (los códigos se guardan en la BD).

/** Áreas revisadas en cada visita, agrupadas como en el formulario. */
export const AREA_GROUPS = [
  {
    label: 'Higiene y sanitarios',
    areas: [
      ['banos_residentes', 'Baños de residentes'],
      ['banos_personal', 'Baños del personal'],
      ['agua_caliente', 'Agua caliente'],
      ['insumos_higiene', 'Insumos de higiene'],
    ],
  },
  {
    label: 'Ambiente y seguridad',
    areas: [
      ['aseo', 'Aseo y desinfección de espacios'],
      ['ventilacion', 'Ventilación y temperatura'],
      ['residuos', 'Residuos y basura'],
      ['seguridad', 'Seguridad'],
    ],
  },
  {
    label: 'Atención y registros',
    areas: [
      ['medicamentos', 'Medicamentos y botiquín'],
      ['alimentacion', 'Alimentación'],
      ['registros', 'Registros'],
      ['dotacion', 'Dotación de personal'],
    ],
  },
];

export const AREAS = AREA_GROUPS.flatMap((g) => g.areas.map(([key]) => key));
export const AREA_LABELS = Object.fromEntries(AREA_GROUPS.flatMap((g) => g.areas));

/** Estado de cada área: conforme, observación, no conforme, no aplica. */
export const AREA_STATUS = ['ok', 'obs', 'nc', 'na'];

export const VISIT_TYPES = [
  'RUTINA',
  'SUPERVISION_SANITARIA',
  'REVISION_FICHAS',
  'REUNION_EQUIPO',
  'CAPACITACION',
  'ATENCION_FAMILIAS',
  'FISCALIZACION_SEREMI',
];

/** Personal y residentes al momento de la visita (números). */
export const COUNTS = [
  'cuidadoras',
  'tens',
  'enfermera',
  'residentes',
  'dependencia_severa',
  'caidas',
  'hospitalizaciones',
  'lesiones_presion',
];
