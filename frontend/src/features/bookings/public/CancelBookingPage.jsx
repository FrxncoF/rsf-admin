import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { PublicShell } from './PublicShell';

/**
 * /reservar/cancelar: antes se cancelaba con código + documento. Ahora cada reserva tiene su
 * enlace personal ("Cancelar mi visita"), que llega en el correo de confirmación y aparece al reservar.
 */
export default function CancelBookingPage() {
  return (
    <PublicShell title="¿Cómo cancelo mi visita?">
      <div className="space-y-4 text-sm leading-relaxed text-slate-700">
        <div className="flex items-start gap-3 rounded-xl bg-brand-50 p-4 text-brand-900">
          <Mail className="mt-0.5 size-5 shrink-0" />
          <p>
            Usa el botón <strong>“Cancelar mi visita”</strong> del correo de confirmación, o el enlace que apareció en pantalla al terminar
            tu reserva. Puedes cancelarla hasta antes de la hora de la visita.
          </p>
        </div>
        <p>Si no tienes el correo ni el enlace, comunícate con la residencia y cancelamos la visita por ti.</p>
        <Link to="/reservar" className="inline-block text-brand-700 hover:underline">
          Volver a reservar una visita
        </Link>
      </div>
    </PublicShell>
  );
}
