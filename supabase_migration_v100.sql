-- v100: qué se vendió en cada venta, para medir cada línea de negocio por separado.
-- fase_1 (diseño low ticket) | proyecto_completo (interiorismo sin obra) | reforma_montaje | maquinaria | extra
ALTER TABLE public.ventas ADD COLUMN IF NOT EXISTS categoria text;
CREATE INDEX IF NOT EXISTS idx_ventas_categoria ON public.ventas(categoria);
