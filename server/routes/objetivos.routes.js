import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requirePermission } from '../middleware/auth.middleware.js';

const router = express.Router();
const requireFinanzas = requirePermission('finanzas');

// Lectura del progreso de objetivos: visible para quien tenga 'ventas' o
// 'finanzas' (el equipo comercial ve facturación/objetivo, no gastos ni
// margen — eso sigue exclusivamente bajo 'finanzas').
const requireVentasOFinanzas = (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Autenticación requerida' });
  if (req.user.role === 'admin_superior') return next();
  if (req.user.role === 'trabajador' && (req.user.permissions?.ventas === true || req.user.permissions?.finanzas === true)) {
    return next();
  }
  return res.status(403).json({ error: 'Acceso denegado. No tienes permiso para esta sección.' });
};

const TIPOS_PERIODO = ['mes', 'trimestre', 'año'];
const ESCENARIOS = ['pesimista', 'realista', 'optimista'];

// Mismo criterio que ventas.routes.js y comisiones.routes.js: mientras la
// venta sigue abierta, el coste efectivo es el mayor entre lo previsto a
// mano y lo ya gastado de verdad (para no contar como beneficio dinero
// reservado para costes pendientes). Una vez la venta se marca "cerrada",
// se deja la previsión y se usa solo el gasto real definitivo.
function costesEfectivosDe(v, gastosReales) {
  const previsionGastos = v.prevision_gastos != null ? Number(v.prevision_gastos) : null;
  if (v.cerrada) return gastosReales;
  if (previsionGastos != null) return Math.max(previsionGastos, gastosReales);
  if (gastosReales > 0) return gastosReales;
  if (v.tipo_proyecto === 'solo_diseno') return 0;
  return null; // con_ejecucion sin previsión y sin gasto real: desconocido
}

/**
 * GET /api/objetivos?periodo_tipo=mes&año=2026
 * Lista objetivos, opcionalmente filtrados por tipo de periodo y/o año.
 */
router.get('/', authenticateToken, requireVentasOFinanzas, async (req, res) => {
  try {
    let query = supabase.from('objetivos_financieros').select('*').order('periodo', { ascending: true });

    if (req.query.periodo_tipo && TIPOS_PERIODO.includes(req.query.periodo_tipo)) {
      query = query.eq('periodo_tipo', req.query.periodo_tipo);
    }
    if (req.query.año) {
      query = query.like('periodo', `${req.query.año}%`);
    }
    if (req.query.alcance && ['equipo', 'propio'].includes(req.query.alcance)) {
      query = query.eq('alcance', req.query.alcance);
    }

    const { data, error } = await query;
    if (error) throw error;
    res.json({ objetivos: data });
  } catch (error) {
    console.error('Error al listar objetivos:', error);
    res.status(500).json({ error: 'Error al listar objetivos' });
  }
});

/**
 * PUT /api/objetivos
 * Upsert de un objetivo (periodo_tipo + periodo + escenario + alcance es
 * único). Body: { periodo_tipo, periodo, escenario, importe, alcance }
 * alcance: 'equipo' (lo que ve el equipo en Ventas) o 'propio' (solo tú, en Finanzas). Por defecto 'equipo'.
 */
router.put('/', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const { periodo_tipo, periodo, escenario, importe, alcance = 'equipo' } = req.body;

    if (!TIPOS_PERIODO.includes(periodo_tipo)) return res.status(400).json({ error: 'periodo_tipo inválido' });
    if (!periodo?.trim()) return res.status(400).json({ error: 'periodo requerido' });
    if (!ESCENARIOS.includes(escenario)) return res.status(400).json({ error: 'escenario inválido' });
    if (!['equipo', 'propio'].includes(alcance)) return res.status(400).json({ error: 'alcance inválido' });
    if (importe === undefined || isNaN(parseFloat(importe)) || parseFloat(importe) < 0) {
      return res.status(400).json({ error: 'importe inválido' });
    }

    const { data, error } = await supabase
      .from('objetivos_financieros')
      .upsert(
        {
          periodo_tipo,
          periodo: periodo.trim(),
          escenario,
          alcance,
          importe: parseFloat(importe),
          created_by: req.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'periodo_tipo,periodo,escenario,alcance' }
      )
      .select()
      .single();

    if (error) throw error;
    res.json({ message: 'Objetivo guardado', objetivo: data });
  } catch (error) {
    console.error('Error al guardar objetivo:', error);
    res.status(500).json({ error: 'Error al guardar objetivo', detalle: error.message || String(error) });
  }
});

router.delete('/:id', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const { error } = await supabase.from('objetivos_financieros').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Objetivo eliminado' });
  } catch (error) {
    console.error('Error al eliminar objetivo:', error);
    res.status(500).json({ error: 'Error al eliminar objetivo' });
  }
});

// Convierte una fecha 'YYYY-MM-DD' a la clave de periodo correspondiente
function claveDePeriodo(fechaISO, tipo) {
  const [y, m] = fechaISO.slice(0, 7).split('-');
  if (tipo === 'año') return y;
  if (tipo === 'trimestre') return `${y}-Q${Math.ceil(Number(m) / 3)}`;
  return `${y}-${m}`; // mes
}

/**
 * GET /api/objetivos/progreso?periodo_tipo=mes&periodo=2026-08
 * Compara la facturación real (vendida y cobrada) del periodo con los
 * 3 escenarios definidos, y calcula lo que resta para cada uno.
 */
router.get('/progreso', authenticateToken, requireVentasOFinanzas, async (req, res) => {
  try {
    const periodo_tipo = TIPOS_PERIODO.includes(req.query.periodo_tipo) ? req.query.periodo_tipo : 'mes';
    const periodo = req.query.periodo;
    const alcance = ['equipo', 'propio'].includes(req.query.alcance) ? req.query.alcance : 'equipo';
    if (!periodo) return res.status(400).json({ error: 'periodo requerido (ej. 2026-08, 2026-Q3, 2026)' });

    const [{ data: objetivos, error: errObj }, { data: ventas, error: errVentas }, { data: movimientos, error: errMov }, { data: movVenta, error: errMovVenta }] =
      await Promise.all([
        supabase.from('objetivos_financieros').select('*').eq('periodo_tipo', periodo_tipo).eq('periodo', periodo).eq('alcance', alcance),
        supabase.from('ventas').select('id, valor, fecha, tipo_proyecto, prevision_gastos, cerrada'),
        supabase.from('finanzas_movimientos').select('tipo, monto, fecha'),
        supabase.from('finanzas_movimientos').select('venta_id, tipo, monto').not('venta_id', 'is', null),
      ]);
    if (errObj) throw errObj;
    if (errVentas) throw errVentas;
    if (errMov) throw errMov;
    if (errMovVenta) throw errMovVenta;

    // Gasto real ya registrado por venta (para usarlo como suelo del coste,
    // aunque no se haya rellenado "costes previstos" a mano).
    const cobradoPorVenta = {};
    const gastosPorVenta = {};
    (movVenta || []).forEach(m => {
      if (m.tipo === 'ingreso') cobradoPorVenta[m.venta_id] = (cobradoPorVenta[m.venta_id] || 0) + Number(m.monto);
      else gastosPorVenta[m.venta_id] = (gastosPorVenta[m.venta_id] || 0) + Number(m.monto);
    });

    // Facturación VENDIDA: importe de cada venta en la fecha en que se cerró,
    // desglosada entre "limpia" (solo diseño, sin gastos) y "con ejecución"
    let facturacionVendida = 0;
    let facturacionVendidaLimpia = 0;
    let facturacionVendidaEjecucion = 0;
    // BENEFICIO PREVISTO (venta − costes directos, previstos o ya reales, SIN
    // contar gastos operativos de empresa). Esta es la métrica del objetivo
    // que ve el equipo en Ventas: se sabe en el momento de la venta, no hace
    // falta esperar a cobrar ni a que termine el proyecto — pero si ya hay
    // gasto real registrado, ese manda sobre cualquier previsión optimista.
    let beneficioPrevistoPeriodo = 0;
    ventas.forEach(v => {
      if (!v.fecha || claveDePeriodo(v.fecha, periodo_tipo) !== periodo) return;
      const importe = Number(v.valor || 0);
      facturacionVendida += importe;
      if (v.tipo_proyecto === 'con_ejecucion') facturacionVendidaEjecucion += importe;
      else facturacionVendidaLimpia += importe;
      const costes = costesEfectivosDe(v, gastosPorVenta[v.id] || 0);
      if (costes != null) beneficioPrevistoPeriodo += (importe - costes);
    });

    // Facturación COBRADA: ingresos reales registrados en caja durante el periodo
    let facturacionCobrada = 0;
    let gastosPeriodo = 0;
    movimientos.forEach(m => {
      if (claveDePeriodo(m.fecha, periodo_tipo) !== periodo) return;
      if (m.tipo === 'ingreso') facturacionCobrada += Number(m.monto);
      else gastosPeriodo += Number(m.monto);
    });
    const facturacionNeta = facturacionCobrada - gastosPeriodo;

    // BENEFICIO LIMPIO POR VENTA en caja (cobrado − gastos directos, en toda
    // su vida) — solo referencia tuya en Finanzas, no es lo que ve el equipo.
    let beneficioLimpioPorProyecto = 0;
    // BENEFICIO COBRADO (visible al equipo): de cada venta cerrada en el
    // periodo, la parte de lo YA cobrado (hasta hoy) que corresponde a
    // beneficio, según su margen (venta − costes directos, previstos o
    // reales) / venta. Sin coste conocido (ni previsto ni gastado), el
    // margen se considera desconocido (0), nunca 100% por defecto.
    let beneficioCobradoPeriodo = 0;
    ventas.forEach(v => {
      if (!v.fecha || claveDePeriodo(v.fecha, periodo_tipo) !== periodo) return;
      beneficioLimpioPorProyecto += (cobradoPorVenta[v.id] || 0) - (gastosPorVenta[v.id] || 0);

      const valor = Number(v.valor || 0);
      const costes = costesEfectivosDe(v, gastosPorVenta[v.id] || 0);
      const margenPct = valor > 0 && costes != null ? (valor - costes) / valor : 0;
      beneficioCobradoPeriodo += (cobradoPorVenta[v.id] || 0) * margenPct;
    });

    const puedeVerFinanzas = req.user.role === 'admin_superior' || req.user.permissions?.finanzas === true;

    const porEscenario = {};
    ESCENARIOS.forEach(esc => {
      const obj = objetivos.find(o => o.escenario === esc);
      const importeObjetivo = obj ? Number(obj.importe) : null;
      porEscenario[esc] = {
        objetivo: importeObjetivo,
        restaVendido: importeObjetivo !== null ? Math.max(importeObjetivo - facturacionVendida, 0) : null,
        restaCobrado: importeObjetivo !== null ? Math.max(importeObjetivo - facturacionCobrada, 0) : null,
        restaBeneficioPrevisto: importeObjetivo !== null ? Math.max(importeObjetivo - beneficioPrevistoPeriodo, 0) : null,
        restaBeneficioCobrado: importeObjetivo !== null ? Math.max(importeObjetivo - beneficioCobradoPeriodo, 0) : null,
        cumplidoVendidoPct: importeObjetivo ? Math.round((facturacionVendida / importeObjetivo) * 100) : null,
        cumplidoCobradoPct: importeObjetivo ? Math.round((facturacionCobrada / importeObjetivo) * 100) : null,
        cumplidoBeneficioPrevistoPct: importeObjetivo ? Math.round((beneficioPrevistoPeriodo / importeObjetivo) * 100) : null,
        cumplidoBeneficioCobradoPct: importeObjetivo ? Math.round((beneficioCobradoPeriodo / importeObjetivo) * 100) : null,
        ...(puedeVerFinanzas ? {
          restaBeneficioLimpio: importeObjetivo !== null ? Math.max(importeObjetivo - beneficioLimpioPorProyecto, 0) : null,
          cumplidoBeneficioLimpioPct: importeObjetivo ? Math.round((beneficioLimpioPorProyecto / importeObjetivo) * 100) : null,
          restaNeto: importeObjetivo !== null ? Math.max(importeObjetivo - facturacionNeta, 0) : null,
          cumplidoNetoPct: importeObjetivo ? Math.round((facturacionNeta / importeObjetivo) * 100) : null,
        } : {}),
      };
    });

    res.json({
      periodo_tipo,
      periodo,
      alcance,
      beneficioPrevistoPeriodo,
      beneficioCobradoPeriodo,
      beneficioLimpioPorProyecto,
      facturacionVendida,
      facturacionVendidaLimpia,
      facturacionVendidaEjecucion,
      facturacionCobrada,
      ...(puedeVerFinanzas ? { gastosPeriodo, balanceCobrado: facturacionNeta, facturacionNeta } : {}),
      porEscenario,
    });
  } catch (error) {
    console.error('Error al calcular progreso de objetivos:', error);
    res.status(500).json({ error: 'Error al calcular progreso de objetivos' });
  }
});

/**
 * GET /api/objetivos/ritmo?año=2026&alcance=equipo
 * Para el objetivo ANUAL: cuánto lleváis generado de media al mes/trimestre
 * hasta ahora, y cuánto hace falta generar de aquí a fin de año para
 * cumplirlo — según lo vendido y según lo cobrado.
 */
router.get('/ritmo', authenticateToken, requireVentasOFinanzas, async (req, res) => {
  try {
    const año = req.query.año || String(new Date().getFullYear());
    const alcance = ['equipo', 'propio'].includes(req.query.alcance) ? req.query.alcance : 'equipo';

    const [{ data: objetivosAño, error: errObj }, { data: ventas, error: errVentas }] = await Promise.all([
      supabase.from('objetivos_financieros').select('*').eq('periodo_tipo', 'año').eq('periodo', año).eq('alcance', alcance),
      supabase.from('ventas').select('id, valor, fecha, tipo_proyecto, prevision_gastos, cerrada').gte('fecha', `${año}-01-01`).lte('fecha', `${año}-12-31`),
    ]);
    if (errObj) throw errObj;
    if (errVentas) throw errVentas;

    const ventaIds = ventas.map(v => v.id);
    const { data: movVenta } = ventaIds.length
      ? await supabase.from('finanzas_movimientos').select('venta_id, tipo, monto').in('venta_id', ventaIds)
      : { data: [] };
    const cobradoPorVenta = {};
    const gastosPorVenta = {};
    (movVenta || []).forEach(m => {
      if (m.tipo === 'ingreso') cobradoPorVenta[m.venta_id] = (cobradoPorVenta[m.venta_id] || 0) + Number(m.monto);
      else gastosPorVenta[m.venta_id] = (gastosPorVenta[m.venta_id] || 0) + Number(m.monto);
    });

    // Meses transcurridos del año: si es el año en curso, hasta el mes actual;
    // si ya pasó, los 12; si es futuro, 0.
    const hoy = new Date();
    const añoActualNum = hoy.getFullYear();
    const mesesTranscurridos = Number(año) < añoActualNum ? 12 : Number(año) > añoActualNum ? 0 : hoy.getMonth() + 1;
    const mesesRestantes = 12 - mesesTranscurridos;
    const trimestreActual = Math.ceil(mesesTranscurridos / 3);
    const trimestresCompletos = mesesTranscurridos % 3 === 0 ? trimestreActual : trimestreActual - 1;
    const trimestresRestantes = 4 - trimestresCompletos;

    let generadoPrevisto = 0;
    let generadoCobrado = 0;
    ventas.forEach(v => {
      const mesVenta = Number(v.fecha.slice(5, 7));
      if (mesVenta > mesesTranscurridos) return; // todavía no ha llegado ese mes
      const valor = Number(v.valor || 0);
      const costes = costesEfectivosDe(v, gastosPorVenta[v.id] || 0);

      const margenPct = valor > 0 && costes != null ? (valor - costes) / valor : 0;
      if (costes != null) generadoPrevisto += (valor - costes);
      generadoCobrado += (cobradoPorVenta[v.id] || 0) * margenPct;
    });

    const porEscenario = {};
    ESCENARIOS.forEach(esc => {
      const obj = objetivosAño.find(o => o.escenario === esc);
      const objetivoAnual = obj ? Number(obj.importe) : null;
      if (objetivoAnual === null) { porEscenario[esc] = null; return; }

      const restaPrevisto = Math.max(objetivoAnual - generadoPrevisto, 0);
      const restaCobrado = Math.max(objetivoAnual - generadoCobrado, 0);

      porEscenario[esc] = {
        objetivoAnual,
        ritmoActualMensualPrevisto: mesesTranscurridos > 0 ? generadoPrevisto / mesesTranscurridos : null,
        ritmoActualMensualCobrado: mesesTranscurridos > 0 ? generadoCobrado / mesesTranscurridos : null,
        ritmoNecesarioMensualPrevisto: mesesRestantes > 0 ? restaPrevisto / mesesRestantes : (restaPrevisto > 0 ? null : 0),
        ritmoNecesarioMensualCobrado: mesesRestantes > 0 ? restaCobrado / mesesRestantes : (restaCobrado > 0 ? null : 0),
        ritmoNecesarioTrimestralPrevisto: trimestresRestantes > 0 ? restaPrevisto / trimestresRestantes : (restaPrevisto > 0 ? null : 0),
        ritmoNecesarioTrimestralCobrado: trimestresRestantes > 0 ? restaCobrado / trimestresRestantes : (restaCobrado > 0 ? null : 0),
      };
    });

    res.json({
      año,
      mesesTranscurridos,
      mesesRestantes,
      trimestresRestantes,
      generadoPrevisto,
      generadoCobrado,
      porEscenario,
    });
  } catch (error) {
    console.error('Error al calcular ritmo de objetivos:', error);
    res.status(500).json({ error: 'Error al calcular ritmo de objetivos' });
  }
});

// ── Plan anual: metas mes a mes, lo que lleva el equipo y los incentivos de cada nivel ──
// Las reglas de incentivos se guardan como JSON en sync_estado (clave 'incentivos:AÑO'), sin tabla nueva.
const NIVELES = ['pesimista', 'realista', 'optimista'];
const GRUPOS = ['mes', 'trimestre', 'año'];
// Qué niveles dan premio en cada capa. El mínimo (pesimista) no da nunca nada; mes y trimestre solo con el excelente; el año con objetivo o excelente.
const PREMIA = { mes: ['optimista'], trimestre: ['realista', 'optimista'], 'año': ['realista', 'optimista'] };
const capaVacia = () => ({ bonus: 0, extra: 0, premio: '' });
const reglasPorDefecto = () => Object.fromEntries(GRUPOS.map(g => [g, Object.fromEntries(NIVELES.map(n => [n, capaVacia()]))]));
// Tres capas que se suman: lo del mes, lo del trimestre y lo del año (cada una se cobra si se cumple su meta, aunque las otras no)
const limpiaReglas = (r = {}) => {
  const base = reglasPorDefecto();
  GRUPOS.forEach(g => NIVELES.forEach(n => {
    const x = PREMIA[g].includes(n) ? (r[g]?.[n] || {}) : {};
    base[g][n] = { bonus: Math.max(0, Number(x.bonus) || 0), extra: Math.max(0, Number(x.extra) || 0), premio: String(x.premio || '').slice(0, 200) };
  }));
  return base;
};
const nivelDe = (valor, objetivos) => NIVELES.filter(n => objetivos[n] > 0 && valor >= objetivos[n]).pop() || null;
const siguienteDe = (valor, objetivos) => { const n = NIVELES.find(x => objetivos[x] > 0 && valor < objetivos[x]); return n ? { nivel: n, falta: objetivos[n] - valor } : null; };

// Servicios que hay que vender para llegar a las metas (precio medio, margen y unidades al año). Propuesta inicial con los márgenes reales de 2026.
const unidadesVacias = () => ({ pesimista: 0, realista: 0, optimista: 0 });
// Los 4 servicios con los precios y márgenes reales de 2026 (ver Ventas).
const mezclaPorDefecto = () => [
  { id: 'fase1', nombre: 'Fase 1', precio: 454, margen: 100, unidades: unidadesVacias() },
  { id: 'completo', nombre: 'Proyecto completo', precio: 2600, margen: 100, unidades: unidadesVacias() },
  { id: 'reforma', nombre: 'Reformas y montajes', precio: 22000, margen: 15, unidades: unidadesVacias() },
  { id: 'maquinas', nombre: 'Venta suelta de máquinas o iluminación', precio: 5000, margen: 7, unidades: unidadesVacias() },
];
// unidades al año de cada servicio en cada escenario (acepta el formato antiguo: un solo número)
const limpiaUnidades = u => Object.fromEntries(NIVELES.map(n => [n, Math.max(0, Math.round(Number(typeof u === 'object' && u ? u[n] : u) || 0))]));
const limpiaMezcla = (l) => (Array.isArray(l) ? l : []).slice(0, 12).map((s, i) => ({ id: String(s?.id || 's' + i).slice(0, 20), nombre: String(s?.nombre || 'Servicio').slice(0, 60), precio: Math.max(0, Number(s?.precio) || 0), margen: Math.max(0, Math.min(100, Number(s?.margen) || 0)), unidades: limpiaUnidades(s?.unidades) }));

const soloEquipo = (req, res, next) => ((req.user?.role === 'admin_superior' || req.user?.role === 'trabajador') ? next() : res.status(403).json({ error: 'Acceso denegado.' }));
router.get('/plan', authenticateToken, soloEquipo, async (req, res) => {
  try {
    const año = String(req.query.año || new Date().getFullYear());
    const [{ data: objs, error: e1 }, { data: ventas, error: e2 }, { data: regla }, { data: metasV }, { data: mz }, { data: metasE }] = await Promise.all([
      supabase.from('objetivos_financieros').select('periodo, escenario, importe').eq('periodo_tipo', 'mes').eq('alcance', 'equipo').like('periodo', `${año}-%`),
      // '*' para que funcione tenga o no la columna deportista_elite (migración v104)
      supabase.from('ventas').select('*').gte('fecha', `${año}-01-01`).lte('fecha', `${año}-12-31`),
      supabase.from('sync_estado').select('valor').eq('clave', 'incentivos:' + año).maybeSingle(),
      supabase.from('sync_estado').select('valor').eq('clave', 'metas_ventas:' + año).maybeSingle(),
      supabase.from('sync_estado').select('valor').eq('clave', 'mezcla:' + año).maybeSingle(),
      supabase.from('sync_estado').select('valor').eq('clave', 'metas_elite:' + año).maybeSingle(),
    ]);
    let mezcla = { servicios: mezclaPorDefecto(), guardada: false }; try { if (mz?.valor) mezcla = { servicios: limpiaMezcla(JSON.parse(mz.valor)), guardada: true }; } catch { /* propuesta por defecto */ }
    let ventasObj = {}; try { ventasObj = metasV?.valor ? JSON.parse(metasV.valor) : {}; } catch { /* sin metas de ventas */ }
    let eliteObj = {}; try { eliteObj = metasE?.valor ? JSON.parse(metasE.valor) : {}; } catch { /* sin metas de élite */ }
    if (e1) throw e1; if (e2) throw e2;
    const ids = ventas.map(v => v.id);
    const { data: mov } = ids.length ? await supabase.from('finanzas_movimientos').select('venta_id, tipo, monto').in('venta_id', ids) : { data: [] };
    const cobrado = {}, gastos = {};
    (mov || []).forEach(m => { if (m.tipo === 'ingreso') cobrado[m.venta_id] = (cobrado[m.venta_id] || 0) + Number(m.monto); else gastos[m.venta_id] = (gastos[m.venta_id] || 0) + Number(m.monto); });
    const previsto = Array(12).fill(0), cobradoBen = Array(12).fill(0), vendido = Array(12).fill(0);
    ventas.forEach(v => {
      const i = Number(v.fecha.slice(5, 7)) - 1, valor = Number(v.valor || 0), costes = costesEfectivosDe(v, gastos[v.id] || 0);
      vendido[i] += valor;
      if (costes != null) previsto[i] += valor - costes;
      cobradoBen[i] += (cobrado[v.id] || 0) * (valor > 0 && costes != null ? (valor - costes) / valor : 0);
    });
    // Deportistas de élite: cada cliente cuenta una sola vez, en el mes de su primera venta marcada como élite
    const elite = Array(12).fill(0), yaContado = new Set();
    [...ventas].filter(v => v.deportista_elite).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')).forEach(v => {
      const quien = String(v.cliente_nombre || v.nombre || v.id).trim().toLowerCase();
      if (yaContado.has(quien)) return;
      yaContado.add(quien); elite[Number(v.fecha.slice(5, 7)) - 1] += 1;
    });
    const hoy = new Date().toISOString().slice(0, 7);
    const meses = Array.from({ length: 12 }, (_, i) => {
      const periodo = `${año}-${String(i + 1).padStart(2, '0')}`;
      const objetivos = Object.fromEntries(NIVELES.map(n => [n, Number((objs || []).find(o => o.periodo === periodo && o.escenario === n)?.importe) || 0]));
      const objV = Object.fromEntries(NIVELES.map(n => [n, Number(ventasObj[periodo]?.[n]) || 0]));
      const objE = Object.fromEntries(NIVELES.map(n => [n, Number(eliteObj[periodo]?.[n]) || 0]));
      return { periodo, estado: periodo < hoy ? 'pasado' : periodo === hoy ? 'actual' : 'futuro', objetivos, previsto: previsto[i], cobrado: cobradoBen[i], nivel: nivelDe(previsto[i], objetivos), siguiente: siguienteDe(previsto[i], objetivos),
        ventas: { objetivos: objV, valor: vendido[i], nivel: nivelDe(vendido[i], objV), siguiente: siguienteDe(vendido[i], objV) },
        elite: { objetivos: objE, valor: elite[i], nivel: nivelDe(elite[i], objE), siguiente: siguienteDe(elite[i], objE) } };
    });
    const suma = (lista, campo) => Object.fromEntries(NIVELES.map(n => [n, lista.reduce((a, m) => a + m.objetivos[n], 0)]));
    const agrupa = (lista, periodo) => { const objetivos = suma(lista), p = lista.reduce((a, m) => a + m.previsto, 0);
      const objV = Object.fromEntries(NIVELES.map(n => [n, lista.reduce((a, m) => a + m.ventas.objetivos[n], 0)])), vv = lista.reduce((a, m) => a + m.ventas.valor, 0);
      const objE = Object.fromEntries(NIVELES.map(n => [n, lista.reduce((a, m) => a + m.elite.objetivos[n], 0)])), ve = lista.reduce((a, m) => a + m.elite.valor, 0);
      return { periodo, objetivos, previsto: p, cobrado: lista.reduce((a, m) => a + m.cobrado, 0), nivel: nivelDe(p, objetivos), siguiente: siguienteDe(p, objetivos), ventas: { objetivos: objV, valor: vv, nivel: nivelDe(vv, objV), siguiente: siguienteDe(vv, objV) },
        elite: { objetivos: objE, valor: ve, nivel: nivelDe(ve, objE), siguiente: siguienteDe(ve, objE) } }; };
    const trimestres = [0, 1, 2, 3].map(q => agrupa(meses.slice(q * 3, q * 3 + 3), `${año}-Q${q + 1}`));
    let reglas = reglasPorDefecto(); try { if (regla?.valor) reglas = limpiaReglas(JSON.parse(regla.valor)); } catch { /* reglas por defecto */ }
    res.json({ año, meses, trimestres, anual: agrupa(meses, año), reglas, mezcla, hoy });
  } catch (error) {
    console.error('Error al calcular el plan anual:', error);
    res.status(500).json({ error: 'Error al calcular el plan anual' });
  }
});

// ───────────── Cuenta de resultados prevista (solo dirección) ─────────────
// Equipo (comisión sobre el beneficio que queda tras gastos, con % distinto para Fase 1 si se quiere, y sueldo fijo opcional),
// gastos fijos al mes, marketing al mes por escenario e impuesto estimado. Se guarda aparte del plan porque el equipo no debe verlo.
const num = (v, max = 1e7) => Math.max(0, Math.min(max, Number(v) || 0));
const MES_PLAN = /^\d{2}$/;
const limpiaPyg = (g = {}) => ({
  equipo: (Array.isArray(g.equipo) ? g.equipo : []).slice(0, 30).map(p => ({
    nombre: String(p?.nombre || '').trim().slice(0, 60) || 'Persona',
    pct: num(p?.pct, 100),
    pctFase1: p?.pctFase1 === '' || p?.pctFase1 == null ? '' : num(p.pctFase1, 100),
    sueldo: num(p?.sueldo, 1e6),
    desde: MES_PLAN.test(String(p?.desde || '')) ? String(p.desde) : '01',
    pendiente: !!p?.pendiente,
  })),
  fijos: (Array.isArray(g.fijos) ? g.fijos : []).slice(0, 40).map(f => ({ concepto: String(f?.concepto || '').trim().slice(0, 60) || 'Gasto', mes: num(f?.mes, 1e6) })),
  marketing: Object.fromEntries(NIVELES.map(n => [n, num(g.marketing?.[n], 1e6)])),
  impuesto: num(g.impuesto ?? 25, 60),
  cajaInicial: Number(g.cajaInicial) || 0,
  // bolsa de bonus para todo el equipo (total, no por persona) y cómo la reparte dirección, a mano
  bolsa: Object.fromEntries(['trimestre', 'año'].map(c => [c, Object.fromEntries(NIVELES.map(n => [n, num(g.bolsa?.[c]?.[n], 1e6)]))])),
  reparto: Object.fromEntries(['T1', 'T2', 'T3', 'T4', 'año'].map(k => [k, Object.fromEntries(Object.entries(g.reparto?.[k] || {}).slice(0, 30)
    .map(([quien, v]) => [String(quien).slice(0, 60), num(v, 1e6)]).filter(([, v]) => v > 0))])),
});
router.get('/plan/pyg', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const año = String(req.query.año || '');
    if (!/^\d{4}$/.test(año)) return res.status(400).json({ error: 'año inválido' });
    const { data } = await supabase.from('sync_estado').select('valor').eq('clave', 'pyg:' + año).maybeSingle();
    let pyg = null; try { if (data?.valor) pyg = limpiaPyg(JSON.parse(data.valor)); } catch { /* sin guardar */ }
    res.json({ pyg });
  } catch (error) {
    console.error('Error al leer la cuenta de resultados:', error);
    res.status(500).json({ error: 'Error al leer la cuenta de resultados' });
  }
});
router.put('/plan/pyg', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const año = String(req.body?.año || '');
    if (!/^\d{4}$/.test(año)) return res.status(400).json({ error: 'año inválido' });
    const { error } = await supabase.from('sync_estado').upsert({ clave: 'pyg:' + año, valor: JSON.stringify(limpiaPyg(req.body?.pyg)), updated_at: new Date().toISOString() }, { onConflict: 'clave' });
    if (error) throw error;
    res.json({ ok: true });
  } catch (error) {
    console.error('Error al guardar la cuenta de resultados:', error);
    res.status(500).json({ error: 'Error al guardar la cuenta de resultados' });
  }
});

/**
 * PUT /api/objetivos/plan  { año, meses: { 'AAAA-MM': { pesimista, realista, optimista } }, reglas }
 * Guarda las metas de cada mes y deja también al día las del trimestre y el año (suma de sus meses), que es lo que lee el panel de ritmo.
 */
router.put('/plan', authenticateToken, requireFinanzas, async (req, res) => {
  try {
    const año = String(req.body?.año || '');
    if (!/^\d{4}$/.test(año)) return res.status(400).json({ error: 'año inválido' });
    const entrada = req.body?.meses || {};
    const mes = {};
    for (let i = 1; i <= 12; i++) {
      const p = `${año}-${String(i).padStart(2, '0')}`;
      mes[p] = Object.fromEntries(NIVELES.map(n => [n, Math.max(0, Number(entrada[p]?.[n]) || 0)]));
    }
    const filas = [];
    const añade = (periodo_tipo, periodo, valores) => NIVELES.forEach(escenario => filas.push({ periodo_tipo, periodo, escenario, alcance: 'equipo', importe: valores[escenario], created_by: req.user.id, updated_at: new Date().toISOString() }));
    Object.entries(mes).forEach(([p, v]) => añade('mes', p, v));
    const sumaDe = ps => Object.fromEntries(NIVELES.map(n => [n, ps.reduce((a, p) => a + mes[p][n], 0)]));
    const claves = Object.keys(mes);
    [0, 1, 2, 3].forEach(q => añade('trimestre', `${año}-Q${q + 1}`, sumaDe(claves.slice(q * 3, q * 3 + 3))));
    añade('año', año, sumaDe(claves));
    const { error } = await supabase.from('objetivos_financieros').upsert(filas, { onConflict: 'periodo_tipo,periodo,escenario,alcance' });
    if (error) throw error;
    if (req.body?.mezcla) {
      const { error: e4 } = await supabase.from('sync_estado').upsert({ clave: 'mezcla:' + año, valor: JSON.stringify(limpiaMezcla(req.body.mezcla)), updated_at: new Date().toISOString() }, { onConflict: 'clave' });
      if (e4) throw e4;
    }
    if (req.body?.ventas) {
      const v = {};
      for (let i = 1; i <= 12; i++) { const p = `${año}-${String(i).padStart(2, '0')}`; v[p] = Object.fromEntries(NIVELES.map(n => [n, Math.max(0, Number(req.body.ventas[p]?.[n]) || 0)])); }
      const { error: e3 } = await supabase.from('sync_estado').upsert({ clave: 'metas_ventas:' + año, valor: JSON.stringify(v), updated_at: new Date().toISOString() }, { onConflict: 'clave' });
      if (e3) throw e3;
    }
    if (req.body?.elite) {
      const v = {};
      for (let i = 1; i <= 12; i++) { const p = `${año}-${String(i).padStart(2, '0')}`; v[p] = Object.fromEntries(NIVELES.map(n => [n, Math.max(0, Math.round(Number(req.body.elite[p]?.[n]) || 0))])); }
      const { error: e5 } = await supabase.from('sync_estado').upsert({ clave: 'metas_elite:' + año, valor: JSON.stringify(v), updated_at: new Date().toISOString() }, { onConflict: 'clave' });
      if (e5) throw e5;
    }
    if (req.body?.reglas) {
      const { error: e2 } = await supabase.from('sync_estado').upsert({ clave: 'incentivos:' + año, valor: JSON.stringify(limpiaReglas(req.body.reglas)), updated_at: new Date().toISOString() }, { onConflict: 'clave' });
      if (e2) throw e2;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Error al guardar el plan anual:', error);
    res.status(500).json({ error: 'Error al guardar el plan anual', detalle: error.message || String(error) });
  }
});

export default router;
