import { loadPdfMake, logoDataUrl, renderPdfBlob, slugify } from '@/lib/pdf';
import { formatRut } from '@/lib/rut';
import { AREA_GROUPS, COUNTS, areaLabel, dmy, durationLabel, folioLabel, resultOf, statusOf, visitTypeLabel } from './catalog';

// Solo tablas y texto (sin dibujos ni bloques "inseparables"): así el visor de PDF de iOS lo muestra bien.
const BRAND = '#215d97';
const GRAY = '#64748b';
const LINE = '#cbd5e1';
const LEVEL_COLOR = { ok: '#4c600f', obs: '#92400e', nc: '#b91c1c' };

const thinLines = {
  hLineColor: () => LINE,
  vLineColor: () => LINE,
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  paddingTop: () => 3,
  paddingBottom: () => 3,
  paddingLeft: () => 5,
  paddingRight: () => 5,
};

const label = (text) => ({ text: text.toUpperCase(), fontSize: 6.5, color: GRAY, characterSpacing: 0.3 });
const h3 = (text, color = BRAND) => ({ text: text.toUpperCase(), fontSize: 8, bold: true, color, characterSpacing: 0.4, margin: [0, 12, 0, 5] });

/** Cuadrícula de "dato: valor" en N columnas. */
function kvGrid(pairs, columns = 4) {
  const rows = [];
  for (let i = 0; i < pairs.length; i += columns) {
    const row = pairs.slice(i, i + columns).map(([k, v]) => ({ stack: [label(k), { text: String(v), bold: true, fontSize: 10 }] }));
    while (row.length < columns) row.push({ text: '' });
    rows.push(row);
  }
  return { table: { widths: Array(columns).fill('*'), body: rows }, layout: thinLines };
}

/** PDF A4 del informe. Devuelve { blob, filename }. */
export async function buildDtReportPdf(report) {
  const [pdfMake, logo] = await Promise.all([loadPdfMake(), logoDataUrl()]);
  const result = resultOf(report.checklist);
  const findings = report.findings ?? [];

  const checklistBody = [
    [
      { text: 'ÁREA REVISADA', fontSize: 6.5, color: GRAY, bold: true },
      { text: 'ESTADO', fontSize: 6.5, color: GRAY, bold: true, alignment: 'right' },
    ],
  ];
  for (const g of AREA_GROUPS) {
    checklistBody.push([{ text: g.label, bold: true, color: BRAND, colSpan: 2, fillColor: '#f1f5f9' }, {}]);
    for (const a of g.areas) {
      const st = statusOf(report.checklist?.[a.key]);
      checklistBody.push([
        a.label,
        st
          ? { text: ` ${st.label} `, alignment: 'right', bold: true, color: st.pdf.color, background: st.pdf.fill }
          : { text: 'Sin revisar', alignment: 'right', color: GRAY, italics: true },
      ]);
    }
  }

  const doc = {
    pageSize: 'A4',
    pageMargins: [32, 30, 32, 40],
    info: { title: `Informe de Dirección Técnica ${folioLabel(report)}`, author: 'Residencia San Francisco' },
    defaultStyle: { fontSize: 9, lineHeight: 1.15, color: '#0f172a' },
    content: [
      {
        columns: [
          ...(logo ? [{ image: logo, width: 86 }] : []),
          {
            stack: [
              { text: 'Informe de Dirección Técnica', fontSize: 15, bold: true, color: BRAND },
              { text: `Sede ${report.site_name} · ELEAM`, fontSize: 9, color: GRAY },
            ],
            margin: [logo ? 10 : 0, 6, 0, 0],
          },
          {
            stack: [
              `Visita del ${dmy(report.visit_date)}`,
              `${report.time_in}–${report.time_out} hrs · ${durationLabel(report.minutes)}`,
              `Folio ${folioLabel(report)}`,
              ...(report.status === 'SIGNED' ? [] : [{ text: 'BORRADOR (sin firmar)', bold: true, color: '#b91c1c' }]),
            ],
            alignment: 'right',
            fontSize: 8,
            color: GRAY,
            margin: [0, 6, 0, 0],
          },
        ],
      },
      {
        table: { widths: ['*'], body: [[{ text: '', border: [false, false, false, true] }]] },
        layout: { hLineWidth: () => 1.5, hLineColor: () => BRAND, paddingTop: () => 0, paddingBottom: () => 0 },
        margin: [0, 2, 0, 0],
      },

      h3('Datos de la visita'),
      kvGrid([
        ['Sede', report.site_name],
        ['Fecha', dmy(report.visit_date)],
        ['Horario', `${report.time_in}–${report.time_out}`],
        ['Tiempo en el hogar', durationLabel(report.minutes)],
      ]),
      {
        text: [{ text: 'Tipo de visita: ', color: GRAY }, { text: report.visit_types.map(visitTypeLabel).join(' · ') || '—', bold: true }],
        margin: [0, 5, 0, 0],
      },

      h3('Personal y residentes'),
      kvGrid(COUNTS.map((c) => [c.label, report.counts?.[c.key] ?? 0])),

      h3(`Resultado: ${result.word} · ${result.pct}% conforme`, LEVEL_COLOR[result.level]),
      { table: { headerRows: 1, dontBreakRows: true, widths: ['*', 'auto'], body: checklistBody }, layout: { ...thinLines, vLineWidth: () => 0 } },

      h3('Hallazgos y compromisos'),
      findings.length
        ? {
            table: {
              headerRows: 1,
              dontBreakRows: true,
              widths: [90, '*', 80, 52, 52],
              body: [
                ['ÁREA', 'QUÉ SE DETECTÓ', 'RESPONSABLE', 'PLAZO', 'ESTADO'].map((t) => ({ text: t, fontSize: 6.5, color: GRAY, bold: true })),
                ...findings.map((f) => [
                  areaLabel(f.area),
                  f.description,
                  f.responsible || '—',
                  dmy(f.due_date),
                  {
                    text: ` ${f.status === 'RESOLVED' ? 'Resuelto' : 'Pendiente'} `,
                    bold: true,
                    color: f.status === 'RESOLVED' ? '#4c600f' : '#92400e',
                    background: f.status === 'RESOLVED' ? '#ebf5c8' : '#fffbeb',
                  },
                ]),
              ],
            },
            layout: { ...thinLines, vLineWidth: () => 0 },
          }
        : { text: 'Sin hallazgos.', color: GRAY },

      ...(report.note ? [h3('Observación general'), { text: report.note }] : []),

      {
        columns: [
          {
            stack: [
              { text: report.signer_name ?? report.author, bold: true },
              `Directora Técnica${report.signer_run ? ` · RUN ${formatRut(report.signer_run)}` : ''}`,
              ...(report.signer_profession ? [report.signer_profession] : []),
            ],
            fontSize: 8.5,
            color: '#334155',
          },
          {
            text:
              report.status === 'SIGNED'
                ? `Firmado electrónicamente en el sistema\n${new Date(report.signed_at).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' })}`
                : 'Borrador: sin firmar',
            fontSize: 8.5,
            color: '#334155',
          },
        ],
        columnGap: 24,
        margin: [0, 26, 0, 0],
      },
    ],
    footer: (page, pages) => ({
      margin: [32, 12, 32, 0],
      columns: [
        { text: 'Residencia San Francisco · Informe generado por el sistema de la residencia', fontSize: 7, color: GRAY },
        { text: `Decreto 14 · Reglamento de ELEAM · Página ${page} de ${pages}`, fontSize: 7, color: GRAY, alignment: 'right' },
      ],
    }),
  };

  const blob = await renderPdfBlob(pdfMake, doc);
  return { blob, filename: `informe-direccion-tecnica-${slugify(report.site_name)}-${report.visit_date}.pdf` };
}
