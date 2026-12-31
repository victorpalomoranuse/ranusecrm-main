import { getHistoriaPublica } from '../utils/historia.js';
import { leerTexturasMias } from './biblioteca3d.routes.js';
import { alinearPlantas, dibujadaDelReves } from '../utils/alinear-plantas.js';
import express from 'express';
import crypto from 'crypto';
import { supabase } from '../config/supabase.js';
import { leerModelosBib } from '../utils/modelos-bib.js';
import { leerVersion } from '../utils/tour-version.js';
import { fotosDeTour } from '../utils/tour-fotos.js';
import { maquetaDeTour } from '../utils/maqueta.js';
import { TIPOS, NOMBRE, COLOR, clave, equiposDe, claseDe } from '../utils/lamina-zonas.js';

// Tour 360° para el cliente: enlace de solo lectura con las paradas (panorámicas guardadas en la galería del plano y marcadas como «tour»).
// La firma es un HMAC del id del plano con el secreto del servidor: no se guarda nada y solo sirve para ese plano.
export function firmaTour(id) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET || 'sin-secreto').update(`tour:${id}`).digest('base64url').slice(0, 24);
}

// Paradas del tour de un plano, con su posición (en metros) y hacia dónde miraba la cámara al hacerlas
// los textos con los que se hicieron los renders son internos: no salen en lo público
const sinPrompts = esc => (esc ? { ...esc, renders: (esc.renders || []).map(r => { const { prompt, retoques, ...meta } = r.meta || {}; return { ...r, meta }; }) } : null);
export function paradasDeTour(escena3d) {
  return (escena3d?.renders || []).filter(r => r.tipo === '360' && r.tour && r.meta?.camara && Number.isFinite(r.meta.camara.px))
    .sort((a, b) => (b.entrada ? 1 : 0) - (a.entrada ? 1 : 0) || String(a.creado).localeCompare(String(b.creado)))
    .map(r => {
      const c = r.meta.camara;
      return { id: r.id, nombre: r.nombre, nota: r.nota || '', url: r.url, thumb: r.thumb, x: c.px, z: c.pz, yaw: Math.atan2((c.tx ?? c.px) - c.px, (c.tz ?? c.pz + 1) - c.pz) };
    });
}

const router = express.Router();

// Catálogo que necesita el visor para dibujar las máquinas de un plano (se usa en vivo y al congelar una versión)
export async function catalogoDePlano(datos) {
  const cids = new Set(); for (const m of JSON.stringify(datos || {}).matchAll(/"cid":"([^"]{1,80})"/g)) cids.add(m[1]);
  const uuids = [...cids].filter(c => /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(c)).slice(0, 400);
  const maquinas = [];
  if (uuids.length) {
    const { data: ps } = await supabase.from('catalog_products').select('id, name, brand, longitud, ancho, altura, bloques').in('id', uuids);
    for (const p of ps || []) { const m = p.bloques?.modelo3d; if (!m?.url) continue; maquinas.push({ id: p.id, nombre: p.name, marca: p.brand ? String(p.brand).trim() : '', w: Number(p.longitud) > 0 ? Number(p.longitud) : 100, d: Number(p.ancho) > 0 ? Number(p.ancho) : 80, alto: Number(p.altura) > 0 ? Number(p.altura) : null, modelo3d: { url: m.url, tipo: m.tipo || 'glb', rot: Number(m.rot) || 0, alineado: !!m.alineado, bytes: Number(m.bytes) || 0 } }); }
  }
  const mb = await leerModelosBib().catch(() => ({})), modelosGen = {};
  for (const [k, v] of Object.entries(mb)) {
    if (!v?.url) continue;
    if (!k.startsWith('bib-')) modelosGen[k] = { url: v.url, tipo: v.tipo || 'glb', rot: Number(v.rot) || 0 };
    else if (cids.has(k)) maquinas.push({ id: k, nombre: v.nombre || k, w: 100, d: 80, alto: null, modelo3d: { url: v.url, tipo: v.tipo || 'glb', rot: Number(v.rot) || 0, alineado: !!v.alineado, bytes: Number(v.bytes) || 0 } });
  }
  return { maquinas, modelosGen, luminarias: [], materiales: [] };
}

// Una firma «v-XXXX» es una versión fija (copia congelada); cualquier otra es el enlace en vivo, firmado con el secreto del servidor
async function versionFija(req, res) {
  const { id, firma } = req.params;
  if (!String(firma).startsWith('v-')) return undefined;
  const snap = await leerVersion(id, String(firma).slice(2));
  if (!snap) { res.status(404).json({ error: 'Este tour ya no está disponible' }); return null; }
  return snap;
}

// Portal del cliente: con el código de su proyecto se saca la vista 3D del plano vinculado (el último que se haya tocado)
router.get('/portal/:code/vista3d', async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase().slice(0, 24);
    const { data: proyecto } = await supabase.from('client_projects').select('id').eq('access_code', code).maybeSingle();
    if (!proyecto) return res.status(404).json({ error: 'Proyecto no encontrado' });
    const { data: planos } = await supabase.from('mediciones').select('id, data').eq('project_id', proyecto.id).order('updated_at', { ascending: false }).limit(5);
    // al cliente solo el plano marcado como «enseñar»; con ?prueba=1 se puede ver antes el último
    const conMuros = (planos || []).filter(p => p.data?.walls?.length);
    const plano = conMuros.find(p => p.data.escena3d?.ligera?.portal) || (req.query.prueba ? conMuros[0] : null);
    res.set('Cache-Control', 'no-store');
    if (!plano) return res.json({ ruta: null });
    // qué se puede descargar en el panel (la descarga en sí exige usuario y la sirve historia-publica)
    const [{ data: docs }, { count: nMood }, { data: ficha }, historia] = await Promise.all([
      supabase.from('project_documents').select('id, name').eq('project_id', proyecto.id).eq('doc_type', 'plano').order('created_at', { ascending: false }),
      supabase.from('project_moodboard_images').select('id', { count: 'exact', head: true }).eq('project_id', proyecto.id),
      supabase.from('client_projects').select('moodboard_palette').eq('id', proyecto.id).maybeSingle(),
      getHistoriaPublica(proyecto.id).catch(() => null),
    ]);
    const descargas = {
      planos: (docs || []).map(d => ({ id: d.id, nombre: d.name || 'Planos' })), moodboard: !!nMood,
      estilo: !!historia?.estilo || (ficha?.moodboard_palette || []).length > 0,
      renders: !!historia?.capitulos?.some(c => c.render_url || c.bloques.some(b => b.tipo !== 'plano' && b.imagen_url)),
    };
    res.json({ ruta: '/maqueta-ligera/' + plano.id + '/' + firmaTour(plano.id), descargas });
  } catch (err) { console.error('portal vista3d:', err); res.status(500).json({ error: 'No se pudo cargar la vista 3D' }); }
});

router.get('/:id/:firma', async (req, res) => {
  try {
    const snap = await versionFija(req, res); if (snap === null) return;
    if (snap) { if (!snap.paradas?.length) return res.status(404).json({ error: 'Este tour no tiene paradas' }); res.set('Cache-Control', 'no-store'); return res.json({ titulo: snap.titulo || snap.nombre || 'Tour', paradas: snap.paradas }); }
    const { id, firma } = req.params, esperada = firmaTour(id);
    if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return res.status(403).json({ error: 'Enlace no válido' });
    const { data, error } = await supabase.from('mediciones').select('nombre, data').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Tour no encontrado' });
    // ?fotos=1: tour solo con los renders finales, sin panorámicas (cada render se ve tal cual, sin estirar ni inventar)
    const soloFotos = req.query.fotos === '1';
    const paradas = soloFotos ? [] : paradasDeTour(data.data?.escena3d);
    // Sin panorámicas 360°, el tour se arma con los renders finales publicados: cada uno guarda su cámara y el visor coloca los saltos
    const fotos = paradas.length ? [] : fotosDeTour(data.data?.escena3d);
    // ?maqueta=1: además las vistas de la maqueta ya generadas (el cliente solo descarga imágenes)
    const maqueta = req.query.maqueta === '1' ? maquetaDeTour(data.data?.escena3d) : [];
    if (!paradas.length && !fotos.length && !maqueta.length) return res.status(404).json({ error: 'Este tour todavía no tiene paradas' });
    res.set('Cache-Control', 'no-store');
    res.json({ titulo: data.nombre || 'Tour', paradas, ...(fotos.length ? { fotos } : {}), ...(maqueta.length ? { maqueta } : {}) });
  } catch (err) {
    console.error('tour-publico:', err);
    res.status(500).json({ error: 'No se pudo cargar el tour' });
  }
});

// Lo que necesita el visor 3D en modo cliente para recorrer el espacio: el modelo, la escena (acabados, luces, objetos) y los puntos de luz del plano.
// No se envía el resto de datos del plano (notas, importes, etc.).
router.get('/:id/:firma/plano', async (req, res) => {
  try {
    const snap = await versionFija(req, res); if (snap === null) return;
    if (snap) { res.set('Cache-Control', 'no-store'); return res.json({ plano: snap.plano }); }
    const { id, firma } = req.params, esperada = firmaTour(id);
    if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return res.status(403).json({ error: 'Enlace no válido' });
    const { data, error } = await supabase.from('mediciones').select('id, nombre, data, updated_at').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Plano no encontrado' });
    const d = data.data || {};
    res.set('Cache-Control', 'no-store');
    res.json({ plano: { nombre: data.nombre || d.nombre || 'Tour', modelo3d: d.modelo3d || null, escena3d: sinPrompts(d.escena3d), nodes: d.nodes || [], pts: (d.pts || []).filter(p => p.v === 'ilum'), id: data.id, updated: new Date(data.updated_at).getTime() } });
  } catch (err) {
    console.error('tour-publico plano:', err);
    res.status(500).json({ error: 'No se pudo cargar el espacio' });
  }
});

// Modelos 3D de las máquinas que usa ese plano (y los genéricos de la biblioteca): sin esto el recorrido del cliente solo veía cajas.
// Solo se envía lo necesario para dibujarlas: id, medidas y modelo; nada de precios, enlaces ni fotos.
router.get('/:id/:firma/catalogo', async (req, res) => {
  try {
    const snap = await versionFija(req, res); if (snap === null) return;
    if (snap) { res.set('Cache-Control', 'no-store'); return res.json(snap.catalogo || { maquinas: [], modelosGen: {}, luminarias: [], materiales: [] }); }
    const { id, firma } = req.params, esperada = firmaTour(id);
    if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return res.status(403).json({ error: 'Enlace no válido' });
    const { data, error } = await supabase.from('mediciones').select('data').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Plano no encontrado' });
    const cids = new Set(); for (const m of JSON.stringify(data.data || {}).matchAll(/"cid":"([^"]{1,80})"/g)) cids.add(m[1]);
    const uuids = [...cids].filter(c => /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(c)).slice(0, 400);
    const maquinas = [];
    if (uuids.length) {
      const { data: ps } = await supabase.from('catalog_products').select('id, name, longitud, ancho, altura, bloques').in('id', uuids);
      for (const p of ps || []) { const m = p.bloques?.modelo3d; if (!m?.url) continue; maquinas.push({ id: p.id, nombre: p.name, w: Number(p.longitud) > 0 ? Number(p.longitud) : 100, d: Number(p.ancho) > 0 ? Number(p.ancho) : 80, alto: Number(p.altura) > 0 ? Number(p.altura) : null, modelo3d: { url: m.url, tipo: m.tipo || 'glb', rot: Number(m.rot) || 0, alineado: !!m.alineado, bytes: Number(m.bytes) || 0 } }); }
    }
    const mb = await leerModelosBib().catch(() => ({})), modelosGen = {};
    for (const [k, v] of Object.entries(mb)) {
      if (!v?.url) continue;
      if (!k.startsWith('bib-')) modelosGen[k] = { url: v.url, tipo: v.tipo || 'glb', rot: Number(v.rot) || 0 };
      else if (k.startsWith('bib-') && cids.has(k)) maquinas.push({ id: k, nombre: v.nombre || k, w: 100, d: 80, alto: null, modelo3d: { url: v.url, tipo: v.tipo || 'glb', rot: Number(v.rot) || 0, alineado: !!v.alineado, bytes: Number(v.bytes) || 0 } });
    }
    res.set('Cache-Control', 'no-store');
    res.json({ maquinas, modelosGen, luminarias: [], materiales: [] });
  } catch (err) {
    console.error('tour-publico catalogo:', err);
    res.status(500).json({ error: 'No se pudo cargar el catálogo' });
  }
});

// Clasificación de las máquinas por zonas (cardio, máquinas de pin, peso libre…) para la vista pública de Zonas (enlace para grabar contenido).
// Solo lee lo ya guardado en el plano: no llama a la IA ni escribe nada.
// Clasificación de zonas de un plano (la misma para el enlace en vivo y para la copia fija de la presentación)
export function zonasDe(nombrePlano, d) {
  const data = { nombre: nombrePlano };
    const zl = d.zonasLamina || {}, clasif = zl.clasif || {}, txt = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
    const nombres = {}, cuenta = {};
    equiposDe(d).filter(e => e.s !== 'dem').forEach(e => { const k = clave(e); if (!nombres[k]) nombres[k] = txt(e.nm, 100) || k; cuenta[k] = (cuenta[k] || 0) + 1; });
    const tipos = [...TIPOS.map(tid => ({ id: tid, nombre: NOMBRE[tid], color: COLOR[tid] })), ...(zl.tipos || [])];
    const grupos = [...new Set(Object.values(clasif).map(c => c.grupo).filter(Boolean))];
    return ({ titulo: txt(zl.titulo, 80) || (data.nombre || 'Distribución') + ' · zonas', subtitulo: txt(zl.subtitulo, 120), plano: data.nombre, tipos, grupos,
      maquinas: Object.keys(nombres).map(k => ({ clave: k, nombre: nombres[k], cantidad: cuenta[k] || 0, tipo: claseDe(nombres[k], clasif[k])?.tipo || 'otro', grupo: claseDe(nombres[k], clasif[k])?.grupo || 'Otros', alias: clasif[k]?.alias || '', foto: clasif[k]?.foto || '' })) });
}

router.get('/:id/:firma/zonas', async (req, res) => {
  try {
    const { id, firma } = req.params, esperada = firmaTour(id);
    if (String(firma).startsWith('v-')) { const snap = await leerVersion(id, String(firma).slice(2)); if (!snap?.zonas) return res.status(404).json({ error: 'Esta presentación no tiene vista de zonas' }); res.set('Cache-Control', 'no-store'); return res.json(snap.zonas); }
    if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return res.status(403).json({ error: 'Enlace no válido' });
    const { data, error } = await supabase.from('mediciones').select('nombre, data').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Plano no encontrado' });
    res.set('Cache-Control', 'no-store');
    res.json(zonasDe(data.nombre, data.data || {}));
  } catch (err) {
    console.error('tour-publico zonas:', err);
    res.status(500).json({ error: 'No se pudo cargar la vista de zonas' });
  }
});

export default router;

// ── Maqueta ligera: todo lo que necesita una página sencilla (sin el visor del editor) para dibujar el edificio por plantas con las máquinas
// ya aligeradas. Cada modelo se reduce una sola vez (unos 3.500 triángulos) y se guarda; el cliente descarga poco y no depende de su dispositivo.
const BUCKET_LIGERO = 'project-documents';
// cada planta se centra sobre la de abajo (la maqueta enseña una planta cada vez, así que lo que importa es que todas queden en el mismo sitio)
function alinear(plantas) {
  const centro = pl => { const n = (pl.muros || []).flatMap(w => [w.a, w.b]); if (!n.length) return [0, 0]; const xs = n.map(q => q[0]), ys = n.map(q => q[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
  const c0 = plantas.length ? centro(plantas[0]) : [0, 0];
  return plantas.map(pl => { const c = centro(pl); return [c0[0] - c[0], c0[1] - c[1]]; });
}
const ligeroYa = new Map(); // los ya generados no se vuelven a comprobar en cada visita
async function modeloLigero(url) {
  if (ligeroYa.has(url)) return ligeroYa.get(url);
  const h = crypto.createHash('sha1').update(url).digest('hex').slice(0, 20), esGlb = /\.glb$/i.test(url.split('?')[0]), ruta = 'maqueta-ligera/' + h + (esGlb ? '' : '-c') + '.glb'; // «-c»: convertido (antes un .obj se guardaba tal cual con nombre .glb y no abría)
  const pub = supabase.storage.from(BUCKET_LIGERO).getPublicUrl(ruta).data.publicUrl;
  try { const r = await fetch(pub, { method: 'HEAD' }); if (r.ok) { ligeroYa.set(url, pub); return pub; } } catch { /* se genera */ }
  const { aligeraGlb } = await import('../utils/aligerar-glb.js');
  const r0 = await fetch(url); if (!r0.ok) return null;
  let buf = Buffer.from(await r0.arrayBuffer());
  if (buf.toString('latin1', 0, 4) !== 'glTF') {
    if (!/\.obj$/i.test(url.split('?')[0])) return null; // .dae y .gltf suelto: se dibuja su volumen
    const { objAGlb } = await import('../utils/obj-a-glb.js'), txt = buf.toString('utf8'), nm = /^mtllib\s+(.+)$/m.exec(txt)?.[1]?.trim();
    let mtl = ''; if (nm) { try { const rm = await fetch(new URL(encodeURIComponent(nm), url)); if (rm.ok) mtl = await rm.text(); } catch { /* sin colores */ } }
    buf = await objAGlb(txt, mtl); if (!buf) return null;
  }
  const { glb } = await aligeraGlb(buf, esGlb ? 3500 : 9000);
  const { error } = await supabase.storage.from(BUCKET_LIGERO).upload(ruta, Buffer.from(glb), { contentType: 'model/gltf-binary', upsert: true });
  return error ? null : pub;
}
// todo = true: también lo oculto (marcado con oc) para poder gestionarlo desde el editor
export async function datosLigera(id, todo) {
    const { data, error } = await supabase.from('mediciones').select('nombre, data').eq('id', id).maybeSingle();
    if (error) throw error; if (!data) return null;
    const d = data.data || {}, ac = d.escena3d?.acabados || {}, texs = {}, oculto = new Set(d.escena3d?.ligera?.ocultos || []), ocEd = new Set(d.escena3d?.ligera?.ocultasEditor || []);
    for (const t of d.escena3d?.texturas || []) texs[t.id] = t;
    // acabado de una superficie: color liso, o textura (foto + tamaño en cm de cada baldosa)
    const pintado = (wid) => { const n = {}; for (const [k, l] of Object.entries(ac.regiones || {})) if (k.startsWith('m:' + wid + ':')) for (const x of l || []) if (acab(x.valor)) n[x.valor] = (n[x.valor] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || null; };
    // color de una pared tal como se ve por DENTRO en el 3D: lo pintado en la cara interior (o en su trasdosado) y, si no, el acabado de esa cara en Planos
    const enSala = (p, x, y) => (p.salas || []).some(s => { let r = false; const q = s.pts || []; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r; } return r; });
    const caraDe = (p, w) => {
      const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, nx = -(w.b[1] - w.a[1]) / L, ny = (w.b[0] - w.a[0]) / L, mx = (w.a[0] + w.b[0]) / 2, my = (w.a[1] + w.b[1]) / 2, s = (w.t || 12) / 2 + 25;
      const sd = enSala(p, mx + nx * s, my + ny * s) && !enSala(p, mx - nx * s, my - ny * s) ? 'p' : 'm', sg = sd === 'p' ? 1 : -1;
      // recrecidos de esa pared por su lado interior (trasdosados y paneles de lamas)
      const rec = (p.recrecidos || []).filter(r => r.muro === w.id && r.pts?.length >= 3 && r.estado !== 'dem' && sg * ((r.pts.reduce((a, q) => a + q[0], 0) / r.pts.length - w.a[0]) * nx + (r.pts.reduce((a, q) => a + q[1], 0) / r.pts.length - w.a[1]) * ny) > 0);
      return { sd, rec };
    };
    const valores = pref => Object.entries(ac.regiones || {}).filter(([k]) => k.startsWith(pref)).flatMap(([, l]) => (l || []).map(x => x.valor)).filter(v => acab(v));
    const masUsado = l => { const n = {}; for (const v of l) n[v] = (n[v] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || null; };
    const esLamas = r => /lama|list[oó]n|madera/i.test(r.material || '');
    const colorMuro = (p, w) => {
      if (w.cristal) return { c: '#dcebee', vidrio: true };
      const { sd, rec } = caraDe(p, w), lisos = rec.filter(r => !esLamas(r));
      const v = masUsado(lisos.flatMap(r => valores('m:rc-' + r.id + ':'))) || masUsado(valores('m:' + w.id + ':cara-' + sd)) || ac.muros?.[w.id] || ac.todosMuros;
      const f = acab(v);
      if (f && !(f.c === '#ffffff' && !f.t && w.cf?.[sd] && !ac.muros?.[w.id])) return f;
      return w.cf?.[sd] ? { c: w.cf[sd] } : acab(pintado(w.id));
    };
    const panelesDe = (p, off) => (p.muros || []).flatMap(w => { const base = JSON.stringify(colorMuro(p, w)); return caraDe(p, w).rec.filter(esLamas).map(r => ({ pts: r.pts.map(q => [q[0] + off[0], q[1] + off[1]]), z0: r.z0 || 0, h: r.h || w.h || 260, f: valores('m:rc-' + r.id + ':').map(acab).find(f => JSON.stringify(f) !== base) || { c: '#8a5f3c' } })); });
    // si el plano ha perdido una textura propia que aún está pintada, se recupera de «mis texturas»
    if (/tex:b_mt-/.test(JSON.stringify([d.escena3d?.objetos, d.escena3d?.acabados]))) for (const m of await leerTexturasMias()) if (!texs['b_' + m.id]) texs['b_' + m.id] = { url: m.url, tam: m.tam };
    const acab = (v) => { if (typeof v !== 'string' || !v) return null; if (/^tinte:#/.test(v)) return { c: v.slice(6) }; if (v.startsWith('#')) return v.endsWith('!') ? { c: v.slice(0, 7), led: true } : { c: v }; if (/^tex:espejo/.test(v)) return { c: v === 'tex:espejo-bronce' ? '#b08d6a' : '#dfe6ea', esp: true }; if (v.startsWith('tex:')) { const t = texs[v.slice(4)]; if (t?.url && /^data:/.test(t.url) && t.color) return { c: t.color }; /* color liso guardado como imagen: se manda solo el color */ if (t?.url) return { t: t.url, tam: Number(t.tam) > 0 ? Number(t.tam) : 100, tamH: Number(t.tamH) > 0 ? Number(t.tamH) : undefined, c: t.color || null }; /* textura de la biblioteca general: se aproxima por su nombre */ const n = v.toLowerCase(); const lo = /^tex:loseta-(negra|gris|camel)(?:-rj)?$/.exec(n); if (lo) return { c: { negra: '#1d1d1f', gris: '#7c7f83', camel: '#b3845a' }[lo[1]], loseta: true, tam: 100 }; return /rojo|red/.test(n) ? { c: '#8b3a32' } :  /negr|black|carbon/.test(n) ? { c: '#222224' } : /madera|parquet|wood|roble|tarima|laminate/.test(n) ? { c: '#a67c52' } : /cesped|grass/.test(n) ? { c: '#5f8f4e' } : /blanc|white/.test(n) ? { c: '#ece9e3' } : /gris|cemento|hormig|concrete|micro/.test(n) ? { c: '#8f8b85' } : /caucho|rubber/.test(n) ? { c: '#2a2a2c' } : null; } return null; };
    // caras pintadas a mano en el editor, por pieza (o: objeto, e: equipo del plano) y parte
    const regsDe = {}; for (const [k, l] of Object.entries(ac.regiones || {})) { const q = /^([oe]):([^:]+):(.+)$/.exec(k); if (!q) continue; const r = (l || []).map(x => ({ tri: x.tri, ang: x.ang, f: acab(x.valor) })).filter(x => x.f); if (r.length) (regsDe[q[1] + ':' + q[2]] = regsDe[q[1] + ':' + q[2]] || {})[q[3]] = r; }
    // en un modelo aligerado los triángulos ya no son los mismos: cada parte lleva el último acabado que se le puso
    const partesDe = (k, partes) => { const r = {}; for (const [n, v] of Object.entries(partes || {})) { const f = acab(v); if (f) r[n] = f; } for (const [n, l] of Object.entries(regsDe[k] || {})) { const u = l[l.length - 1]; r[n] = { ...u.f, parcial: u.ang >= 180 ? undefined : true }; } return Object.keys(r).length ? r : undefined; };
    const texDe = o => { const r = {}; for (const v of new Set(JSON.stringify(o).match(/tex:[\w-]+/g) || [])) { const f = acab(v); if (f) r[v] = f; } return Object.keys(r).length ? r : undefined; };
    // lo que se tira en obra no sale en la maqueta del cliente (igual que en el visor)
    const  m = d.modelo3d || {}, plantas = (m.plantas || (m.muros ? [m] : [])).map(p => ({ ...p, muros: (p.muros || []).filter(w => w.estado !== 'dem').map(w => ({ ...w, ab: (w.ab || []).filter(o => o.estado !== 'dem') })) })), offs = alinear(plantas), offsEd = alinearPlantas(plantas);
    const cat = await catalogoDePlano(d), porId = {}; for (const q of cat.maquinas) porId[q.id] = q;
    const zonas = zonasDe(data.nombre, d), zmap = {}; for (const q of zonas.maquinas) zmap[q.clave] = q;
    const clasif = d.zonasLamina?.clasif || {}; // también vale lo clasificado en piezas que solo existen en el 3D
    const zdeNombre = n => { const k = String(n || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 120), c = claseDe(n, clasif[k]); return zmap[k] || (c ? { grupo: c.grupo, tipo: c.tipo, alias: c.alias, foto: c.foto } : undefined); };
    // enlace a la página del producto (se guarda por nombre, junto a la foto de la ficha); solo https
    const descDe = n => String(clasif[String(n || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 120)]?.desc || '').slice(0, 260); // para qué sirve la máquina, en una o dos frases
    const enlaceDe = n => { const u = clasif[String(n || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 120)]?.enlace; return typeof u === 'string' && /^https:\/\//i.test(u) ? u : ''; };
    const urls = new Set(), pend = [];
    const fuente = (cid, mod) => { const u = mod?.url || (cid && porId[cid]?.modelo3d?.url) || (cid && cat.modelosGen?.[cid]?.url) || null; if (u) urls.add(u); const r0 = Number(mod?.rot ?? porId[cid]?.modelo3d?.rot ?? cat.modelosGen?.[cid]?.rot) || 0, yaAl = !!(mod?.alineado || porId[cid]?.modelo3d?.alineado); return u ? { u, rot: r0, au: !r0 && !yaAl, mk: String(porId[cid]?.marca || '').trim() || 'Sin marca' } : null; };
    // trozos de suelo con otro material: las «partes de suelo» de Planos y las zonas de suelo dibujadas en 3D
    const objetos = d.escena3d?.objetos || [], tapada = o => ocEd.has('id:' + o.id) || (o.etiqueta && ocEd.has('obj:' + o.etiqueta));
    const zonasSuelo = (p, i) => {
      const res = [];
      for (const c of p.partes || []) {
        if (c.k !== 's' || !(c.pts?.length >= 3)) continue;
        const o = objetos.find(x => x.id === 'sz:' + i + ':' + c.id); if (o && tapada(o)) continue;
        const f = o && !(o.cPlano && o.cPlano !== c.c) ? acab(o.color) : null;
        res.push({ pts: c.pts.map(q => [q[0] + offs[i][0], q[1] + offs[i][1]]), f: f || (c.c ? { c: c.c } : null) });
      }
      for (const o of objetos) {
        if (o.tipo !== 'zona' || o.plano !== 'suelo' || String(o.id).startsWith('sz:') || !(o.pts?.length >= 3) || tapada(o)) continue;
        let ip = Number.isInteger(o.ip) ? o.ip : 0; if (!Number.isInteger(o.ip)) plantas.forEach((q, n) => { if ((q.z || 0) <= (o.z0 || 0) + 20) ip = n; });
        if (ip !== i) continue;
        const r = (Number(o.rot) || 0) * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), dx = o.cx + offs[i][0] - offsEd[i][0], dy = o.cy + offs[i][1] - offsEd[i][1];
        res.push({ pts: o.pts.map(([x, y]) => [dx + x * cs - y * sn, dy + x * sn + y * cs]), f: acab(o.color) });
      }
      return res;
    };
    // logos, textos e imágenes puestos en el 3D (cada uno en la planta a cuya altura está)
    const logosDe = (p, i) => objetos.filter(o => (o.tipo === 'logo' ? o.formas?.length : o.tipo === 'imagen' && o.url) && !tapada(o)).filter(o => { let ip = 0; plantas.forEach((q, n) => { if ((q.z || 0) <= (o.z0 || 0) + 20) ip = n; }); return ip === i; }).map(o => ({ cx: o.cx + offs[i][0] - offsEd[i][0], cy: o.cy + offs[i][1] - offsEd[i][1], z0: (o.z0 || 0) - (p.z || 0), rot: o.rot || 0, w: o.w || 100, d: o.d || 2, alto: o.alto || 100, plano: o.plano, formas: o.tipo === 'logo' ? o.formas : undefined, frase: !!o.texto || undefined, url: o.url, f: acab(o.color) }));
    // «logoBlanco»: en la distribución el logo de la pared va en blanco dentro de un aro, como en los renders
    // «paredesCompletas»: la pared sigue por encima de las puertas (si no, una frase pintada ahí flota) y se ven los espejos de Planos
    const completa = !!d.escena3d?.ligera?.paredesCompletas;
    const conAro = l => { if (!d.escena3d?.ligera?.logoBlanco) return l; const vistos = new Set(); return l.map(o => { if (!o.formas || o.frase) return o; const k = Math.round(o.cx) + ':' + Math.round(o.cy) + ':' + Math.round(o.z0), aro = o.plano !== 'horizontal' && !vistos.has(k); vistos.add(k); return { ...o, f: { c: '#ffffff' }, aro: aro || undefined }; }); };
    const out = plantas.map((p, i) => ({ nombre: p.nombre || 'Planta ' + (i + 1), z: p.z || 0, altura: p.altura || 260, ox: offs[i][0], oy: offs[i][1],
      salas: (p.salas || []).map((s, j) => { const k = s.idS || (i ? 'p' + i + 's' + j : 's' + j), c = s.suelo?.c, cambiado = c && ac.planoSuelo && ac.planoSuelo[k] !== (s.suelo.n || '') + '|' + c; return { pts: (s.pts || []).map(q => [q[0] + offs[i][0], q[1] + offs[i][1]]), f: cambiado ? { c } : (acab(ac.salas?.[k] || ac.todosSuelos) || (c ? { c } : null)) }; }),
      zonas: zonasSuelo(p, i), logos: conAro(logosDe(p, i)),
      // escaleras que llegan desde la planta de abajo: en esta se ven como un hueco que baja
      bajan: i && !dibujadaDelReves(plantas[i - 1], p) ? (plantas[i - 1].equipos || []).filter(e => e.estado !== 'dem' && e.escalera?.length).map(e => ({ cx: e.cx + offsEd[i - 1][0] - offsEd[i][0] + offs[i][0], cy: e.cy + offsEd[i - 1][1] - offsEd[i][1] + offs[i][1], w: e.w, d: e.d, rot: e.rot || 0, t: e.escalera })) : [],
      paneles: panelesDe(p, offs[i]), muros: (p.muros || []).map(w => ({ f: colorMuro(p, w), a: [w.a[0] + offs[i][0], w.a[1] + offs[i][1]], b: [w.b[0] + offs[i][0], w.b[1] + offs[i][1]], h: w.h || p.altura || 260, t: w.t || 12, ab: (w.ab || []).map(o => ({ k: o.tipo === 'win' ? 'win' : 'door', p: o.p, w: o.w, h: o.h, s: o.tipo === 'win' ? (o.sill ?? 90) : 0, dt: (completa && o.tipo !== 'win') || undefined, ...(o.tipo === 'door' && d.escena3d?.ligera?.puertas ? { hoja: String(o.tip || 'Abatible').toLowerCase(), vid: /vidrio|cristal/i.test(o.mat || ''), osc: /nogal|oscur/i.test(o.mat || '') || undefined, der: !!o.flip, lado: o.side < 0 ? -1 : 1 } : {}) })) })),
      pilares: (p.pilares || []).map(q => ({ f: acab(ac.pilares?.[q.id] || ac.todosPilares), cx: q.cx + offs[i][0], cy: q.cy + offs[i][1], w: q.w, d: q.d, rot: q.rot || 0 })),
      equipos: (p.equipos || []).filter(e => e.estado !== 'dem').map(e => { const z = zdeNombre(e.nombre), me = d.escena3d?.modelosEq?.[e.id] || {}, md = me.medidas || {}, gg = fuente(e.cid, null); return { fuera: me.v3 === 'oculto' || undefined, i: e.id, f: acab(ac.equipos?.[e.id]), pt: partesDe('e:' + e.id), cx: (me.pos?.x ?? e.cx) + offs[i][0], cy: (me.pos?.y ?? e.cy) + offs[i][1], w: md.w || e.w || e.largo || 100, d: md.d || e.d || e.fondo || 100, alto: md.alto || e.alto || 110, rot: e.rot || 0, fx: !!e.fx, fy: !!e.fy, z0: e.z0 || 0, n: e.nombre || '', cesped: !!e.cesped, cc: e.cesped ? ((d.escena3d?.objetos || []).find(o => o.id === 'c2d-' + e.id)?.cesped || null) : undefined, cp: e.cesped?.preset, cd: e.cesped?.diseno, esc: Array.isArray(e.escalera) ? e.escalera : undefined, rack: !!e.rack, rk: e.rack ? ((d.escena3d?.objetos || []).find(o => o.id === 'r2d-' + e.id) || { tipo: 'rack', rack: e.rack }) : undefined, g: gg && (me.rotM || me.espejo || me.alin) ? { ...gg, rot: ((gg.rot || 0) + (me.rotM || 0)) % 360, au: gg.au && !me.rotM && !me.alin, es: me.espejo || undefined } : gg, grupo: z?.grupo || null, tipo: z?.tipo || null, al: z?.alias || '', fo: z?.foto || '', en: enlaceDe(e.nombre), de: descDe(e.nombre) }; }) }));
    // objetos sueltos colocados en la escena (máquinas de la biblioteca): ya van en coordenadas absolutas; se asignan a la planta por su altura
    for (const o of (d.escena3d?.objetos || []).filter(o => o.tipo === 'bloque' && (o.mod?.url || o.cid))) {
      let ip = Number.isInteger(o.ip) ? o.ip : 0; if (!Number.isInteger(o.ip)) out.forEach((p, i) => { if (p.z <= (o.z0 || 0) + 20) ip = i; });
      if (!out[ip]) continue; const z = zdeNombre(o.nombre), g0 = fuente(o.cid, o.mod), me = d.escena3d?.modelosEq?.[o.id] || {}, g = g0 && (o.rotM || o.espejo) ? { ...g0, rot: ((g0.rot || 0) + (o.rotM || 0)) % 360, au: g0.au && !o.rotM, es: o.espejo ? 'x' : undefined } : g0;
      out[ip].equipos.push({ fuera: me.v3 === 'oculto' || undefined, et: o.etiqueta || '', i: o.id, pt: partesDe('o:' + o.id, o.partes), f: acab(ac.equipos?.[o.id] || (typeof o.color === 'string' && /^(tex:|#)/.test(o.color) ? o.color : null)), cx: o.cx + offs[ip][0] - offsEd[ip][0], cy: o.cy + offs[ip][1] - offsEd[ip][1], w: o.w || 100, d: o.d || 100, alto: o.alto || 110, rot: o.rot || 0, fx: false, fy: false, z0: Math.max(0, (o.z0 || 0) - out[ip].z), n: o.nombre || '', cesped: false, rack: false, g, grupo: z?.grupo || null, tipo: z?.tipo || null, al: z?.alias || '', fo: z?.foto || '', en: enlaceDe(o.nombre), de: descDe(o.nombre) });
    }
    // el resto de lo que se construye en el 3D (sauna, muebles a medida y de cocina, decoración, racks, rocódromos, cortinas) y los bloques sin modelo:
    // se mandan tal cual (ob) y la maqueta los construye con las mismas piezas que el editor. Las de equipos del plano (r2d-, c2d-) ya van arriba.
    const ZONA_OBJ = { mueble: ['mobiliario', 'Mobiliario'], deco: ['mobiliario', 'Mobiliario'], cortina: ['mobiliario', 'Mobiliario'], caja: ['mobiliario', 'Mobiliario'], bloque: ['mobiliario', 'Mobiliario'], sauna: ['wellness', 'Wellness'], rack: ['libre', 'Peso libre'], escalada: ['funcional', 'Funcional'] };
    for (const o of objetos.filter(o => ZONA_OBJ[o.tipo] && !(o.tipo === 'bloque' && (o.mod?.url || o.cid)) && !/^(r2d|c2d)-/.test(String(o.id)) && o.cx != null && o.cy != null)) {
      let ip = Number.isInteger(o.ip) ? o.ip : 0; if (!Number.isInteger(o.ip)) out.forEach((p, i) => { if (p.z <= (o.z0 || 0) + 20) ip = i; });
      if (!out[ip]) continue; const nom = o.nombre || o.etiqueta || '', z = nom ? zdeNombre(nom) : null, [tz, gz] = ZONA_OBJ[o.tipo], me = d.escena3d?.modelosEq?.[o.id] || {};
      const { cx: _x, cy: _y, z0: _z, rot: _r, ...ob } = o; // la posición la pone la maqueta (con la alineación de la planta)
      out[ip].equipos.push({ fuera: me.v3 === 'oculto' || undefined, et: o.etiqueta || '', i: o.id, f: null, cx: o.cx + offs[ip][0] - offsEd[ip][0], cy: o.cy + offs[ip][1] - offsEd[ip][1], w: o.w || 100, d: o.d || 100, alto: o.alto || 100, rot: o.rot || 0, fx: false, fy: false, z0: Math.max(0, (o.z0 || 0) - out[ip].z), n: nom || ({ mueble: 'Mueble', sauna: 'Sauna', deco: 'Decoración', rack: 'Rack', escalada: 'Rocódromo', cortina: 'Cortina' }[o.tipo] || 'Objeto'), cesped: false, rack: false, g: null, ob: { ...ob, z0: 0 }, rg: regsDe['o:' + o.id], tx: texDe(ob), grupo: (z?.tipo && z.tipo !== 'otro' ? z.grupo : null) || gz, tipo: (z?.tipo && z.tipo !== 'otro' ? z.tipo : null) || tz, al: z?.alias || '', fo: z?.foto || '' });
    }
    // revestimientos, formas dibujadas en «Modelar» y zonas de pared: visten el espacio, pero no son piezas con ficha
    for (const o of objetos) {
      if (tapada(o) || o.oculto) continue;
      if (o.tipo === 'zona' && o.plano === 'pared' && o.muroId && o.pts?.length >= 3) {
        const ip = plantas.findIndex(p => (p.muros || []).some(w => w.id === o.muroId)), w = plantas[ip]?.muros.find(x => x.id === o.muroId), f = acab(o.color); if (!w || !f) continue;
        (out[ip].formas = out[ip].formas || []).push({ k: 'pared', a: [w.a[0] + offs[ip][0], w.a[1] + offs[ip][1]], b: [w.b[0] + offs[ip][0], w.b[1] + offs[ip][1]], t: w.t || 12, lado: o.lado || 1, prof: Math.max(0, Number(o.prof) || 0), pts: o.pts, f }); continue;
      }
      if (!(o.tipo === 'revest' || (o.tipo === 'extr' && o.pl?.length >= 3 && o.o3)) || o.cx == null || o.cy == null) continue;
      const alto = o.tipo === 'extr' ? (Number(o.o3.y) || 0) + (o.z0 || 0) : (o.z0 || 0);
      let ip = Number.isInteger(o.ip) ? o.ip : 0; if (!Number.isInteger(o.ip)) out.forEach((p, i) => { if (p.z <= alto + 20) ip = i; });
      if (!out[ip]) continue;
      (out[ip].formas = out[ip].formas || []).push({ k: o.tipo, cx: o.cx + offs[ip][0] - offsEd[ip][0], cy: o.cy + offs[ip][1] - offsEd[ip][1], rot: o.rot || 0, f: acab(o.color), rg: regsDe['o:' + o.id], ob: { ...o, z0: (o.z0 || 0) - out[ip].z } });
    }
    if (completa) plantas.forEach((p, i) => (p.a_medida || []).filter(q => q.esp && q.pts?.length >= 3).forEach(q => {
      const w = p.muros.find(x => x.id === q.muro); if (!w) return;
      const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, ux = (w.b[0] - w.a[0]) / L, uy = (w.b[1] - w.a[1]) / L;
      const s = q.pts.map(k => (k[0] - w.a[0]) * ux + (k[1] - w.a[1]) * uy), n = q.pts.map(k => (k[0] - w.a[0]) * -uy + (k[1] - w.a[1]) * ux), m = n.reduce((a, b) => a + b, 0) / n.length;
      const s0 = Math.min(...s), s1 = Math.max(...s), z0 = q.z0 || 0, z1 = q.z1 || 200;
      (out[i].formas = out[i].formas || []).push({ k: 'pared', a: [w.a[0] + offs[i][0], w.a[1] + offs[i][1]], b: [w.b[0] + offs[i][0], w.b[1] + offs[i][1]], t: w.t || 12, lado: m < 0 ? -1 : 1, prof: Math.max(0.5, Math.max(...n.map(Math.abs)) - (w.t || 12) / 2), pts: [[s0, z0], [s1, z0], [s1, z1], [s0, z1]], f: { c: '#dfe6ea', esp: true } });
    }));
    // reducir cada modelo (3 a la vez); si alguno falla, esa máquina se dibuja como bloque suave
    const lista = [...urls], ligero = {}; let k = 0;
    await Promise.all(Array.from({ length: 3 }, async () => { while (k < lista.length) { const u = lista[k++]; try { ligero[u] = await modeloLigero(u); } catch (e) { console.error('ligera modelo:', e.message); ligero[u] = null; } } }));
    out.forEach(p => p.equipos.forEach(e => { if (e.g) e.g = ligero[e.g.u] ? { ...e.g, u: ligero[e.g.u] } : null; /* se conservan el giro automático (au) y el espejo (es) */ }));
    // renders finales publicados: un punto en el sitio desde donde se hizo cada uno (en metros, ya en la alineación de la maqueta)
    const renders = (d.escena3d?.renders || [])
      .filter(r => r.tipo !== '360' && r.tipo !== 'maqueta' && (r.enMaqueta ?? !!r.publicado) && r.url && Number.isFinite(r.meta?.camara?.px))
      .sort((a, b) => String(a.creado).localeCompare(String(b.creado)))
      .map(r => {
        const c = r.meta.camara, py = Number.isFinite(c.py) ? c.py : 1.6;
        let ip = 0;
        out.forEach((p, i) => { if (p.z <= py * 100 + 20) ip = i; });
        const dx = (offs[ip][0] - offsEd[ip][0]) / 100, dz = (offs[ip][1] - offsEd[ip][1]) / 100;
        const camara = [c.pz, c.tx, c.ty, c.tz].every(Number.isFinite)
          ? { tx: c.tx + dx, ty: c.ty, tz: c.tz + dz, fov: c.fov }
          : undefined;
        return { id: r.id, nombre: r.nombre || '', nota: r.nota || '', url: r.url, thumb: r.thumb || r.url, px: c.px + dx, pz: c.pz + dz, py, ip, camara };
      });
    for (const r of d.escena3d?.ligera?.renders || []) if (out[r.ip]) renders.push({ id: r.id, nombre: r.nombre, nota: '', url: r.url, thumb: r.url, px: r.px, pz: r.pz, py: out[r.ip].z / 100 + 0.9, ip: r.ip, mio: true });
    out.forEach(p => { p.equipos.forEach(e => { if (e.i && oculto.has(e.i)) e.oc = true; if (ocEd.has('id:' + e.i) || (e.et && ocEd.has('obj:' + e.et))) e.fuera = true; }); /* lo oculto en el modelo no sale, tampoco en edición */ p.equipos = p.equipos.filter(e => !e.fuera); if (!todo) p.equipos = p.equipos.filter(e => !e.oc); });
    // foto del catálogo en cada ficha (la que se suba para este proyecto manda sobre ella)
    const cidDe = new Map([...plantas.flatMap(p => p.equipos || []), ...objetos].filter(e => /^[0-9a-f-]{36}$/i.test(String(e.cid || ''))).map(e => [e.id, e.cid]));
    if (cidDe.size) {
      const { data: ps } = await supabase.from('catalog_products').select('id, photo_url').in('id', [...new Set(cidDe.values())]);
      const fotos = new Map((ps || []).filter(p => p.photo_url).map(p => [p.id, p.photo_url]));
      out.forEach(p => p.equipos.forEach(e => { const u = fotos.get(cidDe.get(e.i)); if (u) e.fc = u; }));
    }
    const etiquetas = (d.escena3d?.ligera?.etiquetas || []).filter(x => out[x.ip]); // rótulos de recepción, vestuario…
    const flechas = (d.escena3d?.ligera?.flechas || []).filter(x => out[x.ip]); // circulación y accesos
    // recorrido propio del proyecto para «cómo está pensado»: qué se hace en cada zona (si no hay, sale el general)
    const guion = (Array.isArray(d.escena3d?.ligera?.guion) ? d.escena3d.ligera.guion : []).filter(g => out[g?.ip] && [g.x, g.z, g.d].every(Number.isFinite)).slice(0, 20).map(g => ({ ip: g.ip, x: g.x, z: g.z, d: g.d, t: String(g.t || '').slice(0, 60), p: String(g.p || '').slice(0, 300), l: (Array.isArray(g.l) ? g.l : []).slice(0, 6).map(x => String(x).slice(0, 80)) }));
    return ({ guion, rotulosFuera: !!d.escena3d?.ligera?.rotulosFuera, limpio: !!d.escena3d?.ligera?.limpio, inicio: out[d.escena3d?.ligera?.inicio] ? d.escena3d.ligera.inicio : 0, flechas, etiquetas, titulo: data.nombre || 'Proyecto', plano: zonas.plano, plantas: out, tipos: Object.fromEntries((zonas.tipos || []).map(t => [t.id, { n: t.nombre, c: t.color }])), pendientes: lista.filter(u => !ligero[u]).length, renders, serie: ac.serie?.on ? ac.serie : null });
}
router.get('/:id/:firma/ligera', async (req, res) => {
  try {
    const { id, firma } = req.params, esperada = firmaTour(id);
    if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return res.status(403).json({ error: 'Enlace no válido' });
    const r = await datosLigera(id, false); if (!r) return res.status(404).json({ error: 'Plano no encontrado' });
    res.set('Cache-Control', 'no-store'); res.json(r);
  } catch (err) { console.error('tour-publico ligera:', err); res.status(500).json({ error: 'No se pudo preparar la maqueta' }); }
});
