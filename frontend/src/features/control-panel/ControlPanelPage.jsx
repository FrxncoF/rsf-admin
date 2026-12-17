import { useState } from 'react';
import { Lock, Stethoscope } from 'lucide-react';
import { useSites } from '@/features/sites/SiteContext';
import { cn } from '@/lib/utils';
import DtSummary from '@/features/dt-reports/DtSummary';

// Secciones del panel. Agregar aquí los próximos resúmenes (ej. visitas, medicación, ocupación).
const SECTIONS = [{ key: 'dt', label: 'Dirección Técnica', icon: Stethoscope, Component: DtSummary }];

/** Panel de Control: resúmenes para la administración (ADMIN y SOPORTE). */
export default function ControlPanelPage() {
  const { currentSite } = useSites();
  const [active, setActive] = useState(SECTIONS[0].key);
  const { Component } = SECTIONS.find((s) => s.key === active);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Panel de Control</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
          <Lock className="size-3.5" /> Solo administración · {currentSite ? `Sede ${currentSite.name}` : 'Todas las sedes'}
        </p>
      </div>

      {SECTIONS.length > 1 && (
        <nav className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Resúmenes">
          {SECTIONS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActive(key)}
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
                active === key ? 'bg-brand-600 text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50',
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </nav>
      )}

      <Component />
    </div>
  );
}
