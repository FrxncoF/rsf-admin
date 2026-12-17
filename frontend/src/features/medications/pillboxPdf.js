// Sin dependencias de React ni alias: así el PDF también se puede generar/probar fuera del navegador
import { loadPdfMake, logoDataUrl, renderPdfBlob, slugify } from '../../lib/pdf.js';

/**
 * PDF del pastillero (A4) generado en el navegador con pdfmake (ver lib/pdf.js).
 */
const isAM = (time) => time < '12:00';
const roomLabel = ({ room, bed }) => (bed ? `Hab. ${room} · Cama ${bed}` : `Hab. ${room}`);

const BRAND = '#215d97';
const GRAY = '#64748b';
const WEEK = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

// Mismos colores que en la pantalla: mañana ámbar, tarde/noche índigo, SOS gris
const CHIP = {
  AM: { background: '#fef3c7', color: '#92400e' },
  PM: { background: '#e0e7ff', color: '#3730a3' },
  SOS: { background: '#f1f5f9', color: GRAY },
};

/** Cada hora como "chip": fondo de color detrás del texto (resaltado, no un dibujo). */
function timesCell(list, sos, period) {
  if (list.length === 0) return { text: '—', color: '#cbd5e1' };
  const chip = CHIP[sos ? 'SOS' : period];
  return {
    text: list.flatMap((t, i) => [
      ...(i ? [{ text: '  ' }] : []),
      // \u00a0 = espacio que no se corta: margen del "chip" a cada lado
      { text: `\u00a0${t}\u00a0`, bold: true, ...chip },
      { text: `${period}\u00a0`, fontSize: 5.5, ...chip },
    ]),
    lineHeight: 1.35,
  };
}

const COLS = 5 + WEEK.length; // Medicamento, Dosis, AM, PM, Indicaciones + L…D
const LINE = '#cbd5e1';

/**
 * Un residente = UNA tabla simple (sin bloques "inseparables" ni dibujos: el visor de PDF de iOS
 * los dejaba en blanco). Fila 1: nombre; fila 2: encabezados (se repiten si la tabla sigue en la
 * página siguiente); las casillas L…D son celdas vacías con borde.
 */
function residentTable(r) {
  const nameRow = [
    {
      colSpan: COLS,
      fillColor: '#f1f5f9',
      columns: [
        { text: `${r.first_name} ${r.last_name}`, bold: true, fontSize: 9 },
        { text: [roomLabel(r), r.show_site ? ` · ${r.site_name}` : ''].join(''), alignment: 'right', color: GRAY, fontSize: 8 },
      ],
    },
    ...Array(COLS - 1).fill({}),
  ];
  const header = [
    { text: 'Medicamento', style: 'th' },
    { text: 'Dosis', style: 'th' },
    { text: 'Mañana · AM', style: 'th', color: '#b45309' },
    { text: 'Tarde/noche · PM', style: 'th', color: '#4338ca' },
    { text: 'Indicaciones', style: 'th' },
    ...WEEK.map((d) => ({ text: d, style: 'th', alignment: 'center' })),
  ];
  const rows = r.medications.map((m) => {
    const am = m.times.filter(isAM);
    const pm = m.times.filter((t) => !isAM(t));
    const notes = [m.is_sos ? 'SOS' : null, m.schedule, m.instructions].filter(Boolean).join(' · ') || (m.is_sos ? 'Solo si se necesita' : '');
    const fill = m.is_sos ? '#fef2f2' : undefined;
    return [
      { text: m.name, bold: true },
      { text: m.dose },
      timesCell(am, m.is_sos, 'AM'),
      timesCell(pm, m.is_sos, 'PM'),
      !m.is_sos && m.times.length === 0
        ? { text: [notes, notes ? ' · ' : '', { text: 'Sin horario', color: '#b45309' }], color: '#334155' }
        : { text: notes, color: '#334155' },
      ...WEEK.map(() => ({ text: ' ' })), // casilla para marcar a mano
    ].map((cell) => ({ ...cell, fillColor: fill }));
  });

  return {
    margin: [0, 0, 0, 8],
    table: {
      headerRows: 2,
      keepWithHeaderRows: 1, // el nombre nunca queda solo al final de una página
      dontBreakRows: true,
      widths: [88, 50, 56, 56, '*', ...WEEK.map(() => 9)],
      body: [nameRow, header, ...rows],
    },
    layout: {
      hLineColor: () => LINE,
      vLineColor: () => LINE,
      hLineWidth: () => 0.6,
      // Bordes: contorno + líneas de las casillas de la semana
      vLineWidth: (i, node) => (i === 0 || i === node.table.widths.length || i >= 5 ? 0.6 : 0),
      paddingTop: () => 2.5,
      paddingBottom: () => 2.5,
      paddingLeft: (i) => (i >= 5 ? 1 : 3),
      paddingRight: (i) => (i >= 5 ? 1 : 3),
    },
  };
}

/** Devuelve { blob, filename } del pastillero de los residentes con medicamentos. */
export async function buildPillboxPdf({ residents, siteName, allSites, today }) {
  const [pdfMake, logo] = await Promise.all([loadPdfMake(), logoDataUrl()]);
  const list = residents.filter((r) => r.medications.length > 0).map((r) => ({ ...r, show_site: allSites }));
  const printedOn = new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${today}T12:00:00`));

  const doc = {
    pageSize: 'A4',
    pageMargins: [28, 28, 28, 40],
    info: { title: `Pastillero · ${siteName}`, author: 'Residencia San Francisco' },
    defaultStyle: { fontSize: 7.5, lineHeight: 1.1 },
    styles: { th: { fontSize: 7, bold: true } },
    content: [
      {
        columns: [
          ...(logo ? [{ image: logo, width: 92 }] : []),
          {
            stack: [
              { text: 'Pastillero semanal', fontSize: 14, bold: true, color: BRAND },
              { text: siteName, fontSize: 9, color: GRAY },
            ],
            margin: [logo ? 10 : 0, 6, 0, 0],
          },
          { stack: [`Impreso el ${printedOn}`, 'Semana del ____ al ____'], alignment: 'right', color: GRAY, fontSize: 8, margin: [0, 8, 0, 0] },
        ],
      },
      // Línea de marca bajo el encabezado (como borde de tabla: sin dibujos vectoriales)
      {
        table: { widths: ['*'], body: [[{ text: '', border: [false, false, false, true], margin: [0, 0, 0, 0] }]] },
        layout: { hLineWidth: () => 1.5, hLineColor: () => BRAND, paddingTop: () => 0, paddingBottom: () => 0 },
        margin: [0, 2, 0, 10],
      },
      ...(list.length ? list.map(residentTable) : [{ text: 'No hay residentes con medicamentos registrados.', color: GRAY }]),
    ],
    footer: (page, pages) => ({
      margin: [28, 10, 28, 0],
      columns: [
        { text: 'AM = 00:00–11:59 · PM = 12:00–23:59 · SOS = solo si se necesita', fontSize: 7, color: GRAY },
        { text: 'Preparó: ______________________', fontSize: 7, color: GRAY, alignment: 'center' },
        { text: `Página ${page} de ${pages}`, fontSize: 7, color: GRAY, alignment: 'right' },
      ],
    }),
  };

  const blob = await renderPdfBlob(pdfMake, doc);
  const slug = siteName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .toLowerCase();
  return { blob, filename: `pastillero-${slug}-${today}.pdf` };
}

// Compatibilidad: el pastillero importaba estas funciones desde aquí
export { isInstalledApp, openPdfInTab, sharePdf } from '../../lib/pdf.js';
