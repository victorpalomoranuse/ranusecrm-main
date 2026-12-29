// De qué proveedor es cada línea del listado de un proyecto, y el Excel con una pestaña por proveedor.
// Muchas líneas no tienen la marca rellena, así que se busca por este orden: marca de la ficha, marca del producto
// del catálogo, un proveedor conocido escrito en el nombre, la web del enlace de compra y un final tipo «… - TZFIT».
// Lo que se elige a mano en «Exportar por proveedor» manda sobre todo eso.

import { supabase } from '../config/supabase.js';

export const SIN_PROVEEDOR = 'Sin proveedor';

const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const claveProveedor = (s) => limpio(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const sufijo = (nombre) => /\s[-–—]\s*([A-ZÑ&]{3,})$/.exec(limpio(nombre))?.[1] || '';

// «www.leadmanfitness.com» → «leadmanfitness»; «tienda.marca.co.uk» → «marca»
const webDe = (enlace) => {
  let h; try { h = new URL(enlace).hostname.toLowerCase(); } catch { return ''; }
  const p = h.split('.'); if (p.length < 2 || /^[\d.]+$/.test(h)) return '';
  const doble = p.length > 2 && /^(co|com|org|net)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2;
  return p[p.length - (doble ? 3 : 2)];
};

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Tal cual o en mayúsculas: así «tira de luz negra» no se confunde con el proveedor «Luz Negra»
const apareceEn = (nombre, prov) => [prov, prov.toUpperCase()].some(v => new RegExp('(^|[^\\p{L}\\p{N}])' + escRe(v) + '($|[^\\p{L}\\p{N}])', 'u').test(nombre));

/**
 * items: líneas del listado · marcaCatalogo: { idProducto: marca } · conocidos: nombres de proveedores y marcas
 * Devuelve [{ proveedor, clave, items }] por orden alfabético, con «Sin proveedor» al final.
 */
export function agruparPorProveedor(items, marcaCatalogo = {}, conocidos = []) {
  const nombres = new Map(); // clave → nombre que se enseña (manda el primero: los de Proveedores)
  const apuntar = (n) => { const t = limpio(n), k = claveProveedor(t); if (k && !nombres.has(k)) nombres.set(k, t); return k; };
  conocidos.forEach(apuntar);
  items.forEach(it => { apuntar(it.brand); apuntar(sufijo(it.name)); });
  const lista = [...nombres.values()].filter(n => claveProveedor(n).length >= 3).sort((a, b) => b.length - a.length);

  const claveDe = (it) => {
    if (it._prov !== undefined) return apuntar(it._prov); // elegido a mano: manda sobre todo lo demás
    const marca = claveProveedor(it.brand) || apuntar(marcaCatalogo[it.catalog_product_id]);
    if (marca) return marca;
    const enNombre = lista.find(n => apareceEn(limpio(it.name), n));
    if (enNombre) return claveProveedor(enNombre);
    const web = webDe(it.purchase_link);
    return web ? apuntar(web.charAt(0).toUpperCase() + web.slice(1)) : '';
  };

  const grupos = new Map();
  for (const it of items) { const k = claveDe(it); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(it); }
  // «Akon» y «Akon Fitness» en el mismo listado son el mismo proveedor: se juntan en el nombre corto
  for (const k of [...grupos.keys()].filter(Boolean)) {
    const corto = [...grupos.keys()].find(o => o && o !== k && nombres.get(k).toLowerCase().startsWith(nombres.get(o).toLowerCase() + ' '));
    if (corto) { grupos.get(corto).push(...grupos.get(k)); grupos.delete(k); }
  }
  return [...grupos].map(([k, its]) => ({ proveedor: k ? nombres.get(k) : SIN_PROVEEDOR, clave: k || 'sin-proveedor', items: its }))
    .sort((a, b) => (a.clave === 'sin-proveedor') - (b.clave === 'sin-proveedor') || a.proveedor.localeCompare(b.proveedor, 'es'));
}

// Líneas del listado de un proyecto. q.tipo = sección o «todo» · q.categoria = id de categoría del proyecto (opcional)
export async function lineasListado(projectId, q = {}) {
  const tipo = String(q.tipo || 'todo');
  const [matsRes, equipRes] = await Promise.all(['project_material_selections', 'project_equipment_selections'].map(t =>
    supabase.from(t).select('*').eq('project_id', projectId).order('display_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false })));
  if (matsRes.error || equipRes.error) throw matsRes.error || equipRes.error;
  let items = [...(equipRes.data || []).map(x => ({ ...x, _t: x.category_type || 'mobiliario' })), ...(matsRes.data || []).map(x => ({ ...x, _t: 'material' }))];
  if (tipo !== 'todo') items = items.filter(x => x._t === tipo);
  if (q.categoria) items = items.filter(x => String(x.category_id) === String(q.categoria));
  return items;
}

// — Proveedor elegido a mano —
// Un JSON por proyecto en el almacenamiento, { "<id de la línea>": "TZFIT" }, así no hace falta tocar la base de datos.
// '' = «Sin proveedor» a propósito; si la línea no está, el proveedor se deduce solo.
const BUCKET = 'project-documents', CARPETA = 'crm/proveedores', guardados = new Map(), colas = new Map();

export async function leerManuales(projectId) {
  if (guardados.has(projectId)) return guardados.get(projectId);
  const { data: hay, error } = await supabase.storage.from(BUCKET).list(CARPETA, { search: `${projectId}.json` });
  if (error) throw error;
  let mapa = {};
  if (hay?.length) {
    // si existe pero no se puede leer, se avisa: seguir con {} borraría lo guardado al siguiente cambio
    const { data, error: e2 } = await supabase.storage.from(BUCKET).download(`${CARPETA}/${projectId}.json`);
    if (e2) throw e2;
    mapa = JSON.parse(await data.text());
  }
  guardados.set(projectId, mapa);
  return mapa;
}

/** proveedor: nombre, '' (sin proveedor) o null (volver al automático). Los cambios de un proyecto se guardan de uno en uno. */
export function moverAProveedor(projectId, ids, proveedor) {
  const tarea = (colas.get(projectId) || Promise.resolve()).catch(() => {}).then(async () => {
    const mapa = { ...(await leerManuales(projectId)) };
    for (const id of ids) { if (proveedor === null) delete mapa[id]; else mapa[id] = limpio(proveedor).slice(0, 80); }
    const { error } = await supabase.storage.from(BUCKET).upload(`${CARPETA}/${projectId}.json`, Buffer.from(JSON.stringify(mapa)), { contentType: 'application/json', upsert: true, cacheControl: '0' });
    if (error) throw error;
    guardados.set(projectId, mapa);
  });
  colas.set(projectId, tarea);
  return tarea;
}

// El enlace de un producto movido a mano a otro proveedor es solo una referencia, no dónde se compra
export const enlaceOrientativo = (it, enlace) => {
  if (!it._prov) return it._prov === '';
  const web = claveProveedor(webDe(enlace)), prov = claveProveedor(it._prov);
  return !!web && !web.includes(prov) && !prov.includes(web);
};

export async function gruposProveedor(lineas) {
  const manuales = lineas.length ? await leerManuales(lineas[0].project_id) : {};
  const items = lineas.map(x => (x.id in manuales ? { ...x, _prov: manuales[x.id] } : x));
  const ids = [...new Set(items.map(x => x.catalog_product_id).filter(Boolean))];
  const [contactos, marcas, enlazados] = await Promise.all([
    supabase.from('contacts').select('name'),
    supabase.from('catalog_products').select('brand').not('brand', 'is', null),
    ids.length ? supabase.from('catalog_products').select('id, brand').in('id', ids) : { data: [] },
  ]);
  const error = contactos.error || marcas.error || enlazados.error; if (error) throw error;
  return agruparPorProveedor(items, Object.fromEntries(enlazados.data.map(p => [p.id, p.brand])), [...contactos.data.map(c => c.name), ...marcas.data.map(p => p.brand)]);
}

// Descarga las fotos de 6 en 6 y las deja en JPG pequeño. Devuelve Map(línea → Buffer)
export async function fotosListado(items) {
  const sharp = (await import('sharp')).default, fotos = new Map();
  const foto = async (url) => {
    if (!/^https?:\/\//i.test(url || '')) return null;
    try { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000); const r = await fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(t)); if (!r.ok) return null; return await sharp(Buffer.from(await r.arrayBuffer())).resize(360, 360, { fit: 'inside', background: '#ffffff' }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer(); } catch { return null; }
  };
  for (let i = 0; i < items.length; i += 6) await Promise.all(items.slice(i, i + 6).map(async x => { const b = await foto(x.image_url); if (b) fotos.set(x, b); }));
  return fotos;
}

const nombreHoja =(n, usados) => {
  const base = limpio(n.replace(/[\\/?*[\]:']/g, ' ')).slice(0, 28) || 'Proveedor';
  let s = base, i = 2; while (usados.has(s.toLowerCase())) s = base.slice(0, 25) + ' ' + i++;
  usados.add(s.toLowerCase()); return s;
};

/** fotos: Map(línea → Buffer jpeg de lado máximo 360) */
export async function excelPorProveedor({ grupos, fotos, titulo }) {
  const { default: ExcelJS } = await import('exceljs');
  const { default: sharp } = await import('sharp');
  const wb = new ExcelJS.Workbook(); wb.creator = 'Ranuse Design'; wb.created = new Date();
  const OSC = 'FF1E1B18', BEIGE = 'FFEFE9DF', LIN = 'FFD9D2C7', RELLENAR = 'FFFFFBF0', usados = new Set();
  const cols = [['Foto', 15], ['Código', 11], ['Producto', 44], ['Color / acabado', 20], ['Especificaciones', 40], ['Ubicación', 18], ['Cantidad', 10], ['Enlace', 14], ['Precio unitario (€)', 16], ['Total (€)', 16], ['Plazo de entrega', 18]];
  for (const g of grupos) {
    const ws = wb.addWorksheet(nombreHoja(g.proveedor, usados), { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' } });
    ws.columns = cols.map(([, width]) => ({ width }));
    ws.mergeCells('A1:K1'); ws.getRow(1).height = 28; ws.getCell('A1').value = 'Solicitud de presupuesto' + (grupos.length === 1 && g.clave === 'sin-proveedor' ? '' : ' · ' + g.proveedor); ws.getCell('A1').font = { size: 16, bold: true, color: { argb: OSC } };
    ws.mergeCells('A2:K2'); ws.getCell('A2').value = [titulo, new Date().toLocaleDateString('es-ES')].filter(Boolean).join(' · ');
    const cab = ws.getRow(4); cab.height = 26;
    cols.forEach(([t], i) => { const c = cab.getCell(i + 1); c.value = t; c.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: OSC } }; c.alignment = { vertical: 'middle', wrapText: true }; });
    let r = 5;
    for (const it of g.items) {
      const row = ws.getRow(r), foto = fotos.get(it), enlace = [it.purchase_link, it.datasheet_url].find(u => /^https?:\/\//i.test(u || ''));
      row.height = foto ? 66 : 34;
      const specs = [it.notes && limpio(it.notes), it.lumens && it.lumens + ' lm', it.watts && it.watts + ' W', limpio(it.color_temperature)].filter(Boolean).join(' · ');
      row.values = ['', limpio(it.code), limpio(it.name), limpio(it.color), specs, limpio(it.location), Number(it.quantity ?? 1), enlace ? { text: enlaceOrientativo(it, enlace) ? 'Orientativo' : 'Ver producto', hyperlink: enlace } : ''];
      row.getCell(10).value = { formula: `IF(I${r}="","",G${r}*I${r})` };
      for (let c = 1; c <= cols.length; c++) { const cel = row.getCell(c); cel.alignment = { vertical: 'middle', wrapText: true, horizontal: c === 7 ? 'center' : undefined }; cel.border = { bottom: { style: 'thin', color: { argb: LIN } } }; cel.font = { size: 10, bold: c === 3, color: { argb: c === 8 ? 'FF1A56DB' : OSC }, underline: c === 8 && !!enlace }; }
      for (const c of [9, 11]) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: RELLENAR } };
      for (const c of [9, 10]) row.getCell(c).numFmt = '#,##0.00 "€"';
      if (foto) { try { const { width: w, height: h } = await sharp(foto).metadata(), k = Math.min(96 / w, 80 / h); ws.addImage(wb.addImage({ buffer: foto, extension: 'jpeg' }), { tl: { col: 0.08, row: r - 1 + 0.05 }, ext: { width: Math.round(w * k), height: Math.round(h * k) } }); } catch { /* una foto que falla no tumba el Excel */ } }
      r++;
    }
    ws.mergeCells(`A${r + 1}:I${r + 1}`); const tl = ws.getCell(`A${r + 1}`); tl.value = 'TOTAL (sin IVA)'; tl.font = { bold: true }; tl.alignment = { horizontal: 'right' };
    const tt = ws.getCell(`J${r + 1}`); tt.value = { formula: `SUM(J5:J${r - 1})` }; tt.numFmt = '#,##0.00 "€"'; tt.font = { bold: true }; tt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BEIGE } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
