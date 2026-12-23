import { useEffect, useState } from 'react';
import { MapPin, Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Field, Input } from '@/components/ui/Form';
import { Alert, Spinner } from '@/components/ui/Feedback';
import { api } from '@/lib/api';

/** Dirección de cada sede: aparece en los correos de visitas y en "Agregar a Google Calendar". */
export function SiteAddressesCard() {
  const [sites, setSites] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState(null);
  const [savedId, setSavedId] = useState(null);

  useEffect(() => {
    api
      .get('/support/sites')
      .then(({ data }) => {
        setSites(data);
        setDrafts(Object.fromEntries(data.map((s) => [s.id, s.address ?? ''])));
      })
      .catch((err) => setError(err.message));
  }, []);

  async function save(site) {
    setSavingId(site.id);
    setSavedId(null);
    setError('');
    try {
      const { data } = await api.put(`/support/sites/${site.id}`, { address: drafts[site.id] });
      setSites((list) => list.map((s) => (s.id === data.id ? data : s)));
      setSavedId(site.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="size-5 text-brand-600" /> Dirección de las sedes
        </CardTitle>
        <p className="text-sm text-slate-500">
          Va en los correos de confirmación y en el evento de Google Calendar. Escríbela como la buscarías en Google Maps (calle, número y comuna).
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <Alert>{error}</Alert>
        {!sites ? (
          !error && <Spinner />
        ) : (
          sites.map((site) => {
            const dirty = (drafts[site.id] ?? '') !== (site.address ?? '');
            return (
              <div key={site.id} className="flex items-end gap-2">
                <Field label={`Sede ${site.name}`} htmlFor={`site-address-${site.id}`} className="flex-1">
                  <Input
                    id={`site-address-${site.id}`}
                    maxLength={200}
                    placeholder="Ej: Av. Los Talaveras 1234, Santiago"
                    value={drafts[site.id] ?? ''}
                    onChange={(e) => {
                      setSavedId(null);
                      setDrafts((d) => ({ ...d, [site.id]: e.target.value }));
                    }}
                  />
                </Field>
                <Button variant={dirty ? 'default' : 'outline'} disabled={!dirty} loading={savingId === site.id} onClick={() => save(site)}>
                  <Save className="size-4" /> {savedId === site.id && !dirty ? 'Guardada' : 'Guardar'}
                </Button>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
