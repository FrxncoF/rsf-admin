import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, Pencil, Printer, Share, Signature, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Alert, Spinner } from '@/components/ui/Feedback';
import { isInstalledApp, openPdfInTab, sharePdf } from '@/lib/pdf';
import { cn } from '@/lib/utils';
import { formatRut } from '@/lib/rut';
import { AREA_GROUPS, COUNTS, areaLabel, dmy, durationLabel, dtReportsApi, folioLabel, resultOf, statusOf, visitTypeLabel } from './catalog';
import { buildDtReportPdf } from './dtReportPdf';

/** Informe de Dirección Técnica: vista, PDF (compartir en la app / otra pestaña en el navegador), firmar y hallazgos. */
export default function DtReportPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const installed = useRef(isInstalledApp()).current;
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [pdf, setPdf] = useState({ file: null, building: false, note: '' });
  const [confirm, setConfirm] = useState(null); // 'sign' | 'delete'
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dtReportsApi
      .get(id)
      .then(setReport)
      .catch((err) => setError(err.status === 404 ? 'Informe no encontrado' : err.message));
  }, [id]);

  // El PDF se prepara apenas carga el informe (iOS exige abrir el menú directo desde el toque)
  useEffect(() => {
    if (!report) return undefined;
    let alive = true;
    setPdf({ file: null, building: true, note: '' });
    buildDtReportPdf(report)
      .then((file) => alive && setPdf({ file, building: false, note: '' }))
      .catch((err) => alive && setPdf({ file: null, building: false, note: `No se pudo generar el PDF: ${err.message}` }));
    return () => {
      alive = false;
    };
  }, [report]);

  async function openPdf() {
    if (!pdf.file) return;
    const result = installed ? await sharePdf({ ...pdf.file, title: 'Informe de Dirección Técnica' }) : openPdfInTab(pdf.file);
    const notes = { retry: 'Toca el botón de nuevo para abrir el menú.', downloaded: 'El PDF se descargó: ábrelo para imprimirlo o compartirlo.' };
    setPdf((p) => ({ ...p, note: notes[result] ?? '' }));
  }

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      if (action === 'sign') setReport(await dtReportsApi.sign(id));
      if (action === 'delete') {
        await dtReportsApi.remove(id);
        navigate('/reportes', { replace: true });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  async function toggleFinding(f) {
    try {
      setReport(await dtReportsApi.setFinding(f.id, f.status === 'RESOLVED' ? 'PENDING' : 'RESOLVED'));
    } catch (err) {
      setError(err.message);
    }
  }

  if (!report) return error ? <Alert>{error}</Alert> : <Spinner className="mx-auto mt-16" />;

  const result = resultOf(report.checklist);
  const signed = report.status === 'SIGNED';
  const signBlocker = result.missing > 0 ? `Faltan ${result.missing} áreas para firmar` : !report.signer_run ? 'Falta el RUN: edita el borrador' : null;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to="/reportes" className="inline-flex h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
        <ArrowLeft className="size-4" /> Volver a Reportes Diarios
      </Link>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={openPdf} disabled={!pdf.file}>
          {pdf.building ? <Loader2 className="size-4 animate-spin" /> : installed ? <Share className="size-4" /> : <Printer className="size-4" />}
          {pdf.building ? 'Preparando PDF…' : installed ? 'Imprimir / compartir PDF' : 'Imprimir / PDF'}
        </Button>
        {report.editable && (
          <Button variant="outline" onClick={() => navigate(`/reportes/direccion-tecnica/${id}/editar`)}>
            <Pencil className="size-4" /> Editar
          </Button>
        )}
        {!signed && report.editable && (
          <Button variant="outline" onClick={() => setConfirm('sign')} disabled={Boolean(signBlocker)}>
            <Signature className="size-4" /> {signBlocker ?? 'Firmar y cerrar'}
          </Button>
        )}
        {!signed && report.editable && (
          <Button variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setConfirm('delete')}>
            <Trash2 className="size-4" /> Borrar borrador
          </Button>
        )}
      </div>
      {pdf.note && <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">{pdf.note}</p>}
      <Alert>{error}</Alert>

      <Card className="p-5 sm:p-7">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-brand-700 pb-3">
          <div className="flex items-end gap-3">
            <img src="/icons/logo.png" alt="Residencia San Francisco" className="h-12 w-auto" />
            <div className="border-l border-slate-300 pl-3">
              <h1 className="text-lg font-bold text-brand-800">Informe de Dirección Técnica</h1>
              <p className="text-xs text-slate-600">Sede {report.site_name} · ELEAM</p>
            </div>
          </div>
          <div className="text-right text-xs leading-relaxed text-slate-600">
            <p>Visita del {dmy(report.visit_date)}</p>
            <p>
              {report.time_in}–{report.time_out} hrs · {durationLabel(report.minutes)}
            </p>
            <p>Folio {folioLabel(report)}</p>
            <Badge variant={signed ? 'success' : 'warning'} className="mt-1">
              {signed ? 'Firmado' : 'Borrador'}
            </Badge>
          </div>
        </header>

        <H3>Tipo de visita</H3>
        <p className="text-sm font-medium text-slate-800">{report.visit_types.map(visitTypeLabel).join(' · ')}</p>

        <H3>Personal y residentes</H3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {COUNTS.map((c) => (
            <div key={c.key} className="rounded-lg border border-slate-200 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">{c.label}</p>
              <p className="text-lg font-semibold tabular-nums">{report.counts?.[c.key] ?? 0}</p>
            </div>
          ))}
        </div>

        <H3 className={result.level === 'nc' ? 'text-red-700' : result.level === 'obs' ? 'text-amber-800' : 'text-accent-800'}>
          Resultado: {result.word} · {result.pct}% conforme
        </H3>
        <div className="overflow-hidden rounded-lg border border-slate-200">
          {AREA_GROUPS.map((g) => (
            <div key={g.label}>
              <p className="bg-slate-50 px-3 py-1.5 text-xs font-bold text-brand-800">{g.label}</p>
              <ul className="divide-y divide-slate-100">
                {g.areas.map((a) => {
                  const st = statusOf(report.checklist?.[a.key]);
                  return (
                    <li key={a.key} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                      <span>{a.label}</span>
                      {st ? (
                        <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', st.className)}>{st.label}</span>
                      ) : (
                        <span className="text-xs italic text-slate-400">Sin revisar</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <H3>Hallazgos y compromisos</H3>
        {report.findings.length === 0 ? (
          <p className="text-sm text-slate-500">Sin hallazgos.</p>
        ) : (
          <ul className="space-y-2">
            {report.findings.map((f) => (
              <li key={f.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-slate-900">{f.description}</p>
                  <p className="text-xs text-slate-500">
                    {areaLabel(f.area)}
                    {f.responsible && ` · ${f.responsible}`}
                    {f.due_date && ` · plazo ${dmy(f.due_date)}`}
                  </p>
                </div>
                <Button size="sm" variant={f.status === 'RESOLVED' ? 'outline' : 'secondary'} onClick={() => toggleFinding(f)}>
                  {f.status === 'RESOLVED' ? (
                    <>
                      <CheckCircle2 className="size-4 text-accent-600" /> Resuelto
                    </>
                  ) : (
                    'Pendiente · marcar resuelto'
                  )}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {report.note && (
          <>
            <H3>Observación general</H3>
            <p className="whitespace-pre-line text-sm text-slate-800">{report.note}</p>
          </>
        )}

        <div className="mt-8 grid gap-6 border-t border-slate-200 pt-3 text-sm text-slate-600 sm:grid-cols-2">
          <div>
            <p className="font-semibold text-slate-900">{report.signer_name ?? report.author}</p>
            <p>
              Directora Técnica{report.signer_run && ` · RUN ${formatRut(report.signer_run)}`}
            </p>
            {report.signer_profession && <p>{report.signer_profession}</p>}
          </div>
          <p>
            {signed
              ? `Firmado electrónicamente en el sistema · ${new Date(report.signed_at).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' })}`
              : 'Borrador: sin firmar'}
          </p>
        </div>
      </Card>

      <ConfirmDialog
        open={confirm === 'sign'}
        onClose={() => setConfirm(null)}
        onConfirm={() => run('sign')}
        loading={busy}
        title="Firmar el informe"
        confirmLabel="Firmar y cerrar"
        description="El informe queda cerrado con tu nombre, fecha y hora. Después solo una administradora puede corregirlo."
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => run('delete')}
        loading={busy}
        destructive
        title="Borrar borrador"
        confirmLabel="Borrar"
        description="Se borra este borrador y sus hallazgos. Los informes firmados no se pueden borrar."
      />
    </div>
  );
}

function H3({ children, className }) {
  return <h3 className={cn('mb-2 mt-5 text-xs font-bold uppercase tracking-wide text-brand-700', className)}>{children}</h3>;
}
