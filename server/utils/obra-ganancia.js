// Ganancia de una obra por partidas del presupuesto aprobado: lo vendido al cliente, el coste previsto y el coste real que se va metiendo.
// Mientras una partida no tiene coste real, cuenta el previsto. Importes sin IVA, como el presupuesto.
// Mismo criterio de precios que computeTotals() de budgets.routes.js (dto. de partida, dto. global y honorarios de diseño).
const num = v => parseFloat(v) || 0;
const enPvp = i => (i.pricing_mode || 'margin') === 'pvp';
const cantidad = i => num(i.quantity) || 1;
const costePrevisto = i => (enPvp(i) ? num(i.pvp_ref) * (1 - num(i.purchase_dto) / 100) : num(i.unit_cost)) * cantidad(i);
const ventaLinea = i => (enPvp(i) ? num(i.pvp_ref) * (1 - num(i.discount_pct) / 100) : num(i.unit_price)) * cantidad(i);

export function gananciaDeObra(budget, items, extras) {
  const global = num(budget.global_discount_pct) / 100;
  const ordenados = [...(items || [])].sort((a, b) => num(a.display_order) - num(b.display_order));
  let capitulo = '';
  const partidas = [];
  for (const i of ordenados) {
    if (i.is_chapter_header) { capitulo = i.name || ''; continue; }
    const bruto = ventaLinea(i), venta = enPvp(i) && num(i.discount_pct) > 0 ? bruto : bruto * (1 - global);
    const real = i.coste_real === null || i.coste_real === undefined ? null : num(i.coste_real);
    partidas.push({ id: i.id, nombre: i.name || 'Partida', capitulo, proveedor: i.provider?.trim() || i.brand?.trim() || '', cantidad: cantidad(i), unidad: i.unit || 'ud', venta, previsto: costePrevisto(i), real });
  }
  const rev = (items || []).reduce((s, i) => s + ventaLinea(i), 0);
  const v = num(budget.design_fee_value);
  const fee = budget.design_fee_type === 'flat' ? v : budget.design_fee_type === 'percentage' ? rev * v / 100 : budget.design_fee_type === 'hourly' ? num(budget.design_hours) * v : 0;
  const honorarios = fee * (1 - global);

  const suma = (lista, f) => lista.reduce((s, x) => s + f(x), 0);
  const ventaPresupuesto = suma(partidas, p => p.venta) + honorarios;
  const costePrev = suma(partidas, p => p.previsto);
  const ex = (extras || []).map(e => ({ id: e.id, concepto: e.concepto, coste: num(e.coste), venta: num(e.venta) }));
  const ventaTotal = ventaPresupuesto + suma(ex, e => e.venta);
  const costeReal = suma(partidas, p => p.real ?? p.previsto) + suma(ex, e => e.coste);
  return {
    partidas, extras: ex, honorarios,
    // orden propio de esta tabla (no cambia el del presupuesto que ve el cliente)
    orden: Array.isArray(budget.obra_orden) ? budget.obra_orden : [], puedeOrdenar: budget.obra_orden !== undefined,
    ventaPresupuesto, ventaTotal,
    costePrevisto: costePrev, costeReal,
    gananciaPrevista: ventaPresupuesto - costePrev,
    gananciaReal: ventaTotal - costeReal,
    conCosteReal: partidas.filter(p => p.real !== null).length,
  };
}
