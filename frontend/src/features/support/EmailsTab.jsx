import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Eye, Mail, RefreshCw, Repeat, Search, Send, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Input, Select } from '@/components/ui/Form';
import { Alert, EmptyState, Spinner } from '@/components/ui/Feedback';
import { api } from '@/lib/api';
import { useDebouncedValue } from '@/lib/hooks';
import { dayTitle } from '@/features/bookings/bookingsApi';
import { BookingEmailsCard } from './BookingEmailsCard';
import { formatStamp, Pager, usePaged } from './supportUtils';

const KINDS = {
  CONFIRMED_AUTO: 'Confirmación automática',
  CONFIRMED_TEAM: 'Confirmación del equipo',
  REJECTED: 'Anulación',
  CANCELLED: 'Cancelación (familia)',
};
const STATUS = {
  SENT: { label: 'Enviado', variant: 'success', icon: CheckCircle2 },
  FAILED: { label: 'Falló', variant: 'danger', icon: XCircle },
  PENDING: { label: 'Enviando…', variant: 'warning', icon: Clock },
};
const MODES = { 'zoho-api': 'Zoho (API)', smtp: 'SMTP', console: 'Modo prueba' };

/** Soporte → Correos: resumen, correos sin enviar, registro de envíos y plantillas. */
export function EmailsTab() {
  const [statsKey, setStatsKey] = useState(0);
  const refresh = useCallback(() => setStatsKey((k) => k + 1), []);
  return (
    <div className="space-y-5">
      <EmailStats key={`s${statsKey}`} />
      <BookingEmailsCard key={`f${statsKey}`} />
      <EmailLog onChange={refresh} />
      <Templates />
    </div>
  );
}

function EmailStats() {
  const [state, setState] = useState({ data: null, error: '' });
  useEffect(() => {
    api
      .get('/support/email-log/stats')
      .then(({ data }) => setState({ data, error: '' }))
      .catch((err) => setState({ data: null, error: err.message }));
  }, []);
  const { data, error } = state;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;

  const tiles = [
    { label: 'Enviados hoy', value: data.sent_today },
    { label: 'Enviados · 7 días', value: data.sent_7d, sub: `${data.sent_30d} en 30 días` },
    { label: 'Fallidos · 7 días', value: data.failed_7d, sub: `${data.failed_30d} en 30 días`, bad: data.failed_7d > 0 },
    { label: 'Con reintentos · 7 días', value: data.retried_7d, sub: 'Zoho limitó y se reintentó', warn: data.retried_7d > 0 },
    { label: 'Atascados', value: data.stuck, sub: 'Enviando hace más de 5 min', bad: data.stuck > 0 },
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <Card key={t.label} className="p-4">
            <p className="text-xs text-slate-500">{t.label}</p>
            <p className={`mt-1 text-2xl font-semibold ${t.bad ? 'text-red-600' : t.warn ? 'text-amber-600' : 'text-slate-900'}`}>{t.value}</p>
            {t.sub && <p className="mt-0.5 text-xs text-slate-400">{t.sub}</p>}
          </Card>
        ))}
      </div>
      <Card className="flex flex-col gap-1.5 p-4 text-sm text-slate-600 sm:flex-row sm:flex-wrap sm:gap-x-6">
        <span>
          Envío: <strong className="text-slate-800">{MODES[data.mode] ?? data.mode}</strong>
          {data.mode === 'console' && <Badge variant="warning" className="ml-2">No se envían correos reales</Badge>}
        </span>
        <span>
          Remitente: <strong className="text-slate-800">{data.from_visitas || '—'}</strong>
        </span>
        <span>
          Último enviado: <strong className="text-slate-800">{formatStamp(data.last_sent_at)}</strong>
        </span>
        {data.last_failed_at && (
          <span className="text-red-700">
            Último fallo: {formatStamp(data.last_failed_at)} · {data.last_error}
          </span>
        )}
      </Card>
    </div>
  );
}

function EmailLog({ onChange }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [days, setDays] = useState('30');
  const debounced = useDebouncedValue(search).trim();
  const { data, meta, loading, error, load } = usePaged('/support/email-log', {
    search: debounced || undefined,
    status: status || undefined,
    kind: kind || undefined,
    days: days || undefined,
    pageSize: 50,
  });
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState({ id: null, text: '', ok: false });

  async function resend(row) {
    setBusyId(row.id);
    setNotice({ id: null, text: '', ok: false });
    try {
      await api.post(`/support/email-log/${row.id}/resend`);
      setNotice({ id: row.id, text: `Reenviado a ${row.to_email}`, ok: true });
      load(meta?.page ?? 1);
      onChange();
    } catch (err) {
      setNotice({ id: row.id, text: err.message, ok: false });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Mail className="size-4 text-slate-400" /> Registro de envíos
        </CardTitle>
        <Button size="sm" variant="ghost" onClick={() => load(meta?.page ?? 1)} loading={loading}>
          {!loading && <RefreshCw className="size-3.5" />} Actualizar
        </Button>
      </CardHeader>
      <CardContent className="space-y-3 py-2">
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input type="search" placeholder="N° de reserva, correo o nombre" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Estado">
            <option value="">Todos los estados</option>
            <option value="SENT">Enviados</option>
            <option value="FAILED">Fallidos</option>
            <option value="PENDING">Enviando</option>
            <option value="STUCK">Atascados</option>
          </Select>
          <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Tipo">
            <option value="">Todos los tipos</option>
            <option value="CONFIRMED">Confirmaciones</option>
            <option value="REJECTED">Anulaciones</option>
            <option value="CANCELLED">Cancelaciones</option>
          </Select>
          <Select value={days} onChange={(e) => setDays(e.target.value)} aria-label="Periodo">
            <option value="1">Últimas 24 h</option>
            <option value="7">Últimos 7 días</option>
            <option value="30">Últimos 30 días</option>
            <option value="90">Últimos 90 días</option>
            <option value="">Todo</option>
          </Select>
        </div>
        {notice.ok && notice.text && (
          <p className="flex items-center gap-1.5 text-sm text-accent-700">
            <CheckCircle2 className="size-4" /> {notice.text}
          </p>
        )}
        <Alert>{error}</Alert>
        {loading && !data.length ? (
          <Spinner />
        ) : data.length === 0 ? (
          <EmptyState icon={Mail} title="Sin correos" description="No hay envíos con estos filtros." />
        ) : (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Fecha</th>
                  <th className="px-3 py-2 font-medium">Correo</th>
                  <th className="px-3 py-2 font-medium">Reserva</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="px-3 py-2 font-medium">Origen</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((r) => {
                  const st = STATUS[r.status] ?? STATUS.PENDING;
                  const Icon = st.icon;
                  return (
                    <tr key={r.id} className={r.status === 'FAILED' ? 'bg-red-50/40' : ''}>
                      <td className="whitespace-nowrap px-3 py-2 align-top font-mono text-xs text-slate-600">
                        {formatStamp(r.created_at)}
                        {r.sent_at && r.status === 'SENT' && r.attempts > 1 && (
                          <span className="block text-[11px] text-slate-400">salió {formatStamp(r.sent_at)}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 align-top">
                        <span className="block font-medium text-slate-900">{KINDS[r.kind] ?? r.kind}</span>
                        <span className="block break-all text-xs text-slate-500">{r.to_email ?? '(borrado a los 12 meses)'}</span>
                      </td>
                      <td className="px-3 py-2 align-top text-xs text-slate-600">
                        <span className="block font-mono text-slate-900">{r.code}</span>
                        <span className="block">{r.visitor_name}</span>
                        <span className="block text-slate-400">
                          {dayTitle(r.visit_date)}, {r.start} · {r.site_name}
                        </span>
                      </td>
                      <td className="px-3 py-2 align-top">
                        <Badge variant={st.variant} className="gap-1">
                          <Icon className="size-3" /> {st.label}
                        </Badge>
                        <span className="mt-1 block text-xs text-slate-500">
                          {r.attempts} {r.attempts === 1 ? 'intento' : 'intentos'}
                          {r.mode === 'console' && ' · modo prueba'}
                        </span>
                        {r.error && <span className="mt-0.5 block max-w-xs text-xs text-red-700">{r.error}</span>}
                        {notice.id === r.id && !notice.ok && <span className="mt-0.5 block text-xs text-red-700">{notice.text}</span>}
                      </td>
                      <td className="px-3 py-2 align-top text-xs text-slate-600">
                        {r.origin === 'RESEND' ? (
                          <span className="flex items-center gap-1">
                            <Repeat className="size-3" /> Reenvío{r.requested_by_name ? ` · ${r.requested_by_name}` : ''}
                          </span>
                        ) : r.origin === 'RECOVERY' ? (
                          <span className="flex items-center gap-1">
                            <AlertTriangle className="size-3" /> Reintento al reiniciar
                          </span>
                        ) : (
                          <span>Automático{r.requested_by_name ? ` · ${r.requested_by_name}` : ''}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right align-top">
                        {r.can_resend && r.to_email && (
                          <Button size="sm" variant="outline" loading={busyId === r.id} onClick={() => resend(r)} title="Volver a enviar este correo">
                            {busyId !== r.id && <Send className="size-3.5" />} Reenviar
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager meta={meta} onPage={load} />
      </CardContent>
    </Card>
  );
}

/** Ver cada plantilla con datos de ejemplo y enviársela a uno mismo. */
function Templates() {
  const [preview, setPreview] = useState(null); // { kind, subject, html }
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({ text: '', ok: false });

  async function open(kind) {
    setBusy(`view:${kind}`);
    setMsg({ text: '', ok: false });
    try {
      const { data } = await api.get(`/support/email-templates/${kind}`);
      setPreview({ kind, ...data });
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setBusy('');
    }
  }

  async function test(kind) {
    setBusy(`test:${kind}`);
    setMsg({ text: '', ok: false });
    try {
      const { data } = await api.post(`/support/email-templates/${kind}/test`);
      setMsg({
        ok: true,
        text: data.sent ? `Enviado a ${data.to}: revisa tu bandeja (y spam).` : 'Modo prueba: se mostró en la consola del servidor (no se envió).',
      });
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setBusy('');
    }
  }

  return (
    <Card>
      <CardHeader className="py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Eye className="size-4 text-slate-400" /> Plantillas de correo
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 py-2">
        <p className="text-sm text-slate-500">Cómo se ve cada correo (con datos de ejemplo). La prueba llega a tu correo con «[Prueba]» en el asunto.</p>
        {msg.text && (msg.ok ? <p className="text-sm text-accent-700">{msg.text}</p> : <Alert>{msg.text}</Alert>)}
        <ul className="divide-y divide-slate-100">
          {Object.entries(KINDS).map(([kind, label]) => (
            <li key={kind} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-sm font-medium text-slate-800">{label}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" loading={busy === `view:${kind}`} onClick={() => open(kind)}>
                  {busy !== `view:${kind}` && <Eye className="size-3.5" />} Ver
                </Button>
                <Button size="sm" variant="outline" loading={busy === `test:${kind}`} onClick={() => test(kind)}>
                  {busy !== `test:${kind}` && <Send className="size-3.5" />} Enviarme prueba
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.subject} description={preview && KINDS[preview.kind]} className="sm:max-w-2xl">
        {preview && <iframe title="Vista previa del correo" srcDoc={preview.html} sandbox="allow-same-origin" className="h-[70dvh] w-full rounded-lg border border-slate-200 bg-slate-50" />}
      </Dialog>
    </Card>
  );
}
