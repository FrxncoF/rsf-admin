import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Stethoscope } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Form';
import { Alert, Spinner } from '@/components/ui/Feedback';
import { useSites } from '@/features/sites/SiteContext';
import { cn } from '@/lib/utils';
import { areaLabel, dmy, durationLabel, dtReportsApi } from './catalog';

const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date()).slice(0, 7);

/**
 * Resumen del mes de la Dirección Técnica: presencia por sede y seguimiento de hallazgos.
 * Es una sección del Panel de Control (solo administración).
 */
export default function DtSummary() {
  const { siteId } = useSites();
  const [month, setMonth] = useState(thisMonth());
  const [state, setState] = useState({ data: null, error: '' });

  useEffect(() => {
    setState((s) => ({ ...s, error: '' }));
    dtReportsApi
      .summary({ month, site_id: siteId ?? undefined })
      .then((data) => setState({ data, error: '' }))
      .catch((err) => setState({ data: null, error: err.message }));
  }, [month, siteId]);

  const d = state.data;
  const monthName = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00`));

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <Stethoscope className="size-5 text-teal-700" /> Dirección Técnica
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Presencia por sede y seguimiento de hallazgos · {monthName.charAt(0).toUpperCase() + monthName.slice(1)}
          </p>
        </div>
        <Input type="month" aria-label="Mes" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-auto" />
      </div>

      <Alert>{state.error}</Alert>
      {!d ? (
        !state.error && <Spinner className="mx-auto mt-10" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {d.sites.map((s) => (
              <Card key={s.site_id} className="p-4">
                <p className="text-xs text-slate-500">Horas en {s.site_name}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{durationLabel(s.minutes) === '—' ? '0 h' : durationLabel(s.minutes)}</p>
                <p className="text-xs text-slate-500">
                  {s.visits} {s.visits === 1 ? 'visita firmada' : 'visitas firmadas'}
                </p>
              </Card>
            ))}
            <Card className="p-4">
              <p className="text-xs text-slate-500">Hallazgos pendientes</p>
              <p className={cn('mt-1 text-2xl font-semibold tabular-nums', d.pending.length && 'text-amber-700')}>{d.pending.length}</p>
              <p className="text-xs text-slate-500">{d.pending.filter((p) => p.overdue).length} vencidos</p>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <h2 className="border-b border-slate-200 bg-slate-50/70 px-4 py-3 text-sm font-semibold">Áreas con más observaciones en el mes</h2>
            {d.areas.length === 0 ? (
              <p className="px-4 py-4 text-sm text-slate-500">Sin observaciones ni no conformidades este mes.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-2 font-medium">Área</th>
                      <th className="px-4 py-2 text-right font-medium">Observaciones</th>
                      <th className="px-4 py-2 text-right font-medium">No conformes</th>
                      <th className="px-4 py-2 font-medium">Última</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {d.areas.map((a) => (
                      <tr key={a.area}>
                        <td className="px-4 py-2">{areaLabel(a.area)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{a.obs}</td>
                        <td className={cn('px-4 py-2 text-right tabular-nums', a.nc && 'font-semibold text-red-700')}>{a.nc}</td>
                        <td className="whitespace-nowrap px-4 py-2 text-slate-600">{dmy(a.last_date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <h2 className="border-b border-slate-200 bg-slate-50/70 px-4 py-3 text-sm font-semibold">Hallazgos pendientes (todos los meses)</h2>
            {d.pending.length === 0 ? (
              <p className="px-4 py-4 text-sm text-slate-500">No hay hallazgos pendientes.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {d.pending.map((p) => (
                  <li key={p.id}>
                    <Link to={`/reportes/direccion-tecnica/${p.report_id}`} className="flex flex-col gap-1 px-4 py-2.5 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm">
                        <span className="font-medium text-slate-900">{p.description}</span>
                        <span className="block text-xs text-slate-500">
                          {p.site_name} · {areaLabel(p.area)}
                          {p.responsible && ` · ${p.responsible}`} · visita del {dmy(p.visit_date)}
                        </span>
                      </span>
                      <span className={cn('shrink-0 text-xs font-medium', p.overdue ? 'text-red-700' : 'text-slate-600')}>
                        {p.due_date ? `${p.overdue ? 'Vencido' : 'Plazo'} ${dmy(p.due_date)}` : 'Sin plazo'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
