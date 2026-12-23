-- =====================================================================
-- Reservas de visitas: correos de seguimiento y enlace personal
--  · email: a dónde se avisa. Apoderado registrado → se copia el de su ficha;
--    visitante no registrado → lo escribe en /reservar (se anonimiza a los 12 meses).
--  · El enlace "Cancelar mi visita" (/reservar/cancelar/<id>.<firma>) se firma con HMAC:
--    no se guarda nada en la BD y reemplaza a la cancelación por código + documento.
--  · email_kind / email_sent_at / email_error: último correo enviado (o el error), para
--    que el equipo vea en Visitas si el aviso llegó a salir.
--      CONFIRMED_AUTO  confirmada al reservar (apoderado registrado + su residente)
--      CONFIRMED_TEAM  confirmada por el equipo
--      REJECTED        anulada por el equipo
--      CANCELLED       cancelada por la propia familia (comprobante)
-- =====================================================================

ALTER TABLE visit_bookings
  ADD COLUMN email          VARCHAR(160),
  ADD COLUMN email_kind     VARCHAR(16) CHECK (email_kind IN ('CONFIRMED_AUTO', 'CONFIRMED_TEAM', 'REJECTED', 'CANCELLED')),
  ADD COLUMN email_sent_at  TIMESTAMPTZ,
  ADD COLUMN email_error    VARCHAR(300);

-- Dirección de cada sede: va en los correos y en el evento "Agregar a Google Calendar".
-- Se completa en Soporte → Reservas.
ALTER TABLE sites ADD COLUMN address VARCHAR(200);
