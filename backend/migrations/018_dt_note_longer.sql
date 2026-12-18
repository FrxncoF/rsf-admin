-- =====================================================================
-- 018 · Informe de Dirección Técnica: observación general más larga
--
--  · De 300 a 2000 caracteres (pedido de Dirección Técnica: quedaba corta).
-- =====================================================================
ALTER TABLE dt_reports ALTER COLUMN note TYPE VARCHAR(2000);
