// PDFs generados en el navegador (pdfmake): pastillero, informe de Dirección Técnica…
// Sin dependencias de React ni alias, para poder probarlo también fuera del navegador.

/**
 * Carga pdfmake (~1 MB) solo cuando se necesita. Es un PDF real: en el celular se comparte con el
 * menú nativo (Imprimir, Guardar en Archivos, WhatsApp…), algo que window.print() no logra dentro de
 * la app instalada en iOS.
 */
export async function loadPdfMake() {
  const [{ default: pdfMake }, fonts] = await Promise.all([import('pdfmake/build/pdfmake.js'), import('pdfmake/build/vfs_fonts.js')]);
  // vfs_fonts exporta directamente el objeto { 'Roboto-Regular.ttf': … } (según versión puede venir envuelto)
  const mod = fonts.default ?? fonts;
  const vfs = mod['Roboto-Regular.ttf'] ? mod : (mod.pdfMake?.vfs ?? mod.vfs);
  if (!vfs) throw new Error('no se cargaron las fuentes del PDF');
  if (pdfMake.addVirtualFileSystem) pdfMake.addVirtualFileSystem(vfs);
  else pdfMake.vfs = vfs;
  return pdfMake;
}

/** Logo de la residencia como data URL (sin logo, el PDF igual se genera). */
export async function logoDataUrl() {
  try {
    const blob = await fetch('/icons/logo.png').then((r) => (r.ok ? r.blob() : Promise.reject()));
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Genera el PDF con tope de tiempo: si pdfmake falla por dentro no queda "Preparando…" para siempre. */
export function renderPdfBlob(pdfMake, doc) {
  return Promise.race([
    new Promise((resolve, reject) => {
      try {
        pdfMake.createPdf(doc).getBlob(resolve);
      } catch (err) {
        reject(err);
      }
    }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('se demoró demasiado')), 30_000)),
  ]);
}

/** "Los Talaveras" → "los-talaveras" (para el nombre del archivo) */
export const slugify = (text) =>
  String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

/** ¿Se está usando como app instalada (pantalla de inicio) y no en el navegador? */
export function isInstalledApp() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}

/**
 * Navegador (computador o celular): abre el PDF en otra pestaña; ahí el visor del navegador
 * permite imprimir, guardar o compartir. Debe llamarse directo desde el clic (si no, se bloquea
 * como ventana emergente; en ese caso se descarga).
 */
export function openPdfInTab({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const tab = window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  if (tab) return 'opened';
  downloadBlob(url, filename);
  return 'downloaded';
}

function downloadBlob(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * App instalada: menú nativo para compartir/imprimir el PDF (en iOS window.print() no funciona ahí).
 * Si el sistema no puede compartir archivos, se descarga. Debe llamarse directo desde el toque.
 * Devuelve 'shared' | 'cancelled' | 'retry' (iOS perdió el toque) | 'downloaded'.
 */
export async function sharePdf({ blob, filename, title = 'Documento' }) {
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
      if (err.name === 'NotAllowedError') return 'retry';
      throw err;
    }
  }
  const url = URL.createObjectURL(blob);
  downloadBlob(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}
