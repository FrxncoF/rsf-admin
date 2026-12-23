import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { reloadForNewVersion } from './lib/lazyPage';
import './index.css';

// Vite avisa cuando no puede descargar un archivo de la app (versión vieja tras un despliegue):
// se recarga una vez para tomar la nueva. Respaldo de lazyPage().
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewVersion()) event.preventDefault();
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
