-- v104 · Marca de «deportista de élite» en cada venta, para contar en el plan de objetivos
-- cuántos deportistas de élite se consiguen como clientes (escenarios mínimo / objetivo / excelente).
-- Se puede ejecutar más de una vez sin problema.
ALTER TABLE public.ventas ADD COLUMN IF NOT EXISTS deportista_elite boolean NOT NULL DEFAULT false;
