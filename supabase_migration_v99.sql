-- v99: un solo embudo comercial (Métricas = setting_leads) con origen de cada lead,
-- ventas enlazadas al lead y llamadas de Fathom guardadas y pegadas a su lead.

-- 1) Lead: de dónde viene y datos que antes solo estaban en Leads antiguo / la hoja de Hernán
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS origen text NOT NULL DEFAULT 'inbound';   -- inbound (nos escriben / Ads) | outbound (prospección)
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS legacy_lead_id uuid UNIQUE;               -- id en la tabla leads (Leads antiguo) si vino de ahí
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS fecha_respuesta timestamptz;              -- cuándo contestó (prospección)
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS objecion text;
ALTER TABLE public.setting_leads ADD COLUMN IF NOT EXISTS proximo_paso text;
CREATE INDEX IF NOT EXISTS idx_setting_leads_origen ON public.setting_leads(origen);

-- 2) Venta enlazada al lead del embudo (el canal sale del lead)
ALTER TABLE public.ventas ADD COLUMN IF NOT EXISTS setting_lead_id uuid REFERENCES public.setting_leads(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ventas_setting_lead ON public.ventas(setting_lead_id);

-- 3) Llamadas grabadas (Fathom), una fila por grabación
CREATE TABLE IF NOT EXISTS public.llamadas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fathom_id text UNIQUE,
  setting_lead_id uuid REFERENCES public.setting_leads(id) ON DELETE SET NULL,
  fecha timestamptz NOT NULL,
  titulo text,
  url text,
  grabado_por text,
  invitados jsonb DEFAULT '[]'::jsonb,
  resumen text,
  tipo text NOT NULL DEFAULT 'venta',   -- venta | interna | proveedor (las que no son con clientes no cuentan)
  enlazada_a_mano boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_llamadas_lead ON public.llamadas(setting_lead_id);
CREATE INDEX IF NOT EXISTS idx_llamadas_fecha ON public.llamadas(fecha);
