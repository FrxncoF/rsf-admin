import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MailWarning, Phone, Send } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Alert, Spinner } from '@/components/ui/Feedback';
import { api } from '@/lib/api';
import { formatPhone, phoneHref } from '@/lib/phone';
import { dayTitle } from '@/features/bookings/bookingsApi';

const KIND = {
  CONFIRMED_AUTO: 'Confirmación',
  CONFIRMED_TEAM: 'Confirmación',
  REJECTED: 'Anulación',
  CANCELLED: 'Cancelación (por la familia)',
};

/**
 * Correos de visitas que no se pudieron enviar (Zoho falló, límite, correo mal escrito…),
 * solo de visitas que todavía no ocurren. Se puede reenviar o llamar a la familia.
 */
export function BookingEmailsCard() {
  const [state, setState] = useState({ rows: null, error: '' });
  const [busyId, setBusyId] = useState(null);
  const [message, setMessage] = useState({ id: null, text: '', ok: false });

  const load = useCallback(() => {
    api
      .get('/support/booking-emails/failed')
      .then(({ data }) => setState({ rows: data, error: '' }))
      .catch((err) => setState((s) => ({ ...s, error: err.message })));
  }, []);
  useEffect(load, [load]);

  async function resend(row) {
    setBusyId(row.id);
    setMessage({ id: null, text: '', ok: false });
    try {
      await api.post(`/support/booking-emails/${row.id}/resend`);
      setMessage({ id: row.id, text: `Reenviado a ${row.email}`, ok: true });
      load();
    } catch (err) {
      setMessage({ id: row.id, text: err.message, ok: false });
    } finally {
      setBusyId(null);
    }
  }

  const { rows, error } = state;
  return (
    <Card>
      <CardHeader className="py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <MailWarning className={rows?.length ? 'size-4 text-red-600' : 'size-4 text-slate-400'} />
          Correos de visitas sin enviar
          {rows?.length > 0 && <span className="rounded-full bg-red-100 px-2 text-xs text-red-700">{rows.length}</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 py-2">
        {message.ok && message.text && (
          <p className="flex items-center gap-1.5 text-sm text-accent-700">
            <CheckCircle2 className="size-4" /> {message.text}
          </p>
        )}
        {!rows ? (
          error ? <Alert>{error}</Alert> : <Spinner />
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">Todos los avisos de las próximas visitas salieron bien.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-slate-900">
                    {KIND[r.email_kind]} · {r.visitor_name}{' '}
                    <span className="font-normal text-slate-500">
                      ({dayTitle(r.visit_date)}, {r.start} · {r.site_name} · <span className="font-mono">{r.code}</span>)
                    </span>
                  </p>
                  <p className="break-all text-xs text-slate-500">
                    {r.email} · <span className="text-red-700">{r.email_error ?? 'Error desconocido'}</span>
                  </p>
                  {message.id === r.id && !message.ok && <p className="text-xs text-red-700">{message.text}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  {r.phone && (
                    <a
                      href={phoneHref(r.phone)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Phone className="size-3.5" /> {formatPhone(r.phone)}
                    </a>
                  )}
                  <Button size="sm" variant="outline" loading={busyId === r.id} onClick={() => resend(r)}>
                    <Send className="size-3.5" /> Reenviar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
