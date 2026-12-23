import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarX2, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, Spinner } from '@/components/ui/Feedback';
import { dayTitle, publicBookingsApi } from '../bookingsApi';
import { withMinDelay } from '@/lib/utils';
import { PublicShell } from './PublicShell';

/**
 * /reservar/cancelar/:token — enlace "Cancelar mi visita" (va en el correo de confirmación y en la
 * pantalla final de la reserva). Solo sirve para cancelar: muestra qué visita es y pide confirmar.
 * Abrir el enlace no cancela nada (los antivirus de correo abren los enlaces solos): hace falta el clic.
 */
export default function CancelVisitPage() {
  const { token } = useParams();
  const [booking, setBooking] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [justCancelled, setJustCancelled] = useState(false);

  useEffect(() => {
    publicBookingsApi
      .visit(token)
      .then(setBooking)
      .catch((err) => setLoadError(err.message));
  }, [token]);

  async function cancel() {
    setBusy(true);
    setError('');
    try {
      setBooking(await withMinDelay(publicBookingsApi.cancelVisit(token)));
      setJustCancelled(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loadError || !booking) {
    return (
      <PublicShell title="Cancelar mi visita">
        {loadError ? (
          <div className="space-y-4 text-center">
            <Alert>{loadError}</Alert>
            <Link to="/reservar" className="text-sm text-brand-700 hover:underline">
              Ir a reservar una visita
            </Link>
          </div>
        ) : (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        )}
      </PublicShell>
    );
  }

  const details = (
    <dl className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
      <Row label="Visita a">{booking.resident_label}</Row>
      <Row label="Sede">{booking.site_name}</Row>
      <Row label="Día">{dayTitle(booking.date)}</Row>
      <Row label="Horario">
        {booking.start} – {booking.end}
      </Row>
      <Row label="N° de reserva">
        <span className="font-mono">{booking.code}</span>
      </Row>
    </dl>
  );
  const bookAgain = (
    <Link to="/reservar" className="flex h-11 w-full items-center justify-center rounded-lg bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700">
      Reservar otro horario
    </Link>
  );

  // Ya no se puede cancelar: se explica por qué
  if (!booking.can_cancel) {
    const reason = {
      CANCELLED: {
        icon: justCancelled ? CheckCircle2 : CalendarX2,
        tone: justCancelled ? 'bg-accent-50 text-accent-800 ring-accent-200' : 'bg-slate-100 text-slate-700 ring-slate-200',
        title: justCancelled ? 'Visita cancelada' : 'Esta visita ya estaba cancelada',
        text: 'El horario quedó libre para otra familia.',
      },
      REJECTED: {
        icon: XCircle,
        tone: 'bg-red-50 text-red-800 ring-red-200',
        title: 'Esta visita fue anulada por la residencia',
        text: booking.reject_reason ? `Motivo: ${booking.reject_reason}` : 'Por favor no asistas en este horario.',
      },
    }[booking.status] ?? {
      icon: CalendarX2,
      tone: 'bg-slate-100 text-slate-700 ring-slate-200',
      title: 'Esta visita ya comenzó o ya pasó',
      text: 'Ya no se puede cancelar desde aquí.',
    };
    const Icon = reason.icon;
    return (
      <PublicShell title="Cancelar mi visita">
        <div className="space-y-5">
          <div className={`flex items-start gap-3 rounded-xl p-4 ring-1 ${reason.tone}`}>
            <Icon className="mt-0.5 size-6 shrink-0" />
            <div>
              <p className="font-semibold">{reason.title}</p>
              <p className="text-sm opacity-90">{reason.text}</p>
            </div>
          </div>
          {details}
          {['CANCELLED', 'REJECTED'].includes(booking.status) && bookAgain}
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell title="Cancelar mi visita">
      <div className="space-y-5">
        <p className="text-slate-700">
          Hola {booking.visitor_first_name}, ¿quieres cancelar esta visita? El horario quedará libre para otra familia.
        </p>
        {details}
        <Alert>{error}</Alert>
        <Button variant="destructive" size="lg" className="w-full" loading={busy} onClick={cancel}>
          {busy ? 'Cancelando tu visita…' : 'Sí, cancelar mi visita'}
        </Button>
        <p className="text-center text-xs text-slate-500">Si no quieres cancelarla, solo cierra esta página: tu visita se mantiene.</p>
      </div>
    </PublicShell>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-900">{children}</dd>
    </div>
  );
}
