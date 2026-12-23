import { lazy } from 'react';

/**
 * Pantallas que se descargan al entrar (code splitting) y la app instalada (PWA).
 *
 * Tras un despliegue, la app puede abrir con la versión anterior guardada en el service worker
 * mientras este instala la nueva y borra la copia vieja. Al tocar una pantalla que aún no se había
 * abierto, la página vieja pide un archivo (ej. SupportPage-a1b2c3.js) que ya no existe: sin esto,
 * la pantalla quedaba en blanco hasta recargar. Ahora se recarga sola una vez y entra a la versión nueva.
 */

const RELOAD_KEY = 'rsf:reloaded-for-new-version';
// Si ya se recargó hace poco y sigue fallando, no se recarga de nuevo (evita un bucle si el servidor está caído)
const RELOAD_GUARD_MS = 30_000;

/** ¿El error es por un archivo de la app que no se pudo descargar? */
export function isChunkLoadError(error) {
  const msg = String(error?.message ?? error ?? '');
  return (
    error?.name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk .* failed|is not a valid JavaScript MIME type/i.test(msg)
  );
}

/** Recarga la página para tomar la versión nueva. Devuelve false si ya se intentó hace poco. */
export function reloadForNewVersion() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // sessionStorage bloqueado (modo privado estricto): se recarga igual, una vez por carga
    if (window.__rsfReloaded) return false;
    window.__rsfReloaded = true;
  }
  window.location.reload();
  return true;
}

/** Igual que React.lazy, pero si el archivo de la pantalla ya no existe recarga y entra a la versión nueva. */
export function lazyPage(load) {
  return lazy(() =>
    load().catch((error) => {
      // Mientras recarga, se queda "cargando" en vez de mostrar un error
      if (isChunkLoadError(error) && reloadForNewVersion()) return new Promise(() => {});
      throw error;
    }),
  );
}
