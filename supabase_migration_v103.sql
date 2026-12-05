-- v103 · Orden propio de las líneas en la tabla de beneficio (no cambia el presupuesto del cliente).
-- Se puede ejecutar más de una vez sin problema.
ALTER TABLE public.budgets ADD COLUMN IF NOT EXISTS obra_orden jsonb;
