// Genera los 3 correos de reservas como archivos HTML para revisarlos en el navegador.
// Uso (desde backend/):  node src/scripts/previewBookingEmails.js [carpeta]   (por defecto ./email-previews)
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { buildBookingEmail, googleCalendarUrl } from '../modules/bookings/bookingEmails.js';

const publicIcons = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../frontend/public/icons');

const outDir = path.resolve(process.argv[2] ?? 'email-previews');
const sample = {
  firstName: 'Carolina',
  residentLabel: 'María G.',
  siteName: 'Los Talaveras',
  siteAddress: 'Av. Ejemplo 1234, Santiago',
  date: '2026-12-28',
  start: '15:00',
  end: '16:00',
  code: 'K7M2QX',
  cancelUrl: 'https://admin.residenciasanfrancisco.cl/reservar/cancelar/ejemplo',
  reason: 'Ese día la residencia tiene un brote de influenza y se suspendieron las visitas. Disculpa las molestias.',
};

sample.calendarUrl = googleCalendarUrl({
  title: `Visita a ${sample.residentLabel} · Residencia San Francisco`,
  date: sample.date,
  start: sample.start,
  end: sample.end,
  location: `Residencia San Francisco (sede ${sample.siteName}), ${sample.siteAddress}`,
  details: `N° de reserva: ${sample.code}`,
});
await fs.mkdir(outDir, { recursive: true });
for (const [kind, file] of [
  ['CONFIRMED_TEAM', '1-confirmada-por-el-equipo.html'],
  ['CONFIRMED_AUTO', '2-confirmada-automatica.html'],
  ['REJECTED', '3-anulada.html'],
  ['CANCELLED', '4-cancelada-por-la-familia.html'],
]) {
  const confirmed = kind.startsWith('CONFIRMED');
  const { subject, html } = buildBookingEmail(kind, confirmed ? sample : { ...sample, calendarUrl: null });
  // Las imágenes van incrustadas para que la vista previa no dependa del servidor
  let page = html.replace('<title>', `<title>[${subject}] `);
  for (const icon of ['logo.png', 'google-calendar.png']) {
    const data = await fs.readFile(path.join(publicIcons, icon));
    page = page.replaceAll(`${env.appUrl}/icons/${icon}`, `data:image/png;base64,${data.toString('base64')}`);
  }
  await fs.writeFile(path.join(outDir, file), page);
  console.log(`${file}  ·  Asunto: ${subject}`);
}
console.log(`\nListo: ${outDir}`);
