-- =====================================================================
-- 017 · Rol DIRECCION_TECNICA e Informe de Dirección Técnica
--
--  · user_role DIRECCION_TECNICA: todo lo de una ENCARGADA (cuidadora + Reportes
--    Diarios) y además el Informe de Dirección Técnica. Va bajo ADMIN: no ve UF,
--    pagos, RUT, Apoderados ni Usuarios.
--  · dt_reports: una visita/supervisión de la Directora Técnica, con datos
--    estructurados (no un párrafo): sede, horario, tipos de visita, conteos de
--    personal y residentes, y el estado de cada área revisada.
--    Borrador → firmado (queda cerrado; solo ADMIN/SOPORTE lo corrige).
--  · dt_findings: hallazgos y compromisos de cada visita (qué, responsable,
--    plazo y estado). El estado se puede actualizar después de firmar.
--  · Lo crean DIRECCION_TECNICA, ADMIN y SOPORTE (se controla en la API).
-- =====================================================================

ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'DIRECCION_TECNICA';

CREATE TABLE dt_reports (
  id                 UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  folio              INTEGER       GENERATED ALWAYS AS IDENTITY UNIQUE,
  site_id            SMALLINT      NOT NULL REFERENCES sites (id) ON DELETE RESTRICT,
  visit_date         DATE          NOT NULL,
  time_in            TIME          NOT NULL,
  time_out           TIME          NOT NULL,
  visit_types        TEXT[]        NOT NULL DEFAULT '{}',
  -- { "cuidadoras": 4, "tens": 1, ... } (ver dtReports.constants.js)
  counts             JSONB         NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(counts) = 'object'),
  -- { "banos_residentes": "ok" | "obs" | "nc" | "na", ... }
  checklist          JSONB         NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(checklist) = 'object'),
  note               VARCHAR(300),
  status             VARCHAR(10)   NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SIGNED')),
  signer_run         VARCHAR(12),
  signer_profession  VARCHAR(80),
  signed_by          UUID          REFERENCES users (id),
  signed_at          TIMESTAMPTZ,
  created_by         UUID          NOT NULL REFERENCES users (id),
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_by         UUID          REFERENCES users (id),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),

  CONSTRAINT dt_reports_time_order CHECK (time_out > time_in),
  CONSTRAINT dt_reports_signed CHECK ((status = 'SIGNED') = (signed_at IS NOT NULL))
);

CREATE INDEX idx_dt_reports_date ON dt_reports (visit_date DESC, site_id);

CREATE TABLE dt_findings (
  id           UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id    UUID          NOT NULL REFERENCES dt_reports (id) ON DELETE CASCADE,
  position     SMALLINT      NOT NULL DEFAULT 0,
  area         VARCHAR(30)   NOT NULL,
  description  VARCHAR(160)  NOT NULL CHECK (btrim(description) <> ''),
  responsible  VARCHAR(80),
  due_date     DATE,
  status       VARCHAR(10)   NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RESOLVED')),
  resolved_by  UUID          REFERENCES users (id),
  resolved_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX idx_dt_findings_report ON dt_findings (report_id, position);
CREATE INDEX idx_dt_findings_pending ON dt_findings (status, due_date);
