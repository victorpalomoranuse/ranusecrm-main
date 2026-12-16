import express from 'express';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import https from 'https';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requireAdminSuperior } from '../middleware/auth.middleware.js';
import { uploadBudgetPdf, deleteBudgetPdf, uploadProjectRender } from '../utils/storage.js';
import { uploadRenderFile, handleMulterError } from '../middleware/upload.middleware.js';
import { internalAdminToken } from '../utils/internal-auth.js';
import { computeCatalogPricing } from '../utils/pricing.js';
import { callClaude } from '../utils/anthropic.js';
import { generarHitos } from '../utils/cobros.js';
import { condicionesDe, guardarDe, leerBase, guardarBase, TEXTO_BASE } from '../utils/condiciones-presupuesto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();
// Acceso: el admin ve todo. Un trabajador con el permiso "presupuestos" (p. ej. Alejandra) solo ve y toca los presupuestos que ha creado ella;
// la numeración (RAN-001…) es la misma para todos. Dashboard, pedidos y ajustes de formas de pago/capítulos siguen siendo solo del admin.
const accesoPresupuestos = (req, res, next) => {
  if (req.user?.role === 'admin_superior') return next();
  if (req.user?.role === 'trabajador' && req.user.permissions?.presupuestos === true) {
    req.soloPropios = true;
    const p = req.path;
    if (p === '/dashboard' || p.startsWith('/pedidos')) return res.status(403).json({ error: 'No tienes acceso a esta parte.' });
    if ((p.startsWith('/payment-options') || p === '/capitulos') && req.method !== 'GET') return res.status(403).json({ error: 'Solo el administrador puede cambiar esto.' });
    return next();
  }
  return res.status(403).json({ error: 'Acceso denegado. No tienes permiso para los presupuestos.' });
};
router.use(authenticateToken, accesoPresupuestos);
// Cualquier ruta con :id comprueba que el presupuesto sea suyo (si no lo es, "no existe" para ella)
router.param('id', async (req, res, next, id) => {
  if (!req.soloPropios) return next();
  try {
    const { data, error } = await supabase.from('budgets').select('created_by').eq('id', id).maybeSingle();
    if (error) return res.status(500).json({ error: 'No se pudo comprobar el presupuesto. Falta ejecutar la migración "creado por" en Supabase.' });
    if (!data || data.created_by !== req.user.id) return res.status(404).json({ error: 'Presupuesto no encontrado' });
    next();
  } catch { res.status(500).json({ error: 'No se pudo comprobar el presupuesto' }); }
});
// Condiciones del contrato (texto que sale al final del PDF): plantilla general y versión de cada presupuesto
router.get('/condiciones-base', async (req, res) => { try { res.json({ texto: await leerBase(), original: TEXTO_BASE }); } catch { res.status(500).json({ error: 'No se pudo leer la plantilla' }); } });
router.put('/condiciones-base', async (req, res) => {
  if (req.user?.role !== 'admin_superior') return res.status(403).json({ error: 'Solo el administrador cambia la plantilla general' });
  try { await guardarBase(req.body?.texto); res.json({ ok: true }); } catch { res.status(500).json({ error: 'No se pudo guardar la plantilla' }); }
});
router.get('/:id/condiciones', async (req, res) => { try { res.json(await condicionesDe(req.params.id)); } catch { res.status(500).json({ error: 'No se pudieron leer las condiciones' }); } });
router.put('/:id/condiciones', async (req, res) => {
  try { await guardarDe(req.params.id, { texto: req.body?.texto === null ? null : (typeof req.body?.texto === 'string' ? req.body.texto : undefined), incluir: req.body?.incluir, hitosSoloFirme: req.body?.hitosSoloFirme }); res.json(await condicionesDe(req.params.id)); }
  catch { res.status(500).json({ error: 'No se pudieron guardar las condiciones' }); }
});
// Inserta un presupuesto anotando quién lo crea; si aún no está la columna y es el admin, lo crea igualmente (sin el dato)
async function insertaPresupuesto(req, row, select) {
  let r = await supabase.from('budgets').insert({ ...row, created_by: req.user.id }).select(select).single();
  if (r.error && !req.soloPropios && (r.error.code === '42703' || /created_by/.test(r.error.message || ''))) r = await supabase.from('budgets').insert(row).select(select).single();
  return r;
}

// En las máquinas el texto del cliente es «lo que incluye»: el nombre sale de título encima
const esMaquina = i => i?.category === 'equipamiento' && !!String(i.descripcion_cliente || '').trim() && !!i.name;
const conIncluye = txt => { const d = String(txt || '').trim(); return /^incluye/i.test(d) ? d : 'Incluye:\n' + d; };
const PHASE_LABELS = { 0: 'Diseño previo', 1: 'Planos generales', 2: 'Instalaciones', 3: 'Interiorismo y materialidad', 4: 'Renders', 5: 'Maquinaria y equipamiento', 6: 'Documentación de apoyo' };

// ── Formas de pago (lista editable) ─────────────────────────────────────
// Cada presupuesto elige UNA de estas al generar el PDF — el texto se
// copia (payment_option_text) en ese momento, para que si luego se edita
// o borra la opción maestra, los PDF ya generados no cambien.

router.get('/payment-options', async (req, res) => {
  try {
    const { data, error } = await supabase.from('budget_payment_options').select('*').order('display_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true });
    if (error) throw error;
    res.json({ options: data || [] });
  } catch (err) { res.status(500).json({ error: 'Error al listar formas de pago' }); }
});

router.post('/payment-options', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text?.trim()) return res.status(400).json({ error: 'Texto requerido' });
    const { data: maxRow } = await supabase.from('budget_payment_options').select('display_order').order('display_order', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    const { data, error } = await supabase.from('budget_payment_options').insert({ text: text.trim(), display_order: (maxRow?.display_order ?? -1) + 1 }).select('*').single();
    if (error) throw error;
    res.status(201).json({ option: data });
  } catch (err) { res.status(500).json({ error: 'Error al crear forma de pago' }); }
});

router.put('/payment-options/reorder', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' });
    await Promise.all(ids.map((id, index) => supabase.from('budget_payment_options').update({ display_order: index }).eq('id', id)));
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'Error al reordenar' }); }
});

router.put('/payment-options/:id', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text?.trim()) return res.status(400).json({ error: 'Texto requerido' });
    const { data, error } = await supabase.from('budget_payment_options').update({ text: text.trim() }).eq('id', req.params.id).select('*').single();
    if (error) throw error;
    res.json({ option: data });
  } catch (err) { res.status(500).json({ error: 'Error al editar forma de pago' }); }
});

router.delete('/payment-options/:id', async (req, res) => {
  try {
    const { error } = await supabase.from('budget_payment_options').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Forma de pago eliminada' });
  } catch (err) { res.status(500).json({ error: 'Error al eliminar forma de pago' }); }
});

const BRAND = {
  name: 'Ranuse Design',
  contact: 'Víctor Palomo Díaz',
  address: 'Calle de la Constitución 100, 2ºC',
  city: 'Alcobendas, 28100 Madrid',
  nif: '53853605W',
  phone: '657 589 503',
  email: 'victor.palomo@ranusedesign.com',
  web: 'ranusedesign.com',
  primary: '#beb0a2',
  dark: '#0a0a0a',
};

async function generateBudgetNumber() {
  const { data, error } = await supabase.rpc('increment_budget_counter');
  if (error || !data) {
    const rand = String(Math.floor(Math.random() * 999) + 1).padStart(3, '0');
    return 'RAN-' + rand;
  }
  return 'RAN-' + String(data).padStart(3, '0');
}

// Precio de venta al cliente por partida, antes de su descuento de línea.
// En modo PVP+Dto el precio que ve el cliente es pvp_ref (catálogo), NO unit_price
// (que solo guarda el coste de compra). En modo Coste+% sí es unit_price.
// Usar esta única función en todos los cálculos evita que un dato desactualizado o
// mal guardado en unit_price descuadre el subtotal (bug que afectaba al PDF).
function lineListPrice(item) {
  const isPvpMode = (item.pricing_mode || 'margin') === 'pvp';
  return isPvpMode ? (parseFloat(item.pvp_ref) || 0) : (parseFloat(item.unit_price) || 0);
}

// El dto. de partida solo existe en modo PVP+Dto; en modo Coste+% un discount_pct guardado de antes se ignora
function dtoEfectivo(i) {
  return (i.pricing_mode || 'margin') === 'pvp' ? (parseFloat(i.discount_pct) || 0) : 0;
}

// El Dto. global NO se aplica sobre las partidas que ya llevan descuento propio (solo cuenta el descuento de partida, que solo existe en modo PVP+Dto)
function lineaConDto(i) {
  return (i.pricing_mode || 'margin') === 'pvp' && (parseFloat(i.discount_pct) || 0) > 0;
}
// Importe (tras su propio dto de partida) de las partidas sobre las que sí se aplica el Dto. global
function baseDtoGlobal(items) {
  return items.reduce((s, i) => {
    if (lineaConDto(i)) return s;
    const qty = parseFloat(i.quantity) || 1;
    if ((i.pricing_mode || 'margin') === 'pvp') return s + (parseFloat(i.pvp_ref) || 0) * qty;
    return s + (parseFloat(i.unit_price) || 0) * qty;
  }, 0);
}

function computeTotals(items, feeType, feeValue, designHours, globalDiscountPct) {
  const itemCost = items.reduce((s, i) => {
    const qty = parseFloat(i.quantity) || 1;
    if ((i.pricing_mode || 'margin') === 'pvp') {
      const pvp = parseFloat(i.pvp_ref) || 0, dtoC = parseFloat(i.purchase_dto) || 0;
      return s + pvp * (1 - dtoC/100) * qty;
    }
    return s + (parseFloat(i.unit_cost) || 0) * qty;
  }, 0);
  const itemRevenue = items.reduce((s, i) => {
    const qty = parseFloat(i.quantity) || 1;
    if ((i.pricing_mode || 'margin') === 'pvp') {
      const pvp = parseFloat(i.pvp_ref) || 0, dtoK = parseFloat(i.discount_pct) || 0;
      return s + pvp * qty * (1 - dtoK/100);
    }
    return s + (parseFloat(i.unit_price) || 0) * qty;
  }, 0);
  const itemRevenueBeforeDiscount = items.reduce((s, i) => {
    const qty = parseFloat(i.quantity) || 1;
    return s + lineListPrice(i) * qty;
  }, 0);
  const lineDiscountAmount = itemRevenueBeforeDiscount - itemRevenue;
  const feeVal = parseFloat(feeValue) || 0;
  let designFee = 0;
  if (feeType === 'flat') designFee = feeVal;
  else if (feeType === 'percentage') designFee = itemRevenue * feeVal / 100;
  else if (feeType === 'hourly') designFee = (parseFloat(designHours) || 0) * feeVal;
  const subtotalAfterLines = itemRevenue + designFee;
  const globalDto = parseFloat(globalDiscountPct) || 0;
  const globalDiscountAmount = (baseDtoGlobal(items) + designFee) * globalDto / 100;
  const totalRevenue = subtotalAfterLines - globalDiscountAmount;
  const totalDiscount = lineDiscountAmount + globalDiscountAmount;
  const totalProfit = totalRevenue - itemCost;
  const margin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
  return { itemCost, itemRevenue, designFee, totalRevenue, totalProfit, margin, lineDiscountAmount, globalDiscountAmount, totalDiscount, itemRevenueBeforeDiscount };
}

function fetchImageBuffer(url) {
  return new Promise((resolve) => {
    try {
      const urlObj = new URL(url);
      const client = urlObj.protocol === 'https:' ? https : http;
      const req = client.get(url, { timeout: 5000 }, (res) => {
        if (res.statusCode !== 200) { resolve(null); return; }
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', () => resolve(null));
      });
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    } catch { resolve(null); }
  });
}

// Capítulos guardados para añadirlos a cualquier presupuesto con un clic (lista compartida, en el almacenamiento)
const CAPITULOS_BASE = ['Trabajos previos', 'Demoliciones', 'Albañilería', 'Fontanería y sanitarios', 'Electricidad', 'Climatización', 'Pavimentos y revestimientos', 'Cerrajería y carpintería', 'Vidrios y espejos', 'Pintura', 'Iluminación', 'Equipamiento y maquinaria', 'Mobiliario', 'Honorarios y gestión', 'Otros'];
async function leerCapitulos() {
  try {
    const { data } = await supabase.storage.from('project-documents').download('presupuestos/capitulos.json');
    if (data) { const j = JSON.parse(await data.text()); if (Array.isArray(j)) return j; }
  } catch { /* se usa la lista base */ }
  return CAPITULOS_BASE;
}
router.get('/capitulos', async (req, res) => { res.json({ capitulos: await leerCapitulos() }); });
router.put('/capitulos', async (req, res) => {
  try {
    const lista = [...new Set((Array.isArray(req.body?.capitulos) ? req.body.capitulos : []).map(x => String(x || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 100);
    const { error } = await supabase.storage.from('project-documents').upload('presupuestos/capitulos.json', Buffer.from(JSON.stringify(lista)), { contentType: 'application/json', upsert: true, cacheControl: '0' });
    if (error) throw error;
    res.json({ capitulos: lista });
  } catch (err) { res.status(500).json({ error: 'No se pudieron guardar los capítulos' }); }
});

router.get('/dashboard', async (req, res) => {
  try {
    const [budgetsRes, projectsRes] = await Promise.all([
      // FIX #5: faltaban pricing_mode/pvp_ref/discount_pct/purchase_dto — sin ellos,
      // computeTotals() trataba TODAS las partidas como modo "margen" (usando
      // unit_cost/unit_price a secas), aunque estuvieran en modo PVP+Dto. Esto hacía
      // que el Dashboard pudiera mostrar cifras de facturación/coste/descuento
      // distintas a las del presupuesto individual para el mismo dato.
      supabase.from('budgets').select('*, project:client_projects(id, client_name, project_name, phase, created_at), items:budget_items(unit_cost, unit_price, quantity, category, created_at, pricing_mode, pvp_ref, discount_pct, purchase_dto)'),
      supabase.from('client_projects').select('id, phase, status, created_at'),
    ]);
    if (budgetsRes.error) throw budgetsRes.error;
    const allBudgets = (budgetsRes.data || []).map(b => ({ ...b, ...computeTotals(b.items || [], b.design_fee_type, b.design_fee_value, b.design_hours, b.global_discount_pct) }));
    const allProjects = projectsRes.data || [];
    const approved = allBudgets.filter(b => b.status === 'aprobado');
    const totalRevenue = approved.reduce((s, b) => s + b.totalRevenue, 0);
    const totalCost = approved.reduce((s, b) => s + b.itemCost, 0);
    const totalProfit = totalRevenue - totalCost;
    const margin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
    // Suma del descuento total (por línea + global) aplicado al cliente,
    // sobre presupuestos aprobados — es el "ahorro" que ve el cliente en el PDF.
    const totalDiscountGiven = approved.reduce((s, b) => s + (b.totalDiscount || 0), 0);
    const pipeline = [0,1,2,3,4,5,6].map(phase => ({ phase, label: PHASE_LABELS[phase], count: allProjects.filter(p => p.phase === phase).length }));
    const now = new Date();
    const monthly = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const yr = d.getFullYear(), mo = d.getMonth();
      const label = d.toLocaleDateString('es-ES', { month: 'short' });
      const group = allBudgets.filter(b => { const bd = new Date(b.created_at); return bd.getFullYear() === yr && bd.getMonth() === mo; });
      monthly.push({ month: label.charAt(0).toUpperCase() + label.slice(1), revenue: group.reduce((s, b) => s + b.totalRevenue, 0), cost: group.reduce((s, b) => s + b.itemCost, 0), profit: group.reduce((s, b) => s + b.totalProfit, 0), discount: group.reduce((s, b) => s + (b.totalDiscount || 0), 0) });
    }
    const catMap = {};
    allBudgets.forEach(b => { (b.items || []).forEach(item => { const cat = item.category || 'otro'; if (!catMap[cat]) catMap[cat] = { cost: 0, revenue: 0 }; catMap[cat].cost += (parseFloat(item.unit_cost) || 0) * (parseFloat(item.quantity) || 1); catMap[cat].revenue += (parseFloat(item.unit_price) || 0) * (parseFloat(item.quantity) || 1); }); });
    const CAT_LABELS = { material: 'Material', mobiliario: 'Mobiliario', equipamiento: 'Equipamiento', instalacion: 'Instalacion', transporte: 'Transporte', otro: 'Otro' };
    const byCategory = Object.entries(catMap).map(([cat, v]) => ({ category: cat, label: CAT_LABELS[cat] || cat, ...v }));
    const recentBudgets = [...allBudgets].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 6).map(({ items: _items, ...b }) => b);
    const activeProjectsCount = allProjects.filter(p => (p.status || 'en_marcha') === 'en_marcha').length;
    res.json({ summary: { totalRevenue, totalCost, totalProfit, margin, totalDiscountGiven, activeProjects: activeProjectsCount, budgetsCount: allBudgets.length }, monthly, byCategory, pipeline, recentBudgets });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error al cargar dashboard' }); }
});

router.get('/', async (req, res) => {
  try {
    // FIX #6: mismo problema que el dashboard (ver FIX #5) — sin estos campos,
    // computeTotals() trataba las partidas en modo PVP+Dto como si fueran modo
    // margen, y las tarjetas del listado podían no coincidir con el presupuesto
    // individual para el mismo dato.
    let q = supabase.from('budgets').select('*, project:client_projects(id, client_name, project_name, phase), items:budget_items(unit_cost, unit_price, quantity, pricing_mode, pvp_ref, discount_pct, purchase_dto)').order('created_at', { ascending: false });
    if (req.soloPropios) q = q.eq('created_by', req.user.id);
    const { data, error } = await q;
    if (error) throw error;
    const ids = [...new Set((data || []).map(b => b.created_by).filter(Boolean))];
    const nombres = {};
    if (ids.length) { const { data: us } = await supabase.from('users').select('id, name').in('id', ids); (us || []).forEach(u => { nombres[u.id] = u.name; }); }
    // cobrado / pendiente por presupuesto (si aún no existe la tabla de hitos, simplemente no salen)
    const cobros = {};
    try {
      const { data: hs, error: eh } = await supabase.from('payment_milestones').select('budget_id, importe, estado');
      if (!eh) (hs || []).forEach(h => { const c = cobros[h.budget_id] = cobros[h.budget_id] || { total: 0, cobrado: 0 }; c.total += Number(h.importe); if (h.estado === 'cobrado') c.cobrado += Number(h.importe); });
    } catch { /* sin hitos */ }
    const budgets = (data || []).map(({ items, ...b }) => ({ ...b, cobros: cobros[b.id] || null, creador_nombre: b.created_by ? (nombres[b.created_by] || 'Otro usuario') : 'Víctor', ...computeTotals(items || [], b.design_fee_type, b.design_fee_value, b.design_hours, b.global_discount_pct) }));
    res.json({ budgets });
  } catch (err) { res.status(500).json({ error: 'Error al listar presupuestos' }); }
});

// ─────────────────────────────────────────────────────────────────────────────
// PEDIDOS (líneas de presupuestos aprobados pendientes de pedir/pagar/entregar)
// Registradas antes de '/:id' para que Express no las confunda con un ID.
// ─────────────────────────────────────────────────────────────────────────────

// categorías de presupuesto que son una compra a un proveedor y salen en Pedidos
const CAT_PEDIDO = ['material', 'mobiliario', 'equipamiento'];
router.get('/pedidos', async (req, res) => {
  try {
    const COLS = 'id, name, brand, provider, category, quantity, unit, order_status, payment_status, delivery_date, pedido_order, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado';
    const lee = (extra) => supabase.from('budgets').select('id, status, budget_name, project:client_projects(id, client_name, project_name, status), items:budget_items(' + COLS + extra + ')').eq('status', 'aprobado');
    let { data, error } = await lee(', pedido_ref, pedido_fecha');
    if (error) ({ data, error } = await lee('')); // aún sin la migración de pedidos agrupados
    if (error) throw error;

    const lines = [];
    (data || []).forEach(b => {
      (b.items || []).forEach(item => {
        if (!CAT_PEDIDO.includes(item.category)) return;
        lines.push({
          ...item,
          effective_provider: item.provider?.trim() || item.brand?.trim() || 'Sin proveedor',
          budget_id: b.id,
          budget_name: b.budget_name || null,
          project: b.project,
        });
      });
    });
    lines.sort((a, b) => (a.pedido_order ?? Infinity) - (b.pedido_order ?? Infinity));

    res.json({ lines });
  } catch (err) {
    console.error('Error al obtener pedidos:', err);
    res.status(500).json({ error: 'Error al obtener pedidos' });
  }
});

router.get('/pedidos/export', async (req, res) => {
  try {
    const provider = (req.query.provider || '').trim().toLowerCase();
    const projectId = (req.query.project_id || '').trim();
    const refPedido = (req.query.ref || '').trim();
    if (!provider) return res.status(400).json({ error: 'Proveedor requerido' });

    const leeExp = (extra) => supabase.from('budgets').select('id, status, project:client_projects(id, client_name, project_name), items:budget_items(id, name, brand, provider, category, quantity, unit, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado, order_status, pedido_order' + extra + ')').eq('status', 'aprobado');
    let { data, error } = await leeExp(', pedido_ref, pedido_fecha');
    if (error) ({ data, error } = await leeExp(''));
    if (error) throw error;

    const lines = [];
    (data || []).forEach(b => {
      if (projectId && b.project?.id !== projectId) return;
      (b.items || []).forEach(item => {
        if (!CAT_PEDIDO.includes(item.category)) return;
        const effective = item.provider?.trim() || item.brand?.trim() || 'Sin proveedor';
        if (effective.toLowerCase() === provider && (!refPedido || item.pedido_ref === refPedido)) lines.push({ ...item, project: b.project });
      });
    });
    lines.sort((a, b) => (a.pedido_order ?? Infinity) - (b.pedido_order ?? Infinity));

    const W = 595, H = 842, margin = 45;
    const dateStr = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
    const logoPath = path.join(__dirname, '..', 'Icono Blanco.png');

    const doc = new PDFDocument({ margin: 0, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="pedido-' + provider.replace(/\s+/g, '-') + '.pdf"');
    doc.pipe(res);

    doc.rect(0, 0, W, 70).fill(BRAND.dark);
    try { doc.image(logoPath, margin, 12, { height: 46 }); } catch {}
    doc.fillColor('#999999').fontSize(8).font('Helvetica').text(refPedido ? 'PEDIDO ' + refPedido : 'PEDIDO', 0, 14, { align: 'right', width: W - margin });
    doc.fillColor('#ffffff').fontSize(13).font('Helvetica-Bold').text(provider, 0, 27, { align: 'right', width: W - margin });
    doc.fillColor('#999999').fontSize(8).font('Helvetica').text(dateStr, 0, 46, { align: 'right', width: W - margin });

    let y = 90;
    doc.fillColor('#999999').fontSize(7.5).font('Helvetica').text(BRAND.contact + '  ·  ' + BRAND.phone + '  ·  ' + BRAND.email, margin, y);
    y += 24;

    lines.forEach((item, i) => {
      if (y > H - 80) { doc.addPage(); y = margin; }
      if (i % 2 === 1) doc.rect(margin, y, W - margin * 2, 34).fill('#faf9f8');

      doc.fillColor(BRAND.dark).fontSize(9).font('Helvetica-Bold').text(item.name, margin + 8, y + 6, { width: 280 });
      const specs = [item.color_bastidor, item.color_acolchado, item.tipo_acolchado].filter(Boolean).join(' · ');
      const dims = [item.longitud, item.ancho, item.altura].filter(Boolean).length
        ? `${item.longitud || '-'}×${item.ancho || '-'}×${item.altura || '-'} cm` : '';
      const sub = [specs, dims].filter(Boolean).join('  ·  ');
      if (sub) doc.fillColor('#888888').fontSize(7.5).font('Helvetica').text(sub, margin + 8, y + 19, { width: 280 });

      doc.fillColor('#777777').fontSize(8).font('Helvetica').text(item.project?.client_name || '—', margin + 300, y + 6, { width: 130 });

      doc.fillColor(BRAND.primary).fontSize(10).font('Helvetica-Bold').text(`${item.quantity} ${item.unit || 'ud'}`, W - margin - 90, y + 10, { width: 80, align: 'right' });

      doc.moveTo(margin, y + 34).lineTo(W - margin, y + 34).strokeColor('#eeeeee').lineWidth(0.3).stroke();
      y += 34;
    });

    if (lines.length === 0) {
      doc.fillColor('#999999').fontSize(9).font('Helvetica').text('Sin partidas pendientes para este proveedor.', margin, y);
    }

    doc.rect(0, H - 42, W, 42).fill(BRAND.dark);
    try { doc.image(logoPath, W / 2 - 15, H - 36, { height: 24 }); } catch {}

    doc.end();
  } catch (err) {
    console.error('Error al exportar pedido:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Error al exportar pedido' });
  }
});

// ── Pedidos agrupados: varias piezas de un mismo proveedor que se piden de una vez comparten número (PED-2026-001), fecha y estado
const RANGO_PEDIDO = ['pendiente', 'pedido', 'preparacion', 'transito', 'entregado', 'montado'];
const MSG_MIGRACION = 'Falta ejecutar en Supabase el archivo supabase_migration_v97.sql (pedidos agrupados).';
router.post('/pedidos/crear', async (req, res) => {
  try {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter(x => typeof x === 'string').slice(0, 500);
    if (!ids.length) return res.status(400).json({ error: 'Elige las piezas del pedido' });
    const entrega = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.entrega || '')) ? req.body.entrega : null;
    const { data: filas, error: e0 } = await supabase.from('budget_items').select('id, order_status, pedido_ref').in('id', ids);
    if (e0) return res.status(500).json({ error: /pedido_ref/.test(e0.message || '') ? MSG_MIGRACION : 'No se pudieron leer las piezas' });
    if ((filas || []).some(f => f.pedido_ref)) return res.status(400).json({ error: 'Alguna de esas piezas ya está en un pedido' });
    const anio = new Date().getFullYear(), pref = 'PED-' + anio + '-';
    const { data: ex } = await supabase.from('budget_items').select('pedido_ref').like('pedido_ref', pref + '%').limit(5000);
    const n = Math.max(0, ...(ex || []).map(x => parseInt(String(x.pedido_ref).slice(pref.length), 10) || 0)) + 1, ref = pref + String(n).padStart(3, '0');
    const hoy = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Madrid' });
    await Promise.all((filas || []).map(f => supabase.from('budget_items').update({ pedido_ref: ref, pedido_fecha: hoy, ...(f.order_status === 'pendiente' || !f.order_status ? { order_status: 'pedido' } : {}), ...(entrega ? { delivery_date: entrega } : {}) }).eq('id', f.id)));
    res.status(201).json({ ok: true, ref, fecha: hoy });
  } catch (err) { console.error('pedidos crear:', err); res.status(500).json({ error: 'No se pudo crear el pedido' }); }
});
router.put('/pedidos/estado', async (req, res) => {
  try {
    const ref = String(req.body?.ref || '').slice(0, 40), estado = String(req.body?.order_status || ''), entrega = req.body?.entrega;
    if (!ref) return res.status(400).json({ error: 'Falta el pedido' });
    const cambios = {};
    if (estado) { if (!RANGO_PEDIDO.includes(estado)) return res.status(400).json({ error: 'Estado no válido' }); cambios.order_status = estado; }
    if (entrega !== undefined) cambios.delivery_date = /^\d{4}-\d{2}-\d{2}$/.test(String(entrega || '')) ? entrega : null;
    if (!Object.keys(cambios).length) return res.status(400).json({ error: 'Nada que cambiar' });
    const { error } = await supabase.from('budget_items').update(cambios).eq('pedido_ref', ref);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) { console.error('pedidos estado:', err); res.status(500).json({ error: 'No se pudo cambiar el pedido' }); }
});
router.post('/pedidos/sacar', async (req, res) => {
  try {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter(x => typeof x === 'string').slice(0, 500), ref = String(req.body?.ref || '').slice(0, 40);
    if (!ids.length && !ref) return res.status(400).json({ error: 'Elige piezas o un pedido' });
    let q = supabase.from('budget_items').update({ pedido_ref: null, pedido_fecha: null });
    q = ids.length ? q.in('id', ids) : q.eq('pedido_ref', ref);
    const { error } = await q; if (error) throw error;
    res.json({ ok: true });
  } catch (err) { console.error('pedidos sacar:', err); res.status(500).json({ error: 'No se pudo sacar del pedido' }); }
});

router.put('/pedidos/reorder', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' });
    await Promise.all(ids.map((itemId, index) =>
      supabase.from('budget_items').update({ pedido_order: index }).eq('id', itemId)
    ));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al reordenar' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const { data, error } = await supabase.from('budgets').select('*, project:client_projects(id, client_name, project_name, phase, client_nif, client_phone, client_address, client_city, client_email), items:budget_items(*)').eq('id', req.params.id).single();
    if (error) throw error;
    const items = (data.items || []).sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
    res.json({ budget: { ...data, items } });
  } catch (err) { res.status(500).json({ error: 'Error al obtener presupuesto' }); }
});

// Desarrolla con IA el texto que ve el cliente en el PDF a partir del nombre sencillo de la partida.
const PROMPT_INCLUYE = 'Redactas para un presupuesto de equipamiento de gimnasio en España la lista de LO QUE INCLUYE una máquina o conjunto. El título ya sale aparte: no lo repitas. Responde SOLO con una línea por cosa incluida, cada una empezando por «• », de 2 a 7 líneas, cortas. Usa las notas que te den; no inventes accesorios, pesos, medidas, marcas ni cantidades que no aparezcan en el nombre o en las notas; si no sabes, pon características genéricas seguras de ese tipo de máquina. Sin precios ni encabezados.';
router.post('/ia-descripcion', async (req, res) => {
  try {
    const { name, category, unit, brand, texto } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Pon primero el nombre de la partida' });
    const r = await callClaude({
      maxTokens: 500,
      system: category === 'equipamiento' ? PROMPT_INCLUYE : 'Eres arquitecto de reformas e interiorismo deportivo en España y redactas partidas de presupuesto para el cliente final. Con el nombre de la partida (y notas si las hay), escribe UNA descripción técnica y clara, en español, 1 a 3 frases, estilo "Demolición de tabique de fábrica de ladrillo hasta 10 cm de espesor, incluida carga manual de escombros.": qué se hace, materiales o características principales y qué incluye. No menciones el precio ni la unidad de cobro. No inventes marcas ni medidas que no se hayan dado; si no sabes un dato, hazlo genérico. Responde SOLO con el texto de la descripción, sin comillas ni encabezados.',
      messages: [{ role: 'user', content: JSON.stringify({ partida: String(name).trim(), categoria: category || null, unidad: unit || null, marca: brand || null, texto_actual_a_mejorar: String(texto || '').trim() || null }) }],
    });
    const out = (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
    if (!out) return res.status(502).json({ error: 'La IA no devolvió texto' });
    res.json({ descripcion: out });
  } catch (err) { console.error('ia-descripcion:', err.message); res.status(500).json({ error: err.message?.includes('ANTHROPIC') || err.message?.includes('clave') ? err.message : 'No se pudo generar la descripción' }); }
});

router.post('/', async (req, res) => {
  try {
    const { project_id, budget_name } = req.body;
    const budget_number = await generateBudgetNumber();
    const insertData = { budget_number, status: 'borrador', design_fee_type: 'flat', design_fee_value: 0, design_hours: 0 };
    if (project_id) insertData.project_id = project_id;
    if (budget_name) insertData.budget_name = budget_name.trim();
    const { data, error } = await insertaPresupuesto(req, insertData, '*, project:client_projects(id, client_name, project_name, phase)');
    if (error) { if (error.code === '23505') return res.status(400).json({ error: 'Este proyecto ya tiene presupuesto' }); throw error; }
    res.status(201).json({ budget: { ...data, items: [], ...computeTotals([], 'flat', 0, 0) } });
  } catch (err) {
    console.error('Error al crear presupuesto:', err);
    const falta = /created_by/.test(err?.message || '');
    res.status(500).json({ error: falta ? 'Falta ejecutar la migración v93 en Supabase (columna "creado por").' : 'Error al crear presupuesto', detalle: err?.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { status, design_fee_type, design_fee_value, design_hours, notes, budget_name, project_id, global_discount_pct, payment_option_id, install_shipping_note, payment_schedule, pack_discount_pct, pack_discount_eur } = req.body;
    const updates = { updated_at: new Date().toISOString() };
    if (status !== undefined) updates.status = status;
    if (design_fee_type !== undefined) updates.design_fee_type = design_fee_type;
    if (design_fee_value !== undefined) updates.design_fee_value = parseFloat(design_fee_value) || 0;
    if (design_hours !== undefined) updates.design_hours = parseFloat(design_hours) || 0;
    if (notes !== undefined) updates.notes = notes;
    if (budget_name !== undefined) updates.budget_name = budget_name?.trim() || null;
    if (project_id !== undefined) updates.project_id = project_id || null;
    if (global_discount_pct !== undefined) updates.global_discount_pct = parseFloat(global_discount_pct) || 0;
    if (install_shipping_note !== undefined) updates.install_shipping_note = install_shipping_note?.trim() || null;
    if (pack_discount_eur !== undefined) updates.pack_discount_eur = Math.max(0, parseFloat(pack_discount_eur) || 0) || null;
    if (pack_discount_pct !== undefined) updates.pack_discount_pct = Math.max(0, Math.min(100, parseFloat(pack_discount_pct) || 0)) || null;
    if (payment_schedule !== undefined) {
      const lista = (Array.isArray(payment_schedule) ? payment_schedule : []).slice(0, 12)
        .map(h => ({ concepto: String(h?.concepto || '').trim().slice(0, 120), pct: Math.max(0, Math.min(100, parseFloat(h?.pct) || 0)) }))
        .filter(h => h.concepto || h.pct > 0);
      updates.payment_schedule = lista.length ? lista : null;
    }
    if (payment_option_id !== undefined) {
      if (payment_option_id) {
        const { data: opt } = await supabase.from('budget_payment_options').select('text').eq('id', payment_option_id).single();
        updates.payment_option_id = payment_option_id;
        updates.payment_option_text = opt?.text || null;
      } else {
        updates.payment_option_id = null;
        updates.payment_option_text = null;
      }
    }
    let eraAprobado = false;
    if (updates.status === 'aprobado') { const { data: prev } = await supabase.from('budgets').select('status').eq('id', req.params.id).maybeSingle(); eraAprobado = prev?.status === 'aprobado'; }
    const { data, error } = await supabase.from('budgets').update(updates).eq('id', req.params.id).select().single();
    if (error) throw error;
    // al aprobar: se generan los hitos de cobro (si aún no los tiene). Si falla (p. ej. falta la migración v98) no bloquea la aprobación.
    if (updates.status === 'aprobado' && !eraAprobado) {
      try {
        const { data: it } = await supabase.from('budget_items').select('*').eq('budget_id', data.id);
        const tot = computeTotals(it || [], data.design_fee_type, data.design_fee_value, data.design_hours, data.global_discount_pct);
        await generarHitos(data, it || [], tot.totalRevenue);
      } catch (e) { console.error('hitos de cobro:', e.message); }
    }
    res.json({ budget: data });
  } catch (err) { res.status(500).json({ error: 'Error al actualizar presupuesto' }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const { error } = await supabase.from('budgets').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Presupuesto eliminado' });
  } catch (err) { res.status(500).json({ error: 'Error al eliminar presupuesto' }); }
});

router.post('/:id/duplicate', async (req, res) => {
  try {
    const { data: original, error: errOriginal } = await supabase
      .from('budgets')
      .select('*, items:budget_items(*)')
      .eq('id', req.params.id)
      .single();
    if (errOriginal || !original) return res.status(404).json({ error: 'Presupuesto no encontrado' });

    const budget_number = await generateBudgetNumber();
    // No se enlaza al mismo proyecto (un proyecto solo puede tener un
    // presupuesto) — se crea suelto, y desde ahí se puede reenlazar si hace falta.
    const { data: nuevo, error: errNuevo } = await insertaPresupuesto(req, {
        budget_number,
        budget_name: original.budget_name ? `${original.budget_name} (copia)` : 'Copia de presupuesto',
        status: 'borrador',
        design_fee_type: original.design_fee_type,
        design_fee_value: original.design_fee_value,
        design_hours: original.design_hours,
        global_discount_pct: original.global_discount_pct,
        notes: original.notes,
      }, '*, project:client_projects(id, client_name, project_name, phase)');
    if (errNuevo) throw errNuevo;

    const items = original.items || [];
    if (items.length > 0) {
      const toInsert = items.map(({ id, budget_id, created_at, updated_at, coste_real, ...resto }) => ({ ...resto, budget_id: nuevo.id }));
      const { error: errItems } = await supabase.from('budget_items').insert(toInsert);
      if (errItems) throw errItems;
    }

    const { data: itemsNuevos } = await supabase.from('budget_items').select('*').eq('budget_id', nuevo.id).order('display_order');
    res.status(201).json({ budget: { ...nuevo, items: itemsNuevos || [], ...computeTotals(itemsNuevos || [], nuevo.design_fee_type, nuevo.design_fee_value, nuevo.design_hours, nuevo.global_discount_pct) } });
  } catch (err) {
    console.error('Error al duplicar presupuesto:', err);
    res.status(500).json({ error: 'Error al duplicar presupuesto', detalle: err.message });
  }
});

// Foto de una partida (pegada o elegida): se sube y devuelve su enlace. No pasa por el catálogo.
router.post('/:id/items/foto', uploadRenderFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
    const url = await uploadProjectRender(req.file.buffer, req.file.originalname || 'foto.png', req.file.mimetype, 'presupuesto-' + req.params.id);
    res.status(201).json({ url });
  } catch (err) { res.status(500).json({ error: 'No se pudo subir la foto' }); }
});

router.post('/:id/items', async (req, res) => {
  try {
    const { name, category, quantity, unit, unit_cost, markup_pct, unit_price, catalog_product_id, brand, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado, discount_pct, pvp_ref, purchase_dto, pricing_mode, accessories_note, descripcion_cliente, ya_abonado } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'nombre requerido' });
    const cost = parseFloat(unit_cost) || 0;
    const markup = parseFloat(markup_pct) ?? 20;
    const price = unit_price !== undefined ? parseFloat(unit_price) || 0 : parseFloat((cost * (1 + markup / 100)).toFixed(2));
    const { data: maxRow } = await supabase.from('budget_items').select('display_order').eq('budget_id', req.params.id).order('display_order', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    const { data, error } = await supabase.from('budget_items').insert({
      budget_id: req.params.id,
      catalog_product_id: catalog_product_id || null,
      name: name.trim(),
      category: category || 'material',
      quantity: parseFloat(quantity) || 1,
      unit: unit || 'ud',
      unit_cost: cost,
      markup_pct: markup,
      unit_price: price,
      display_order: (maxRow?.display_order ?? -1) + 1,
      brand: brand?.trim() || null,
      longitud: longitud ? parseFloat(longitud) : null,
      ancho: ancho ? parseFloat(ancho) : null,
      altura: altura ? parseFloat(altura) : null,
      color_bastidor: color_bastidor?.trim() || null,
      color_acolchado: color_acolchado?.trim() || null,
      tipo_acolchado: tipo_acolchado?.trim() || null,
      discount_pct: parseFloat(discount_pct) || 0,
      pvp_ref: pvp_ref ? parseFloat(pvp_ref) : null,
      purchase_dto: purchase_dto ? parseFloat(purchase_dto) : null,
      pricing_mode: pricing_mode || 'margin',
      accessories_note: accessories_note?.trim() || null,
      ...(descripcion_cliente?.trim() ? { descripcion_cliente: descripcion_cliente.trim() } : {}),
      ...(ya_abonado === true ? { ya_abonado: true } : {}),
    }).select('*').single();
    if (error) throw error;
    // foto propia de la partida (necesita la columna image_url: migración v87). Si aún no existe, la partida se crea igual y se avisa
    let item = data, aviso = null;
    // capítulo: se marca aparte para que, si la columna aún no existe (migración v91), la partida se cree igual y se avise
    if (req.body?.is_chapter_header === true) {
      const rc = await supabase.from('budget_items').update({ is_chapter_header: true }).eq('id', data.id).select('*').single();
      if (rc.error) aviso = 'El capítulo se ha creado como una partida normal: falta ejecutar la migración v91 en Supabase.'; else item = rc.data;
      if (!rc.error && Number(req.body?.nivel_capitulo) === 2) { const rn = await supabase.from('budget_items').update({ nivel_capitulo: 2 }).eq('id', data.id).select('*').single(); if (!rn.error) item = rn.data; else aviso = 'El capítulo se ha creado, pero falta ejecutar la migración v92 en Supabase para poder usar zonas y oficios.'; }
    }
    const foto = String(req.body?.image_url || '').trim();
    if (/^https?:\/\//i.test(foto)) {
      const r2 = await supabase.from('budget_items').update({ image_url: foto }).eq('id', data.id).select('*').single();
      if (r2.error) aviso = 'La partida se ha creado pero la foto no se ha guardado: falta ejecutar la migración v87 en Supabase.'; else item = r2.data;
    }
    res.status(201).json({ item, aviso });
  } catch (err) { res.status(500).json({ error: 'Error al anadir partida' }); }
});

router.put('/:id/items/reorder', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' });
    await Promise.all(ids.map((itemId, index) =>
      supabase.from('budget_items').update({ display_order: index }).eq('id', itemId).eq('budget_id', req.params.id)
    ));
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'Error al reordenar' }); }
});

router.put('/:id/items/:itemId', async (req, res) => {
  try {
    const { name, category, quantity, unit, unit_cost, markup_pct, unit_price, brand, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado, discount_pct, pvp_ref, purchase_dto, pricing_mode, order_status, payment_status, delivery_date, provider, accessories_note, descripcion_cliente, ya_abonado } = req.body;
    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (category !== undefined) updates.category = category;
    if (quantity !== undefined) updates.quantity = parseFloat(quantity) || 1;
    if (unit !== undefined) updates.unit = unit;
    if (unit_cost !== undefined) updates.unit_cost = parseFloat(unit_cost) || 0;
    if (markup_pct !== undefined) updates.markup_pct = parseFloat(markup_pct) ?? 20;
    if (unit_price !== undefined) updates.unit_price = parseFloat(unit_price) || 0;
    if (brand !== undefined) updates.brand = brand?.trim() || null;
    if (longitud !== undefined) updates.longitud = longitud ? parseFloat(longitud) : null;
    if (ancho !== undefined) updates.ancho = ancho ? parseFloat(ancho) : null;
    if (altura !== undefined) updates.altura = altura ? parseFloat(altura) : null;
    if (color_bastidor !== undefined) updates.color_bastidor = color_bastidor?.trim() || null;
    if (color_acolchado !== undefined) updates.color_acolchado = color_acolchado?.trim() || null;
    if (tipo_acolchado !== undefined) updates.tipo_acolchado = tipo_acolchado?.trim() || null;
    if (discount_pct !== undefined) updates.discount_pct = parseFloat(discount_pct) || 0;
    if (pvp_ref !== undefined) updates.pvp_ref = pvp_ref ? parseFloat(pvp_ref) : null;
    if (purchase_dto !== undefined) updates.purchase_dto = purchase_dto ? parseFloat(purchase_dto) : null;
    if (pricing_mode !== undefined) updates.pricing_mode = pricing_mode || 'margin';
    if (order_status !== undefined) updates.order_status = order_status || 'pendiente';
    if (payment_status !== undefined) updates.payment_status = payment_status || 'pendiente';
    if (delivery_date !== undefined) updates.delivery_date = delivery_date || null;
    if (provider !== undefined) updates.provider = provider?.trim() || null;
    if (accessories_note !== undefined) updates.accessories_note = accessories_note?.trim() || null;
    if (descripcion_cliente !== undefined) updates.descripcion_cliente = descripcion_cliente?.trim() || null;
    if (ya_abonado !== undefined) updates.ya_abonado = ya_abonado === true;
    const { data, error } = await supabase.from('budget_items').update(updates).eq('id', req.params.itemId).eq('budget_id', req.params.id).select('*').single();
    if (error) throw error;
    let item = data;
    if (req.body?.nivel_capitulo !== undefined) {
      const rn = await supabase.from('budget_items').update({ nivel_capitulo: Number(req.body.nivel_capitulo) === 2 ? 2 : 1 }).eq('id', req.params.itemId).eq('budget_id', req.params.id).select('*').single();
      if (!rn.error) item = rn.data;
    }
    if (req.body?.is_chapter_header !== undefined) {
      const rc = await supabase.from('budget_items').update({ is_chapter_header: req.body.is_chapter_header === true }).eq('id', req.params.itemId).eq('budget_id', req.params.id).select('*').single();
      if (!rc.error) item = rc.data;
    }
    if (req.body?.image_url !== undefined) {
      const foto = /^https?:\/\//i.test(String(req.body.image_url || '')) ? String(req.body.image_url).trim() : null;
      const r2 = await supabase.from('budget_items').update({ image_url: foto }).eq('id', req.params.itemId).eq('budget_id', req.params.id).select('*').single();
      if (!r2.error) item = r2.data;
    }
    res.json({ item });
  } catch (err) { res.status(500).json({ error: 'Error al actualizar partida' }); }
});

router.delete('/:id/items/:itemId', async (req, res) => {
  try {
    const { error } = await supabase.from('budget_items').delete().eq('id', req.params.itemId).eq('budget_id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Partida eliminada' });
  } catch (err) { res.status(500).json({ error: 'Error al eliminar partida' }); }
});

router.post('/:id/import', async (req, res) => {
  try {
    const { data: budget } = await supabase.from('budgets').select('project_id').eq('id', req.params.id).single();
    if (!budget) return res.status(404).json({ error: 'Presupuesto no encontrado' });
    if (!budget.project_id) return res.json({ items: [], message: 'Este presupuesto no tiene proyecto asociado' });
    const { data: existing } = await supabase.from('budget_items').select('catalog_product_id').eq('budget_id', req.params.id);
    const existingIds = new Set((existing || []).map(e => e.catalog_product_id).filter(Boolean));
    const { data: maxRow } = await supabase.from('budget_items').select('display_order').eq('budget_id', req.params.id).order('display_order', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    let nextOrder = (maxRow?.display_order ?? -1) + 1;
    const [matsRes, equipRes] = await Promise.all([
      supabase.from('project_material_selections').select('*, catalog:catalog_products(id, price, brand, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado, purchase_dto, default_margin_pct, pricing_unit, included_accessories)').eq('project_id', budget.project_id),
      supabase.from('project_equipment_selections').select('*, catalog:catalog_products(id, price, brand, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado, purchase_dto, default_margin_pct, pricing_unit, included_accessories)').eq('project_id', budget.project_id),
    ]);
    const assignments = [...(matsRes.data || []).map(m => ({ ...m, cat: 'material' })), ...(equipRes.data || []).map(e => ({ ...e, cat: 'mobiliario' }))].filter(a => !a.catalog_product_id || !existingIds.has(a.catalog_product_id));
    if (assignments.length === 0) return res.json({ items: [], message: 'No hay partidas nuevas para importar' });
    const toInsert = assignments.map(a => {
      const pricing = computeCatalogPricing(a.catalog);
      return {
        budget_id: req.params.id,
        catalog_product_id: a.catalog_product_id || null,
        name: a.name,
        category: a.cat,
        quantity: parseFloat(a.quantity) || 1,
        unit: a.catalog ? pricing.unit : 'ud',
        unit_cost: pricing.unit_cost,
        markup_pct: pricing.markup_pct,
        unit_price: pricing.unit_price,
        pricing_mode: a.catalog ? pricing.pricing_mode : 'margin',
        pvp_ref: pricing.pvp_ref,
        purchase_dto: pricing.purchase_dto,
        display_order: nextOrder++,
        brand: a.catalog?.brand || null,
        longitud: a.catalog?.longitud || null,
        ancho: a.catalog?.ancho || null,
        altura: a.catalog?.altura || null,
        color_bastidor: a.catalog?.color_bastidor || null,
        color_acolchado: a.catalog?.color_acolchado || null,
        tipo_acolchado: a.catalog?.tipo_acolchado || null,
        accessories_note: a.catalog?.included_accessories || null,
        ...(a.catalog?.descripcion_cliente ? { descripcion_cliente: a.catalog.descripcion_cliente } : {}),
      };
    });
    const { data, error } = await supabase.from('budget_items').insert(toInsert).select('*');
    if (error) throw error;
    res.json({ items: data || [], message: (data?.length || 0) + ' partidas importadas' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error al importar partidas' }); }
});

// Excel para pedir precio a un proveedor: partidas sin ningún precio/coste/
// margen nuestro, con cabecera con formato, columnas ajustadas y la columna
// Total ya con fórmula (cantidad × precio unitario) para que él solo ponga
// su precio.
router.get('/:id/excel-proveedor', async (req, res) => {
  try {
    const { data: budget, error } = await supabase
      .from('budgets')
      .select('budget_number, project:client_projects(project_name, client_name), items:budget_items(*)')
      .eq('id', req.params.id)
      .single();
    if (error || !budget) return res.status(404).json({ error: 'Presupuesto no encontrado' });

    const items = (budget.items || []).sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Solicitud de precios', { views: [{ showGridLines: false }] });

    // Misma estética que el PDF del presupuesto: bandas de capítulo en los colores de Ranuse,
    // número de partida en gris, descripción redactada para el cliente y filas con fondo suave alterno.
    const COL_CAP1 = 'FFBEB0A2', COL_CAP2 = 'FF8B7F74', COL_ZEBRA = 'FFFAF9F8', COL_CABECERA = 'FFF5F3F0', COL_INPUT = 'FFFFF3B0';
    const FUENTE = 'Arial';
    const anchos = [6, 62, 24, 9, 8, 15, 15, 28];
    ws.columns = anchos.map(w => ({ width: w }));
    const N = anchos.length;
    const fino = { style: 'thin', color: { argb: 'FFEEEEEE' } };

    ws.mergeCells(1, 1, 1, N);
    const t = ws.getCell('A1');
    t.value = 'PRESUPUESTO · SOLICITUD DE PRECIOS';
    t.font = { name: FUENTE, bold: true, size: 14, color: { argb: 'FF2B2B2B' } };
    ws.getRow(1).height = 26;
    ws.mergeCells(2, 1, 2, N);
    const datos = [budget.project?.project_name, budget.budget_number ? 'Nº ' + budget.budget_number : ''].filter(Boolean).join('  ·  ');
    ws.getCell('A2').value = 'Ranuse Design' + (datos ? '  ·  ' + datos : '');
    ws.getCell('A2').font = { name: FUENTE, size: 10, color: { argb: 'FF777777' } };
    ws.mergeCells(3, 1, 3, N);
    ws.getCell('A3').value = 'Rellena solo las celdas en amarillo (precio unitario y observaciones). El total de cada partida, los subtotales y el total final se calculan solos.';
    ws.getCell('A3').font = { name: FUENTE, italic: true, size: 9, color: { argb: 'FF888888' } };

    const head = ws.getRow(5);
    ['Nº', 'DESCRIPCIÓN', 'MEDIDAS / ACABADOS', 'CANT.', 'UD', 'PRECIO UNIT. (€)', 'TOTAL (€)', 'OBSERVACIONES'].forEach((label, i) => {
      const cell = head.getCell(i + 1);
      cell.value = label;
      cell.font = { name: FUENTE, bold: true, size: 8, color: { argb: 'FF888888' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COL_CABECERA } };
      cell.alignment = { vertical: 'middle', horizontal: i >= 3 && i <= 6 ? 'right' : 'left' };
    });
    head.height = 20;

    const nivelDe = it => (Number(it.nivel_capitulo) === 2 ? 2 : 1);
    // Filas de partidas y de capítulos, para poder poner las sumas por capítulo con fórmula
    const filas = [];
    let r = 6;
    let n = 0;
    items.forEach((i, idx) => {
      if (i.is_chapter_header) { filas.push({ tipo: 'cap', it: i, row: r, nv: nivelDe(i), idx }); r += 1; return; }
      n += 1;
      filas.push({ tipo: 'par', it: i, row: r, n, idx });
      r += 1;
    });

    const sumaDe = filasG => {
      const o = [...filasG].sort((a, b) => a - b), runs = [];
      o.forEach(x => { const l = runs[runs.length - 1]; if (l && x === l[1] + 1) l[1] = x; else runs.push([x, x]); });
      return runs.map(([a, b]) => (a === b ? 'G' + a : 'G' + a + ':G' + b)).join(',');
    };
    const lineasDe = (txt, ancho) => String(txt || '').split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / ancho)), 0);
    filas.forEach(fl => {
      const row = ws.getRow(fl.row);
      if (fl.tipo === 'cap') {
        const sangria = fl.nv === 2 ? 1 : 0;
        ws.mergeCells(fl.row, 1 + sangria, fl.row, 5);
        const cell = row.getCell(1 + sangria);
        cell.value = String(fl.it.name || '').toUpperCase();
        for (let k = 1 + sangria; k <= N; k += 1) {
          const cc = row.getCell(k);
          cc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fl.nv === 2 ? COL_CAP2 : COL_CAP1 } };
          cc.font = { name: FUENTE, bold: true, size: fl.nv === 2 ? 9 : 10, color: { argb: 'FFFFFFFF' } };
          cc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        }
        // Suma del capítulo: hasta el siguiente capítulo del mismo nivel o superior
        const hijas = [];
        for (let j = fl.idx + 1; j < items.length; j += 1) {
          const o = items[j];
          if (o.is_chapter_header) { if (nivelDe(o) <= fl.nv) break; continue; }
          const pf = filas.find(x => x.idx === j);
          if (pf) hijas.push(pf.row);
        }
        if (hijas.length) {
          row.getCell(7).value = { formula: 'SUM(' + sumaDe(hijas) + ')' };
          row.getCell(7).numFmt = '#,##0.00';
          row.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };
          row.getCell(6).value = 'SUBTOTAL';
          row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
        }
        row.height = fl.nv === 2 ? 20 : 24;
        return;
      }
      const i = fl.it;
      // máquinas (equipamiento): título y debajo lo que incluye
      const texto = esMaquina(i) ? i.name + '\n' + conIncluye(i.descripcion_cliente) : (i.descripcion_cliente || i.name || '');
      const extra = i.accessories_note ? '\nIncluye: ' + i.accessories_note : '';
      const medidas = [
        [i.longitud, i.ancho, i.altura].filter(Boolean).join(' x '),
        i.color_bastidor ? 'Bast: ' + i.color_bastidor : '',
        i.color_acolchado ? 'Acol: ' + i.color_acolchado : '',
        i.tipo_acolchado ? 'Tipo: ' + i.tipo_acolchado : '',
        i.brand ? i.brand : '',
      ].filter(Boolean).join('\n');
      row.getCell(1).value = fl.n;
      row.getCell(2).value = texto + extra;
      row.getCell(3).value = medidas;
      row.getCell(4).value = Number(i.quantity) || 1;
      row.getCell(5).value = i.unit || 'ud';
      row.getCell(7).value = { formula: 'IF(F' + fl.row + '="","",D' + fl.row + '*F' + fl.row + ')' };
      row.getCell(6).numFmt = '#,##0.00';
      row.getCell(7).numFmt = '#,##0.00';
      for (let k = 1; k <= N; k += 1) {
        const cc = row.getCell(k);
        cc.border = { bottom: fino };
        if (fl.n % 2 === 0) cc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COL_ZEBRA } };
        cc.font = { name: FUENTE, size: 9, color: { argb: 'FF333333' } };
        cc.alignment = { vertical: 'middle', wrapText: true, horizontal: k >= 4 && k <= 7 ? 'right' : 'left' };
      }
      row.getCell(1).font = { name: FUENTE, size: 8, bold: true, color: { argb: 'FFAAAAAA' } };
      row.getCell(3).font = { name: FUENTE, size: 8, color: { argb: 'FF777777' } };
      [6, 8].forEach(k => { row.getCell(k).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COL_INPUT } }; });
      row.getCell(7).font = { name: FUENTE, size: 9, bold: true, color: { argb: 'FF2B2B2B' } };
      row.height = Math.max(24, Math.max(lineasDe(texto + extra, 62), lineasDe(medidas, 24)) * 13 + 8);
    });

    // Totales (con fórmulas): las partidas se suman una sola vez, sin contar las sumas de capítulo
    const filasPar = filas.filter(x => x.tipo === 'par').map(x => x.row);
    const t0 = r + 1;
    const rango = filasPar.length ? sumaDe(filasPar) : 'G6';
    const etiqueta = (rw, texto, formula, negrita, formato) => {
      ws.mergeCells(rw, 1, rw, 6);
      const cl = ws.getCell(rw, 1);
      cl.value = texto;
      cl.font = { name: FUENTE, size: negrita ? 12 : 9.5, bold: !!negrita, color: { argb: 'FF444444' } };
      cl.alignment = { horizontal: 'right', vertical: 'middle' };
      const v = ws.getCell(rw, 7);
      v.value = formula;
      v.numFmt = formato || '#,##0.00';
      v.font = { name: FUENTE, size: negrita ? 12 : 9.5, bold: !!negrita, color: { argb: 'FF111111' } };
      v.alignment = { horizontal: 'right', vertical: 'middle' };
      if (negrita) { for (let k = 1; k <= 7; k += 1) ws.getCell(rw, k).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COL_CABECERA } }; }
    };
    etiqueta(t0, 'Subtotal', { formula: 'SUM(' + rango + ')' });
    // IVA: celda editable (por defecto 21 %)
    ws.mergeCells(t0 + 1, 1, t0 + 1, 5);
    const lIva = ws.getCell(t0 + 1, 1);
    lIva.value = 'IVA (%)';
    lIva.font = { name: FUENTE, size: 9.5, color: { argb: 'FF444444' } };
    lIva.alignment = { horizontal: 'right', vertical: 'middle' };
    const pIva = ws.getCell(t0 + 1, 6);
    pIva.value = 21;
    pIva.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COL_INPUT } };
    pIva.font = { name: FUENTE, size: 9.5 };
    pIva.alignment = { horizontal: 'right' };
    const vIva = ws.getCell(t0 + 1, 7);
    vIva.value = { formula: 'G' + t0 + '*F' + (t0 + 1) + '/100' };
    vIva.numFmt = '#,##0.00';
    vIva.font = { name: FUENTE, size: 9.5 };
    vIva.alignment = { horizontal: 'right' };
    etiqueta(t0 + 2, 'TOTAL', { formula: 'G' + t0 + '+G' + (t0 + 1) }, true);
    ws.getRow(t0 + 2).height = 24;

    ws.views = [{ state: 'frozen', ySplit: 5, showGridLines: false }];
    ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="solicitud-precios-' + (budget.budget_number || 'presupuesto') + '.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Error al generar el Excel de proveedor:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Error al generar el Excel' });
  }
});

router.get('/:id/pdf-cliente', async (req, res) => {
  try {
    const { iva: ivaRaw = 21, irpf: irpfRaw = 0, show_unit_price = 'true', show_discount = 'true', show_total_col = 'true', show_savings = 'true', show_subtotals = 'true' } = req.query;
    // parseFloat('') da NaN, y el default de la desestructuración NO salta con
    // string vacío (solo con undefined) — si el campo IVA/IRPF% se queda vacío
    // un instante en el formulario, el query llega como '' y el TOTAL del PDF
    // salía NaN. Forzamos aquí un número válido siempre.
    const iva = Number.isFinite(parseFloat(ivaRaw)) ? parseFloat(ivaRaw) : 21;
    const irpf = Number.isFinite(parseFloat(irpfRaw)) ? parseFloat(irpfRaw) : 0;
    const showUnitPrice = show_unit_price !== 'false';
    const showDiscount = show_discount !== 'false';
    const showTotalCol = show_total_col !== 'false';
    const showSavings = show_savings !== 'false';
    const showSubtotals = show_subtotals !== 'false';

    const { data: budget, error } = await supabase
      .from('budgets')
      .select('*, project:client_projects(id, client_name, project_name, client_nif, client_phone, client_address, client_city, client_email), items:budget_items(*)')
      .eq('id', req.params.id)
      .single();
    if (error || !budget) return res.status(404).json({ error: 'Presupuesto no encontrado' });

    const items = (budget.items || []).sort((a, b) => (a.display_order || 0) - (b.display_order || 0));

    const catalogIds = items.filter(i => i.catalog_product_id).map(i => i.catalog_product_id);
    let catalogMap = {};
    if (catalogIds.length > 0) {
      const { data: products } = await supabase.from('catalog_products').select('id, photo_url').in('id', catalogIds);
      (products || []).forEach(p => { catalogMap[p.id] = p.photo_url; });
    }

    const { data: settingsData } = await supabase.from('settings').select('*').eq('id', 1).single();
    const settings = settingsData || {};

    // FIX #3 (bug del subtotal del PDF): antes, subtotalBruto y lineDiscountTotal usaban
    // siempre `unit_price`. Para partidas en modo PVP+Dto, unit_price puede no reflejar el
    // PVP real (dato heredado de partidas guardadas antes del FIX #2, o simplemente
    // desincronizado), así que el subtotal del PDF podía no coincidir con la suma real
    // de las líneas que el cliente ve en la tabla (que sí usan pvp_ref más abajo).
    // Ahora usamos lineListPrice(), la misma fuente de verdad que usa computeTotals()
    // y las filas de la tabla: pvp_ref para modo PVP, unit_price para modo margen.
    const globalDto = parseFloat(budget.global_discount_pct) || 0;
    const subtotalBruto = items.reduce((s, i) => s + lineListPrice(i) * (parseFloat(i.quantity) || 1), 0);
    // Las partidas marcadas «ya abonado» (p. ej. un diseño que el cliente ya pagó) se descuentan, pero NO cuentan como ahorro.
    const lineDiscountTotal = items.reduce((s, i) => {
      if (i.ya_abonado === true) return s;
      const lineTotal = lineListPrice(i) * (parseFloat(i.quantity) || 1);
      return s + lineTotal * dtoEfectivo(i) / 100;
    }, 0);
    const abonadoTotal = items.reduce((s, i) => {
      if (i.ya_abonado !== true) return s;
      const lineTotal = lineListPrice(i) * (parseFloat(i.quantity) || 1);
      return s + lineTotal * dtoEfectivo(i) / 100;
    }, 0);
    const subtotalAfterLines = subtotalBruto - lineDiscountTotal - abonadoTotal;
    const globalDiscountAmount = baseDtoGlobal(items) * globalDto / 100;
    const subtotal = subtotalAfterLines - globalDiscountAmount;
    const totalSavings = lineDiscountTotal + globalDiscountAmount;
    const ivaAmount = subtotal * (parseFloat(iva) / 100);
    const irpfAmount = subtotal * (parseFloat(irpf) / 100);
    const total = subtotal + ivaAmount - irpfAmount;
    const fmtEur = n => Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });

    const budgetNumber = budget.budget_number || ('RAN-' + String(Math.floor(Math.random() * 999) + 1).padStart(3, '0'));
    const dateStr = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });

    const doc = new PDFDocument({ margin: 0, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="presupuesto-' + budgetNumber + '.pdf"');
    doc.pipe(res);

    const W = 595, H = 842;
    const margin = 45;

    // HEADER
    doc.rect(0, 0, W, 70).fill(BRAND.dark);
    const logoPath = path.join(__dirname, '..', 'Icono Blanco.png');
    try { doc.image(logoPath, margin, 12, { height: 46 }); } catch {}
    doc.fillColor('#999999').fontSize(8).font('Helvetica').text('PRESUPUESTO', 0, 14, { align: 'right', width: W - margin });
    doc.fillColor('#ffffff').fontSize(13).font('Helvetica-Bold').text('Nº ' + budgetNumber, 0, 27, { align: 'right', width: W - margin });
    doc.fillColor('#999999').fontSize(8).font('Helvetica').text(dateStr, 0, 46, { align: 'right', width: W - margin });

    // INFO BLOCK
    const infoY = 90;
    doc.fillColor(BRAND.primary).fontSize(7).font('Helvetica-Bold').text('DE', margin, infoY);
    doc.fillColor(BRAND.dark).fontSize(9).font('Helvetica-Bold').text(BRAND.contact, margin, infoY + 12);
    doc.fillColor('#555555').fontSize(8).font('Helvetica')
      .text(BRAND.name, margin, infoY + 25)
      .text(BRAND.address, margin, infoY + 36)
      .text(BRAND.city, margin, infoY + 47)
      .text('NIF: ' + BRAND.nif, margin, infoY + 58)
      .text('Tel: ' + BRAND.phone, margin, infoY + 69)
      .text(BRAND.email, margin, infoY + 80);

    const colR = W / 2 + 10;
    const p = budget.project;
    const clientTitle = p?.client_name || budget.budget_name || 'Presupuesto';
    doc.fillColor(BRAND.primary).fontSize(7).font('Helvetica-Bold').text('PARA', colR, infoY);
    doc.fillColor(BRAND.dark).fontSize(9).font('Helvetica-Bold').text(clientTitle, colR, infoY + 12);
    doc.fillColor('#555555').fontSize(8).font('Helvetica');
    let clientY = infoY + 25;
    if (p?.project_name) { doc.text(p.project_name, colR, clientY); clientY += 11; }
    if (p?.client_address) { doc.text(p.client_address, colR, clientY); clientY += 11; }
    if (p?.client_city) { doc.text(p.client_city, colR, clientY); clientY += 11; }
    if (p?.client_nif) { doc.text('NIF: ' + p.client_nif, colR, clientY); clientY += 11; }
    if (p?.client_phone) { doc.text('Tel: ' + p.client_phone, colR, clientY); clientY += 11; }
    if (p?.client_email) { doc.text(p.client_email, colR, clientY); }

    const lineY = infoY + 100;
    doc.moveTo(margin, lineY).lineTo(W - margin, lineY).strokeColor(BRAND.primary).lineWidth(0.5).stroke();

    // TABLA
    let y = lineY + 16;
    const colCant = { w: 45, x: W - margin - (showUnitPrice ? 65 : 0) - (showDiscount ? 45 : 0) - (showTotalCol ? 70 : 0) - 85 };
    const colUd   = { w: 40, x: colCant.x + colCant.w };
    const colPu   = showUnitPrice ? { w: 65, x: colUd.x + colUd.w } : null;
    const colDto  = showDiscount  ? { w: 45, x: (colPu ? colPu.x + colPu.w : colUd.x + colUd.w) } : null;
    const colTot  = showTotalCol  ? { w: 70, x: W - margin - 70 } : null;

    doc.rect(margin, y, W - margin * 2, 20).fill('#f5f3f0');
    doc.fillColor('#888888').fontSize(7).font('Helvetica-Bold')
      .text('N', margin + 4, y + 6)
      .text('PRODUCTO / DESCRIPCION', margin + 22, y + 6)
      .text('ESPECIF.', margin + 200, y + 6)
      .text('CANT.', colCant.x, y + 6, { width: colCant.w, align: 'right' })
      .text('UD', colUd.x, y + 6, { width: colUd.w, align: 'right' });
    if (colPu)  doc.text('P. UNIT.', colPu.x,  y + 6, { width: colPu.w,  align: 'right' });
    if (colDto) doc.text('DTO%',     colDto.x, y + 6, { width: colDto.w, align: 'right' });
    if (colTot) doc.text('TOTAL',    colTot.x, y + 6, { width: colTot.w, align: 'right' });
    y += 22;

    // Sumas por capítulo: una zona suma todo lo que hay hasta la siguiente zona (incluidos sus oficios); un oficio, hasta el siguiente oficio o zona
    const totalLinea = it => { const base = lineListPrice(it), dto = dtoEfectivo(it); return ((it.pricing_mode || 'margin') === 'pvp' ? base * (1 - dto / 100) : base) * (parseFloat(it.quantity) || 1); };
    const nivelDe = it => (Number(it.nivel_capitulo) === 2 ? 2 : 1);
    const subtotales = new Map();
    if (showSubtotals) items.forEach((it, i) => {
      if (!it.is_chapter_header) return;
      let suma = 0, hay = false;
      for (let j = i + 1; j < items.length; j++) { const o = items[j]; if (o.is_chapter_header) { if (nivelDe(o) <= nivelDe(it)) break; continue; } suma += totalLinea(o); hay = true; }
      if (hay) subtotales.set(it.id, suma);
    });

    let rowNum = 1;
    for (const item of items) {
      // Los capítulos (is_chapter_header) son solo un separador visual entre
      // grupos de partidas, no una partida en sí — antes se dibujaban con la
      // misma fila (número, imagen, cantidad, unidad) que un producto normal,
      // así que en el PDF eran indistinguibles de una partida real. Se
      // dibujan aparte, como una banda de color con el texto en blanco, sin
      // número de línea, sin columnas numéricas y sin consumir la numeración
      // de las partidas.
      if (item.is_chapter_header) {
        const nv = nivelDe(item), chapH = nv === 2 ? 20 : 24, x0 = margin + (nv === 2 ? 14 : 0), anchoB = W - margin * 2 - (nv === 2 ? 14 : 0), st = subtotales.get(item.id);
        if (y + chapH > H - 140) { doc.addPage(); y = margin; }
        doc.rect(x0, y, anchoB, chapH).fill(nv === 2 ? '#8b7f74' : BRAND.primary);
        doc.fillColor('#ffffff').fontSize(nv === 2 ? 8.5 : 9.5).font('Helvetica-Bold').text((item.name || '').toUpperCase(), x0 + 10, y + chapH / 2 - 5, { width: anchoB - (st != null ? 200 : 20) });
        if (st != null) doc.fontSize(nv === 2 ? 8 : 8.5).text('SUBTOTAL ' + fmtEur(st), x0 + anchoB - 190, y + chapH / 2 - 4.5, { width: 180, align: 'right' });
        y += chapH;
        continue;
      }

      const imageUrl = item.image_url || (item.catalog_product_id ? catalogMap[item.catalog_product_id] : null);
      const imgH = 38;
      const textXforCalc = margin + 22 + imgH + 8;
      const textWforCalc = (margin + 195) - textXforCalc;
      doc.fontSize(8.5).font('Helvetica');
      // máquinas (equipamiento): título en negrita y debajo lo que incluye
      const maquina = esMaquina(item);
      const textoCliente = maquina ? (item.name || '') : (item.descripcion_cliente || item.name || '');
      const incluye = maquina ? conIncluye(item.descripcion_cliente) : '';
      doc.font(maquina ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      const tituloH = doc.heightOfString(textoCliente, { width: textWforCalc });
      doc.font('Helvetica').fontSize(7.5);
      const incluyeH = incluye ? doc.heightOfString(incluye, { width: textWforCalc }) + 3 : 0;
      doc.fontSize(8.5);
      const nameH = tituloH + incluyeH;
      const brandH = item.brand ? doc.heightOfString(item.brand, { width: textWforCalc, fontSize: 7 }) : 0;
      const accessoriesH = item.accessories_note ? doc.heightOfString('Incluye: ' + item.accessories_note, { width: textWforCalc, fontSize: 6.5 }) : 0;
      const textBlockH = nameH + (brandH ? brandH + 3 : 0) + (accessoriesH ? accessoriesH + 3 : 0);

      // Especificaciones (columna derecha) — cada línea puede envolver a más
      // de una línea real (ej. "L:75 A:190 H:225cm" en una columna estrecha),
      // así que se mide con heightOfString en vez de asumir una altura fija
      // por campo — si no, un campo largo se solapaba con el siguiente.
      const specX = margin + 200;
      const specW = colCant.x - specX - 8;
      doc.fontSize(6.5).font('Helvetica');
      const dims = [item.longitud && 'L:' + item.longitud, item.ancho && 'A:' + item.ancho, item.altura && 'H:' + item.altura].filter(Boolean).join(' ');
      const dimsText = dims ? dims + 'cm' : '';
      const dimsH = dimsText ? doc.heightOfString(dimsText, { width: specW }) : 0;
      const bastH = item.color_bastidor ? doc.heightOfString('Bast: ' + item.color_bastidor, { width: specW }) : 0;
      const acolH = item.color_acolchado ? doc.heightOfString('Acol: ' + item.color_acolchado, { width: specW }) : 0;
      const tipoH = item.tipo_acolchado ? doc.heightOfString('Tipo: ' + item.tipo_acolchado, { width: specW }) : 0;
      const specGap = 2;
      const specsBlockH = [dimsH, bastH, acolH, tipoH].filter(Boolean).reduce((sum, h, i) => sum + h + (i > 0 ? specGap : 0), 0);

      const rowH = Math.max(imgH + 18, textBlockH + 16, specsBlockH + 16);
      if (y + rowH > H - 140) { doc.addPage(); y = margin; }
      if (rowNum % 2 === 0) doc.rect(margin, y, W - margin * 2, rowH).fill('#faf9f8');

      doc.fillColor(BRAND.primary).fontSize(7.5).font('Helvetica-Bold').text(String(rowNum).padStart(2, '0'), margin + 4, y + rowH / 2 - 5);

      const imgX = margin + 22;
      if (imageUrl) {
        const buf = await fetchImageBuffer(imageUrl);
        if (buf) {
          try {
            doc.save();
            doc.rect(imgX, y + 6, imgH, imgH).clip();
            doc.image(buf, imgX, y + 6, { width: imgH, height: imgH, cover: [imgH, imgH] });
            doc.restore();
          } catch { doc.restore(); }
        }
      }

      const textX = imgX + imgH + 8;
      const textW = (margin + 195) - textX;
      doc.fillColor(BRAND.dark).fontSize(8.5).font(maquina ? 'Helvetica-Bold' : 'Helvetica').text(textoCliente, textX, y + 8, { width: textW });
      if (incluye) doc.fillColor('#666666').fontSize(7.5).font('Helvetica').text(incluye, textX, doc.y + 3, { width: textW });
      const nameBottom = doc.y;
      const subLines = item.brand || '';
      let afterBrandY = nameBottom;
      if (subLines) {
        doc.fillColor('#aaaaaa').fontSize(7).font('Helvetica').text(subLines, textX, Math.max(nameBottom + 1, y + 8), { width: textW });
        afterBrandY = doc.y;
      }
      if (item.accessories_note) {
        doc.fillColor('#999999').fontSize(6.5).font('Helvetica-Oblique').text('Incluye: ' + item.accessories_note, textX, Math.max(afterBrandY + 1, y + 8), { width: textW });
      }

      // Especificaciones — misma medición que arriba, para que cada línea se
      // dibuje justo debajo de donde terminó realmente la anterior.
      let specY = y + 8;
      if (dimsText) { doc.fillColor('#666666').fontSize(6.5).font('Helvetica').text(dimsText, specX, specY, { width: specW }); specY += dimsH + specGap; }
      if (item.color_bastidor) { doc.fillColor('#888888').fontSize(6.5).font('Helvetica').text('Bast: ' + item.color_bastidor, specX, specY, { width: specW }); specY += bastH + specGap; }
      if (item.color_acolchado) { doc.fillColor('#888888').fontSize(6.5).font('Helvetica').text('Acol: ' + item.color_acolchado, specX, specY, { width: specW }); specY += acolH + specGap; }
      if (item.tipo_acolchado) { doc.fillColor('#888888').fontSize(6.5).font('Helvetica').text('Tipo: ' + item.tipo_acolchado, specX, specY, { width: specW }); }

      // Columnas numéricas
      const midY = y + rowH / 2 - 5;
      const lineDto = dtoEfectivo(item);
      const isPvpMode = (item.pricing_mode || 'margin') === 'pvp';
      const pvpBase = lineListPrice(item);
      // P. UNIT. = PVP bruto en modo PVP, precio venta en modo margen
      const unitFinal = isPvpMode ? pvpBase * (1 - lineDto / 100) : pvpBase;
      const lineFinal = unitFinal * (parseFloat(item.quantity) || 1);
      doc.fillColor(BRAND.dark).fontSize(8.5).font('Helvetica')
        .text(String(item.quantity || 1), colCant.x, midY, { width: colCant.w, align: 'right' })
        .text(item.unit || 'ud', colUd.x, midY, { width: colUd.w, align: 'right' });
      if (colPu) doc.text(fmtEur(pvpBase), colPu.x, midY, { width: colPu.w, align: 'right' });
      if (colDto) {
        if (item.ya_abonado === true && lineDto > 0) {
          doc.fillColor('#777777').fontSize(7).font('Helvetica-Oblique').text('abonado', colDto.x, midY + 1, { width: colDto.w, align: 'right' });
        } else if (lineDto > 0) {
          doc.fillColor('#c0392b').fontSize(8.5).font('Helvetica-Bold').text('-' + lineDto + '%', colDto.x, midY, { width: colDto.w, align: 'right' });
        } else {
          doc.fillColor('#aaaaaa').fontSize(8.5).font('Helvetica').text('—', colDto.x, midY, { width: colDto.w, align: 'right' });
        }
      }
      if (colTot) doc.fillColor(BRAND.dark).fontSize(8.5).font('Helvetica-Bold').text(fmtEur(lineFinal), colTot.x, midY, { width: colTot.w, align: 'right' });

      doc.moveTo(margin, y + rowH).lineTo(W - margin, y + rowH).strokeColor('#eeeeee').lineWidth(0.3).stroke();
      y += rowH;
      rowNum++;
    }

    // TOTALES
    y += 20;
    if (y > H - 200) { doc.addPage(); y = margin + 20; }
    const totW = 220;
    const totX = W - margin - totW;
    doc.moveTo(totX, y - 4).lineTo(W - margin, y - 4).strokeColor('#dddddd').lineWidth(0.5).stroke();
    y += 4;

    const drawRow = (label, value, bold, color) => {
      doc.fillColor('#888888').fontSize(8.5).font('Helvetica').text(label, totX, y);
      doc.fillColor(color || BRAND.dark).fontSize(8.5).font(bold ? 'Helvetica-Bold' : 'Helvetica').text(value, totX, y, { width: totW, align: 'right' });
      y += 16;
    };

    // FIX #4: el toggle showDiscount decide entre dos presentaciones, ambas
    // matemáticamente consistentes por sí solas:
    //  - Visible (showDiscount=true): se muestra el Subtotal BRUTO (antes de
    //    descuentos), seguido de las líneas de descuento por producto/global,
    //    de forma que Subtotal − Descuentos + IVA − IRPF = TOTAL.
    //  - Oculto (showDiscount=false): se muestra directamente el Subtotal NETO
    //    (ya con los descuentos restados) y no se dibuja ninguna línea de
    //    descuento, de forma que Subtotal + IVA − IRPF = TOTAL sin pasos
    //    intermedios que el cliente no vea.
    // Antes, el Subtotal mostrado era siempre el bruto pero la línea de
    // descuento solo aparecía si showDiscount era true, así que al ocultarla
    // el Subtotal + IVA dejaba de coincidir con el TOTAL (había un descuento
    // aplicado "por dentro" sin ninguna línea que lo explicara).
    drawRow('Subtotal', fmtEur(showDiscount ? subtotalBruto : subtotal));
    if (showDiscount && lineDiscountTotal > 0) drawRow('Descuentos por producto', '-' + fmtEur(lineDiscountTotal), false, '#c0392b');
    if (showDiscount && abonadoTotal > 0) drawRow('Ya abonado anteriormente', '-' + fmtEur(abonadoTotal), false, '#555555');
    if (showDiscount && globalDto > 0) drawRow('Descuento global', '-' + fmtEur(globalDiscountAmount), false, '#c0392b');
    // Base imponible = subtotal ya con los descuentos aplicados, sobre la que
    // se calculan IVA e IRPF. Si no hay descuentos, coincide con el Subtotal
    // de arriba, así que no hace falta repetirla.
    if (showDiscount && (lineDiscountTotal > 0 || abonadoTotal > 0 || globalDto > 0)) drawRow('Base imponible', fmtEur(subtotal), true);
    if (parseFloat(iva) > 0) drawRow('IVA (' + iva + '%)', fmtEur(ivaAmount));
    if (parseFloat(irpf) > 0) drawRow('Retención IRPF (' + irpf + '%)', '-' + fmtEur(irpfAmount), false, '#cc3333');

    y += 4;
    doc.rect(totX - 10, y - 4, totW + 10, 28).fill('#f5f3f0');
    doc.fillColor(BRAND.dark).fontSize(11).font('Helvetica-Bold').text('TOTAL', totX, y + 4);
    doc.fillColor(BRAND.dark).fontSize(13).font('Helvetica-Bold').text(fmtEur(total), totX, y + 2, { width: totW, align: 'right' });
    y += 38;

    // Oferta "si contratas todo junto": se enseña aparte, sin tocar el total normal
    const packPct = parseFloat(budget.pack_discount_pct) || 0;
    const packEur = parseFloat(budget.pack_discount_eur) || 0;
    const cond = await condicionesDe(budget.id).catch(() => ({ texto: TEXTO_BASE, incluir: false, hitosSoloFirme: false }));
    // reservas = capítulos de primer nivel cuyo nombre habla de reserva, imprevistos o pendientes de definir
    let capActual = '', reservaNeta = 0;
    for (const i of items) {
      if (i.is_chapter_header) { if ((parseInt(i.nivel_capitulo, 10) || 1) === 1) capActual = String(i.name || ''); continue; }
      if (/reserva|imprevist|pendientes? de definir/i.test(capActual)) reservaNeta += lineListPrice(i) * (parseFloat(i.quantity) || 1) * (1 - dtoEfectivo(i) / 100);
    }
    const ratioFirme = subtotalAfterLines > 0 ? Math.max(0, Math.min(1, (subtotalAfterLines - reservaNeta) / subtotalAfterLines)) : 1;
    const totalFirme = total * ratioFirme, totalReservas = total - totalFirme;
    let baseCalendario = cond.hitosSoloFirme && reservaNeta > 0 ? totalFirme : total; // con oferta, el calendario de pagos se calcula sobre el precio de la oferta
    if ((packEur > 0 || packPct > 0) && total > 0 && !(cond.hitosSoloFirme && reservaNeta > 0)) {
      // Si hay importe en euros manda sobre el %. El importe es lo que ahorra el cliente sobre el total final.
      const ahorroPack = packEur > 0 ? Math.min(packEur, total) : total * packPct / 100;
      const totalPack = total - ahorroPack;
      baseCalendario = totalPack;
      // Las partidas en negativo (p. ej. un diseño ya abonado) se enseñan sumadas al descuento, con IVA como el resto del recuadro
      const abonadoNeg = items.reduce((t, i) => {
        const l = lineListPrice(i) * (1 - dtoEfectivo(i) / 100) * (parseFloat(i.quantity) || 1);
        return l < 0 ? t - l : t;
      }, 0);
      const descuentoMostrado = ahorroPack + abonadoNeg * (1 + (parseFloat(iva) || 0) / 100);
      if (y > H - 130) { doc.addPage(); y = margin + 20; }
      const hCaja = abonadoNeg > 0 ? 78 : 64;
      doc.rect(margin, y, W - margin * 2, hCaja).fill('#eef7f1');
      doc.rect(margin, y, 4, hCaja).fill('#2e7d4f');
      doc.fillColor('#2e7d4f').fontSize(8).font('Helvetica-Bold').text('OFERTA SI CONTRATAS TODO JUNTO', margin + 16, y + 11);
      doc.fillColor('#555555').fontSize(10).font('Helvetica').text('El precio total es de', margin + 16, y + 30, { width: 150 });
      doc.fillColor('#2e7d4f').fontSize(10).font('Helvetica-Bold').text('Total descuentos: -' + fmtEur(descuentoMostrado), margin + 16, y + 46, { width: 260 });
      doc.fillColor('#1f6b40').fontSize(24).font('Helvetica-Bold').text(fmtEur(totalPack), margin + 16, y + 26, { width: W - margin * 2 - 32, align: 'right' });
      doc.fillColor('#777777').fontSize(7.5).font('Helvetica').text(parseFloat(iva) > 0 ? 'impuestos incluidos' : 'impuestos no incluidos', margin + 16, y + 52, { width: W - margin * 2 - 32, align: 'right' });
      if (abonadoNeg > 0) doc.fillColor('#6b8f78').fontSize(7.5).font('Helvetica').text('La suma de descuentos incluye la oferta (' + fmtEur(ahorroPack) + ') más lo ya abonado anteriormente (' + fmtEur(abonadoNeg * (1 + (parseFloat(iva) || 0) / 100)) + '), impuestos incluidos.', margin + 16, y + 63, { width: W - margin * 2 - 32 });
      y += hCaja + 16;
    }

    if (showSavings && totalSavings > 0 && !(packEur > 0 || packPct > 0)) {
      if (y > H - 120) { doc.addPage(); y = margin + 20; }
      const pctAhorro = subtotalBruto > 0 ? (totalSavings / subtotalBruto) * 100 : 0;
      doc.rect(margin, y, W - margin * 2, 56).fill('#0a0a0a');
      doc.rect(margin, y, 4, 56).fill('#4caf7a');
      doc.fillColor('#4caf7a').fontSize(8).font('Helvetica-Bold').text('TU AHORRO CON RANUSE DESIGN', margin + 18, y + 10);
      doc.fillColor('#6fe0a0').fontSize(24).font('Helvetica-Bold').text(fmtEur(totalSavings), margin + 18, y + 23);
      if (pctAhorro > 0) doc.fillColor('#6fe0a0').fontSize(13).font('Helvetica-Bold').text('-' + pctAhorro.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + '%', W - margin - 120, y + 12, { width: 104, align: 'right' });
      doc.fillColor('rgba(255,255,255,0.5)').fontSize(7.5).font('Helvetica').text('Descuento total aplicado sobre precio de tarifa', W - margin - 220, y + 36, { width: 204, align: 'right' });
      y += 72;
    }

    const calendarioPagos = Array.isArray(budget.payment_schedule) ? budget.payment_schedule.filter(h => h && parseFloat(h.pct) > 0) : [];
    if (settings.bank_iban || settings.payment_methods || budget.payment_option_text || calendarioPagos.length) {
      y += 10;
      if (y > H - 100) { doc.addPage(); y = margin + 20; }
      doc.moveTo(margin, y).lineTo(W - margin, y).strokeColor('#eeeeee').lineWidth(0.3).stroke();
      y += 12;
      doc.fillColor(BRAND.primary).fontSize(7).font('Helvetica-Bold').text('DATOS DE PAGO', margin, y);
      y += 12;
      if (settings.bank_name) { doc.fillColor('#555555').fontSize(8).font('Helvetica').text(settings.bank_name, margin, y); y += 11; }
      if (settings.bank_iban) { doc.fillColor(BRAND.dark).fontSize(9).font('Helvetica-Bold').text(settings.bank_iban, margin, y); y += 14; }
      if (budget.payment_option_text) {
        doc.fillColor('#555555').fontSize(8).font('Helvetica').text(budget.payment_option_text, margin, y, { width: W - margin * 2 });
        y += 11;
      } else if (settings.payment_methods) {
        doc.fillColor('#555555').fontSize(8).font('Helvetica').text(settings.payment_methods, margin, y);
        y += 11;
      }
      if (calendarioPagos.length) {
        y += 4;
        calendarioPagos.forEach((h, i) => {
          if (y > H - 60) { doc.addPage(); y = margin + 20; }
          const importe = baseCalendario * (parseFloat(h.pct) / 100);
          doc.fillColor('#555555').fontSize(8).font('Helvetica').text((i + 1) + '. ' + (h.concepto || 'Pago') + ' (' + Number(h.pct).toLocaleString('es-ES') + '%)', margin, y, { width: W - margin * 2 - 110 });
          doc.fillColor(BRAND.dark).fontSize(8.5).font('Helvetica-Bold').text(fmtEur(importe), W - margin - 100, y, { width: 100, align: 'right' });
          y += 13;
        });
        const sumaPct = calendarioPagos.reduce((s, h) => s + (parseFloat(h.pct) || 0), 0);
        if (Math.abs(sumaPct - 100) > 0.01) { doc.fillColor('#cc3333').fontSize(7).font('Helvetica').text('Aviso: el calendario suma ' + sumaPct + '%', margin, y); y += 10; }
        if (cond.hitosSoloFirme && reservaNeta > 0) {
          if (y > H - 90) { doc.addPage(); y = margin + 20; }
          doc.fillColor(BRAND.dark).fontSize(8).font('Helvetica-Bold').text('Importe firme (base de los hitos)', margin, y, { width: W - margin * 2 - 110 }); doc.text(fmtEur(totalFirme), W - margin - 100, y, { width: 100, align: 'right' }); y += 12;
          doc.fillColor('#555555').fontSize(8).font('Helvetica').text('Reservas por pendientes de definir e imprevistos (no incluidas en los hitos)', margin, y, { width: W - margin * 2 - 110 }); doc.text(fmtEur(totalReservas), W - margin - 100, y, { width: 100, align: 'right' }); y += 12;
          doc.fillColor('#777777').fontSize(7).font('Helvetica-Oblique').text('Las reservas se facturan aparte, solo cuando se aprueban y por su importe real; lo no utilizado se descuenta de la factura final.', margin, y, { width: W - margin * 2 }); y += 18;
        }
        doc.fillColor('#777777').fontSize(7).font('Helvetica-Oblique').text('Cada hito se factura cuando Ranuse Design comunica por escrito que se ha cumplido la condición indicada.', margin, y, { width: W - margin * 2 }); y += 10;
        doc.fillColor('#999999').fontSize(7).font('Helvetica-Oblique').text(((cond.hitosSoloFirme && reservaNeta > 0) ? 'Importes sobre el importe firme' : baseCalendario !== total ? 'Importes sobre el precio con la oferta' : 'Importes sobre el total del presupuesto') + (parseFloat(iva) > 0 ? ' (IVA incluido).' : '.'), margin, y); y += 11;
      }
      if (settings.payment_notes && !calendarioPagos.length) { doc.fillColor('#888888').fontSize(7.5).font('Helvetica').text(settings.payment_notes, margin, y, { width: W - margin * 2 }); y += 11; }
    }

    if (settings.warranty_text) {
      y += 10;
      if (y > H - 100) { doc.addPage(); y = margin + 20; }
      doc.moveTo(margin, y).lineTo(W - margin, y).strokeColor('#eeeeee').lineWidth(0.3).stroke();
      y += 12;
      doc.fillColor(BRAND.primary).fontSize(7).font('Helvetica-Bold').text('GARANTÍA', margin, y);
      y += 12;
      doc.fillColor('#555555').fontSize(8).font('Helvetica').text(settings.warranty_text, margin, y, { width: W - margin * 2 });
      y += 11;
    }

    if (budget.install_shipping_note) {
      y += 10;
      if (y > H - 100) { doc.addPage(); y = margin + 20; }
      doc.moveTo(margin, y).lineTo(W - margin, y).strokeColor('#eeeeee').lineWidth(0.3).stroke();
      y += 12;
      doc.fillColor(BRAND.primary).fontSize(7).font('Helvetica-Bold').text('INSTALACIÓN Y ENVÍO', margin, y);
      y += 12;
      doc.fillColor('#555555').fontSize(8).font('Helvetica').text(budget.install_shipping_note, margin, y, { width: W - margin * 2 });
    }

    // CONDICIONES DEL CONTRATO (texto editable en el CRM)
    if (cond.incluir && String(cond.texto || '').trim()) {
      doc.addPage(); y = margin + 20;
      doc.fillColor(BRAND.primary).fontSize(9).font('Helvetica-Bold').text('CONDICIONES DEL CONTRATO', margin, y); y += 8;
      doc.moveTo(margin, y + 6).lineTo(W - margin, y + 6).strokeColor('#dddddd').lineWidth(0.5).stroke(); y += 18;
      for (const par of String(cond.texto).split(/\n\s*\n/).map(t => t.trim()).filter(Boolean)) {
        const m = /^(\d+\.\s+[^.]{2,80}\.)\s+([\s\S]*)$/.exec(par);
        const titulo = m ? m[1] : '', cuerpo = m ? m[2] : par;
        const hT = titulo ? doc.font('Helvetica-Bold').fontSize(8.5).heightOfString(titulo, { width: W - margin * 2 }) + 2 : 0;
        const hC = doc.font('Helvetica').fontSize(8).heightOfString(cuerpo, { width: W - margin * 2, lineGap: 1 });
        if (y + hT + hC > H - 70) { doc.addPage(); y = margin + 20; }
        if (titulo) { doc.fillColor(BRAND.dark).fontSize(8.5).font('Helvetica-Bold').text(titulo, margin, y, { width: W - margin * 2 }); y += hT; }
        doc.fillColor('#444444').fontSize(8).font('Helvetica').text(cuerpo, margin, y, { width: W - margin * 2, lineGap: 1 }); y += hC + 9;
      }
      if (y > H - 130) { doc.addPage(); y = margin + 20; }
      y += 14;
      doc.fillColor('#666666').fontSize(7.5).font('Helvetica').text('Conforme, el cliente:', margin, y); doc.text('Ranuse Design:', W / 2 + 10, y); y += 44;
      doc.moveTo(margin, y).lineTo(margin + 200, y).strokeColor('#999999').lineWidth(0.5).stroke(); doc.moveTo(W / 2 + 10, y).lineTo(W / 2 + 210, y).stroke();
      doc.fillColor('#999999').fontSize(7).text('Nombre, fecha y firma', margin, y + 4); doc.text('Nombre, fecha y firma', W / 2 + 10, y + 4);
    }

    // FOOTER
    doc.rect(0, H - 42, W, 42).fill(BRAND.dark);
    try { doc.image(logoPath, W / 2 - 15, H - 36, { height: 24 }); } catch {}

    doc.end();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'Error al generar PDF' });
  }
});

/**
 * POST /api/budgets/:id/export-pdf
 * Genera el PDF de cara al cliente (mismos parámetros/valores por defecto
 * que /pdf-cliente) y lo guarda como copia en Supabase Storage, dejando la
 * URL en budgets.pdf_url. Se usa desde el Asistente IA justo después de
 * crear un presupuesto, para dejar ya un PDF guardado sin que haga falta
 * entrar a Presupuestos a generarlo a mano.
 */
router.post('/:id/export-pdf', async (req, res) => {
  try {
    const { iva = 21, irpf = 0, show_unit_price = 'true', show_discount = 'true', show_total_col = 'true', show_savings = 'true' } = req.query;
    const params = new URLSearchParams({ iva, irpf, show_unit_price, show_discount, show_total_col, show_savings }).toString();
    const port = process.env.PORT || 3001;
    const pdfRes = await fetch(`http://localhost:${port}/api/budgets/${req.params.id}/pdf-cliente?${params}`, {
      headers: { Authorization: `Bearer ${internalAdminToken()}` },
    });
    if (!pdfRes.ok) throw new Error('No se pudo generar el PDF');
    const buffer = Buffer.from(await pdfRes.arrayBuffer());

    const { data: budget, error: errBudget } = await supabase.from('budgets').select('budget_number, pdf_url').eq('id', req.params.id).single();
    if (errBudget || !budget) return res.status(404).json({ error: 'Presupuesto no encontrado' });

    if (budget.pdf_url) await deleteBudgetPdf(budget.pdf_url);
    const pdf_url = await uploadBudgetPdf(buffer, budget.budget_number, req.params.id);

    const { data, error } = await supabase
      .from('budgets')
      .update({ pdf_url, pdf_generated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select('*')
      .single();
    if (error) throw error;

    res.json({ budget: data, pdf_url });
  } catch (err) {
    console.error('Error al exportar y guardar PDF:', err);
    res.status(500).json({ error: 'Error al exportar y guardar PDF' });
  }
});

export default router;
