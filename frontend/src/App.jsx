import { Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, ROLES } from '@/features/auth/AuthContext';
import { AppConfigProvider } from '@/features/app-config/AppConfigContext';
import { GuestOnly, RequireAuth, RequireRole } from '@/features/auth/RouteGuards';
import { FullScreenLoader } from '@/components/ui/Feedback';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { lazyPage } from '@/lib/lazyPage';
import AppLayout from '@/components/layout/AppLayout';
import LoginPage from '@/features/auth/LoginPage';
import ResidentsPage from '@/features/residents/ResidentsPage';
import ResidentDetailPage from '@/features/residents/detail/ResidentDetailPage';
import { ForbiddenPage, NotFoundPage } from '@/pages/StatusPages';

const UsersPage = lazyPage(() => import('@/features/users/UsersPage'));
const SettingsPage = lazyPage(() => import('@/features/settings/SettingsPage'));
const GuardiansPage = lazyPage(() => import('@/features/guardians/GuardiansPage'));
const DailyLogFormPage = lazyPage(() => import('@/features/daily-log/DailyLogFormPage'));
const DailyReportsPage = lazyPage(() => import('@/features/daily-reports/DailyReportsPage'));
const DtReportFormPage = lazyPage(() => import('@/features/dt-reports/DtReportFormPage'));
const DtReportPage = lazyPage(() => import('@/features/dt-reports/DtReportPage'));
const ControlPanelPage = lazyPage(() => import('@/features/control-panel/ControlPanelPage'));
const SupportPage = lazyPage(() => import('@/features/support/SupportPage'));
const MedicationRoundsPage = lazyPage(() => import('@/features/medications/MedicationRoundsPage'));
const PillboxPage = lazyPage(() => import('@/features/medications/PillboxPage'));
const BookingsPage = lazyPage(() => import('@/features/bookings/BookingsPage'));
const PublicBookingPage = lazyPage(() => import('@/features/bookings/public/PublicBookingPage'));
const CancelBookingPage = lazyPage(() => import('@/features/bookings/public/CancelBookingPage'));
const CancelVisitPage = lazyPage(() => import('@/features/bookings/public/CancelVisitPage'));
const PrivacyPage = lazyPage(() => import('@/features/bookings/public/PrivacyPage'));
const ForgotPasswordPage = lazyPage(() => import('@/features/auth/PasswordResetPages').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazyPage(() => import('@/features/auth/PasswordResetPages').then((m) => ({ default: m.ResetPasswordPage })));

export default function App() {
  return (
    <BrowserRouter>
      <AppConfigProvider>
      <AuthProvider>
        <RouteErrorBoundary>
        <Suspense fallback={<FullScreenLoader />}>
          <Routes>
            {/* Públicas (familias, sin login): reservas de visitas */}
            <Route path="reservar" element={<PublicBookingPage />} />
            {/* Enlace "Cancelar mi visita" (correo de confirmación y pantalla final de la reserva) */}
            <Route path="reservar/cancelar/:token" element={<CancelVisitPage />} />
            {/* Sin enlace: explica cómo cancelar (antes se cancelaba con código + documento) */}
            <Route path="reservar/cancelar" element={<CancelBookingPage />} />
            <Route path="reservar/privacidad" element={<PrivacyPage />} />
            {/* Recuperar contraseña (sin sesión) */}
            <Route path="olvide-contrasena" element={<ForgotPasswordPage />} />
            <Route path="restablecer-contrasena" element={<ResetPasswordPage />} />

            <Route element={<GuestOnly />}>
              <Route path="/login" element={<LoginPage />} />
            </Route>

            <Route element={<RequireAuth />}>
              {/* La hoja para imprimir ahora es un PDF (desde Pastillero) */}
              <Route path="pastillero/imprimir" element={<Navigate to="/pastillero" replace />} />

              <Route element={<AppLayout />}>
                <Route index element={<Navigate to="/residentes" replace />} />
                <Route path="residentes" element={<ResidentsPage />} />
                <Route path="residentes/:id" element={<ResidentDetailPage />} />
                {/* Ficha del turno en curso, o una ficha específica (editable mientras dure su turno) */}
                <Route path="residentes/:id/ficha" element={<DailyLogFormPage />} />
                <Route path="residentes/:id/ficha/nueva" element={<Navigate to=".." relative="path" replace />} />
                <Route path="residentes/:id/ficha/:logId" element={<DailyLogFormPage />} />
                <Route path="medicacion" element={<MedicationRoundsPage />} />
                <Route path="pastillero" element={<PillboxPage />} />
                {/* Visitas = agenda por bloques (reservas de familias + agendadas por el equipo) */}
                <Route path="visitas" element={<BookingsPage />} />
                <Route path="reservas" element={<Navigate to="/visitas" replace />} />
                <Route path="configuracion" element={<SettingsPage />} />
                {/* Todos los roles; a las cuidadoras la API solo les entrega el reporte del turno noche */}
                <Route path="reportes" element={<DailyReportsPage />} />

                {/* Informe de Dirección Técnica: Dirección Técnica y administración */}
                <Route element={<RequireRole roles={[ROLES.ADMIN, ROLES.DIRECCION_TECNICA]} />}>
                  <Route path="reportes/direccion-tecnica/nuevo" element={<DtReportFormPage />} />
                  <Route path="reportes/direccion-tecnica/:id" element={<DtReportPage />} />
                  <Route path="reportes/direccion-tecnica/:id/editar" element={<DtReportFormPage />} />
                </Route>
                {/* Panel de Control: resúmenes, solo ADMIN y SOPORTE (Dirección Técnica no) */}
                <Route element={<RequireRole roles={[ROLES.ADMIN]} strict />}>
                  <Route path="panel" element={<ControlPanelPage />} />
                  <Route path="reportes/direccion-tecnica/resumen" element={<Navigate to="/panel" replace />} />
                </Route>

                <Route element={<RequireRole roles={[ROLES.ADMIN]} />}>
                  <Route path="usuarios" element={<UsersPage />} />
                  <Route path="apoderados" element={<GuardiansPage />} />
                </Route>

                <Route element={<RequireRole roles={[ROLES.SOPORTE]} />}>
                  <Route path="soporte" element={<SupportPage />} />
                </Route>

                <Route path="403" element={<ForbiddenPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
        </RouteErrorBoundary>
      </AuthProvider>
      </AppConfigProvider>
    </BrowserRouter>
  );
}

/** Si una pantalla falla al mostrarse, ofrece recargar en vez de dejar la app en blanco. */
function RouteErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return (
    <AppErrorBoundary resetKey={pathname} fullScreen>
      {children}
    </AppErrorBoundary>
  );
}
