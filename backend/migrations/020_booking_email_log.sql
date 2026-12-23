-- =====================================================================
-- Registro de correos de visitas (Soporte → Correos)
--  · Una fila por cada correo: se crea ANTES de enviar (PENDING) y se actualiza al terminar
--    (SENT / FAILED). Así un envío que se corta (reinicio, despliegue) queda a la vista y el
--    backend lo reintenta al arrancar si la visita todavía no ocurre.
--  · attempts: intentos contra Zoho (incluye reintentos por límite 429).
--  · origin: AUTO (al reservar / confirmar / anular / cancelar), RESEND (Soporte),
--    RECOVERY (reintento automático al arrancar).
--  · visit_bookings.email_kind / email_sent_at / email_error se siguen actualizando con el
--    último correo (lo usa el aviso de la reserva en Visitas).
--  · to_email se borra a los 12 meses (igual que los datos de la reserva).
-- =====================================================================

CREATE TABLE booking_emails (
  id            BIGINT        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id    UUID          NOT NULL REFERENCES visit_bookings (id) ON DELETE CASCADE,
  kind          VARCHAR(16)   NOT NULL CHECK (kind IN ('CONFIRMED_AUTO', 'CONFIRMED_TEAM', 'REJECTED', 'CANCELLED')),
  to_email      VARCHAR(160),
  subject       VARCHAR(200),
  status        VARCHAR(10)   NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  mode          VARCHAR(10),
  attempts      SMALLINT      NOT NULL DEFAULT 0,
  error         VARCHAR(300),
  origin        VARCHAR(10)   NOT NULL DEFAULT 'AUTO' CHECK (origin IN ('AUTO', 'RESEND', 'RECOVERY')),
  requested_by  UUID          REFERENCES users (id),
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  sent_at       TIMESTAMPTZ
);

CREATE INDEX idx_booking_emails_created ON booking_emails (created_at DESC);
CREATE INDEX idx_booking_emails_booking ON booking_emails (booking_id, created_at DESC);
CREATE INDEX idx_booking_emails_open ON booking_emails (status, created_at) WHERE status <> 'SENT';

-- Lo que ya se había enviado (o fallado) con la versión anterior: queda como historial
INSERT INTO booking_emails (booking_id, kind, to_email, status, attempts, error, created_at, updated_at, sent_at)
SELECT id, email_kind, email,
       CASE WHEN email_sent_at IS NOT NULL THEN 'SENT' ELSE 'FAILED' END,
       1, email_error,
       COALESCE(email_sent_at, reviewed_at, created_at), COALESCE(email_sent_at, reviewed_at, created_at), email_sent_at
  FROM visit_bookings
 WHERE email_kind IS NOT NULL;
