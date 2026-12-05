-- v102 · Relación de obra: coste real por partida del presupuesto aprobado y extras fuera de presupuesto.
-- Se puede ejecutar más de una vez sin problema. No cambia ni borra ningún dato existente.
ALTER TABLE public.budget_items ADD COLUMN IF NOT EXISTS coste_real numeric;

CREATE TABLE IF NOT EXISTS public.obra_extras (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  budget_id uuid NOT NULL REFERENCES public.budgets(id) ON DELETE CASCADE,
  concepto text NOT NULL,
  coste numeric NOT NULL DEFAULT 0,
  venta numeric NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
-- Solo el servidor (clave de servicio) puede leer o escribir
ALTER TABLE public.obra_extras ENABLE ROW LEVEL SECURITY;
