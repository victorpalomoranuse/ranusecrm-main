import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requireAdminSuperior, requirePermission } from '../middleware/auth.middleware.js';

const router = express.Router();
const requireFinanzas = requirePermission('finanzas');

const TIPOS_VALIDOS = ['ingreso', 'gasto'];

/**
 * GET /api/finanzas
 * Lista movimientos (opcionalmente filtrados por mes 'YYYY-MM' o tipo).
 */

// ───────────── Gastos clasificados: fijos y variables ─────────────
// Sin tabla nueva: las reglas se guardan en sync_estado ('gastos_reglas'). La clasificación se calcula al vuelo y no modifica los movimientos.
const NATURALEZA_CAT = { 'Nóminas': 'fijo', 'Alquiler': 'fijo', 'Software': 'fijo', 'Fiscal': 'fijo', 'Materiales': 'variable', 'Marketing': 'variable', 'Comisiones': 'variable', 'Viajes': 'variable', 'Devolución': 'variable', 'Otros': 'variable' };
// Solo se aplican a los movimientos que están en «Otros»
const PALABRAS_DEFECTO = [
  ['gasolina', 'Viajes', 'variable'], ['petroprix', 'Viajes', 'variable'], ['hotel', 'Viajes', 'variable'], ['hostal', 'Viajes', 'variable'], ['booking', 'Viajes', 'variable'], ['edreams', 'Viajes', 'variable'], ['iryo', 'Viajes', 'variable'], ['restaurante', 'Viajes', 'variable'], ['resturante', 'Viajes', 'variable'], ['comida', 'Viajes', 'variable'],
  ['autónomo', 'Fiscal', 'fijo'], ['autonomo', 'Fiscal', 'fijo'], ['despacho', 'Alquiler', 'fijo'],
  ['anthropic', 'Software', 'fijo'], ['openai', 'Software', 'fijo'], ['chatgpt', 'Software', 'fijo'], ['claude', 'Software', 'fijo'], ['ionos', 'Software', 'fijo'], ['canva', 'Software', 'fijo'], ['rayon', 'Software', 'fijo'],
].map(([texto, categoria, naturaleza]) => ({ texto, categoria, naturaleza }));

async function cargarReglasGastos() {
  const { data } = await supabase.from('sync_estado').select('valor').eq('clave', 'gastos_reglas').maybeSingle();
  let g = {}; try { g = data?.valor ? JSON.parse(data.valor) : {}; } catch { g = {}; }
  const nat = x => (x === 'fijo' || x === 'variable' ? x : null);
  const categorias = {};
  Object.entries(g.categorias || {}).forEach(([k, v]) => { if (nat(v)) categorias[String(k).slice(0, 40)] = v; });
  const palabras = (Array.isArray(g.palabras) ? g.palabras : []).slice(0, 300).map(p => ({ texto: String(p?.texto || '').toLowerCase().trim().slice(0, 60), categoria: String(p?.categoria || '').trim().slice(0, 40), naturaleza: nat(p?.naturaleza) })).filter(p => p.texto && p.categoria && p.naturaleza);
  return { categorias, palabras };
}
// concepto sin números ni prefijos, para agrupar «compra anthropic ireland» con «anthropic ireland»
const claveConcepto = c => String(c || '').toLowerCase().replace(/[0-9.,€/]+/g, ' ').replace(/^(compra|pago móvil|pago movil|compra internet)\s+/, '').replace(/\s+/g, ' ').trim().slice(0, 34) || '(sin concepto)';

function clasificaGasto(m, reglas) {
  const concepto = String(m.concepto || '').toLowerCase();
  const propia = reglas.palabras.find(p => concepto.includes(p.texto));
  if (propia) return { categoria: propia.categoria, naturaleza: propia.naturaleza, porRegla: true };
  const cat = m.categoria || 'Otros';
  if (cat === 'Otros') {
    const d = PALABRAS_DEFECTO.find(p => concepto.includes(p.texto));
    if (d) return { categoria: d.categoria, naturaleza: reglas.categorias[d.categoria] || d.naturaleza, porRegla: true };
  }
  return { categoria: cat, naturaleza: reglas.categorias[cat] || NATURALEZA_CAT[cat] || 'variable', porRegla: false };
}


// ───────────── Cuenta de resultados sencilla: lo que me queda antes de impuestos ─────────────
// Movimientos de dinero entre cuentas (no son ingreso ni gasto real): se dejan fuera del cálculo y se muestran aparte.
const TRASPASOS = ['liquidación tarjeta', 'liquidacion tarjeta', 'tarjeta crédito', 'tarjeta credito', 'retirada efectivo', 'cajero', 'transferencia a victor', 'coinbase', 'criptomonedas'];
const esTraspaso = m => { const c = String(m.concepto || '').toLowerCase(); return TRASPASOS.some(t => c.includes(t)); };
const LINEA = { Materiales: 'costes', Comisiones: 'equipo', 'Nóminas': 'equipo', Software: 'fijos', Alquiler: 'fijos', Marketing: 'ads', Fiscal: 'fijos' };
// Los importes se apuntan sin IVA, así que lo que se paga a Hacienda de IVA y de retenciones de otros no es gasto de la empresa:
// se deja fuera, como los traspasos. Solo el impuesto sobre el beneficio (IRPF, pagos a cuenta, sociedades) va debajo del EBITDA.
// La cuota de autónomo y la gestoría son gastos fijos.
const PASO_HACIENDA = ['iva', 'retenciones', 'modelo 303', 'modelo 111', 'modelo 115', 'modelo 349'];
const IMPUESTO_BENEFICIO = ['irpf', 'modelo 130', 'pago fraccionado', 'renta', 'impuesto sobre sociedades', 'modelo 200', 'modelo 202'];
const tieneAlguna = (m, lista) => { const c = ' ' + String(m.concepto || '').toLowerCase() + ' '; return lista.some(t => new RegExp('(^|[^a-záéíóúñ])' + t + '([^a-záéíóúñ]|$)').test(c)); };
const tipoFiscal = (m, cat) => cat !== 'Fiscal' ? null : tieneAlguna(m, PASO_HACIENDA) ? 'iva' : tieneAlguna(m, IMPUESTO_BENEFICIO) ? 'renta' : null;

router.get('/resultado', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const año = Number(req.query.año) || new Date().getFullYear();
    const { data, error } = await supabase.from('finanzas_movimientos').select('tipo, categoria, concepto, monto, fecha').gte('fecha', año + '-01-01').lte('fecha', año + '-12-31').limit(20000);
    if (error) throw error;
    const reglas = await cargarReglasGastos();
    const L = { ingresos: 0, costes: 0, equipo: 0, fijos: 0, ads: 0, otros: 0, impuestos: 0 };
    let traspasos = 0, nTraspasos = 0, hacienda = 0, nHacienda = 0;
    const porMes = Array.from({ length: 12 }, () => ({ ingresos: 0, ebitda: 0 }));
    for (const m of data) {
      const monto = Number(m.monto) || 0, mes = Number(m.fecha.slice(5, 7)) - 1;
      if (esTraspaso(m)) { traspasos += m.tipo === 'gasto' ? monto : -monto; nTraspasos++; continue; }
      if (m.tipo === 'ingreso') { L.ingresos += monto; porMes[mes].ingresos += monto; porMes[mes].ebitda += monto; continue; }
      if (m.tipo !== 'gasto') continue;
      const c = clasificaGasto(m, reglas);
      const fiscal = tipoFiscal(m, c.categoria);
      if (fiscal === 'iva') { hacienda += monto; nHacienda++; continue; }
      const linea = fiscal === 'renta' ? 'impuestos' : (LINEA[c.categoria] || 'otros');
      L[linea] += monto;
      if (linea !== 'impuestos') porMes[mes].ebitda -= monto;
    }
    const margenBruto = L.ingresos - L.costes;
    const ebitda = margenBruto - L.equipo - L.fijos - L.ads - L.otros;
    res.json({ año, ...L, margenBruto, ebitda, neto: ebitda - L.impuestos, traspasos, nTraspasos, hacienda, nHacienda, porMes });
  } catch (error) {
    console.error('Error en la cuenta de resultados:', error);
    res.status(500).json({ error: 'Error al calcular el resultado' });
  }
});

/**
 * GET /api/finanzas/clasificacion?año=2026
 */
router.get('/clasificacion', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const año = Number(req.query.año) || new Date().getFullYear();
    const { data, error } = await supabase.from('finanzas_movimientos').select('tipo, categoria, concepto, monto, fecha').gte('fecha', año + '-01-01').lte('fecha', año + '-12-31').limit(20000);
    if (error) throw error;
    const reglas = await cargarReglasGastos();
    const hoy = new Date(); const mesesTranscurridos = año < hoy.getFullYear() ? 12 : año > hoy.getFullYear() ? 0 : hoy.getMonth() + 1;
    let ingresos = 0, fijo = 0, variable = 0;
    const porCategoria = {}, mensual = Array.from({ length: 12 }, () => ({ fijo: 0, variable: 0, ingresos: 0 })), conceptosFijos = {}, conceptosVariables = {}, sinClasificar = {};
    for (const m of data) {
      const monto = Number(m.monto) || 0, mes = Number(m.fecha.slice(5, 7)) - 1;
      if (m.tipo === 'ingreso') { ingresos += monto; mensual[mes].ingresos += monto; continue; }
      if (m.tipo !== 'gasto') continue;
      const c = clasificaGasto(m, reglas);
      if (tipoFiscal(m, c.categoria)) continue; // IVA, retenciones e impuesto sobre el beneficio no son gasto de funcionamiento
      porCategoria[c.categoria] = porCategoria[c.categoria] || { categoria: c.categoria, naturaleza: reglas.categorias[c.categoria] || NATURALEZA_CAT[c.categoria] || 'variable', fijo: 0, variable: 0, n: 0 };
      porCategoria[c.categoria][c.naturaleza] += monto; porCategoria[c.categoria].n++;
      mensual[mes][c.naturaleza] += monto;
      if (c.naturaleza === 'fijo') fijo += monto; else variable += monto;
      const k = claveConcepto(m.concepto), lista = c.naturaleza === 'fijo' ? conceptosFijos : conceptosVariables;
      lista[k] = lista[k] || { concepto: k, categoria: c.categoria, total: 0, n: 0 }; lista[k].total += monto; lista[k].n++;
      if (!c.porRegla && c.categoria === 'Otros') { sinClasificar[k] = sinClasificar[k] || { concepto: k, total: 0, n: 0 }; sinClasificar[k].total += monto; sinClasificar[k].n++; }
    }
    const top = (o, n) => Object.values(o).sort((a, b) => b.total - a.total).slice(0, n).map(x => ({ ...x, total: Math.round(x.total * 100) / 100 }));
    const ratioVariable = ingresos > 0 ? variable / ingresos : null;
    const fijoMes = mesesTranscurridos > 0 ? fijo / mesesTranscurridos : 0;
    res.json({
      año, mesesTranscurridos, ingresos, fijo, variable, beneficio: ingresos - fijo - variable,
      fijoMes, ratioVariable,
      puntoEquilibrioMes: ratioVariable != null && ratioVariable < 1 ? fijoMes / (1 - ratioVariable) : null,
      ingresosMes: mesesTranscurridos > 0 ? ingresos / mesesTranscurridos : 0,
      porCategoria: Object.values(porCategoria).sort((a, b) => (b.fijo + b.variable) - (a.fijo + a.variable)),
      mensual, topFijos: top(conceptosFijos, 10), topVariables: top(conceptosVariables, 10), sinClasificar: top(sinClasificar, 25),
      reglas, categoriasPosibles: [...new Set([...Object.keys(NATURALEZA_CAT), ...Object.keys(porCategoria)])],
    });
  } catch (error) {
    console.error('Error al clasificar los gastos:', error);
    res.status(500).json({ error: 'Error al clasificar los gastos' });
  }
});

/**
 * PUT /api/finanzas/clasificacion-reglas  Body: { categorias: {cat: 'fijo'|'variable'}, palabras: [{texto, categoria, naturaleza}] }
 */
router.put('/clasificacion-reglas', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const limpio = req.body || {};
    const guardar = JSON.stringify({ categorias: limpio.categorias || {}, palabras: limpio.palabras || [] });
    const { error } = await supabase.from('sync_estado').upsert({ clave: 'gastos_reglas', valor: guardar, updated_at: new Date().toISOString() }, { onConflict: 'clave' });
    if (error) throw error;
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Error al guardar las reglas' });
  }
});

router.get('/', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    let query = supabase
      .from('finanzas_movimientos')
      .select('*, ventas(nombre)')
      .order('fecha', { ascending: false });

    if (req.query.tipo && TIPOS_VALIDOS.includes(req.query.tipo)) {
      query = query.eq('tipo', req.query.tipo);
    }
    if (req.query.mes) {
      const [y, m] = req.query.mes.split('-');
      if (y && m) {
        const desde = `${y}-${m}-01`;
        const hasta = new Date(Number(y), Number(m), 0).toISOString().slice(0, 10); // último día del mes
        query = query.gte('fecha', desde).lte('fecha', hasta);
      }
    }
    if (req.query.beneficiario) {
      query = query.eq('beneficiario', req.query.beneficiario);
    }

    const { data: movimientos, error } = await query;
    if (error) throw error;

    res.json({ movimientos });
  } catch (error) {
    console.error('Error al listar movimientos:', error);
    res.status(500).json({ error: 'Error al listar movimientos' });
  }
});

/**
 * GET /api/finanzas/resumen
 * Caja total (todos los movimientos) + desglose mensual e ingresos/gastos por categoría.
 */
router.get('/resumen', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const { data: movimientos, error } = await supabase
      .from('finanzas_movimientos')
      .select('*')
      .order('fecha', { ascending: true });

    if (error) throw error;

    const ingresosTotales = movimientos.filter(m => m.tipo === 'ingreso').reduce((s, m) => s + Number(m.monto), 0);
    const gastosTotales   = movimientos.filter(m => m.tipo === 'gasto').reduce((s, m) => s + Number(m.monto), 0);
    const caja = ingresosTotales - gastosTotales;

    const porMes = {};
    movimientos.forEach(m => {
      const mes = m.fecha.slice(0, 7); // YYYY-MM
      if (!porMes[mes]) porMes[mes] = { mes, ingresos: 0, gastos: 0, balance: 0 };
      if (m.tipo === 'ingreso') porMes[mes].ingresos += Number(m.monto);
      else porMes[mes].gastos += Number(m.monto);
      porMes[mes].balance = porMes[mes].ingresos - porMes[mes].gastos;
    });

    const porCategoriaGasto = {};
    movimientos.filter(m => m.tipo === 'gasto').forEach(m => {
      const c = m.categoria || 'otros';
      porCategoriaGasto[c] = (porCategoriaGasto[c] || 0) + Number(m.monto);
    });

    const porCategoriaIngreso = {};
    movimientos.filter(m => m.tipo === 'ingreso').forEach(m => {
      const c = m.categoria || 'otros';
      porCategoriaIngreso[c] = (porCategoriaIngreso[c] || 0) + Number(m.monto);
    });

    res.json({
      ingresosTotales,
      gastosTotales,
      caja,
      porMes: Object.values(porMes).sort((a, b) => b.mes.localeCompare(a.mes)),
      porCategoriaGasto,
      porCategoriaIngreso,
    });
  } catch (error) {
    console.error('Error al calcular resumen financiero:', error);
    res.status(500).json({ error: 'Error al calcular resumen financiero' });
  }
});

/**
 * POST /api/finanzas
 * Crea un movimiento (ingreso o gasto), opcionalmente enlazado a una Venta.
 */
router.post('/', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const { tipo, categoria, concepto, monto, fecha, metodo_pago, venta_id, beneficiario, notas, proveedor } = req.body;

    if (!TIPOS_VALIDOS.includes(tipo)) return res.status(400).json({ error: 'Tipo inválido (ingreso o gasto)' });
    if (!categoria?.trim()) return res.status(400).json({ error: 'La categoría es requerida' });
    if (!concepto?.trim()) return res.status(400).json({ error: 'El concepto es requerido' });
    if (monto === undefined || isNaN(parseFloat(monto)) || parseFloat(monto) < 0) {
      return res.status(400).json({ error: 'El monto debe ser un número válido' });
    }

    const { data, error } = await supabase
      .from('finanzas_movimientos')
      .insert({
        tipo,
        categoria: categoria.trim(),
        concepto: concepto.trim(),
        monto: parseFloat(monto),
        fecha: fecha || new Date().toISOString().slice(0, 10),
        metodo_pago: metodo_pago?.trim() || null,
        venta_id: venta_id || null,
        beneficiario: beneficiario?.trim() || null,
        notas: notas?.trim() || null,
        proveedor: proveedor?.trim() || null,
        created_by: req.user.id,
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json({ message: 'Movimiento registrado', movimiento: data });
  } catch (error) {
    console.error('Error al crear movimiento:', error);
    res.status(500).json({ error: 'Error al crear movimiento', detalle: error.message });
  }
});

router.put('/:id', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const updates = { ...req.body };
    delete updates.id;
    delete updates.created_at;
    delete updates.created_by;

    if (updates.tipo !== undefined && !TIPOS_VALIDOS.includes(updates.tipo)) delete updates.tipo;
    if (updates.monto !== undefined) updates.monto = parseFloat(updates.monto);
    if (updates.categoria !== undefined) updates.categoria = updates.categoria?.trim() || null;
    if (updates.concepto !== undefined) updates.concepto = updates.concepto?.trim() || null;
    if (updates.metodo_pago !== undefined) updates.metodo_pago = updates.metodo_pago?.trim() || null;
    if (updates.notas !== undefined) updates.notas = updates.notas?.trim() || null;
    if (updates.venta_id !== undefined) updates.venta_id = updates.venta_id || null;
    if (updates.beneficiario !== undefined) updates.beneficiario = updates.beneficiario?.trim() || null;
    if (updates.proveedor !== undefined) updates.proveedor = updates.proveedor?.trim() || null;

    const { data, error } = await supabase
      .from('finanzas_movimientos')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;
    res.json({ message: 'Movimiento actualizado', movimiento: data });
  } catch (error) {
    console.error('Error al actualizar movimiento:', error);
    res.status(500).json({ error: 'Error al actualizar movimiento', detalle: error.message });
  }
});

router.delete('/:id', authenticateToken, requireAdminSuperior, async (req, res) => {
  try {
    const { error } = await supabase.from('finanzas_movimientos').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Movimiento eliminado' });
  } catch (error) {
    console.error('Error al eliminar movimiento:', error);
    res.status(500).json({ error: 'Error al eliminar movimiento' });
  }
});

export default router;
