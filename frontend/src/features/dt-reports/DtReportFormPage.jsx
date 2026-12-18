import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Minus, Plus, Save, Signature, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Field, Input, Select } from '@/components/ui/Form';
import { Alert, Spinner } from '@/components/ui/Feedback';
import { useSites } from '@/features/sites/SiteContext';
import { cn } from '@/lib/utils';
import { formatRut, isValidRut } from '@/lib/rut';
import { AREA_GROUPS, AREAS, COUNTS, STATUS, VISIT_TYPES, durationLabel, dtReportsApi, minutesBetween, resultOf } from './catalog';

const todayCL = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
const NOTE_MAX = 2000;

const EMPTY = {
  site_id: '',
  visit_date: '',
  time_in: '',
  time_out: '',
  visit_types: ['RUTINA'],
  counts: Object.fromEntries(COUNTS.map((c) => [c.key, 0])),
  checklist: {},
  findings: [],
  note: '',
  signer_run: '',
  signer_profession: '',
};

/** Informe de Dirección Técnica: crear o editar el borrador (todo con toques; el texto libre es corto). */
export default function DtReportFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { sites, siteId } = useSites();
  const [values, setValues] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(null); // 'draft' | 'sign'
  const [confirmSign, setConfirmSign] = useState(false);
  const [runTouched, setRunTouched] = useState(false);
  // Sede inicial: la elegida arriba al abrir el formulario. Cambiar la sede de arriba después
  // NO reinicia el formulario (se perdería lo escrito); la sede del informe se elige dentro.
  const initialSite = useRef(null);
  initialSite.current ??= siteId ? String(siteId) : sites.length === 1 ? String(sites[0].id) : '';

  useEffect(() => {
    let alive = true;
    (isEdit ? dtReportsApi.get(id) : dtReportsApi.signerDefaults())
      .then((data) => {
        if (!alive) return;
        if (isEdit) {
          setValues({
            ...EMPTY,
            ...data,
            site_id: String(data.site_id),
            counts: { ...EMPTY.counts, ...data.counts },
            note: data.note ?? '',
            signer_run: data.signer_run ? formatRut(data.signer_run) : '',
            signer_profession: data.signer_profession ?? '',
            findings: data.findings.map((f) => ({ ...f, responsible: f.responsible ?? '', due_date: f.due_date ?? '' })),
          });
        } else {
          setValues({
            ...EMPTY,
            site_id: initialSite.current,
            visit_date: todayCL(),
            signer_run: data.signer_run ? formatRut(data.signer_run) : '',
            signer_profession: data.signer_profession ?? '',
          });
        }
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [id, isEdit]);

  const result = useMemo(() => resultOf(values?.checklist), [values?.checklist]);

  if (!values) {
    return error ? <Alert>{error}</Alert> : <Spinner className="mx-auto mt-16" />;
  }

  const set = (patch) => setValues((v) => ({ ...v, ...(typeof patch === 'function' ? patch(v) : patch) }));
  const minutes = minutesBetween(values.time_in, values.time_out);
  // RUN de la firma: RUT chileno válido (módulo 11). Se pide para firmar, no para guardar borrador.
  const runOk = isValidRut(values.signer_run);
  const runError =
    errors.signer_run || (runTouched && values.signer_run && !runOk ? 'RUN inválido: revisa los números y el dígito verificador' : undefined);
  const signBlocker = result.missing > 0 ? `Faltan ${result.missing} áreas para firmar` : !runOk ? 'Falta tu RUN para firmar' : null;

  function setArea(key, status) {
    set((v) => {
      const next = { checklist: { ...v.checklist, [key]: status } };
      // Al marcar Observación / No conforme se sugiere un hallazgo para esa área
      if ((status === 'obs' || status === 'nc') && !v.findings.some((f) => f.area === key)) {
        next.findings = [...v.findings, { area: key, description: '', responsible: '', due_date: '', status: 'PENDING' }];
      }
      return next;
    });
  }

  const setFinding = (i, patch) => set((v) => ({ findings: v.findings.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));

  async function save(mode) {
    setSaving(mode);
    setError('');
    setErrors({});
    try {
      const body = {
        ...values,
        site_id: Number(values.site_id),
        // Hallazgos sugeridos que quedaron en blanco no se guardan
        findings: values.findings.filter((f) => f.description.trim()),
      };
      let saved = isEdit ? await dtReportsApi.update(id, body) : await dtReportsApi.create(body);
      if (mode === 'sign') saved = await dtReportsApi.sign(saved.id);
      navigate(`/reportes/direccion-tecnica/${saved.id}`, { replace: true });
    } catch (err) {
      // Con el detalle del primer campo con problema (ej. "Plazo del hallazgo 1: Fecha inválida")
      const [field, msg] = Object.entries(err.details ?? {})[0] ?? [];
      const where = field?.startsWith('findings.') ? `Hallazgo ${Number(field.split('.')[1]) + 1}: ` : '';
      setError(msg ? `${err.message}. ${where}${msg}` : err.message);
      if (err.details) setErrors(err.details);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(null);
      setConfirmSign(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link
        to={isEdit ? `/reportes/direccion-tecnica/${id}` : '/reportes'}
        className="inline-flex h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
      >
        <ArrowLeft className="size-4" /> {isEdit ? 'Volver al informe' : 'Volver a Reportes Diarios'}
      </Link>
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">{isEdit ? 'Editar informe' : 'Nuevo informe'} de Dirección Técnica</h1>
        <p className="mt-1 text-sm text-slate-500">Registro de la visita y supervisión. Se guarda como borrador hasta que lo firmes.</p>
      </div>

      <Alert>{error}</Alert>

      <Section title="Visita" aside="lo primero que se llena">
        <div className="mb-4 inline-flex rounded-xl bg-slate-100 p-1">
          {sites.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => set({ site_id: String(s.id) })}
              className={cn(
                'rounded-lg px-4 py-2 text-sm font-medium transition',
                values.site_id === String(s.id) ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900',
              )}
            >
              {s.name}
            </button>
          ))}
        </div>
        {errors.site_id && <p className="-mt-2 mb-3 text-xs text-red-600">{errors.site_id}</p>}
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Fecha" htmlFor="dt_date" error={errors.visit_date}>
            <Input id="dt_date" type="date" max={todayCL()} value={values.visit_date} onChange={(e) => set({ visit_date: e.target.value })} />
          </Field>
          <Field label="Hora de llegada" htmlFor="dt_in" error={errors.time_in}>
            <Input id="dt_in" type="time" value={values.time_in} onChange={(e) => set({ time_in: e.target.value })} />
          </Field>
          <Field label="Hora de salida" htmlFor="dt_out" error={errors.time_out}>
            <Input id="dt_out" type="time" value={values.time_out} onChange={(e) => set({ time_out: e.target.value })} />
          </Field>
          <Field label="Tiempo en el hogar" hint="Se calcula solo">
            <div className="flex h-10 items-center rounded-lg bg-slate-50 px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-200">
              {durationLabel(minutes)}
            </div>
          </Field>
        </div>
        <p className="mb-2 mt-4 text-xs font-medium text-slate-600">Tipo de visita (puede ser más de uno)</p>
        <div className="flex flex-wrap gap-2">
          {VISIT_TYPES.map((t) => {
            const on = values.visit_types.includes(t.value);
            return (
              <button
                key={t.value}
                type="button"
                aria-pressed={on}
                onClick={() => set((v) => ({ visit_types: on ? v.visit_types.filter((x) => x !== t.value) : [...v.visit_types, t.value] }))}
                className={cn(
                  'rounded-full border px-3.5 py-1.5 text-sm transition',
                  on ? 'border-brand-500 bg-brand-50 font-semibold text-brand-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        {errors.visit_types && <p className="mt-1 text-xs text-red-600">{errors.visit_types}</p>}
      </Section>

      <Section title="Personal y residentes al momento de la visita" aside="números, no texto">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {COUNTS.map((c) => (
            <div key={c.key}>
              <p className="text-xs font-medium text-slate-600">{c.label}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`Restar ${c.label}`}
                  onClick={() => set((v) => ({ counts: { ...v.counts, [c.key]: Math.max(0, (v.counts[c.key] ?? 0) - 1) } }))}
                >
                  <Minus className="size-4" />
                </Button>
                {/* Se puede escribir el número directo (ej. 30 residentes) o ajustar con − y + */}
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={c.label}
                  value={values.counts[c.key] ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(/\D/g, '').slice(0, 3) || 0);
                    set((v) => ({ counts: { ...v.counts, [c.key]: n } }));
                  }}
                  className="h-9 w-14 rounded-lg border border-slate-300 text-center text-lg font-semibold tabular-nums focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`Sumar ${c.label}`}
                  onClick={() => set((v) => ({ counts: { ...v.counts, [c.key]: Math.min(999, (v.counts[c.key] ?? 0) + 1) } }))}
                >
                  <Plus className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Revisión por área" aside={result.missing ? `faltan ${result.missing} por revisar` : 'todas revisadas'}>
        {AREA_GROUPS.map((g) => (
          <div key={g.label} className="mb-3 last:mb-0">
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-brand-700">{g.label}</p>
            <ul className="divide-y divide-slate-100">
              {g.areas.map((a) => (
                <li key={a.key} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm text-slate-900">{a.label}</p>
                    {a.hint && <p className="text-xs text-slate-500">{a.hint}</p>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {STATUS.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        aria-pressed={values.checklist[a.key] === s.value}
                        onClick={() => setArea(a.key, s.value)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1.5 text-xs font-medium transition',
                          values.checklist[a.key] === s.value
                            ? cn('font-bold ring-2 ring-inset', s.className, 'border-transparent')
                            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50',
                        )}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <div
        className={cn(
          'flex items-center gap-3 rounded-xl px-4 py-3 text-sm',
          result.level === 'nc' ? 'bg-red-50 text-red-800' : result.level === 'obs' ? 'bg-amber-50 text-amber-900' : 'bg-accent-50 text-accent-800',
        )}
      >
        <span
          className={cn('size-4 shrink-0 rounded-full', result.level === 'nc' ? 'bg-red-600' : result.level === 'obs' ? 'bg-amber-500' : 'bg-accent-600')}
        />
        <span>
          <strong>{result.word}</strong> · {result.pct}% de las áreas conformes · {result.obs} observación(es) · {result.nc} no conforme(s) ·{' '}
          {result.na} no aplica
        </span>
      </div>

      <Section title="Hallazgos y compromisos" aside="qué corregir, quién y para cuándo">
        {values.findings.length === 0 ? (
          <p className="text-sm text-slate-500">Sin hallazgos en esta visita.</p>
        ) : (
          <ul className="space-y-3">
            {values.findings.map((f, i) => (
              <li key={f.id ?? `new-${i}`} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-12">
                <Field label="Área" htmlFor={`f_area_${i}`} className="sm:col-span-3">
                  <Select id={`f_area_${i}`} value={f.area} onChange={(e) => setFinding(i, { area: e.target.value })}>
                    {AREAS.map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Qué se detectó" htmlFor={`f_desc_${i}`} className="sm:col-span-4" error={errors[`findings.${i}.description`]}>
                  <Input
                    id={`f_desc_${i}`}
                    maxLength={160}
                    placeholder="Breve, ej: falta jabón"
                    value={f.description}
                    onChange={(e) => setFinding(i, { description: e.target.value })}
                  />
                </Field>
                <Field label="Responsable" htmlFor={`f_who_${i}`} className="sm:col-span-2">
                  <Input id={`f_who_${i}`} maxLength={80} value={f.responsible} onChange={(e) => setFinding(i, { responsible: e.target.value })} />
                </Field>
                <Field label="Plazo" htmlFor={`f_due_${i}`} className="sm:col-span-2" error={errors[`findings.${i}.due_date`]}>
                  <Input id={`f_due_${i}`} type="date" value={f.due_date} onChange={(e) => setFinding(i, { due_date: e.target.value })} />
                </Field>
                <div className="flex items-end justify-between gap-2 sm:col-span-1 sm:flex-col sm:items-stretch">
                  <Select
                    aria-label="Estado"
                    value={f.status}
                    onChange={(e) => setFinding(i, { status: e.target.value })}
                    className="sm:hidden"
                  >
                    <option value="PENDING">Pendiente</option>
                    <option value="RESOLVED">Resuelto</option>
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Quitar hallazgo"
                    onClick={() => set((v) => ({ findings: v.findings.filter((_, j) => j !== i) }))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Button
          type="button"
          variant="ghost"
          className="mt-2"
          onClick={() => set((v) => ({ findings: [...v.findings, { area: AREAS[0].key, description: '', responsible: '', due_date: '', status: 'PENDING' }] }))}
        >
          <Plus className="size-4" /> Agregar hallazgo
        </Button>
        <p className="text-xs text-slate-500">Al marcar "Observación" o "No conforme" en un área se sugiere un hallazgo. Los que queden en blanco no se guardan.</p>
      </Section>

      <Section title="Observación general" aside={`opcional · ${values.note.length}/${NOTE_MAX}`}>
        <textarea
          rows={6}
          maxLength={NOTE_MAX}
          value={values.note}
          onChange={(e) => set({ note: e.target.value })}
          placeholder="Solo lo que no calce en lo anterior"
          className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
        />
      </Section>

      <Section title="Firma" aside="queda guardado para los próximos informes">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="RUN" htmlFor="dt_run" error={runError} hint={runOk ? 'RUN válido ✓' : 'Necesario para firmar'}>
            <Input
              id="dt_run"
              placeholder="12.345.678-5"
              autoComplete="off"
              value={values.signer_run}
              onChange={(e) => set({ signer_run: formatRut(e.target.value) })}
              onBlur={() => setRunTouched(true)}
              aria-invalid={!!runError || undefined}
            />
          </Field>
          <Field label="Profesión / registro SIS" htmlFor="dt_prof" error={errors.signer_profession}>
            <Input id="dt_prof" placeholder="Enfermera · Reg. 000000" value={values.signer_profession} onChange={(e) => set({ signer_profession: e.target.value })} />
          </Field>
        </div>
        <p className="mt-2 text-xs text-slate-500">Al firmar, el informe queda cerrado con tu nombre, fecha y hora. Solo una administradora puede corregirlo después.</p>
      </Section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col-reverse gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:flex-row sm:justify-end sm:rounded-xl sm:border">
        <Button variant="outline" onClick={() => save('draft')} loading={saving === 'draft'} disabled={Boolean(saving)}>
          <Save className="size-4" /> Guardar borrador
        </Button>
        {(!isEdit || values.status !== 'SIGNED') && (
          <Button onClick={() => setConfirmSign(true)} disabled={Boolean(saving) || Boolean(signBlocker)}>
            <Signature className="size-4" /> {signBlocker ?? 'Firmar y cerrar'}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirmSign}
        onClose={() => setConfirmSign(false)}
        onConfirm={() => save('sign')}
        loading={saving === 'sign'}
        title="Firmar el informe"
        confirmLabel="Firmar y cerrar"
        description="El informe queda cerrado con tu nombre, fecha y hora. Después solo una administradora puede corregirlo. Los hallazgos se pueden seguir marcando como resueltos."
      />
    </div>
  );
}

function Section({ title, aside, children }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {aside && <span className="text-xs text-slate-500">{aside}</span>}
      </div>
      <div className="p-4">{children}</div>
    </Card>
  );
}
