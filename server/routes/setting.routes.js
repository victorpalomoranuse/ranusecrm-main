import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requireAdminSuperior, requirePermission } from '../middleware/auth.middleware.js';
import { asignarLlamadaAHernan } from '../utils/agenda-hernan.js';
import { leerTodo } from '../utils/leer-todo.js';
import { categoriaDe } from './ventas.routes.js';
import { leerAgendas } from '../utils/dealmaker-agendas.js';
import { empujarEstado } from '../utils/dealmaker-push.js';

const router = express.Router();
// Misma sección de la que ya disponen los que gestionan Leads (mismo
// permiso) — Setting es un embudo previo, independiente del de Leads.
const requireSetting = requirePermission('leads');

// "nuevo" (antes llamado "ads") es la etapa inicial del embudo, antes de
// cualquier interacción real — se renombró para no confundirse con el
// CANAL "Ads" (origen del contacto), que es un concepto aparte.
// "agendado" = ya tiene fecha/hora de llamada confirmada con Hernán (viene
// justo después de "pitcheo_agenda", que es cuando se está intentando
// conseguir esa cita todavía).
// "venta_1"/"venta_2" = compró el servicio 1 / el servicio 2 — son dos
// ventas independientes, no excluyentes (se puede comprar solo una, o las
// dos, en cualquier orden) — ver fecha_venta_1/fecha_venta_2 más abajo, que
// es de donde salen los % de cierre por separado/combinado. "rechazo" y
// "seguimiento_futuro" son dos desenlaces más de la llamada, aparte de
// "no_responde"/"no_califica" (que son de antes de llegar a hablar).
export const ESTADOS_VALIDOS = ['nuevo', 'interesado', 'no_califica', 'contacto_nuevo', 'pitcheo_agenda', 'agendado', 'recolectando_info', 'prioridad', 'seguimiento_pago', 'venta_1', 'venta_2', 'venta_extra', 'rechazo', 'seguimiento_futuro', 'no_responde'];

// Origen del contacto — usado tanto en el formulario manual como por el
// Asistente Setter (que debe preguntar cuál aplica cuando no lo tenga claro,
// en vez de adivinarlo).
// Prospección en frío = le escribimos nosotros (outbound); el resto nos escribe o llega por anuncio.
export const origenDeCanal = (canal) => (canal === 'Instagram (prospección)' ? 'outbound' : 'inbound');

export const CANALES_VALIDOS = ['Instagram (nos escriben)', 'Instagram (prospección)', 'Ads', 'Referido', 'WhatsApp', 'TikTok', 'Otro'];

router.get('/', authenticateToken, requireSetting, async (req, res) => {
  try {
    const { data: todosSinFiltro, error } = await leerTodo('setting_leads', '*, empleado:employees(id, name)', q => q.order('created_at', { ascending: false }).order('id'));
    if (error) throw error;

    // Con ?mes=YYYY-MM las métricas y el desglose por canal se calculan solo
    // con los leads creados ese mes (igual que el filtro de mes de la lista);
    // sin mes, con todos. La lista devuelta siempre es la completa.
    const mes = /^\d{4}-\d{2}$/.test(req.query.mes || '') ? req.query.mes : null;
    // ?origen=inbound|outbound separa los que nos escriben (o Ads) de la prospección en frío,
    // que desde v99 vive en el mismo embudo y si no taparía las tasas de los entrantes.
    const origen = ['inbound', 'outbound'].includes(req.query.origen) ? req.query.origen : null;
    const delOrigen = origen ? todosSinFiltro.filter(r => (r.origen || 'inbound') === origen) : todosSinFiltro;
    const todos = delOrigen;
    const registros = mes ? todos.filter(r => (r.created_at || '').slice(0, 7) === mes) : todos;

    const total = registros.length;
    const porEstado = {};
    ESTADOS_VALIDOS.forEach(e => { porEstado[e] = 0; });
    registros.forEach(r => { if (porEstado[r.estado] !== undefined) porEstado[r.estado]++; });

    // Venta 1 y Venta 2 son independientes entre sí (fecha_venta_1/2), no el
    // estado actual del kanban — así un lead que ya está en "venta_2" pero
    // también compró antes el servicio 1 sigue contando en ambos lados.
    //
    // Con un mes elegido, las VENTAS se cuentan por la fecha en la que se
    // vendió (no por cuándo entró el lead): un lead de septiembre que compra en
    // octubre cuenta como venta de octubre. El resto de métricas (leads totales,
    // activos, no responde...) siguen siendo de los leads que entraron ese mes.
    const mesDe = (iso) => {
      if (!iso) return null;
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
      return `${p.year}-${p.month}`;
    };
    const v1 = (r) => !!r.fecha_venta_1 && (!mes || mesDe(r.fecha_venta_1) === mes);
    const v2 = (r) => !!r.fecha_venta_2 && (!mes || mesDe(r.fecha_venta_2) === mes);
    const vx = (r) => !!r.fecha_venta_extra && (!mes || mesDe(r.fecha_venta_extra) === mes);
    const extras = todos.filter(vx);
    const ventasExtra = extras.length;
    const importeExtra = extras.reduce((s, r) => s + (Number(r.extra_importe) || 0), 0);
    const compraron1 = todos.filter(v1).length;
    const compraron2 = todos.filter(v2).length;
    const compraronAmbos = todos.filter(r => v1(r) && v2(r)).length;
    const soloVenta1 = todos.filter(r => v1(r) && !v2(r)).length;
    const soloVenta2 = todos.filter(r => v2(r) && !v1(r)).length;
    const ventas = todos.filter(r => v1(r) || v2(r)).length; // nº de leads que han comprado algo
    const ventasDelMes = mes
      ? todos.filter(r => v1(r) || v2(r) || vx(r)).map(r => ({
          id: r.id, nombre: r.nombre, canal: r.canal, created_at: r.created_at,
          venta1: v1(r) ? r.fecha_venta_1 : null, venta2: v2(r) ? r.fecha_venta_2 : null,
          ventaExtra: vx(r) ? r.fecha_venta_extra : null, extraDescripcion: vx(r) ? r.extra_descripcion : null, extraImporte: vx(r) ? r.extra_importe : null,
        }))
      : null;
    const tasaCrossSell = compraron1 > 0 ? Math.round((compraronAmbos / compraron1) * 100) : 0; // de los que compraron 1, % que también compró 2
    // % de cierre de CADA venta por separado (sobre el total de leads), sin
    // mezclarlas entre sí — independiente del % cruzado de arriba.
    const tasaVenta1 = total > 0 ? Math.round((compraron1 / total) * 100) : 0;
    const tasaVenta2 = total > 0 ? Math.round((compraron2 / total) * 100) : 0;

    const rechazo = porEstado.rechazo || 0;
    const seguimientoFuturo = porEstado.seguimiento_futuro || 0;
    const noResponde = porEstado.no_responde || 0;
    const noCalifica = porEstado.no_califica || 0;
    const ventasDeLosLeads = registros.filter(r => r.fecha_venta_1 || r.fecha_venta_2 || r.fecha_venta_extra).length; // de los que entraron en el periodo, cualquiera que sea su fecha de venta
    const cerrados = ventasDeLosLeads + noResponde + noCalifica + rechazo;
    const activos = total - cerrados;
    const tasaCierre = total > 0 ? Math.round((ventas / total) * 100) : 0;
    const tasaCalificacion = total > 0 ? Math.round(((total - noCalifica) / total) * 100) : 0;

    // Tasa de cierre DE LLAMADAS (distinta de la tasa de cierre general):
    // de los que llegaron a tener una llamada agendada (fecha_llamada), qué
    // % de ESOS MISMOS acabó comprando algo — mide específicamente cómo de
    // bien se cierra en la llamada, no todo el embudo desde el primer
    // contacto. OJO: tiene que ser una intersección (mismo lead con las dos
    // cosas), no ventas totales entre llamadas totales — si no, sale un
    // % irreal (>100%) en cuanto hay una sola venta sin fecha_llamada
    // registrada (ej. datos antiguos o cargados a mano sin pasar por la
    // llamada agendada).
    // Dinero y llamadas salen de Ventas y de Fathom (no de lo que se marque a mano en el tablero),
    // para que Métricas, Ventas y el Resumen del año digan lo mismo.
    const idsTodos = new Set(todos.map(r => r.id));
    const enMes = (f) => !mes || String(f || '').slice(0, 7) === mes;
    const [{ data: vRows }, llRes] = await Promise.all([
      supabase.from('ventas').select('valor, fecha, setting_lead_id').not('setting_lead_id', 'is', null),
      supabase.from('llamadas').select('fecha, tipo, setting_lead_id').eq('tipo', 'venta').not('setting_lead_id', 'is', null),
    ]);
    const ventasReg = (vRows || []).filter(v => idsTodos.has(v.setting_lead_id) && enMes(v.fecha));
    const euros = Math.round(ventasReg.reduce((s, v) => s + Number(v.valor || 0), 0));
    const numVentas = ventasReg.length;
    const clientes = new Set(ventasReg.map(v => v.setting_lead_id)).size;
    const llamadasReg = (llRes.error ? [] : llRes.data || []).filter(l => idsTodos.has(l.setting_lead_id) && enMes(l.fecha));
    const llamadasGrabadas = llamadasReg.length;
    const conLlamadaIds = new Set(llamadasReg.map(l => l.setting_lead_id));
    const conLlamada = registros.filter(r => r.fecha_llamada || conLlamadaIds.has(r.id)).length;
    const ventasConLlamada = registros.filter(r => (r.fecha_llamada || conLlamadaIds.has(r.id)) && (r.fecha_venta_1 || r.fecha_venta_2)).length;
    const tasaCierreLlamadas = conLlamada > 0 ? Math.round((ventasConLlamada / conLlamada) * 100) : 0;

    // Normalizado sin distinguir mayúsculas/minúsculas — el Asistente Setter
    // guarda "Instagram"/"WhatsApp"/"Ads" con mayúscula inicial, pero el
    // formulario manual ofrece las mismas opciones en minúscula, así que sin
    // normalizar aparecían como canales distintos en el desglose.
    const porCanal = {};
    registros.forEach(r => {
      const raw = (r.canal || 'otro').trim();
      const c = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
      if (!porCanal[c]) porCanal[c] = { total: 0, ventas: 0 };
      porCanal[c].total++;
    });
    // Ventas por canal según la fecha de venta (con mes, solo las de ese mes).
    // Si el lead vendido entró en otro mes, también se suma a los leads de su
    // canal para que el % de cierre del canal sea coherente (Ads: 1 lead · 1 venta).
    const idsCohorte = new Set(registros.map(r => r.id));
    todos.filter(r => v1(r) || v2(r)).forEach(r => {
      const raw = (r.canal || 'otro').trim();
      const c = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
      if (!porCanal[c]) porCanal[c] = { total: 0, ventas: 0 };
      if (!idsCohorte.has(r.id)) porCanal[c].total++;
      porCanal[c].ventas++;
    });

    res.json({
      registros: todos,
      metricas: {
        total, activos, ventas, noResponde, noCalifica, rechazo, seguimientoFuturo,
        ventasExtra, importeExtra, tasaCierre, tasaCalificacion, tasaCierreLlamadas, conLlamada, ventasConLlamada,
        euros, numVentas, clientes, llamadasGrabadas,
        compraron1, compraron2, soloVenta1, soloVenta2, compraronAmbos, tasaCrossSell, tasaVenta1, tasaVenta2,
      },
      porEstado,
      porCanal,
      ventasDelMes,
    });
  } catch (error) {
    console.error('Error al listar setting:', error);
    res.status(500).json({ error: 'Error al listar setting' });
  }
});

// ── Informe del año: todo el embudo medido en un sitio (canal → llamada → venta → recompra).
// Las ventas cuentan para el canal por el que llegó el cliente la primera vez.
const GRUPO_CANAL_LEAD = { 'Instagram (prospección)': 'Prospección', 'Ads': 'Ads', 'Referido': 'Referido', 'Instagram (nos escriben)': 'Orgánico', 'WhatsApp': 'Orgánico', 'TikTok': 'Orgánico', 'Instagram': 'Orgánico' };
const GRUPO_CANAL_VENTA = { prospeccion: 'Prospección', ads: 'Ads', recomendacion: 'Referido', instagram: 'Orgánico', whatsapp: 'Orgánico', tiktok: 'Orgánico' };
const SIN_RESPUESTA = ['no_responde', 'nuevo', 'contacto_nuevo'];

// Dinero, márgenes y comisiones de todos: solo dirección (Víctor y José), no todo el que ve Métricas.
/**
 * GET /api/setting/embudo?año=2026
 * El embudo en pocas cifras, mes a mes: leads nuevos → llamadas agendadas → hechas → cierres → facturado.
 * Leads: setting_leads · Citas: DealMakerIA (agendas) · Cierres y dinero: Ventas (la fuente buena).
 */
router.get('/embudo', authenticateToken, requireSetting, async (req, res) => {
  try {
    const año = Number(req.query.año) || new Date().getFullYear();
    const ym = (iso) => String(iso || '').slice(0, 7);
    const meses = Array.from({ length: 12 }, (_, i) => `${año}-${String(i + 1).padStart(2, '0')}`);
    const M = Object.fromEntries(meses.map(m => [m, { leads: 0, entran: 0, prospeccion: 0, agendadas: 0, hechas: 0, noShow: 0, pendientes: 0, canceladas: 0, cierres: 0, facturado: 0, enviados: 0, recibidos: 0 }]));
    const [{ data: leads }, citas, { data: ventas }, { data: msgs }] = await Promise.all([
      leerTodo('setting_leads', 'created_at, origen'),
      leerAgendas(),
      supabase.from('ventas').select('fecha, valor').gte('fecha', año + '-01-01').lte('fecha', año + '-12-31'),
      supabase.from('actividad_mensajes').select('fecha, enviados, recibidos').gte('fecha', año + '-01-01').lte('fecha', año + '-12-31'),
    ]);
    (leads || []).forEach(l => { const m = M[ym(l.created_at)]; if (!m) return; m.leads++; (l.origen === 'outbound' ? m.prospeccion++ : m.entran++); });
    Object.values(citas).forEach(c => {
      const mReserva = M[ym(c.reservada)], mCita = M[ym(c.cita)];
      if (c.estado !== 'cancelada' && mReserva) mReserva.agendadas++;
      if (!mCita) return;
      if (c.estado === 'perdida' || c.estado === 'cerrada') mCita.hechas++;
      else if (c.estado === 'no_show') mCita.noShow++;
      else if (c.estado === 'cancelada') mCita.canceladas++;
      else mCita.pendientes++;
    });
    (ventas || []).forEach(v => { const m = M[ym(v.fecha)]; if (m) { m.cierres++; m.facturado += Number(v.valor) || 0; } });
    (msgs || []).forEach(x => { const m = M[ym(x.fecha)]; if (m) { m.enviados += x.enviados || 0; m.recibidos += x.recibidos || 0; } });
    const lista = meses.map(m => ({ mes: m, ...M[m] }));
    const total = lista.reduce((a, m) => { Object.keys(m).forEach(k => { if (k !== 'mes') a[k] = (a[k] || 0) + m[k]; }); return a; }, {});
    res.json({ año, meses: lista, total, citasDesde: Object.values(citas).map(c => c.reservada).filter(Boolean).sort()[0] || null });
  } catch (error) {
    console.error('Error en el embudo:', error);
    res.status(500).json({ error: 'Error al calcular el embudo' });
  }
});

/**
 * GET /api/setting/citas-dealmaker
 * Las llamadas que agenda DealMakerIA, con quién es cada una y cómo acabó (lo que tiene Hernán).
 */
router.get('/citas-dealmaker', authenticateToken, requireSetting, async (req, res) => {
  try {
    const citas = await leerAgendas();
    const lista = Object.entries(citas).map(([id, c]) => ({
      id, nombre: c.nombre || null, telefono: c.telefono || null, instagram: c.instagram || null,
      setting_lead_id: c.setting_lead_id || null, cita: c.cita, reservada: c.reservada, estado: c.estado,
      closer: c.closer || null, canal: c.canal || null, origen: c.origen || null,
    })).sort((a, b) => String(b.cita || '').localeCompare(String(a.cita || '')));
    res.json({ citas: lista });
  } catch (error) {
    console.error('Error en citas de DealMakerIA:', error);
    res.status(500).json({ error: 'No se pudieron cargar las citas' });
  }
});

router.get('/informe', authenticateToken, requirePermission('resumen_anual'), async (req, res) => {
  try {
    const anio = /^\d{4}$/.test(req.query.anio || '') ? req.query.anio : String(new Date().getFullYear());
    const delAnio = (f) => String(f || '').startsWith(anio);
    const [{ data: leads, error: e1 }, { data: ventas, error: e2 }, llam] = await Promise.all([
      leerTodo('setting_leads', 'id, nombre, canal, origen, estado, created_at, fecha_respuesta, fecha_llamada, fecha_venta_1, fecha_venta_2', q => q.order('id')),
      supabase.from('ventas').select('*'),
      supabase.from('llamadas').select('fecha, tipo, setting_lead_id'),
    ]);
    if (e1 || e2) throw e1 || e2;
    const llamadas = llam.error ? [] : (llam.data || []).filter(l => l.tipo === 'venta' && delAnio(l.fecha));
    const leadPorId = Object.fromEntries((leads || []).map(l => [l.id, l]));

    // Ventas agrupadas por cliente (mismo lead, o mismo nombre si no tiene lead) para ver recompras.
    const claveCliente = (v) => v.setting_lead_id || String(v.cliente_nombre || v.nombre || '').toLowerCase().trim();
    const todas = [...(ventas || [])].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    const primera = {};
    todas.forEach(v => { const k = claveCliente(v); if (!primera[k]) primera[k] = v; });
    const grupoDe = (v) => {
      const p = primera[claveCliente(v)];
      const lead = leadPorId[p.setting_lead_id] || leadPorId[v.setting_lead_id];
      return (lead && GRUPO_CANAL_LEAD[lead.canal]) || GRUPO_CANAL_VENTA[p.canal] || 'Otros';
    };
    const vAnio = todas.filter(v => delAnio(v.fecha));
    const total = vAnio.reduce((s, v) => s + Number(v.valor || 0), 0);

    const porCanal = {};
    vAnio.forEach(v => {
      const g = grupoDe(v);
      porCanal[g] = porCanal[g] || { canal: g, ventas: 0, euros: 0, leads: 0, clientesSet: new Set() };
      porCanal[g].ventas++; porCanal[g].euros += Number(v.valor || 0);
      porCanal[g].clientesSet.add(claveCliente(v));
    });
    (leads || []).filter(l => delAnio(l.created_at)).forEach(l => {
      const g = GRUPO_CANAL_LEAD[l.canal] || 'Otros';
      porCanal[g] = porCanal[g] || { canal: g, ventas: 0, euros: 0, leads: 0, clientesSet: new Set() };
      porCanal[g].leads++;
    });

    const meses = Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`).map(mes => ({
      mes,
      euros: vAnio.filter(v => String(v.fecha).startsWith(mes)).reduce((s, v) => s + Number(v.valor || 0), 0),
      ventas: vAnio.filter(v => String(v.fecha).startsWith(mes)).length,
      llamadas: llamadas.filter(l => String(l.fecha).startsWith(mes)).length,
      leads: (leads || []).filter(l => String(l.created_at).startsWith(mes)).length,
    }));

    const conVenta = new Set(todas.map(v => v.setting_lead_id).filter(Boolean));
    const embudo = (filtro) => {
      const ls = (leads || []).filter(l => delAnio(l.created_at) && filtro(l));
      return {
        leads: ls.length,
        respondieron: ls.filter(l => l.fecha_respuesta || !SIN_RESPUESTA.includes(l.estado) || conVenta.has(l.id)).length,
        llamada: ls.filter(l => l.fecha_llamada || conVenta.has(l.id)).length,
        compraron: ls.filter(l => conVenta.has(l.id)).length,
      };
    };

    const porCliente = {};
    vAnio.forEach(v => { const k = claveCliente(v); (porCliente[k] = porCliente[k] || []).push(v); });
    const recompras = Object.entries(porCliente).map(([k, vs]) => {
      const p = primera[k];
      const segundas = vs.filter(v => v.id !== p.id);
      if (!segundas.length) return null;
      return { cliente: leadPorId[p.setting_lead_id]?.nombre || p.cliente_nombre || p.nombre, canal: grupoDe(p), primera: delAnio(p.fecha) ? Number(p.valor) : null, primera_fecha: p.fecha, segunda: segundas.reduce((s, v) => s + Number(v.valor || 0), 0) };
    }).filter(Boolean).sort((a, b) => b.segunda - a.segunda);

    const porTipo = ['solo_diseno', 'con_ejecucion'].map(t => {
      const vs = vAnio.filter(v => (v.tipo_proyecto || 'solo_diseno') === t);
      const e = vs.reduce((s, v) => s + Number(v.valor || 0), 0);
      return { tipo: t, ventas: vs.length, euros: e, ticket: vs.length ? e / vs.length : 0 };
    });

    res.json({
      anio,
      resumen: {
        total, ventas: vAnio.length, llamadas: llamadas.length, sinLeadEnlazado: vAnio.filter(v => !v.setting_lead_id).length,
        leads: (leads || []).filter(l => delAnio(l.created_at)).length,
        clientes: new Set(vAnio.map(claveCliente)).size,
        // Clientes nuevos que compraron después de una llamada de venta suya.
        clientesConLlamada: new Set(vAnio.filter(v => llamadas.some(l => l.setting_lead_id && l.setting_lead_id === v.setting_lead_id)).map(claveCliente)).size,
      },
      porCanal: Object.values(porCanal).map(({ clientesSet, ...c }) => ({ ...c, clientes: clientesSet.size })).sort((a, b) => b.euros - a.euros),
      embudos: { prospeccion: embudo(l => l.origen === 'outbound'), ads: embudo(l => l.canal === 'Ads'), organico: embudo(l => GRUPO_CANAL_LEAD[l.canal] === 'Orgánico') },
      meses, recompras, porTipo,
      // Mensajes enviados y recibidos cada mes (de DealMakerIA), para medir cuánto se escribe y cuánto responden.
      mensajes: await (async () => {
        const { data: am, error: eam } = await supabase.from('actividad_mensajes').select('fecha, canal, enviados, recibidos').gte('fecha', `${anio}-01-01`).lte('fecha', `${anio}-12-31`);
        if (eam) return null;
        return meses.map(m => { const xs = (am || []).filter(a => String(a.fecha).startsWith(m.mes)); return { mes: m.mes, enviados: xs.reduce((s, a) => s + a.enviados, 0), recibidos: xs.reduce((s, a) => s + a.recibidos, 0) }; });
      })(),
      // % de comisión que se lleva el equipo de cada venta (sobre su beneficio), para el beneficio neto.
      comisionPct: await (async () => {
        const { data: cs } = await supabase.from('venta_comisiones').select('venta_id, tipo, valor').in('venta_id', vAnio.map(v => v.id));
        const m = {};
        (cs || []).filter(c => c.tipo === 'porcentaje').forEach(c => { m[c.venta_id] = (m[c.venta_id] || 0) + Number(c.valor || 0); });
        return m;
      })(),
      // Cada línea de negocio por separado, y cómo ha ido cambiando el precio de la Fase 1.
      porCategoria: ['fase_1', 'proyecto_completo', 'reforma_montaje', 'maquinaria', 'extra'].map(c => {
        const vs = vAnio.filter(v => categoriaDe(v) === c);
        const e = vs.reduce((s, v) => s + Number(v.valor || 0), 0);
        return { categoria: c, ventas: vs.length, euros: e, ticket: vs.length ? e / vs.length : 0, min: vs.length ? Math.min(...vs.map(v => Number(v.valor))) : 0, max: vs.length ? Math.max(...vs.map(v => Number(v.valor))) : 0 };
      }),
      precioFase1: meses.map(m => { const vs = vAnio.filter(v => categoriaDe(v) === 'fase_1' && String(v.fecha).startsWith(m.mes)); return { mes: m.mes, ventas: vs.length, ticket: vs.length ? vs.reduce((s, v) => s + Number(v.valor || 0), 0) / vs.length : null }; }),
      cruzado: (() => { const porLead = {}; vAnio.concat(todas.filter(v => !delAnio(v.fecha))).forEach(v => { if (v.setting_lead_id) (porLead[v.setting_lead_id] = porLead[v.setting_lead_id] || new Set()).add(categoriaDe(v)); }); const conF1 = Object.values(porLead).filter(s => s.has('fase_1')); return { fase1: conF1.length, pasaronAMas: conF1.filter(s => [...s].some(c => c !== 'fase_1')).length }; })(),
      // Marcados como venta en Métricas pero sin la venta (el dinero) registrada en Ventas.
      sinVentaRegistrada: (leads || []).filter(l => (delAnio(l.fecha_venta_1) || delAnio(l.fecha_venta_2)) && !conVenta.has(l.id))
        .map(l => ({ id: l.id, nombre: l.nombre, canal: l.canal, fecha: l.fecha_venta_2 || l.fecha_venta_1 })),
    });
  } catch (error) {
    console.error('Error en el informe anual:', error);
    res.status(500).json({ error: 'Error al calcular el informe' });
  }
});

router.get('/:id', authenticateToken, requireSetting, async (req, res) => {
  try {
    const { data, error } = await supabase.from('setting_leads').select('*, empleado:employees(id, name)').eq('id', req.params.id).single();
    if (error || !data) return res.status(404).json({ error: 'Registro no encontrado' });
    res.json({ registro: data });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener registro' });
  }
});

router.post('/', authenticateToken, requireSetting, async (req, res) => {
  try {
    const { nombre, telefono, instagram, email, canal, estado, objetivo, medidas, maquinarias, notas, assigned_to, fecha_llamada, fecha_venta_1, fecha_venta_2, fecha_venta_extra, extra_descripcion, extra_importe, created_at, origen, fecha_respuesta, objecion, proximo_paso } = req.body;
    if (!nombre?.trim()) return res.status(400).json({ error: 'El nombre es requerido' });

    const estadoFinal = ESTADOS_VALIDOS.includes(estado) ? estado : 'nuevo';
    const { data, error } = await supabase
      .from('setting_leads')
      .insert({
        nombre: nombre.trim(),
        telefono: telefono?.trim() || null,
        instagram: instagram?.trim().replace(/^@+/, '') || null,
        email: email?.trim() || null,
        canal: canal?.trim() || null,
        estado: estadoFinal,
        objetivo: objetivo?.trim() || null,
        medidas: medidas?.trim() || null,
        maquinarias: maquinarias?.trim() || null,
        notas: notas?.trim() || null,
        assigned_to: assigned_to || null,
        fecha_llamada: fecha_llamada || null,
        // Si se da una fecha de venta a mano (ej. al dar de alta un lead
        // retroactivo que ya sabes que compró), se respeta esa; si no, se
        // estampa sola solo cuando el estado inicial ya es venta_1/venta_2.
        fecha_venta_1: fecha_venta_1 || (estadoFinal === 'venta_1' ? new Date().toISOString() : null),
        fecha_venta_2: fecha_venta_2 || (estadoFinal === 'venta_2' ? new Date().toISOString() : null),
        fecha_venta_extra: fecha_venta_extra || (estadoFinal === 'venta_extra' ? new Date().toISOString() : null),
        extra_descripcion: extra_descripcion?.trim() || null,
        extra_importe: extra_importe !== undefined && extra_importe !== null && extra_importe !== '' ? Number(extra_importe) : null,
        origen: ['inbound', 'outbound'].includes(origen) ? origen : origenDeCanal(canal?.trim()),
        fecha_respuesta: fecha_respuesta || null,
        objecion: objecion?.trim() || null,
        proximo_paso: proximo_paso?.trim() || null,
        // Permite dar de alta un lead con la fecha real en la que entró
        // (ej. datos históricos que se cargan más tarde) en vez de "ahora".
        ...(created_at ? { created_at } : {}),
        created_by: req.user.id,
      })
      .select('*, empleado:employees(id, name)')
      .single();
    if (error) throw error;
    if (data.fecha_llamada) await asignarLlamadaAHernan(data.id, data.fecha_llamada).catch(e => console.error('Agenda de Hernán:', e));
    res.status(201).json({ registro: data });
  } catch (error) {
    console.error('Error al crear registro de setting:', error);
    res.status(500).json({ error: 'Error al crear registro' });
  }
});

router.put('/:id', authenticateToken, requireSetting, async (req, res) => {
  try {
    const { nombre, telefono, instagram, email, canal, estado, objetivo, medidas, maquinarias, notas, nota_nueva, assigned_to, fecha_llamada, fecha_venta_1, fecha_venta_2, fecha_venta_extra, extra_descripcion, extra_importe, created_at, origen, fecha_respuesta, objecion, proximo_paso } = req.body;
    const updates = { updated_at: new Date().toISOString() };
    if (nombre !== undefined) updates.nombre = nombre.trim();
    if (telefono !== undefined) updates.telefono = telefono?.trim() || null;
    if (instagram !== undefined) updates.instagram = instagram?.trim().replace(/^@+/, '') || null;
    if (email !== undefined) updates.email = email?.trim() || null;
    if (canal !== undefined) { updates.canal = canal?.trim() || null; if (origen === undefined) updates.origen = origenDeCanal(updates.canal); }
    if (estado !== undefined && ESTADOS_VALIDOS.includes(estado)) {
      updates.estado = estado;
      // Al mover el lead a "venta_1"/"venta_2" se estampa la fecha
      // automáticamente (si no la tenía ya) — así no hace falta que nadie
      // rellene la fecha a mano, y los % de cierre salen bien solos.
      if (estado === 'venta_1') updates.fecha_venta_1 = new Date().toISOString();
      if (estado === 'venta_2') updates.fecha_venta_2 = new Date().toISOString();
      if (estado === 'venta_extra') updates.fecha_venta_extra = new Date().toISOString();
    }
    if (objetivo !== undefined) updates.objetivo = objetivo?.trim() || null;
    if (medidas !== undefined) updates.medidas = medidas?.trim() || null;
    if (maquinarias !== undefined) updates.maquinarias = maquinarias?.trim() || null;
    if (notas !== undefined) updates.notas = notas?.trim() || null;
    if (assigned_to !== undefined) updates.assigned_to = assigned_to || null;
    if (fecha_llamada !== undefined) updates.fecha_llamada = fecha_llamada || null;
    // Permite corregir/quitar la fecha de venta a mano si hiciera falta
    // (ej. se marcó por error, o se quiere poner la fecha real de cobro).
    if (fecha_venta_1 !== undefined) updates.fecha_venta_1 = fecha_venta_1 || null;
    if (fecha_venta_2 !== undefined) updates.fecha_venta_2 = fecha_venta_2 || null;
    if (fecha_venta_extra !== undefined) updates.fecha_venta_extra = fecha_venta_extra || null;
    if (extra_descripcion !== undefined) updates.extra_descripcion = extra_descripcion?.trim() || null;
    if (extra_importe !== undefined) updates.extra_importe = extra_importe === null || extra_importe === '' ? null : Number(extra_importe);
    // Fecha de creación editable a mano (ej. para corregir un lead
    // registrado tarde con la fecha real en la que entró de verdad).
    if (created_at) updates.created_at = created_at;
    if (origen !== undefined && ['inbound', 'outbound'].includes(origen)) updates.origen = origen;
    if (fecha_respuesta !== undefined) updates.fecha_respuesta = fecha_respuesta || null;
    if (objecion !== undefined) updates.objecion = objecion?.trim() || null;
    if (proximo_paso !== undefined) updates.proximo_paso = proximo_paso?.trim() || null;

    // nota_nueva: añade una línea con fecha al final del historial en vez de
    // sobrescribir todo el campo "notas" — así Hernán (o quien sea) puede
    // dejar un comentario rápido de avance sin tener que copiar/pegar todo
    // lo que ya había escrito antes.
    if (nota_nueva?.trim()) {
      // El JWT no lleva el nombre (solo id/email/permisos) — se busca aparte
      // por email para poder firmar el comentario con quién lo dejó.
      const [{ data: actual }, { data: autorEmp }] = await Promise.all([
        supabase.from('setting_leads').select('notas').eq('id', req.params.id).maybeSingle(),
        req.user.email ? supabase.from('employees').select('name').eq('email', req.user.email).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      const fecha = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' });
      const autor = autorEmp?.name ? ` — ${autorEmp.name}` : '';
      const linea = `[${fecha}${autor}] ${nota_nueva.trim()}`;
      updates.notas = actual?.notas ? `${actual.notas}\n${linea}` : linea;
    }

    const { data: previa } = fecha_llamada !== undefined
      ? await supabase.from('setting_leads').select('fecha_llamada').eq('id', req.params.id).maybeSingle()
      : { data: null };
    const { data, error } = await supabase.from('setting_leads').update(updates).eq('id', req.params.id).select('*, empleado:employees(id, name)').single();
    if (error) throw error;
    // Solo si la fecha de la llamada ha cambiado de verdad (guardar el formulario sin tocarla no debe
    // mover una reserva que quizá se hizo con otra persona desde el calendario).
    if (fecha_llamada !== undefined && new Date(previa?.fecha_llamada || 0).getTime() !== new Date(data.fecha_llamada || 0).getTime()) {
      await asignarLlamadaAHernan(data.id, data.fecha_llamada || null).catch(e => console.error('Agenda de Hernán:', e));
    }
    // Mismo estado en DealMakerIA (sin esperar la respuesta: si falla, el guardado no se ve afectado).
    if (updates.estado && data.dm_lead_id) empujarEstado(data).catch(() => {});
    res.json({ registro: data });
  } catch (error) {
    console.error('Error al actualizar registro de setting:', error);
    res.status(500).json({ error: 'Error al actualizar registro' });
  }
});

router.delete('/:id', authenticateToken, requireAdminSuperior, async (req, res) => {
  try {
    const { error } = await supabase.from('setting_leads').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Registro eliminado' });
  } catch (error) {
    res.status(500).json({ error: 'Error al eliminar registro' });
  }
});

export default router;
