import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requirePermission } from '../middleware/auth.middleware.js';
import { uploadCatalogPhotoFile, uploadSkpFile, uploadModelo3dFile, handleMulterError } from '../middleware/upload.middleware.js';
import { uploadCatalogPhoto, deleteCatalogPhoto, copyCatalogPhoto } from '../utils/storage.js';
import sharp from 'sharp';
import { callClaude } from '../utils/anthropic.js';
import { generarBloquesAuto } from '../utils/bloques-auto.js';
import { vaciaCacheAlEscribir } from '../utils/cache-catalogos.js';
import JSZip from 'jszip';
import { leerModelosBib, guardarModeloBib } from '../utils/modelos-bib.js';
import { glbDesdeFotos } from '../utils/modelo3d-fotos.js';
import { glbConChatGPT, hayOpenAI } from '../utils/modelo3d-openai.js';
import { aligeraGlb } from '../utils/aligerar-glb.js';
import { imagenesDeEnlace } from '../utils/imagenes-enlace.js';

// Las piezas de la biblioteca propia (ids «bib-…») guardan su modelo 3D en un archivo aparte, no en catalog_products
const esUuid = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id));
const esBib = (id) => /^(bib|lib)-/.test(String(id)) || !esUuid(id); // cualquier id que no sea uuid (p. ej. «bq727», bloques propios de Planos) tampoco tiene fila en catalog_products // lib-… = bloques genéricos de Planos (sin fila en la base de datos)
async function productoOBib(id) {
  if (!esBib(id)) { const { data, error } = await supabase.from('catalog_products').select('id, name, longitud, ancho, altura, bloques, photo_url').eq('id', id).maybeSingle(); if (error) throw error; return data; }
  if (!String(id).startsWith('bib-')) return { id, bloques: { modelo3d: (await leerModelosBib())[id] } };
  const { data: b, error } = await supabase.from('biblioteca_bloques').select('id').eq('id', id.slice(4)).maybeSingle();
  if (error) throw error;
  return b ? { id, bloques: { modelo3d: (await leerModelosBib())[id] } } : null;
}
const guardaModelo = async (id, pr, modelo3d) => {
  if (esBib(id)) return guardarModeloBib(id, modelo3d);
  const { modelo3d: _q, ...resto } = pr.bloques || {};
  return supabase.from('catalog_products').update({ bloques: modelo3d ? { ...resto, modelo3d } : resto }).eq('id', id);
};

const router = express.Router();

// Todas las rutas requieren admin
router.use(authenticateToken, requirePermission('catalogo'));
router.use(vaciaCacheAlEscribir); // cualquier cambio del catálogo vacía la caché de la herramienta de planos

function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

// ── Tipos de catálogo (nivel superior: Materiales, Mobiliario, y los que añadas) ──

router.get('/types', async (req, res) => {
  try {
    const { data, error } = await supabase.from('catalog_types').select('*').order('display_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true });
    if (error) throw error;
    res.json({ types: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al listar tipos' });
  }
});

router.post('/types', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Nombre requerido' });
    const baseSlug = slugify(name) || 'tipo';
    let slug = baseSlug, n = 1;
    while (true) {
      const { data: existing } = await supabase.from('catalog_types').select('id').eq('slug', slug).maybeSingle();
      if (!existing) break;
      slug = `${baseSlug}-${++n}`;
    }
    const { data: maxRow } = await supabase.from('catalog_types').select('display_order').order('display_order', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    const { data, error } = await supabase.from('catalog_types').insert({
      name: name.trim(), slug, display_order: (maxRow?.display_order ?? -1) + 1,
    }).select('*').single();
    if (error) throw error;
    res.status(201).json({ type: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al crear tipo' });
  }
});

router.put('/types/:id', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Nombre requerido' });
    const { data, error } = await supabase.from('catalog_types').update({ name: name.trim() }).eq('id', req.params.id).select('*').single();
    if (error) throw error;
    res.json({ type: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al renombrar tipo' });
  }
});

router.delete('/types/:id', async (req, res) => {
  try {
    const { data: type } = await supabase.from('catalog_types').select('slug').eq('id', req.params.id).single();
    if (type) {
      const { data: inUse } = await supabase.from('catalog_categories').select('id').eq('type', type.slug).limit(1);
      if (inUse?.length) return res.status(400).json({ error: 'Hay categorías usando este tipo. Muévelas o elimínalas antes.' });
    }
    const { error } = await supabase.from('catalog_types').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Tipo eliminado' });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar tipo' });
  }
});

// ── Categorías ─────────────────────────────────────────────────────────

router.get('/categories', async (req, res) => {
  try {
    const { type } = req.query;
    let query = supabase.from('catalog_categories').select('*').order('display_order', { ascending: true, nullsFirst: false }).order('name');
    if (type) query = query.eq('type', type);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ categories: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al listar categorías' });
  }
});

router.post('/categories', async (req, res) => {
  try {
    const { name, type } = req.body;
    if (!name?.trim() || !type?.trim()) {
      return res.status(400).json({ error: 'Nombre y tipo requeridos' });
    }
    const { data: maxRow } = await supabase.from('catalog_categories').select('display_order').eq('type', type).order('display_order', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    const { data, error } = await supabase
      .from('catalog_categories')
      .insert({ name: name.trim(), type, display_order: (maxRow?.display_order ?? -1) + 1 })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json({ category: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al crear categoría' });
  }
});

router.put('/categories/reorder', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids requeridos' });
    await Promise.all(ids.map((id, index) => supabase.from('catalog_categories').update({ display_order: index }).eq('id', id)));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al reordenar categorías' });
  }
});

router.put('/categories/:id', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Nombre requerido' });
    const { data, error } = await supabase.from('catalog_categories').update({ name: name.trim() }).eq('id', req.params.id).select('*').single();
    if (error) throw error;
    res.json({ category: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al renombrar categoría' });
  }
});

router.delete('/categories/:id', async (req, res) => {
  try {
    // Borrar fotos de los productos de esta categoría
    const { data: products } = await supabase
      .from('catalog_products')
      .select('photo_url')
      .eq('category_id', req.params.id);
    if (products) {
      await Promise.all(products.filter(p => p.photo_url).map(p => deleteCatalogPhoto(p.photo_url)));
    }
    const { error } = await supabase.from('catalog_categories').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Categoría eliminada' });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar categoría' });
  }
});

// ── Productos ──────────────────────────────────────────────────────────

router.get('/products', async (req, res) => {
  try {
    const { category_id, type } = req.query;
    let query = supabase
      .from('catalog_products')
      .select('*, category:catalog_categories!catalog_products_category_id_fkey(id, name, type)')
      .order('display_order', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });
    if (category_id) query = query.eq('category_id', category_id);
    if (type) query = query.eq('catalog_categories.type', type);
    const { data, error } = await query;
    if (error) throw error;

    const { data: extraRows } = await supabase
      .from('catalog_product_categories')
      .select('product_id, category:catalog_categories(id, name, type)');
    const extraByProduct = {};
    (extraRows || []).forEach(r => {
      if (!r.category) return;
      (extraByProduct[r.product_id] ||= []).push(r.category);
    });

    const { data: complementRows } = await supabase
      .from('catalog_product_complements')
      .select('product_id, complement:catalog_products!catalog_product_complements_complement_id_fkey(id, name, price, photo_url)');
    const complementsByProduct = {};
    (complementRows || []).forEach(r => {
      if (!r.complement) return;
      (complementsByProduct[r.product_id] ||= []).push(r.complement);
    });

    const products = (data || []).map(p => ({ ...p, extra_categories: extraByProduct[p.id] || [], complements: complementsByProduct[p.id] || [] }));

    res.json({ products });
  } catch (err) {
    res.status(500).json({ error: 'Error al listar productos' });
  }
});

async function syncExtraCategories(productId, extraCategoryIdsRaw) {
  if (extraCategoryIdsRaw === undefined) return;
  let ids;
  try { ids = JSON.parse(extraCategoryIdsRaw); } catch { ids = []; }
  if (!Array.isArray(ids)) ids = [];
  await supabase.from('catalog_product_categories').delete().eq('product_id', productId);
  if (ids.length) {
    await supabase.from('catalog_product_categories').insert(ids.map(category_id => ({ product_id: productId, category_id })));
  }
}

async function syncComplements(productId, complementIdsRaw) {
  if (complementIdsRaw === undefined) return;
  let ids;
  try { ids = JSON.parse(complementIdsRaw); } catch { ids = []; }
  if (!Array.isArray(ids)) ids = [];
  ids = ids.filter(cid => cid !== productId);
  await supabase.from('catalog_product_complements').delete().eq('product_id', productId);
  if (ids.length) {
    await supabase.from('catalog_product_complements').insert(ids.map(complement_id => ({ product_id: productId, complement_id })));
  }
}

router.put('/products/reorder', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids requeridos' });
    }
    await Promise.all(
      ids.map((id, index) =>
        supabase.from('catalog_products').update({ display_order: index }).eq('id', id)
      )
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al reordenar productos' });
  }
});

// ── IA: rellena la ficha de un producto a partir de su foto ───────────────
// Propone nombre, marca, categoría, medidas y datos técnicos. Solo sugiere:
// la persona lo revisa en el formulario antes de guardar. No propone precios.
router.post('/products/ia-foto', uploadCatalogPhotoFile, handleMulterError, async (req, res) => {
  try {
    let buf = req.file?.buffer;
    if (!buf && req.body?.url) {
      const r = await fetch(String(req.body.url));
      if (!r.ok) return res.status(400).json({ error: 'No se pudo leer la foto del producto' });
      buf = Buffer.from(await r.arrayBuffer());
    }
    if (!buf) return res.status(400).json({ error: 'Falta la foto' });
    const jpg = await sharp(buf).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();

    const { data: cats } = await supabase.from('catalog_categories').select('id, name, type').order('type').order('name');
    const listaCats = (cats || []).map(c => `${c.id} | ${c.type} | ${c.name}`).join('\n');

    const system = `Eres el asistente de catálogo de Ranuse Design, un estudio que diseña gimnasios y espacios deportivos (home gyms, gimnasios comerciales). Te enseñan la foto de UN producto (máquina, rack, banco, mancuernas, suelo, luminaria, material de obra…) y tienes que proponer su ficha para el catálogo.

Categorías disponibles (id | tipo | nombre):
${listaCats}

Responde SOLO con un JSON, sin texto alrededor, con estas claves (usa null cuando no lo sepas o no se vea; NO inventes):
{
 "nombre": "nombre corto y claro en español, como lo buscaría un diseñador",
 "marca": "marca o proveedor si se ve (logo, texto), si no null",
 "categoria_id": "id EXACTO de la lista de categorías que mejor encaje, o null",
 "longitud": número en cm o null (largo en planta),
 "ancho": número en cm o null,
 "altura": número en cm o null,
 "color_bastidor": "color del bastidor/estructura o null",
 "color_acolchado": "color del acolchado/tapizado o null",
 "tipo_acolchado": "tipo de tapizado (piel sintética…) o null",
 "color": "color o acabado principal (para luminarias, materiales…) o null",
 "lumens": número o null, "watts": número o null, "temperatura_color": "ej. 3000K" o null,
 "nivel_uso": "domestico" | "semi_profesional" | "profesional" | null,
 "palabras_clave": "3-6 palabras de búsqueda separadas por comas",
 "notas": "una o dos frases útiles para el diseñador (qué es, para qué sirve)",
 "confianza": "alta" | "media" | "baja",
 "aviso": "una frase sobre lo que has supuesto, sobre todo las medidas"
}
Reglas: las medidas solo si se leen en la foto (etiqueta, ficha) o se pueden estimar con un objeto de referencia (persona, discos, banco); si las estimas, dilo en "aviso" y baja la confianza. Nunca propongas precios.`;

    const respuesta = await callClaude({
      system, maxTokens: 900,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpg.toString('base64') } },
        { type: 'text', text: 'Propón la ficha de este producto.' },
      ] }],
    });
    const texto = (respuesta.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    const m = texto.match(/\{[\s\S]*\}/);
    if (!m) return res.status(502).json({ error: 'La IA no devolvió una ficha válida. Inténtalo de nuevo.' });
    let s;
    try { s = JSON.parse(m[0]); } catch { return res.status(502).json({ error: 'La IA no devolvió una ficha válida. Inténtalo de nuevo.' }); }

    const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
    const txt = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
    const catOk = (cats || []).some(c => c.id === s.categoria_id) ? s.categoria_id : null;
    res.json({ sugerencia: {
      nombre: txt(s.nombre, 120), marca: txt(s.marca, 80), categoria_id: catOk,
      longitud: num(s.longitud), ancho: num(s.ancho), altura: num(s.altura),
      color_bastidor: txt(s.color_bastidor, 60), color_acolchado: txt(s.color_acolchado, 60), tipo_acolchado: txt(s.tipo_acolchado, 60), color: txt(s.color, 60),
      lumens: num(s.lumens), watts: num(s.watts), color_temperature: txt(s.temperatura_color, 20),
      nivel_uso: ['domestico', 'semi_profesional', 'profesional'].includes(s.nivel_uso) ? s.nivel_uso : null,
      search_keywords: txt(s.palabras_clave, 160), notes: txt(s.notas, 400),
      confianza: ['alta', 'media', 'baja'].includes(s.confianza) ? s.confianza : 'media', aviso: txt(s.aviso, 300),
    } });
  } catch (err) {
    console.error('catalog ia-foto:', err);
    res.status(500).json({ error: err.message?.includes('clave de la IA') ? err.message : 'No se pudo analizar la foto' });
  }
});

// ── Bloques de producto (planta / alzado / lateral dibujados a escala) ─────
// Solo se aceptan trazos simples (line, rect, circle, polygon, path, g): el mismo
// dibujo se pinta en pantalla y en los PDF de los planos.
const ETIQUETAS_BLOQUE = new Set(['line', 'rect', 'circle', 'polygon', 'path', 'g']);
function svgBloqueValido(frag) {
  if (typeof frag !== 'string' || frag.length > 120000) return false;
  const etiquetas = [...frag.matchAll(/<\s*\/?\s*([a-zA-Z][\w:-]*)/g)].map(m => m[1].toLowerCase());
  if (etiquetas.some(t => !ETIQUETAS_BLOQUE.has(t))) return false;
  return !/on\w+\s*=|javascript:|<\s*script|href\s*=|url\s*\(/i.test(frag);
}
router.put('/products/:id/bloques', async (req, res) => {
  try {
    const { largo, fondo, alto, shapes, svg: svgIn, merge, fallback } = req.body || {};
    const fb = fallback && typeof fallback === 'object' ? fallback : {};
    if (!svgIn || typeof svgIn !== 'object') return res.status(400).json({ error: 'Datos del bloque no válidos' });
    // con merge solo se cambian las vistas que se mandan; las medidas que falten salen de lo que ya tiene el producto
    let previo = null;
    if (merge) {
      const { data: pr } = await supabase.from('catalog_products').select('longitud, ancho, altura, bloques').eq('id', req.params.id).maybeSingle();
      previo = pr || null;
    }
    const svg = merge ? { ...(previo?.bloques?.svg || {}), ...Object.fromEntries(Object.entries(svgIn).filter(([, v]) => v)) } : svgIn;
    // medidas: las del dibujo; si faltan, las que ya tiene el producto; y si tampoco, las del propio archivo subido
    const L = Number(largo) || Number(previo?.bloques?.largo) || Number(previo?.longitud) || Number(fb.largo) || 0;
    const D = Number(fondo) || Number(previo?.bloques?.fondo) || Number(previo?.ancho) || Number(fb.fondo) || 0;
    const H = Number(alto) || Number(previo?.bloques?.alto) || Number(previo?.altura) || Number(fb.alto) || 0;
    if (!(L > 0 && D > 0 && H > 0)) return res.status(400).json({ error: merge ? 'Faltan medidas: rellena el largo, el ancho y el alto del producto en el catálogo' : 'Datos del bloque no válidos' });
    const vistas = ['planta', 'alzado', 'lateral'];
    for (const v of vistas) {
      if (svg[v] != null && svg[v] !== '' && !svgBloqueValido(svg[v])) return res.status(400).json({ error: `El dibujo de ${v} contiene elementos no permitidos` });
    }
    if (!svg.planta && !svg.alzado && !svg.lateral) return res.status(400).json({ error: 'Falta el dibujo' });
    if (!merge && !svg.planta) return res.status(400).json({ error: 'Falta el dibujo de la planta' });
    const bloques = {
      largo: L, fondo: D, alto: H,
      shapes: merge ? (previo?.bloques?.shapes || null) : (shapes && typeof shapes === 'object' ? shapes : null),
      svg: { planta: svg.planta || '', alzado: svg.alzado || '', lateral: svg.lateral || '' },
      actualizado: new Date().toISOString(),
    };
    if (!previo) {
      const { data: pr2 } = await supabase.from('catalog_products').select('bloques').eq('id', req.params.id).maybeSingle();
      if (pr2?.bloques?.paso) bloques.paso = pr2.bloques.paso;
    } else if (previo.bloques?.paso) bloques.paso = previo.bloques.paso;
    {
      const skpPrev = previo?.bloques?.skp || (await supabase.from('catalog_products').select('bloques').eq('id', req.params.id).maybeSingle()).data?.bloques?.skp;
      if (skpPrev) bloques.skp = skpPrev;
      const m3Prev = previo?.bloques?.modelo3d || (await supabase.from('catalog_products').select('bloques').eq('id', req.params.id).maybeSingle()).data?.bloques?.modelo3d;
      if (m3Prev) bloques.modelo3d = m3Prev;
    }
    // Las medidas del bloque son las medidas reales del producto: largo → longitud, fondo → ancho
    const { data, error } = await supabase.from('catalog_products').update({ bloques, longitud: L, ancho: D, altura: H }).eq('id', req.params.id).select('id, longitud, ancho, altura, bloques').single();
    if (error) throw error;
    res.json({ ok: true, product: data });
  } catch (err) {
    console.error('catalog bloques:', err);
    res.status(500).json({ error: 'No se pudo guardar el bloque' });
  }
});

// Distancias de paso de un producto (izquierda, derecha, delante, detrás, en cm): se guardan en el producto y se heredan al colocarlo
router.put('/products/:id/paso', async (req, res) => {
  try {
    const lim = v => (v == null || v === '' ? null : (Number(v) >= 0 && Number(v) <= 500 ? Number(v) : null));
    const p = req.body?.paso || {};
    const paso = { I: lim(p.I), D: lim(p.D), F: lim(p.F), T: lim(p.T) };
    const { data: prev, error: e1 } = await supabase.from('catalog_products').select('bloques').eq('id', req.params.id).maybeSingle();
    if (e1) throw e1;
    const bloques = { ...(prev?.bloques || {}), paso };
    const { error } = await supabase.from('catalog_products').update({ bloques }).eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true, paso });
  } catch (err) {
    console.error('catalog paso:', err);
    res.status(500).json({ error: 'No se pudieron guardar las distancias' });
  }
});

// Fotos del producto subidas desde Planos: la primera puede ser la foto principal (photo_url) y el resto se guardan como fotos extra
// (bloques.fotos) para generar el bloque con varias vistas del producto.
router.post('/products/:id/fotos', async (req, res) => {
  try {
    const { data: p, error } = await supabase.from('catalog_products').select('id, photo_url, bloques').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!p) return res.status(404).json({ error: 'Producto no encontrado' });
    const bufs = [];
    for (const d of (Array.isArray(req.body?.imagenes) ? req.body.imagenes.slice(0, 4) : [])) {
      const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(d || ''));
      if (!m) continue;
      const b = Buffer.from(m[2], 'base64');
      if (b.length > 12 * 1024 * 1024) continue;
      const jpg = await sharp(b).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer();
      bufs.push(jpg);
    }
    if (!bufs.length) return res.status(400).json({ error: 'Las imágenes no son válidas (usa PNG, JPG o WebP)' });
    const urls = [];
    for (const b of bufs) urls.push(await uploadCatalogPhoto(b, 'foto.jpg', 'image/jpeg'));
    const updates = {};
    const extra = [...(Array.isArray(p.bloques?.fotos) ? p.bloques.fotos : [])];
    let resto = urls;
    if (req.body?.principal || !p.photo_url) {
      if (p.photo_url) await deleteCatalogPhoto(p.photo_url);
      updates.photo_url = urls[0];
      resto = urls.slice(1);
    }
    const fotos = [...extra, ...resto].slice(-6);
    updates.bloques = { ...(p.bloques || {}), fotos };
    const { error: eUp } = await supabase.from('catalog_products').update(updates).eq('id', req.params.id);
    if (eUp) throw eUp;
    res.json({ ok: true, photo_url: updates.photo_url || p.photo_url, fotos, n: 1 + fotos.length });
  } catch (err) {
    console.error('catalog fotos:', err);
    res.status(500).json({ error: 'No se pudieron guardar las fotos del producto' });
  }
});

// Genera con IA un borrador de bloques (planta, alzado, lateral) a partir de la foto y las
// medidas del producto. No guarda nada: el editor de bloques lo muestra para revisarlo.
router.post('/products/:id/bloques/generar', async (req, res) => {
  try {
    const { data: p, error } = await supabase.from('catalog_products').select('id, name, photo_url, longitud, ancho, altura, bloques, link').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!p) return res.status(404).json({ error: 'Producto no encontrado' });
    if (!p.photo_url) return res.status(400).json({ error: 'El producto necesita una foto para generar los bloques' });
    const largo = Number(req.body?.largo) || Number(p.longitud), fondo = Number(req.body?.fondo) || Number(p.ancho), alto = Number(req.body?.alto) || Number(p.altura);
    if (!(largo > 0 && fondo > 0 && alto > 0)) return res.status(400).json({ error: 'Faltan las medidas del producto: rellena largo, ancho y alto (en el editor o en la ficha)' });
    const r = await fetch(p.photo_url);
    if (!r.ok) return res.status(400).json({ error: 'No se pudo leer la foto del producto' });
    const imagen = Buffer.from(await r.arrayBuffer());
    // además de la foto principal, las fotos extra del producto (otras vistas)
    const imagenes = [imagen];
    for (const u of (Array.isArray(p.bloques?.fotos) ? p.bloques.fotos : []).slice(0, 3)) {
      try { const rr = await fetch(u); if (rr.ok) imagenes.push(Buffer.from(await rr.arrayBuffer())); } catch { /* sin esa foto */ }
    }
    // si hay pocas fotos, se completan con las de la ficha del proveedor (otras vistas del mismo producto)
    if (imagenes.length < 4 && /^https?:\/\//i.test(p.link || '')) { try { for (const b of await imagenesDeEnlace(p.link, 5)) { if (imagenes.length >= 5) break; if (!imagenes.some(x => x.length === b.length)) imagenes.push(b); } } catch { /* sin enlace utilizable */ } }
    // 1) modelo 3D a partir de la foto, proyectado a las tres vistas; 2) si el servicio 3D no responde, ensamblaje de piezas con IA
    const b = await generarBloquesAuto({ imagen, imagenes, largo, fondo, alto, nombre: p.name });
    res.json({ bloque: { largo: b.largo, fondo: b.fondo, alto: b.alto, shapes: b.shapes, svg: b.svg, nota: b.nota, metodo: b.metodo } });
  } catch (err) {
    console.error('catalog bloques generar:', err);
    res.status(500).json({ error: err.message?.includes('clave de la IA') ? err.message : (err.message || 'No se pudo generar el bloque') });
  }
});

// ── Modelo 3D de SketchUp (.skp) enlazado a un producto ───────────────────
// El plugin de SketchUp lo descarga y lo coloca donde esté el producto en el plano.
const BUCKET_SKP = 'project-documents';
const rutaDeUrl = (url) => { const m = /\/object\/public\/[^/]+\/(.+)$/.exec(String(url || '')); return m ? decodeURIComponent(m[1]) : null; };
router.post('/products/:id/skp', uploadSkpFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta el archivo .skp' });
    const cab = req.file.buffer.subarray(0, 100).toString('utf16le');
    if (!/SketchUp/i.test(cab)) return res.status(400).json({ error: 'Ese archivo no parece un modelo de SketchUp' });
    const { data: pr, error: e0 } = await supabase.from('catalog_products').select('id, bloques').eq('id', req.params.id).maybeSingle();
    if (e0) throw e0;
    if (!pr) return res.status(404).json({ error: 'Producto no encontrado' });
    const ruta = `modelos-skp/${req.params.id}-${Date.now()}.skp`;
    const { error: eUp } = await supabase.storage.from(BUCKET_SKP).upload(ruta, req.file.buffer, { contentType: 'application/octet-stream', upsert: true });
    if (eUp) return res.status(500).json({ error: 'No se pudo guardar el archivo: ' + eUp.message });
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_SKP).getPublicUrl(ruta);
    const antiguo = rutaDeUrl(pr.bloques?.skp?.url);
    const skp = { url: publicUrl, rot: Number(pr.bloques?.skp?.rot) || 0, nombre: req.file.originalname, bytes: req.file.size, actualizado: new Date().toISOString() };
    const { error } = await supabase.from('catalog_products').update({ bloques: { ...(pr.bloques || {}), skp } }).eq('id', req.params.id);
    if (error) throw error;
    if (antiguo) await supabase.storage.from(BUCKET_SKP).remove([antiguo]).catch(() => {});
    res.status(201).json({ skp });
  } catch (err) {
    console.error('catalog skp:', err);
    res.status(500).json({ error: 'No se pudo enlazar el modelo' });
  }
});
// Enlazar un modelo por URL (Google Drive, Dropbox…) en vez de subirlo: no ocupa espacio en el CRM
function urlDirecta(u) {
  let url;
  try { url = new URL(String(u).trim()); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  if (url.hostname === 'drive.google.com') {
    const m = /\/file\/d\/([^/]+)/.exec(url.pathname) || null;
    const id = m ? m[1] : url.searchParams.get('id');
    return id ? `https://drive.google.com/uc?export=download&id=${id}` : null;
  }
  if (/(^|\.)dropbox\.com$/.test(url.hostname)) { url.searchParams.delete('dl'); url.searchParams.set('dl', '1'); return url.toString(); }
  return url.toString();
}
// ── Modelo 3D para el visor 3D (glb, gltf, obj, dae) asignado a un producto ──
// Todas las veces que se coloque ese producto en el visor se verá con este modelo.
const TIPOS_MODELO3D = { glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'text/plain', dae: 'model/vnd.collada+xml' };
const MIME_MODELO = { glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', dae: 'model/vnd.collada+xml', obj: 'text/plain', mtl: 'text/plain' };
async function listarRecursivo(prefijo, prof = 0) {
  const { data } = await supabase.storage.from(BUCKET_SKP).list(prefijo, { limit: 300 });
  let out = [];
  for (const f of data || []) { if (f.id) out.push(prefijo + '/' + f.name); else if (prof < 3) out.push(...await listarRecursivo(prefijo + '/' + f.name, prof + 1)); }
  return out;
}
// Quita del almacenamiento los archivos de un modelo 3D antiguo (un solo archivo o toda su carpeta si venía en un .zip)
async function quitarModelo3dArchivos(m) {
  try {
    if (m?.carpeta) { const lista = await listarRecursivo(m.carpeta); if (lista.length) await supabase.storage.from(BUCKET_SKP).remove(lista); }
    else { const r = rutaDeUrl(m?.url); if (r) await supabase.storage.from(BUCKET_SKP).remove([r]); }
  } catch { /* sin limpiar: no es grave */ }
}
function cajaGlb3(buf) {
  try {
    const jl = buf.readUInt32LE(12), json = JSON.parse(buf.slice(20, 20 + jl).toString()), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; let hay = false;
    for (const me of (json.meshes || [])) for (const p of (me.primitives || [])) { const a = json.accessors?.[p.attributes?.POSITION]; if (a?.min && a?.max) { hay = true; for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], a.min[i]); mx[i] = Math.max(mx[i], a.max[i]); } } }
    return hay ? { x: mx[0] - mn[0], y: mx[1] - mn[1], z: mx[2] - mn[2] } : null;
  } catch { return null; }
}
// Generar el 3D de una pieza ya creada (biblioteca o producto) con fotos pegadas/subidas, las ya guardadas y/o el enlace de su página
class ErrorAmable extends Error { constructor(estado, msg) { super(msg); this.estado = estado; } }
async function generaModelo3DPieza(id, body) {
  const pr = await productoOBib(id);
  if (!pr) throw new ErrorAmable(404, 'Pieza no encontrada');
  const bufs = [];
  for (const d of (Array.isArray(body?.imagenes) ? body.imagenes.slice(0, 6) : [])) { const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(d || '')); if (m) { const b = Buffer.from(m[2], 'base64'); if (b.length <= 12 * 1024 * 1024) bufs.push(b); } }
  const enlace = String(body?.enlace || '').trim().slice(0, 500);
  if (enlace) { try { bufs.push(...await imagenesDeEnlace(enlace, 6)); } catch (e) { if (!bufs.length) throw new ErrorAmable(422, 'No he podido leer ese enlace: ' + String(e.message || e).slice(0, 100) + '. Prueba subiendo o pegando una foto.'); } }
  const previas = Array.isArray(pr.bloques?.modelo3d?.fotos) ? pr.bloques.modelo3d.fotos.filter(u => typeof u === 'string').slice(0, 6) : [], nNuevas = bufs.length, todas = [...bufs];
  // las fotos que ya tiene el producto (la principal y las extra que se subieron para su bloque) también sirven para el 3D
  if (body?.reusar !== false) { const delProd = [pr.photo_url, ...(Array.isArray(pr.bloques?.fotos) ? pr.bloques.fotos : [])].filter(u => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 5); for (const u of delProd) { try { const r0 = await fetch(u); if (r0.ok && todas.length < 8) { const b0 = Buffer.from(await r0.arrayBuffer()); if (!todas.some(x => x.length === b0.length)) todas.push(b0); } } catch { /* esa foto ya no está */ } } }
  if (body?.reusar !== false) for (const u of previas) { try { const r0 = await fetch(u); if (r0.ok && todas.length < 8) todas.push(Buffer.from(await r0.arrayBuffer())); } catch { /* esa foto ya no está */ } }
  if (!todas.length) throw new ErrorAmable(400, 'Pega o sube una foto, o pon el enlace del producto');
  // 1) ChatGPT construye el modelo pieza a pieza (más preciso y detallado); 2) si no está disponible o falla, Hunyuan3D a partir de las fotos
  let glb = null, metodo = '', usadas = 1;
  if (hayOpenAI() && body?.motor !== 'hunyuan') {
    try {
      const fotosGpt = []; for (const b of todas.slice(0, 6)) { try { fotosGpt.push({ buffer: await sharp(b).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer(), mimetype: 'image/jpeg' }); } catch { /* foto no válida */ } }
      const dim = [Number(body?.largo) || Number(pr.longitud), Number(body?.fondo) || Number(pr.ancho), Number(pr.altura)];
      const medidas = dim.every(x => x > 0) ? 'largo ' + dim[0] + ' cm, fondo ' + dim[1] + ' cm, alto ' + dim[2] + ' cm' : '';
      glb = await glbConChatGPT(fotosGpt, String(pr.name || body?.nombre || 'Producto').slice(0, 80), medidas); metodo = 'ChatGPT (modelado por piezas)'; usadas = fotosGpt.length;
    } catch (e) {
      console.error('3D con ChatGPT falló' + (body?.soloChatGPT === false ? ', se usa Hunyuan' : '') + ':', String(e.message || e).slice(0, 200)); glb = null;
      if (body?.soloChatGPT !== false) throw new ErrorAmable(502, /credit|billing|quota/i.test(String(e.message || '')) ? 'Sin crédito en OpenAI: añade saldo en platform.openai.com → Billing' : 'ChatGPT no ha podido: ' + String(e.message || e).slice(0, 120)); // en lote no se sustituye lo que hay por un modelo peor
    }
  }
  if (!glb) { const r3 = await glbDesdeFotos(todas); glb = r3.glb; metodo = r3.metodo; usadas = r3.usadas; }
  if (!glb || glb.length < 1000) throw new ErrorAmable(502, 'El servicio 3D no devolvió un modelo');
  glb = (await aligeraGlb(glb, 45000, true)).glb; // los modelos de las fotos traen 150.000 puntos o más: se aligeran para que el visor 3D no se cuelgue
  // las fotos nuevas se guardan con la pieza (hasta 8) para poder seguir añadiendo más después
  const fotosNuevas = [];
  for (let i = 0; i < nNuevas; i++) { try { const jpg = await sharp(bufs[i]).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer(); const rf = 'modelos-3d/fotos/' + String(id).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 60) + '-' + Date.now() + '-' + i + '.jpg'; const { error: eF } = await supabase.storage.from(BUCKET_SKP).upload(rf, jpg, { contentType: 'image/jpeg', upsert: true }); if (!eF) fotosNuevas.push(supabase.storage.from(BUCKET_SKP).getPublicUrl(rf).data.publicUrl); } catch { /* esa foto no se guarda */ } }
  const largo = Number(body?.largo) || Number(pr.longitud), fondo = Number(body?.fondo) || Number(pr.ancho), c = cajaGlb3(glb);
  let rot = 0; if (c && largo > 0 && fondo > 0 && Math.abs(Math.log((c.x / Math.max(1e-6, c.z)) / (largo / fondo))) > 0.35 && ((c.x > c.z) !== (largo > fondo))) rot = 90;
  const ruta = 'modelos-3d/' + id + '-' + Date.now() + '.glb';
  const { error: eUp } = await supabase.storage.from(BUCKET_SKP).upload(ruta, glb, { contentType: 'model/gltf-binary', upsert: true });
  if (eUp) throw eUp;
  const url = supabase.storage.from(BUCKET_SKP).getPublicUrl(ruta).data.publicUrl, antiguo = pr.bloques?.modelo3d;
  const modelo3d = { url, tipo: 'glb', rot, nombre: 'Generado desde ' + (todas.length > 1 ? todas.length + ' fotos' : '1 foto'), metodo, usadas, fotos: [...previas, ...fotosNuevas].slice(-8), bytes: glb.length, actualizado: new Date().toISOString() };
  const { error } = await guardaModelo(id, pr, modelo3d);
  if (error) throw error;
  if (antiguo) { try { await quitarModelo3dArchivos(antiguo); } catch { /* el archivo antiguo se queda */ } }
  return modelo3d;
}
const TRABAJOS_3D = new Map();
router.post('/products/:id/modelo3d-ia', async (req, res) => {
  for (const [k, v] of TRABAJOS_3D) if (Date.now() - v.t > 3 * 3600 * 1000) TRABAJOS_3D.delete(k);
  const id = req.params.id;
  if (req.body?.segundoPlano) {
    const job = 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    TRABAJOS_3D.set(job, { estado: 'procesando', t: Date.now(), pieza: id });
    generaModelo3DPieza(id, req.body).then(m => TRABAJOS_3D.set(job, { estado: 'listo', t: Date.now(), pieza: id, modelo3d: m })).catch(err => { console.error('catalog modelo3d-ia (2º plano):', err); TRABAJOS_3D.set(job, { estado: 'error', t: Date.now(), pieza: id, error: err.estado ? err.message : 'No se pudo generar el modelo 3D (' + String(err.message || err).slice(0, 110) + ')' }); });
    return res.status(202).json({ job });
  }
  try { res.json({ modelo3d: await generaModelo3DPieza(id, req.body) }); }
  catch (err) { console.error('catalog modelo3d-ia:', err); res.status(err.estado || 500).json({ error: err.estado ? err.message : 'No se pudo generar el modelo 3D (' + String(err.message || err).slice(0, 110) + ')' }); }
});
// Varias piezas de golpe (todas las máquinas de un plano): una cola de 2 en 2 para no saturar la API; cada pieza tiene su trabajo y se consulta igual que uno suelto
router.post('/modelo3d-ia/lote', async (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).filter(x => typeof x === 'string' && x.length < 80))].slice(0, 40);
  if (!ids.length) return res.status(400).json({ error: 'No hay piezas que regenerar' });
  const jobs = ids.map(id => ({ id, job: 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }));
  jobs.forEach(j => TRABAJOS_3D.set(j.job, { estado: 'procesando', t: Date.now(), pieza: j.id }));
  let i = 0, sinSaldo = false;
  const obrero = async () => {
    while (i < jobs.length) {
      const { id, job } = jobs[i++];
      if (sinSaldo) { TRABAJOS_3D.set(job, { estado: 'error', t: Date.now(), pieza: id, error: 'Sin crédito en OpenAI: añade saldo en platform.openai.com → Billing y vuelve a lanzarlo' }); continue; }
      try { const m = await generaModelo3DPieza(id, { reusar: true, soloChatGPT: true }); TRABAJOS_3D.set(job, { estado: 'listo', t: Date.now(), pieza: id, modelo3d: m }); }
      catch (err) {
        if (/Sin crédito/i.test(String(err.message || ''))) sinSaldo = true; console.error('catalog modelo3d-ia (lote):', id, String(err.message || err).slice(0, 200)); TRABAJOS_3D.set(job, { estado: 'error', t: Date.now(), pieza: id, error: err.estado ? err.message : 'No se pudo generar el modelo 3D (' + String(err.message || err).slice(0, 110) + ')' }); }
    }
  };
  obrero(); obrero();
  res.status(202).json({ jobs });
});
router.get('/products/:id/modelo3d', async (req, res) => {
  try { const pr = await productoOBib(req.params.id); const m = pr?.bloques?.modelo3d; res.json({ modelo3d: m?.url ? { url: m.url, tipo: m.tipo || 'glb', rot: Number(m.rot) || 0, fotos: Array.isArray(m.fotos) ? m.fotos.filter(u => typeof u === 'string').slice(0, 8) : [] } : null }); }
  catch { res.json({ modelo3d: null }); }
});
// Motivos de los últimos errores al generar 3D (para saber por qué falla un lote)
router.get('/modelo3d-ia/errores', (req, res) => {
  const out = [...TRABAJOS_3D.values()].filter(j => j.estado === 'error').sort((a, b) => b.t - a.t).slice(0, 40).map(j => ({ pieza: j.pieza, error: String(j.error || '').slice(0, 300), hace: Math.round((Date.now() - j.t) / 1000) }));
  res.json({ errores: out });
});
router.get('/modelo3d-ia/estado/:job', (req, res) => { const j = TRABAJOS_3D.get(req.params.job); if (!j) return res.json({ estado: 'perdido' }); res.json({ estado: j.estado, pieza: j.pieza, modelo3d: j.modelo3d || null, error: j.error || null }); });
router.post('/products/:id/modelo3d', uploadModelo3dFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta el archivo del modelo' });
    const ext = String(req.file.originalname.split('.').pop()).toLowerCase();
    const pr = await productoOBib(req.params.id);
    if (!pr) return res.status(404).json({ error: 'Producto no encontrado' });
    const base = `modelos-3d/${req.params.id}-${Date.now()}`;
    let url, tipo = ext, carpeta = null;
    if (ext === 'zip') {
      // un .zip con el modelo (.glb, .gltf, .dae u .obj) y sus texturas: se sube todo conservando las rutas para que las texturas se encuentren
      const zip = await JSZip.loadAsync(req.file.buffer);
      const entradas = Object.values(zip.files).filter(f => !f.dir && !/(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(f.name) && !f.name.startsWith('/') && !f.name.split('/').includes('..'));
      if (!entradas.length || entradas.length > 300) return res.status(400).json({ error: 'El .zip está vacío o tiene demasiados archivos' });
      const principal = ['glb', 'gltf', 'dae', 'obj'].map(e => entradas.find(f => f.name.toLowerCase().endsWith('.' + e))).find(Boolean);
      if (!principal) return res.status(400).json({ error: 'No hay ningún .glb, .gltf, .dae u .obj dentro del .zip' });
      for (const f of entradas) {
        const buf = await f.async('nodebuffer'); if (buf.length > 25e6) continue;
        const e2 = f.name.split('.').pop().toLowerCase();
        const { error } = await supabase.storage.from(BUCKET_SKP).upload(base + '/' + f.name, buf, { contentType: MIME_MODELO[e2] || 'application/octet-stream', upsert: true });
        if (error && f === principal) throw error;
      }
      url = supabase.storage.from(BUCKET_SKP).getPublicUrl(base + '/' + principal.name).data.publicUrl;
      tipo = principal.name.split('.').pop().toLowerCase(); carpeta = base;
    } else {
      const ruta = `${base}.${ext}`;
      const { error: eUp } = await supabase.storage.from(BUCKET_SKP).upload(ruta, req.file.buffer, { contentType: MIME_MODELO[ext] || 'application/octet-stream', upsert: true });
      if (eUp) throw eUp;
      url = supabase.storage.from(BUCKET_SKP).getPublicUrl(ruta).data.publicUrl;
    }
    const antiguo = pr.bloques?.modelo3d;
    const modelo3d = { url, tipo, ...(carpeta ? { carpeta } : {}), rot: Number(antiguo?.rot) || 0, nombre: req.file.originalname, bytes: req.file.size, actualizado: new Date().toISOString() };
    const { error } = await guardaModelo(req.params.id, pr, modelo3d);
    if (error) throw error;
    if (antiguo) await quitarModelo3dArchivos(antiguo);
    res.status(201).json({ modelo3d });
  } catch (err) {
    console.error('catalog modelo3d:', err);
    res.status(500).json({ error: 'No se pudo guardar el modelo 3D' + (err?.message ? ': ' + String(err.message).slice(0, 160) : '') });
  }
});
router.post('/products/:id/modelo3d/desde-biblioteca', async (req, res) => {
  try {
    const pr = await productoOBib(req.params.id);
    if (!pr) return res.status(404).json({ error: 'Producto no encontrado' });
    const url0 = String(req.body?.url || ''), carpeta0 = req.body?.carpeta ? String(req.body.carpeta) : null;
    const ruta0 = rutaDeUrl(url0), ok = (r) => typeof r === 'string' && r.startsWith('modelos-3d/libres/') && !r.includes('..');
    if (!ok(ruta0) || (carpeta0 && !ok(carpeta0 + '/x'))) return res.status(400).json({ error: 'Ese modelo no es de «Mis modelos»' });
    const base = `modelos-3d/${req.params.id}-${Date.now()}`;
    let url, carpeta = null;
    if (carpeta0) {
      const lista = await listarRecursivo(carpeta0); if (!lista.length) return res.status(404).json({ error: 'No se encuentran los archivos del modelo' });
      for (const r of lista) { const { error } = await supabase.storage.from(BUCKET_SKP).copy(r, base + r.slice(carpeta0.length)); if (error && r === ruta0) throw error; }
      url = supabase.storage.from(BUCKET_SKP).getPublicUrl(base + ruta0.slice(carpeta0.length)).data.publicUrl; carpeta = base;
    } else {
      const ext = (ruta0.split('.').pop() || 'glb').toLowerCase(), dest = `${base}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET_SKP).copy(ruta0, dest); if (error) throw error;
      url = supabase.storage.from(BUCKET_SKP).getPublicUrl(dest).data.publicUrl;
    }
    const antiguo = pr.bloques?.modelo3d, tipo = String(req.body?.tipo || ruta0.split('.').pop() || 'glb').toLowerCase().slice(0, 5);
    const modelo3d = { url, tipo, ...(carpeta ? { carpeta } : {}), rot: Number(antiguo?.rot) || 0, nombre: String(req.body?.nombre || 'Modelo').slice(0, 80), origen: 'mis-modelos', actualizado: new Date().toISOString() };
    const { error } = await guardaModelo(req.params.id, pr, modelo3d); if (error) throw error;
    if (antiguo) await quitarModelo3dArchivos(antiguo);
    res.status(201).json({ modelo3d });
  } catch (err) {
    console.error('catalog modelo3d desde biblioteca:', err);
    res.status(500).json({ error: 'No se pudo asignar el modelo' + (err?.message ? ': ' + String(err.message).slice(0, 160) : '') });
  }
});
router.put('/products/:id/modelo3d', async (req, res) => {
  try {
    const rot = ((Number(req.body?.rot) % 360) + 360) % 360;
    const pr = await productoOBib(req.params.id);
    if (!pr?.bloques?.modelo3d) return res.status(404).json({ error: 'Este producto no tiene modelo 3D' });
    const modelo3d = { ...pr.bloques.modelo3d, rot, ...(req.body?.alineado ? { alineado: true } : {}) }; // «alineado»: el visor ya calculó cómo girarlo y no lo repite cada vez que se abre
    const { error } = await guardaModelo(req.params.id, pr, modelo3d);
    if (error) throw error;
    res.json({ modelo3d });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo girar el modelo' });
  }
});
router.delete('/products/:id/modelo3d', async (req, res) => {
  try {
    const pr = await productoOBib(req.params.id);
    if (!pr?.bloques?.modelo3d) return res.json({ ok: true });
    const { error } = await guardaModelo(req.params.id, pr, null);
    if (error) throw error;
    await quitarModelo3dArchivos(pr.bloques.modelo3d);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo quitar el modelo 3D' });
  }
});

router.post('/products/:id/skp-enlace', async (req, res) => {
  try {
    const directa = urlDirecta(req.body?.url);
    if (!directa) return res.status(400).json({ error: 'Pega un enlace https (por ejemplo, de Google Drive o Dropbox) al archivo .skp' });
    // se comprueba que de ahí sale de verdad un modelo de SketchUp
    let cab = '';
    try {
      const r = await fetch(directa, { headers: { Range: 'bytes=0-199' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (!r.ok && r.status !== 206) throw new Error('http ' + r.status);
      cab = Buffer.from(await r.arrayBuffer()).subarray(0, 100).toString('utf16le');
    } catch { /* se avisa abajo */ }
    if (!/SketchUp/i.test(cab)) return res.status(400).json({ error: 'No he podido leer un modelo de SketchUp en ese enlace. Comprueba que el archivo está compartido con «cualquiera que tenga el enlace» y que es un .skp.' });
    const { data: pr, error: e0 } = await supabase.from('catalog_products').select('id, bloques').eq('id', req.params.id).maybeSingle();
    if (e0) throw e0;
    if (!pr) return res.status(404).json({ error: 'Producto no encontrado' });
    const antiguo = rutaDeUrl(pr.bloques?.skp?.url); // si antes se había subido al CRM, se libera ese espacio
    const skp = { url: directa, externo: true, rot: Number(pr.bloques?.skp?.rot) || 0, nombre: 'Modelo por enlace', actualizado: new Date().toISOString() };
    const { error } = await supabase.from('catalog_products').update({ bloques: { ...(pr.bloques || {}), skp } }).eq('id', req.params.id);
    if (error) throw error;
    if (antiguo) await supabase.storage.from(BUCKET_SKP).remove([antiguo]).catch(() => {});
    res.status(201).json({ skp });
  } catch (err) {
    console.error('catalog skp enlace:', err);
    res.status(500).json({ error: 'No se pudo enlazar el modelo' });
  }
});
router.put('/products/:id/skp', async (req, res) => {
  try {
    const rot = ((Math.round(Number(req.body?.rot) || 0) % 360) + 360) % 360;
    const { data: pr } = await supabase.from('catalog_products').select('bloques').eq('id', req.params.id).maybeSingle();
    if (!pr?.bloques?.skp) return res.status(404).json({ error: 'Este producto no tiene modelo enlazado' });
    const skp = { ...pr.bloques.skp, rot };
    const { error } = await supabase.from('catalog_products').update({ bloques: { ...pr.bloques, skp } }).eq('id', req.params.id);
    if (error) throw error;
    res.json({ skp });
  } catch (err) { res.status(500).json({ error: 'No se pudo cambiar el giro del modelo' }); }
});
router.delete('/products/:id/skp', async (req, res) => {
  try {
    const { data: pr } = await supabase.from('catalog_products').select('bloques').eq('id', req.params.id).maybeSingle();
    const ruta = rutaDeUrl(pr?.bloques?.skp?.url);
    const { skp, ...resto } = pr?.bloques || {};
    const { error } = await supabase.from('catalog_products').update({ bloques: Object.keys(resto).length ? resto : null }).eq('id', req.params.id);
    if (error) throw error;
    if (ruta) await supabase.storage.from(BUCKET_SKP).remove([ruta]).catch(() => {});
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'No se pudo quitar el modelo' }); }
});

router.delete('/products/:id/bloques', async (req, res) => {
  try {
    const { data: prev } = await supabase.from('catalog_products').select('bloques').eq('id', req.params.id).maybeSingle();
    const { error } = await supabase.from('catalog_products').update({ bloques: prev?.bloques?.skp ? { skp: prev.bloques.skp } : null }).eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo quitar el bloque' });
  }
});

// Tipo de carga (discos, placas, peso libre…): se asigna a todos los productos cuyo nombre contenga un texto (necesita la columna carga: migración v89)
router.post('/carga-bulk', async (req, res) => {
  try {
    const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
    const brand = norm(req.body?.brand), contiene = norm(req.body?.contiene), valor = String(req.body?.valor ?? '').trim().slice(0, 30).toLowerCase();
    if (!contiene) return res.status(400).json({ error: 'Escribe la palabra que lleva el nombre de esos productos' });
    const { data, error } = await supabase.from('catalog_products').select('id, name, brand, carga');
    if (error) return res.status(400).json({ error: 'Falta ejecutar la migración v89 en Supabase (columna carga)' });
    const ids = (data || []).filter(p => (!brand || norm(p.brand) === brand) && norm(p.name).includes(contiene)).map(p => p.id);
    for (let i = 0; i < ids.length; i += 100) {
      const { error: e2 } = await supabase.from('catalog_products').update({ carga: valor || null }).in('id', ids.slice(i, i + 100));
      if (e2) throw e2;
    }
    res.json({ actualizados: ids.length });
  } catch (err) { console.error('carga-bulk:', err); res.status(500).json({ error: 'No se pudo asignar el tipo de carga' }); }
});

// Series dentro de una marca. Asigna una serie a todos los productos de la marca cuyo nombre contenga un texto (necesita la columna series: migración v88)
router.post('/series-bulk', async (req, res) => {
  try {
    const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
    const brand = norm(req.body?.brand), contiene = norm(req.body?.contiene), serie = String(req.body?.serie ?? '').trim().slice(0, 60);
    if (!contiene) return res.status(400).json({ error: 'Escribe la palabra que lleva el nombre de esos productos' });
    const { data, error } = await supabase.from('catalog_products').select('id, name, brand, series');
    if (error) return res.status(400).json({ error: 'Falta ejecutar la migración v88 en Supabase (columna series)' });
    const ids = (data || []).filter(p => (!brand || norm(p.brand) === brand) && norm(p.name).includes(contiene)).map(p => p.id);
    for (let i = 0; i < ids.length; i += 100) {
      const { error: e2 } = await supabase.from('catalog_products').update({ series: serie || null }).in('id', ids.slice(i, i + 100));
      if (e2) throw e2;
    }
    res.json({ actualizados: ids.length });
  } catch (err) { console.error('series-bulk:', err); res.status(500).json({ error: 'No se pudieron asignar las series' }); }
});

// Textura de un material (imagen que se repite en el 3D). Es distinta de la foto del producto. Necesita la columna textura_url (migración v90)
router.post('/products/:id/textura', uploadCatalogPhotoFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la imagen de la textura' });
    const url = await uploadCatalogPhoto(req.file.buffer, req.file.originalname, req.file.mimetype);
    const { error } = await supabase.from('catalog_products').update({ textura_url: url }).eq('id', req.params.id);
    if (error) return res.status(400).json({ error: 'Falta ejecutar la migración v90 en Supabase (columna textura_url)' });
    res.status(201).json({ textura_url: url });
  } catch (err) { console.error('textura de catálogo:', err); res.status(500).json({ error: 'No se pudo guardar la textura' }); }
});
router.delete('/products/:id/textura', async (req, res) => {
  const { error } = await supabase.from('catalog_products').update({ textura_url: null }).eq('id', req.params.id);
  if (error) return res.status(400).json({ error: 'No se pudo quitar la textura' });
  res.json({ ok: true });
});

// Ficha de producto a partir de una pieza suelta del plano (las que salen del listado sin producto del catálogo): así se le pueden generar fotos, bloque y 3D
router.post('/products/desde-pieza', async (req, res) => {
  try {
    const b = req.body || {}, name = String(b.nombre || '').trim().slice(0, 200);
    if (!name) return res.status(400).json({ error: 'Falta el nombre' });
    const num = v => (Number(v) > 0 ? Number(v) : null);
    let cat = null;
    const { data: cats } = await supabase.from('catalog_categories').select('id, name').eq('type', 'mobiliario');
    if (!cat) cat = (cats || []).find(c => /por clasificar/i.test(c.name));
    if (!cat) { const { data: nueva, error: eC } = await supabase.from('catalog_categories').insert({ name: 'Por clasificar', type: 'mobiliario', display_order: 999 }).select('id, name').single(); if (eC) throw eC; cat = nueva; }
    const { data: maxRow } = await supabase.from('catalog_products').select('display_order').order('display_order', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    const { data, error } = await supabase.from('catalog_products').insert({ category_id: cat.id, name, brand: String(b.marca || '').trim().slice(0, 120) || null, longitud: num(b.largo), ancho: num(b.fondo), altura: num(b.alto), display_order: (maxRow?.display_order ?? -1) + 1 }).select('id, name, brand, longitud, ancho, altura, category_id').single();
    if (error) throw error;
    res.status(201).json({ producto: data, categoria: cat.name });
  } catch (err) {
    console.error('catalog desde-pieza:', err);
    res.status(500).json({ error: 'No se pudo crear la ficha del producto' });
  }
});
router.post('/products', uploadCatalogPhotoFile, handleMulterError, async (req, res) => {
  try {
    const { category_id, name, brand, price, link, notes, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado, lumens, watts, color_temperature, color, purchase_dto, default_margin_pct, pricing_unit, included_accessories, nivel_uso, search_keywords, extra_category_ids, complement_ids } = req.body;
    if (!category_id || !name?.trim()) {
      return res.status(400).json({ error: 'Categoría y nombre requeridos' });
    }
    if (!brand?.trim()) return res.status(400).json({ error: 'La marca es obligatoria para que la Biblioteca quede ordenada (si no tiene, pon «Genérico»)' });
    let photo_url = null;
    if (req.file) {
      photo_url = await uploadCatalogPhoto(req.file.buffer, req.file.originalname, req.file.mimetype);
    }
    const { data: maxRow } = await supabase
      .from('catalog_products')
      .select('display_order')
      .order('display_order', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    const nextOrder = (maxRow?.display_order ?? -1) + 1;
    const { data, error } = await supabase
      .from('catalog_products')
      .insert({
        category_id,
        name: name.trim(),
        brand: brand?.trim() || null,
        price: price ? parseFloat(price) : null,
        link: link?.trim() || null,
        notes: notes?.trim() || null,
        photo_url,
        display_order: nextOrder,
        longitud: longitud ? parseFloat(longitud) : null,
        ancho: ancho ? parseFloat(ancho) : null,
        altura: altura ? parseFloat(altura) : null,
        color_bastidor: color_bastidor?.trim() || null,
        color_acolchado: color_acolchado?.trim() || null,
        tipo_acolchado: tipo_acolchado?.trim() || null,
        lumens: lumens ? parseInt(lumens) : null,
        watts: watts ? parseFloat(watts) : null,
        color_temperature: color_temperature?.trim() || null,
        color: color?.trim() || null,
        purchase_dto: purchase_dto ? parseFloat(purchase_dto) : null,
        default_margin_pct: default_margin_pct ? parseFloat(default_margin_pct) : null,
        pricing_unit: pricing_unit?.trim() || 'ud',
        included_accessories: included_accessories?.trim() || null,
        nivel_uso: nivel_uso?.trim() || null,
        search_keywords: search_keywords?.trim() || null,
      })
      .select('*, category:catalog_categories!catalog_products_category_id_fkey(id, name, type)')
      .single();
    if (error) throw error;
    if (typeof req.body?.series === 'string' && req.body.series.trim()) { const rs = await supabase.from('catalog_products').update({ series: req.body.series.trim().slice(0, 60) }).eq('id', data.id); if (!rs.error) data.series = req.body.series.trim().slice(0, 60); }
    if (typeof req.body?.carga === 'string' && req.body.carga.trim()) { const rc = await supabase.from('catalog_products').update({ carga: req.body.carga.trim().slice(0, 30) }).eq('id', data.id); if (!rc.error) data.carga = req.body.carga.trim().slice(0, 30); }
    await syncExtraCategories(data.id, extra_category_ids);
    await syncComplements(data.id, complement_ids);
    const { data: extraRows } = await supabase.from('catalog_product_categories').select('category:catalog_categories(id, name, type)').eq('product_id', data.id);
    const { data: complementRows } = await supabase.from('catalog_product_complements').select('complement:catalog_products!catalog_product_complements_complement_id_fkey(id, name, price, photo_url)').eq('product_id', data.id);
    res.status(201).json({ product: { ...data, extra_categories: (extraRows || []).map(r => r.category).filter(Boolean), complements: (complementRows || []).map(r => r.complement).filter(Boolean) } });
  } catch (err) {
    console.error('Error al crear producto:', err);
    res.status(500).json({ error: 'Error al crear producto' });
  }
});

router.put('/products/:id', uploadCatalogPhotoFile, handleMulterError, async (req, res) => {
  try {
    const { category_id, name, brand, price, link, notes, longitud, ancho, altura, color_bastidor, color_acolchado, tipo_acolchado, lumens, watts, color_temperature, color, purchase_dto, default_margin_pct, pricing_unit, included_accessories, nivel_uso, search_keywords, extra_category_ids, complement_ids, descripcion_cliente } = req.body;
    const updates = {};
    if (category_id !== undefined) updates.category_id = category_id;
    if (name !== undefined) updates.name = name.trim();
    if (brand !== undefined) updates.brand = brand?.trim() || null;
    if (price !== undefined) updates.price = price ? parseFloat(price) : null;
    if (link !== undefined) updates.link = link?.trim() || null;
    if (notes !== undefined) updates.notes = notes?.trim() || null;
    if (longitud !== undefined) updates.longitud = longitud ? parseFloat(longitud) : null;
    if (ancho !== undefined) updates.ancho = ancho ? parseFloat(ancho) : null;
    if (altura !== undefined) updates.altura = altura ? parseFloat(altura) : null;
    if (color_bastidor !== undefined) updates.color_bastidor = color_bastidor?.trim() || null;
    if (color_acolchado !== undefined) updates.color_acolchado = color_acolchado?.trim() || null;
    if (tipo_acolchado !== undefined) updates.tipo_acolchado = tipo_acolchado?.trim() || null;
    if (lumens !== undefined) updates.lumens = lumens ? parseInt(lumens) : null;
    if (watts !== undefined) updates.watts = watts ? parseFloat(watts) : null;
    if (color_temperature !== undefined) updates.color_temperature = color_temperature?.trim() || null;
    if (color !== undefined) updates.color = color?.trim() || null;
    if (purchase_dto !== undefined) updates.purchase_dto = purchase_dto ? parseFloat(purchase_dto) : null;
    if (default_margin_pct !== undefined) updates.default_margin_pct = default_margin_pct ? parseFloat(default_margin_pct) : null;
    if (pricing_unit !== undefined) updates.pricing_unit = pricing_unit?.trim() || 'ud';
    if (included_accessories !== undefined) updates.included_accessories = included_accessories?.trim() || null;
    if (nivel_uso !== undefined) updates.nivel_uso = nivel_uso?.trim() || null;
    if (search_keywords !== undefined) updates.search_keywords = search_keywords?.trim() || null;
    if (descripcion_cliente !== undefined) updates.descripcion_cliente = descripcion_cliente?.trim() || null;

    if (req.file) {
      // Borrar foto anterior
      const { data: existing } = await supabase
        .from('catalog_products')
        .select('photo_url')
        .eq('id', req.params.id)
        .single();
      if (existing?.photo_url) await deleteCatalogPhoto(existing.photo_url);
      updates.photo_url = await uploadCatalogPhoto(req.file.buffer, req.file.originalname, req.file.mimetype);
    }

    const selectCols = '*, category:catalog_categories!catalog_products_category_id_fkey(id, name, type)';
    const { data, error } = Object.keys(updates).length
      ? await supabase.from('catalog_products').update(updates).eq('id', req.params.id).select(selectCols).single()
      : await supabase.from('catalog_products').select(selectCols).eq('id', req.params.id).single();
    if (error) throw error;
    if (req.body?.series !== undefined) { const sv = String(req.body.series || '').trim().slice(0, 60) || null; const rs = await supabase.from('catalog_products').update({ series: sv }).eq('id', req.params.id); if (!rs.error) data.series = sv; }
    if (req.body?.carga !== undefined) { const cv = String(req.body.carga || '').trim().slice(0, 30) || null; const rc = await supabase.from('catalog_products').update({ carga: cv }).eq('id', req.params.id); if (!rc.error) data.carga = cv; }
    await syncExtraCategories(data.id, extra_category_ids);
    await syncComplements(data.id, complement_ids);
    const { data: extraRows } = await supabase.from('catalog_product_categories').select('category:catalog_categories(id, name, type)').eq('product_id', data.id);
    const { data: complementRows } = await supabase.from('catalog_product_complements').select('complement:catalog_products!catalog_product_complements_complement_id_fkey(id, name, price, photo_url)').eq('product_id', data.id);
    res.json({ product: { ...data, extra_categories: (extraRows || []).map(r => r.category).filter(Boolean), complements: (complementRows || []).map(r => r.complement).filter(Boolean) } });
  } catch (err) {
    console.error('Error al actualizar producto:', err);
    res.status(500).json({ error: 'Error al actualizar producto' });
  }
});

router.post('/products/:id/duplicate', async (req, res) => {
  try {
    const { data: original, error: fetchError } = await supabase
      .from('catalog_products')
      .select('*')
      .eq('id', req.params.id)
      .single();
    if (fetchError || !original) return res.status(404).json({ error: 'Producto no encontrado' });

    const { data: maxRow } = await supabase
      .from('catalog_products')
      .select('display_order')
      .order('display_order', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    const nextOrder = (maxRow?.display_order ?? -1) + 1;

    const { id, created_at, updated_at, display_order, name, photo_url, ...rest } = original;
    // La foto se copia a un archivo propio en Storage — nunca comparte el
    // mismo archivo que el original, para que borrar una copia no borre
    // también la foto del producto del que se duplicó.
    const copiedPhotoUrl = photo_url ? await copyCatalogPhoto(photo_url) : null;
    const { data: copy, error } = await supabase
      .from('catalog_products')
      .insert({ ...rest, name: `${name} (copia)`, display_order: nextOrder, photo_url: copiedPhotoUrl })
      .select('*, category:catalog_categories!catalog_products_category_id_fkey(id, name, type)')
      .single();
    if (error) throw error;

    const [{ data: extraRows }, { data: complementRows }] = await Promise.all([
      supabase.from('catalog_product_categories').select('category_id').eq('product_id', id),
      supabase.from('catalog_product_complements').select('complement_id').eq('product_id', id),
    ]);
    if (extraRows?.length) await supabase.from('catalog_product_categories').insert(extraRows.map(r => ({ product_id: copy.id, category_id: r.category_id })));
    if (complementRows?.length) await supabase.from('catalog_product_complements').insert(complementRows.map(r => ({ product_id: copy.id, complement_id: r.complement_id })));

    const { data: extraCats } = await supabase.from('catalog_product_categories').select('category:catalog_categories(id, name, type)').eq('product_id', copy.id);
    const { data: complements } = await supabase.from('catalog_product_complements').select('complement:catalog_products!catalog_product_complements_complement_id_fkey(id, name, price, photo_url)').eq('product_id', copy.id);
    res.status(201).json({ product: { ...copy, extra_categories: (extraCats || []).map(r => r.category).filter(Boolean), complements: (complements || []).map(r => r.complement).filter(Boolean) } });
  } catch (err) {
    console.error('Error al duplicar producto:', err);
    res.status(500).json({ error: 'Error al duplicar producto' });
  }
});

router.delete('/products/:id', async (req, res) => {
  try {
    const { data: product } = await supabase
      .from('catalog_products')
      .select('photo_url, name, brand, link')
      .eq('id', req.params.id)
      .single();
    // Si el producto está en proyectos o presupuestos, esas partidas se quedan: se desenlazan del catálogo y se les deja su foto, marca y enlace
    const TABLAS = ['project_equipment_selections', 'project_material_selections', 'budget_items'];
    for (const tabla of TABLAS) {
      try {
        const { data: filas } = await supabase.from(tabla).select('*').eq('catalog_product_id', req.params.id);
        for (const fila of (filas || [])) {
          const rellena = {};
          if (product?.photo_url && 'image_url' in fila && !fila.image_url) rellena.image_url = product.photo_url;
          if (product?.brand && 'brand' in fila && !fila.brand) rellena.brand = product.brand;
          if (product?.link && 'purchase_link' in fila && !fila.purchase_link) rellena.purchase_link = product.link;
          if (Object.keys(rellena).length) await supabase.from(tabla).update(rellena).eq('id', fila.id);
        }
        // budget_items puede no tener aún la columna image_url (migración v87): se intenta aparte, sin romper nada
        if (tabla === 'budget_items' && product?.photo_url) await supabase.from(tabla).update({ image_url: product.photo_url }).eq('catalog_product_id', req.params.id).is('image_url', null);
        await supabase.from(tabla).update({ catalog_product_id: null }).eq('catalog_product_id', req.params.id);
      } catch (e) { console.error('desenlazar', tabla, e.message); }
    }
    // la foto solo se borra del almacenamiento si ya no la usa ninguna partida
    if (product?.photo_url) {
      let enUso = false;
      for (const tabla of TABLAS) {
        try { const { data: r } = await supabase.from(tabla).select('id').eq('image_url', product.photo_url).limit(1); if (r?.length) { enUso = true; break; } } catch { /* la tabla puede no tener image_url */ }
      }
      if (!enUso) await deleteCatalogPhoto(product.photo_url);
    }
    const { error } = await supabase.from('catalog_products').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Producto eliminado' });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar producto' });
  }
});

export default router;
