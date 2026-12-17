import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpDown, FileText, Lock, Pencil, Plus, Search, SlidersHorizontal, Stethoscope, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input, Select } from '@/components/ui/Form';
import { Alert, EmptyState, Spinner } from '@/components/ui/Feedback';
import { ROLES, useAuth } from '@/features/auth/AuthContext';
import { useSites } from '@/features/sites/SiteContext';
import { cn } from '@/lib/utils';
import { useDebouncedValue } from '@/lib/hooks';
import { durationLabel, dtReportsApi, resultOf, visitTypeLabel } from '@/features/dt-reports/catalog';
import { AREAS, NIGHT_AREA, areaOf, dailyReportsApi, openDateFor } from './areas';
import { MentionText, MentionTextarea } from './MentionTextarea';

const MAX_LENGTH = 10000;
const DT = 'DIRECCION_TECNICA';
const DT_TYPE = { value: DT, label: 'Dirección Técnica', className: 'bg-teal-50 text-teal-800 ring-teal-200' };

const SORTS = [
  { value: 'recent', label: 'Más recientes' },
  { value: 'oldest', label: 'Más antiguos' },
  { value: 'site', label: 'Sede' },
  { value: 'area', label: 'Tipo de reporte' },
];

function formatDate(isoDate) {
  const text = new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(`${isoDate}T12:00:00`),
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const formatTime = (stamp) => new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit' }).format(new Date(stamp));

function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const EMPTY_FILTERS = { mode: 'day', date: '', from: '', to: '', types: [], q: '' };

/**
 * Reportes Diarios: un resumen general por sede y área (Kinesiología, Terapia Ocupacional,
 * Enfermería, Encargada de turno, Turno noche) y, para Dirección Técnica y administración,
 * los informes de Dirección Técnica. "Filtrar por" (tipo, día o rango, texto) y "Ordenar por".
 * Las cuidadoras solo ven el Turno noche (la API decide y avisa con `night_only`).
 * Quien escribe un reporte lo corrige mientras su día (o su noche) siga abierto; Admin siempre.
 */
export default function DailyReportsPage() {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const { sites, siteId, currentSite } = useSites();
  const canDt = isAdmin || user?.role === ROLES.DIRECCION_TECNICA;
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState('recent');
  const q = useDebouncedValue(filters.q.trim(), 350);
  const [state, setState] = useState({ data: [], dt: [], date: null, today: null, night_date: null, night_only: false, loading: true, error: '' });
  const [dialog, setDialog] = useState(null); // { report } o { area } para uno nuevo

  const range = filters.mode === 'range' && Boolean(filters.from || filters.to);
  const dailyTypes = filters.types.filter((t) => t !== DT);
  const wantDt = canDt && (filters.types.length === 0 || filters.types.includes(DT));
  const wantDaily = filters.types.length === 0 || dailyTypes.length > 0;

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    const dateParams = range ? { from: filters.from || undefined, to: filters.to || undefined } : { date: filters.date || undefined };
    const daily = dailyReportsApi.list({
      site_id: siteId ?? undefined,
      ...dateParams,
      areas: dailyTypes.length ? dailyTypes.join(',') : undefined,
      q: q || undefined,
      sort,
    });
    daily
      .then(async (res) => {
        // Informes de Dirección Técnica del mismo día o rango
        let dt = [];
        if (wantDt && !res.night_only) {
          const from = range ? filters.from || undefined : res.date;
          const to = range ? filters.to || undefined : res.date;
          const dtRes = await dtReportsApi.list({ site_id: siteId ?? undefined, from, to });
          const needle = q.toLowerCase();
          dt = needle
            ? dtRes.data.filter((r) =>
                [r.note, r.author, r.signer_name, ...r.findings.map((f) => f.description)].some((t) => t?.toLowerCase().includes(needle)),
              )
            : dtRes.data;
        }
        setState({ ...res, data: wantDaily ? res.data : [], dt, loading: false, error: '' });
      })
      .catch((err) => setState((s) => ({ ...s, loading: false, error: err.message })));
    // dailyTypes se deriva de filters.types
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId, filters.mode, filters.date, filters.from, filters.to, filters.types, q, sort, range, wantDt, wantDaily]);

  useEffect(() => load(), [load]);

  const nightOnly = state.night_only;
  const myAreas = nightOnly ? AREAS.filter((a) => a.value === NIGHT_AREA) : AREAS;
  const typeOptions = nightOnly ? [] : canDt ? [...AREAS, DT_TYPE] : AREAS;
  const defaultDate = nightOnly ? state.last_night : state.today;
  const maxDate = state.today ?? undefined;
  // Áreas que todavía se pueden escribir en el día que se está viendo (no en rangos)
  const writableAreas = !range && state.date ? myAreas.filter((a) => openDateFor(a.value, state) === state.date) : [];
  const isOpenDay = writableAreas.length > 0;

  // Reportes de texto + informes de DT en una sola lista, con el orden elegido
  const items = useMemo(() => {
    const list = [
      ...state.data.map((r) => ({ kind: 'daily', id: r.id, date: r.report_date, at: r.created_at, site: r.site_name, type: r.area, report: r })),
      ...state.dt.map((r) => ({ kind: 'dt', id: r.id, date: r.visit_date, at: r.created_at, site: r.site_name, type: DT, report: r })),
    ];
    const typeIndex = (t) => typeOptions.findIndex((o) => o.value === t);
    const byDate = (a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at);
    const cmp = {
      recent: byDate,
      oldest: (a, b) => -byDate(a, b),
      site: (a, b) => a.site.localeCompare(b.site) || byDate(a, b),
      area: (a, b) => typeIndex(a.type) - typeIndex(b.type) || byDate(a, b),
    }[sort];
    return list.sort(cmp);
    // typeOptions cambia solo con el rol
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.data, state.dt, sort]);

  const counts = useMemo(() => {
    const map = {};
    for (const r of state.data) map[r.area] = (map[r.area] ?? 0) + 1;
    return map;
  }, [state.data]);

  // Con una sede elegida y viendo un día abierto, se muestran las áreas que aún no tienen reporte
  const missing =
    siteId && !q ? writableAreas.filter((a) => !counts[a.value] && (dailyTypes.length === 0 ? filters.types.length === 0 : dailyTypes.includes(a.value))) : [];

  const onSaved = (saved) => {
    setDialog(null);
    setState((s) => {
      const exists = s.data.some((r) => r.id === saved.id);
      return { ...s, data: exists ? s.data.map((r) => (r.id === saved.id ? saved : r)) : [...s.data, saved] };
    });
  };

  const setF = (patch) => setFilters((f) => ({ ...f, ...patch }));
  const activeCount = (range ? 1 : filters.date ? 1 : 0) + (filters.types.length ? 1 : 0) + (filters.q.trim() ? 1 : 0);
  const today = state.today;
  const quickRanges = today
    ? [
        { label: 'Últimos 7 días', from: addDays(today, -6), to: today },
        { label: 'Últimos 30 días', from: addDays(today, -29), to: today },
        { label: 'Este mes', from: `${today.slice(0, 8)}01`, to: today },
      ]
    : [];

  const subtitle = range
    ? `${filters.from ? formatDate(filters.from) : 'Desde el inicio'} → ${filters.to ? formatDate(filters.to) : 'hoy'}`
    : state.date
      ? `${nightOnly ? 'Noche del ' : ''}${formatDate(state.date)}`
      : '…';
  const showDateHeaders = range && sort !== 'site' && sort !== 'area';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{nightOnly ? 'Reporte turno noche' : 'Reportes Diarios'}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {subtitle} · {currentSite ? `Sede ${currentSite.name}` : 'Todas las sedes'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOpenDay && (
            <Button onClick={() => setDialog({ area: writableAreas.length === 1 ? writableAreas[0].value : '' })}>
              <Plus className="size-4" /> Nuevo
            </Button>
          )}
          {canDt && (
            <Button variant={isOpenDay ? 'outline' : 'default'} onClick={() => navigate('/reportes/direccion-tecnica/nuevo')}>
              <Stethoscope className="size-4" /> Informe Dirección Técnica
            </Button>
          )}
        </div>
      </div>

      {/* Filtrar por / Ordenar por */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={showFilters || activeCount ? 'secondary' : 'outline'} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
          <SlidersHorizontal className="size-4" /> Filtrar por
          {activeCount > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs font-semibold text-white">{activeCount}</span>}
        </Button>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <ArrowUpDown className="size-4" />
          <span className="sr-only sm:not-sr-only">Ordenar por</span>
          <Select aria-label="Ordenar por" value={sort} onChange={(e) => setSort(e.target.value)} className="w-auto">
            {SORTS.filter((o) => !nightOnly || o.value !== 'area').map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </label>
        {activeCount > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_FILTERS)}>
            <X className="size-4" /> Limpiar
          </Button>
        )}
      </div>

      {showFilters && (
        <Card className="space-y-4 p-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Fecha</p>
            <div className="mb-3 inline-flex rounded-lg bg-slate-100 p-1 text-sm">
              {[
                ['day', 'Un día'],
                ['range', 'Rango de fechas'],
              ].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setF({ mode })}
                  className={cn('rounded-md px-3 py-1.5 font-medium', filters.mode === mode ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600')}
                >
                  {label}
                </button>
              ))}
            </div>
            {filters.mode === 'day' ? (
              <Input
                type="date"
                aria-label="Día"
                value={filters.date || state.date || ''}
                max={maxDate}
                onChange={(e) => setF({ date: e.target.value === defaultDate ? '' : e.target.value })}
                className="w-auto"
              />
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Input type="date" aria-label="Desde" value={filters.from} max={filters.to || maxDate} onChange={(e) => setF({ from: e.target.value })} className="w-auto" />
                  <span className="text-sm text-slate-500">hasta</span>
                  <Input type="date" aria-label="Hasta" value={filters.to} min={filters.from || undefined} max={maxDate} onChange={(e) => setF({ to: e.target.value })} className="w-auto" />
                </div>
                <div className="flex flex-wrap gap-2">
                  {quickRanges.map((r) => (
                    <button
                      key={r.label}
                      type="button"
                      onClick={() => setF({ from: r.from, to: r.to })}
                      className={cn(
                        'rounded-full border px-3 py-1 text-xs font-medium',
                        filters.from === r.from && filters.to === r.to ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {typeOptions.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Tipo de reporte</p>
              <div className="flex flex-wrap gap-2">
                {typeOptions.map((t) => {
                  const on = filters.types.includes(t.value);
                  return (
                    <button
                      key={t.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setF({ types: on ? filters.types.filter((x) => x !== t.value) : [...filters.types, t.value] })}
                      className={cn(
                        'rounded-full border px-3 py-1.5 text-sm font-medium transition',
                        on ? 'border-brand-500 bg-brand-50 text-brand-700 ring-2 ring-brand-500/20' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-slate-500">Sin marcar ninguno se muestran todos.</p>
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Buscar</p>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                className="pl-9"
                placeholder="Palabra en el reporte o nombre de quien lo escribió"
                value={filters.q}
                onChange={(e) => setF({ q: e.target.value })}
              />
            </div>
          </div>
        </Card>
      )}

      <Alert>{state.error}</Alert>

      {/* Mismo horario que la ficha nocturna: se abre al inicio del turno noche (Soporte → Turnos) */}
      {!range && state.date && !state.night_date && state.night_opens_at && (nightOnly || state.date === state.today) && (
        <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900 ring-1 ring-indigo-100">
          El reporte del <strong>turno noche</strong> se puede escribir desde las <strong>{state.night_opens_at.slice(11)}</strong>.
        </p>
      )}

      {state.loading && !state.today ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : items.length === 0 && missing.length === 0 ? (
        <Card>
          <EmptyState
            icon={FileText}
            title="Sin reportes"
            description={
              activeCount
                ? 'No hay reportes con estos filtros.'
                : isOpenDay
                  ? siteId
                    ? 'Todavía no hay reportes.'
                    : 'Todavía no hay reportes. Elige una sede arriba para ver cuáles faltan.'
                  : nightOnly
                    ? 'No se escribió reporte esa noche.'
                    : 'No se escribieron reportes ese día.'
            }
          />
        </Card>
      ) : (
        <div className={cn('space-y-3', state.loading && 'opacity-60 transition-opacity')}>
          {range && <p className="text-xs text-slate-500">{items.length === 500 ? 'Mostrando los primeros 500' : `${items.length} ${items.length === 1 ? 'reporte' : 'reportes'}`}</p>}
          {items.map((item, i) => (
            <div key={`${item.kind}-${item.id}`}>
              {showDateHeaders && item.date !== items[i - 1]?.date && (
                <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500 first:mt-0">{formatDate(item.date)}</p>
              )}
              {item.kind === 'dt' ? (
                <DtCard report={item.report} showSite={!siteId} showDate={range && !showDateHeaders} />
              ) : (
                <ReportCard
                  report={item.report}
                  showSite={!siteId}
                  showDate={range && !showDateHeaders}
                  isOpen={openDateFor(item.report.area, state) === item.report.report_date}
                  onEdit={() => setDialog({ report: item.report })}
                />
              )}
            </div>
          ))}
          {missing.map((a) => (
            <button
              key={a.value}
              type="button"
              onClick={() => setDialog({ area: a.value })}
              className="flex w-full items-center justify-between gap-3 rounded-xl border-2 border-dashed border-slate-200 px-4 py-4 text-left transition-colors hover:border-brand-300 hover:bg-brand-50/40"
            >
              <span className="flex items-center gap-2">
                <AreaBadge area={a.value} />
                <span className="text-sm text-slate-500">{a.value === NIGHT_AREA ? 'Sin reporte esta noche' : 'Sin reporte hoy'}</span>
              </span>
              <span className="flex items-center gap-1 text-sm font-medium text-brand-700">
                <Plus className="size-4" /> Escribir
              </span>
            </button>
          ))}
        </div>
      )}

      <ReportDialog
        open={Boolean(dialog)}
        report={dialog?.report}
        initialArea={dialog?.area ?? ''}
        areaOptions={
          !dialog?.report
            ? writableAreas
            : isAdmin
              ? AREAS
              : // Sin cambiar entre la noche y un área de día (moverían la fecha)
                myAreas.filter((a) => (a.value === NIGHT_AREA) === (dialog.report.area === NIGHT_AREA))
        }
        nightClosesAt={state.night_closes_at}
        sites={sites}
        siteId={siteId}
        isAdmin={isAdmin}
        onClose={() => setDialog(null)}
        onSaved={onSaved}
      />
    </div>
  );
}

/** Informe de Dirección Técnica en la lista: resumen y enlace al informe completo. */
function DtCard({ report, showSite, showDate }) {
  const result = resultOf(report.checklist);
  const pending = report.findings.filter((f) => f.status === 'PENDING').length;
  return (
    <Link to={`/reportes/direccion-tecnica/${report.id}`} className="block">
      <Card className="p-4 transition-colors hover:border-brand-300 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', DT_TYPE.className)}>
              {DT_TYPE.label}
            </span>
            {showSite && <span className="text-xs font-medium text-slate-500">Sede {report.site_name}</span>}
            {showDate && <span className="text-xs text-slate-500">{formatDate(report.visit_date)}</span>}
          </div>
          <Badge variant={report.status === 'SIGNED' ? 'success' : 'warning'}>{report.status === 'SIGNED' ? 'Firmado' : 'Borrador'}</Badge>
        </div>
        <p className="mt-3 text-[15px] text-slate-800">
          Visita de {report.time_in} a {report.time_out} · {durationLabel(report.minutes)} ·{' '}
          <span className={cn('font-semibold', result.level === 'nc' ? 'text-red-700' : result.level === 'obs' ? 'text-amber-800' : 'text-accent-800')}>
            {result.word}
          </span>
        </p>
        <p className="mt-1 text-sm text-slate-600">
          {report.visit_types.map(visitTypeLabel).join(' · ')}
          {pending > 0 && <span className="font-medium text-amber-800"> · {pending} hallazgo{pending === 1 ? '' : 's'} pendiente{pending === 1 ? '' : 's'}</span>}
        </p>
        <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
          {report.status === 'SIGNED' ? 'Firmado' : 'Borrador'} por <span className="font-medium text-slate-700">{report.signer_name ?? report.author}</span>
        </p>
      </Card>
    </Link>
  );
}

function AreaBadge({ area }) {
  const a = areaOf(area);
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', a.className)}>
      {a.label}
    </span>
  );
}

function ReportCard({ report, showSite, showDate, isOpen, onEdit }) {
  const edited = report.updated_by_name && new Date(report.updated_at) - new Date(report.created_at) > 60_000;
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AreaBadge area={report.area} />
          {showSite && <span className="text-xs font-medium text-slate-500">Sede {report.site_name}</span>}
          {showDate && <span className="text-xs text-slate-500">{formatDate(report.report_date)}</span>}
        </div>
        {report.editable ? (
          <Button size="sm" variant="ghost" onClick={onEdit}>
            <Pencil className="size-4" /> Editar
          </Button>
        ) : (
          !isOpen && (
            <span className="flex items-center gap-1 text-xs text-slate-400" title="Solo una administradora puede modificarlo">
              <Lock className="size-3.5" /> Cerrado
            </span>
          )
        )}
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-800">
        <MentionText text={report.body} />
      </p>
      <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
        Escrito por <span className="font-medium text-slate-700">{report.author}</span> a las {formatTime(report.created_at)}
        {edited && (
          <>
            {' '}
            · editado por {report.updated_by_name} a las {formatTime(report.updated_at)}
          </>
        )}
      </p>
    </Card>
  );
}

function ReportDialog({ open, report, initialArea, areaOptions, nightClosesAt, sites, siteId, isAdmin, onClose, onSaved }) {
  const formId = useId();
  const isEdit = Boolean(report);
  const [values, setValues] = useState({ site_id: '', area: '', body: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValues(
      report
        ? { site_id: String(report.site_id), area: report.area, body: report.body }
        : {
            site_id: siteId ? String(siteId) : sites.length === 1 ? String(sites[0].id) : '',
            area: areaOptions.some((a) => a.value === initialArea) ? initialArea : areaOptions.length === 1 ? areaOptions[0].value : '',
            body: '',
          },
    );
    setErrors({});
    setServerError('');
    // areaOptions se recalcula en cada render del padre: solo importa al abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, report, initialArea, siteId, sites]);

  const night = values.area === NIGHT_AREA;

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setServerError('');
    setErrors({});
    try {
      const saved = isEdit
        ? await dailyReportsApi.update(report.id, { area: values.area, body: values.body })
        : await dailyReportsApi.create({ site_id: values.site_id, area: values.area, body: values.body });
      onSaved(saved);
    } catch (err) {
      setServerError(err.message);
      if (err.details) setErrors(err.details);
    } finally {
      setSaving(false);
    }
  }

  const siteName = sites.find((s) => String(s.id) === values.site_id)?.name;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      className="sm:max-w-2xl"
      title={isEdit ? 'Editar reporte' : night ? 'Reporte del turno noche' : 'Nuevo reporte del día'}
      description={
        isEdit && isAdmin
          ? undefined
          : night
            ? `Resumen general de la noche. Puedes corregirlo hasta las ${nightClosesAt?.slice(11) ?? 'el fin del turno noche'}.`
            : 'Resumen general del día. Puedes corregirlo hasta las 23:59 de hoy.'
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} loading={saving} disabled={!values.body.trim() || !values.area}>
            Guardar
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        <Alert>{serverError}</Alert>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Sede" htmlFor="dr_site" error={errors.site_id}>
            {isEdit || siteId ? (
              <Input id="dr_site" value={siteName ?? ''} disabled />
            ) : (
              <Select id="dr_site" required value={values.site_id} onChange={set('site_id')}>
                <option value="">Elige una sede</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Área" htmlFor="dr_area" error={errors.area}>
            {areaOptions.length === 1 ? (
              <Input id="dr_area" value={areaOptions[0].label} disabled />
            ) : (
              <Select id="dr_area" required value={values.area} onChange={set('area')}>
                <option value="">Elige un área</option>
                {areaOptions.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label={night ? 'Resumen de la noche' : 'Resumen del día'} htmlFor="dr_body" error={errors.body} hint={`${values.body.length.toLocaleString('es-CL')} / 10.000`}>
          <MentionTextarea
            id="dr_body"
            rows={14}
            required
            maxLength={MAX_LENGTH}
            value={values.body}
            onChange={(body) => setValues((v) => ({ ...v, body }))}
            siteId={values.site_id ? Number(values.site_id) : null}
            placeholder={
              night
                ? '¿Cómo estuvo la noche? Novedades, residentes que no durmieron bien, pendientes para el turno día… Escribe @ para nombrar a un residente.'
                : '¿Cómo estuvo el día? Actividades, novedades, pendientes para el próximo turno… Escribe @ para nombrar a un residente.'
            }
          />
        </Field>
      </form>
    </Dialog>
  );
}
