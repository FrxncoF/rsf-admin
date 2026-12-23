import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { isChunkLoadError } from '@/lib/lazyPage';
import { cn } from '@/lib/utils';

/**
 * Atrapa errores al mostrar una pantalla: en vez de dejar la app en blanco, ofrece recargar.
 * `resetKey` (la ruta actual) lo reinicia al navegar a otra pantalla.
 * `fullScreen`: ocupa toda la pantalla (fuera del menú); si no, solo el contenido.
 */
export class AppErrorBoundary extends Component {
  state = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    // Navegó a otra pantalla: se vuelve a intentar mostrarla
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey };
    return null;
  }

  componentDidCatch(error, info) {
    console.error('[app] Error al mostrar la pantalla:', error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const newVersion = isChunkLoadError(error);
    return (
      <div className={cn('flex items-center justify-center px-6 text-center', this.props.fullScreen ? 'min-h-dvh' : 'py-16')}>
        <div className="max-w-sm space-y-4">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertTriangle className="size-6" />
          </div>
          <div className="space-y-1">
            <p className="text-lg font-semibold text-slate-900">{newVersion ? 'Hay una versión nueva de la app' : 'No se pudo mostrar esta pantalla'}</p>
            <p className="text-sm text-slate-600">
              {newVersion ? 'Recarga para seguir usando la versión actualizada.' : 'Recarga la página. Si vuelve a pasar, avísale a soporte.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            <RefreshCw className="size-4" /> Recargar
          </button>
        </div>
      </div>
    );
  }
}
