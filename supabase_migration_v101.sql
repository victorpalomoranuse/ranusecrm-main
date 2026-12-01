-- v101: DealMakerIA (setter con IA) conectado al CRM. Cada lead de DealMakerIA se pega a su ficha
-- de Métricas, y los mensajes se cuentan por día para medir cuánto se escribe y cuánto se responde.

ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS dm_lead_id text UNIQUE;          -- id del lead en DealMakerIA
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS dm_estado text;                  -- estado tal cual lo tiene DealMakerIA
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS dm_mensajes_equipo int NOT NULL DEFAULT 0;  -- mensajes nuestros (IA o equipo)
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS dm_mensajes_lead int NOT NULL DEFAULT 0;    -- mensajes del lead
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS dm_primer_mensaje timestamptz;
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS dm_ultimo_mensaje timestamptz;
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS dm_quien_empezo text;           -- lead | nosotros

-- Mensajes por día y canal: enviados (nosotros) y recibidos (leads).
CREATE TABLE IF NOT EXISTS public.actividad_mensajes (
  fecha date NOT NULL,
  canal text NOT NULL,
  enviados int NOT NULL DEFAULT 0,
  recibidos int NOT NULL DEFAULT 0,
  PRIMARY KEY (fecha, canal)
);

-- Por dónde va cada sincronización (el cursor de DealMakerIA).
CREATE TABLE IF NOT EXISTS public.sync_estado (
  clave text PRIMARY KEY,
  valor text,
  updated_at timestamptz DEFAULT now()
);
