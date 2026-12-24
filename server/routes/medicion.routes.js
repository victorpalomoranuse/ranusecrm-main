import tourAcabadoRouter from './tour-acabado.routes.js';
import express from 'express';
import sharp from 'sharp';
import compression from 'compression';
import { supabase } from '../config/supabase.js';
import { registraOps3d, reaplicaOps3d } from '../utils/cambios3d.js';
import { cambiaPieza, quitaPieza, reponPieza } from '../utils/pieza-plano.js';
import { authenticateToken, requirePermission, requireAdminSuperior } from '../middleware/auth.middleware.js';
import { cantidadesDePlano, filasEscena3d } from '../utils/planos.js';
import { disenadorDe, proyectoEsDe, proyectosDe } from '../utils/asignados.js';
import { generarBloquesAuto } from '../utils/bloques-auto.js';
import { catalogoEnCache, guardaCatalogo, vaciaCacheAlEscribir } from '../utils/cache-catalogos.js';
import { callClaude } from '../utils/anthropic.js';
import { urlSketchup } from './medicion-sketchup.routes.js';
import { firmaTour, paradasDeTour, catalogoDePlano, zonasDe, datosLigera } from './tour-publico.routes.js';
import { asegura as aseguraZonas } from './lamina-zonas.routes.js';
import { crearVersion, listarVersiones, borrarVersion, leerVersion, cambiaFotoParada, anadeParada, guardaEnlaces, renombraParada, quitaParada } from '../utils/tour-version.js';
import { limpiaPines } from '../utils/maqueta.js';
import { leerTexturasMias } from './biblioteca3d.routes.js';
import { uploadProjectRender } from '../utils/storage.js';
import { uploadReferenceImageFile, uploadHdriFile, handleMulterError } from '../middleware/upload.middleware.js';
import { indiceBiblioteca3d } from './biblioteca3d.routes.js';
import { leerModelosBib, guardarModeloBib } from '../utils/modelos-bib.js';
import { glbDesdeFotos } from '../utils/modelo3d-fotos.js';

// Herramienta de medición en obra: guarda los planos por proyecto y le sirve el
// catálogo del CRM (máquinas y luminarias) para colocarlas en el plano.

// Materiales del plano: hasta 200. Si se pasa, se quitan primero los más antiguos que no estén usados en ningún acabado ni objeto (antes se perdían los 80 más viejos, usados o no)
const MAX_TEX = 200;
function recortaTex(lista, esc) {
  if (lista.length <= MAX_TEX) return lista;
  const uso = JSON.stringify({ ...esc, texturas: undefined }), usada = t => uso.includes(t.id);
  let sobran = lista.length - MAX_TEX; const fuera = new Set();
  for (const t of lista) { if (sobran <= 0) break; if (!usada(t)) { fuera.add(t.id); sobran--; } }
  const res = lista.filter(t => !fuera.has(t.id)); return res.slice(-MAX_TEX);
}
const router = express.Router();
router.use(authenticateToken, requirePermission('proyectos'));
router.use((req, res, next) => { if (/^\/biblioteca/.test(req.path)) return vaciaCacheAlEscribir(req, res, next); next(); });

// Diseñadores: solo planos de proyectos que tienen asignados (o que han creado ellos)
async function planoPermitido(req, planoId) {
  const emp = await disenadorDe(req);
  if (!emp) return true;
  const { data } = await supabase.from('mediciones').select('project_id, created_by').eq('id', planoId).maybeSingle();
  if (!data) return true; // plano nuevo
  if (data.created_by === req.user.id) return true;
  return !!data.project_id && proyectoEsDe(emp, data.project_id);
}
router.param('id', async (req, res, next, id) => {
  try {
    if (!/^\/[^/]+(\/sketchup)?$/.test(req.path)) return next(); // solo /:id y /:id/sketchup (los planos)
    if (await planoPermitido(req, id)) return next();
    return res.status(403).json({ error: 'Este plano es de un proyecto que no tienes asignado.' });
  } catch (e) { console.error('guardia plano:', e); return res.status(500).json({ error: 'No se pudo comprobar el acceso al plano' }); }
});
async function proyectoPermitido(req, projectId) {
  const emp = await disenadorDe(req);
  return !emp || proyectoEsDe(emp, projectId);
}

// The tour routes explicitly check project assignment, including nested paths.
router.use('/:id/tour-acabado', async (req, res, next) => {
  try {
    if (!await planoPermitido(req, req.params.id)) return res.status(403).json({ error: 'No tienes acceso a este plano.' });
    next();
  } catch { res.status(500).json({ error: 'No se pudo comprobar el acceso.' }); }
}, tourAcabadoRouter({ supabase, guardaRenderGaleria }));

// ── Catálogo → herramienta ─────────────────────────────────────────────────
const SIMBOLO_MAQUINA = [
  [/cinta/i, 'cinta'], [/banco/i, 'banco'], [/mancuerna/i, 'manc'], [/bici|spinning|ciclo/i, 'bici'],
  [/remo/i, 'remo'], [/rack|jaula/i, 'rack'], [/suelo|tatami|c[eé]sped/i, 'tatami'],
];
// Categorías de "máquina grande" que merece la pena colocar en un plano aunque aún no tengan medidas
const CATEGORIA_COLOCABLE = /m[aá]quina|cinta|bici|remo|rack|jaula|banco|all in one|skier|polea|trineo|saco|almacenamiento/i;

function simboloMaquina(cat) {
  for (const [re, s] of SIMBOLO_MAQUINA) if (re.test(cat || '')) return s;
  return 'gen';
}
function simboloLuminaria(cat, nombre) {
  const t = `${cat || ''} ${nombre || ''}`.toLowerCase();
  if (/lineal|linear/.test(t)) return /colgante|pendant|suspend/.test(t) ? 'linealc' : 'lineal';
  if (/panel|rectangular/.test(t)) return 'panel';
  if (/perfil|tira|strip/.test(t)) return 'led';
  if (/carril|track/.test(t)) return 'carril';
  if (/colgante|pendant|suspend/.test(t)) return 'colg';
  if (/aplique|pared/.test(t)) return 'aplq';
  if (/plaf[oó]n|superficie/.test(t)) return 'plaf';
  return 'foco';
}

const cacheFotos = new Map();
async function fotoMiniatura(url, conColor = false) {
  if (!url) return null;
  const clave = url + (conColor ? '|c' : '');
  if (cacheFotos.has(clave)) return cacheFotos.get(clave);
  let r = null;
  try {
    const resp = await fetch(url);
    if (resp.ok) {
      const buf = Buffer.from(await resp.arrayBuffer());
      const { data, info } = await sharp(buf).rotate().resize(160, 160, { fit: 'inside' }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
      r = { uri: `data:image/jpeg;base64,${data.toString('base64')}`, pw: info.width, ph: info.height };
      if (conColor) { // color medio de la muestra (para el PDF y para rellenar sin textura)
        const px = await sharp(buf).resize(1, 1).removeAlpha().raw().toBuffer();
        r.c = '#' + [...px].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
      }
    }
  } catch { /* sin foto */ }
  cacheFotos.set(clave, r);
  return r;
}
const limpiarCategoria = (n) => String(n || '').replace(/^[A-Z]?\.?\d+\.*\s*/, '').trim();
const ES_MATERIAL = /suelo|pavimento|c[eé]sped|madera|pintura|revestimiento|techo|acabado|parquet|microcemento|caucho/i;

// ── Crear un bloque a partir de una imagen pegada en el plano ──────────────
// No guarda nada: devuelve planta, alzado y lateral para que se revisen y se guarden en la biblioteca.
// Modelo 3D del bloque a partir de la foto (Hunyuan3D). Se guarda el .glb y se devuelve su ficha; al guardar el bloque en la biblioteca se asocia a él.
const BUCKET_MODELOS = 'project-documents';
function cajaGlb(buf) { // caja de la malla (x, y, z) leída de los accesores POSITION del .glb
  try {
    const jl = buf.readUInt32LE(12), json = JSON.parse(buf.slice(20, 20 + jl).toString()), mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; let hay = false;
    for (const me of (json.meshes || [])) for (const p of (me.primitives || [])) { const a = json.accessors?.[p.attributes?.POSITION]; if (a?.min && a?.max) { hay = true; for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], a.min[i]); mx[i] = Math.max(mx[i], a.max[i]); } } }
    return hay ? { x: mx[0] - mn[0], y: mx[1] - mn[1], z: mx[2] - mn[2] } : null;
  } catch { return null; }
}
router.post('/bloque-ia-3d', async (req, res) => {
  try {
    const lista = [req.body?.imagen, ...(Array.isArray(req.body?.imagenes) ? req.body.imagenes : [])].filter(Boolean);
    const bufs = [];
    for (const d of lista) { const mm = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(d)); if (mm) { const b = Buffer.from(mm[2], 'base64'); if (b.length <= 12 * 1024 * 1024 && !bufs.some(x => x.length === b.length && x.equals(b))) bufs.push(b); } }
    if (!bufs.length) return res.status(400).json({ error: 'La imagen no es válida' });
    const { glb, metodo, usadas } = await glbDesdeFotos(bufs);
    if (!glb || glb.length < 1000) return res.status(502).json({ error: 'El servicio 3D no devolvió un modelo' });
    const largo = Number(req.body?.largo), fondo = Number(req.body?.fondo), c = cajaGlb(glb);
    let rot = 0; if (c && largo > 0 && fondo > 0 && Math.abs(Math.log((c.x / Math.max(1e-6, c.z)) / (largo / fondo))) > 0.35 && ((c.x > c.z) !== (largo > fondo))) rot = 90; // el eje largo de la malla no coincide con el largo del bloque
    const ruta = 'modelos-3d/gen-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.glb';
    const { error: eUp } = await supabase.storage.from(BUCKET_MODELOS).upload(ruta, glb, { contentType: 'model/gltf-binary', upsert: true });
    if (eUp) throw eUp;
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_MODELOS).getPublicUrl(ruta);
    res.json({ modelo3d: { url: publicUrl, tipo: 'glb', rot, nombre: 'Generado desde ' + bufs.length + ' foto' + (bufs.length > 1 ? 's' : ''), metodo, usadas, bytes: glb.length, actualizado: new Date().toISOString() } });
  } catch (err) {
    console.error('medicion bloque-ia-3d:', err);
    res.status(500).json({ error: 'No se pudo generar el modelo 3D (' + String(err.message || err).slice(0, 120) + ')' });
  }
});
// Excel para pedir precios a proveedores: encabezado con logo y datos del proyecto, una foto por línea, categorías, y columnas de precio con el total calculado
router.post('/xlsx-precios', async (req, res) => {
  try {
    const { default: ExcelJS } = await import('exceljs');
    const b = req.body || {}, filas = (Array.isArray(b.filas) ? b.filas : []).slice(0, 1500);
    if (!filas.length) return res.status(400).json({ error: 'No hay líneas que exportar' });
    const wb = new ExcelJS.Workbook(); wb.creator = 'Ranuse Design'; wb.created = new Date();
    const ws = wb.addWorksheet('Solicitud de precio', { views: [{ state: 'frozen', ySplit: 9 }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } } });
    const OSC = 'FF1E1B18', BEIGE = 'FFEFE9DF', GRIS = 'FF6B6560', LIN = 'FFD9D2C7';
    ws.columns = [{ width: 15 }, { width: 11 }, { width: 46 }, { width: 22 }, { width: 28 }, { width: 11 }, { width: 8 }, { width: 38 }, { width: 16 }, { width: 16 }, { width: 18 }];
    const NC = 11, dataUri = (u) => { const m = /^data:image\/(png|jpe?g|gif);base64,(.+)$/i.exec(String(u || '')); return m ? { ext: m[1].toLowerCase().startsWith('jp') ? 'jpeg' : m[1].toLowerCase(), base64: u } : null; };
    // — encabezado —
    ws.getRow(1).height = 22; ws.getRow(2).height = 22; ws.getRow(3).height = 18; ws.getRow(4).height = 18; ws.getRow(5).height = 18; ws.getRow(6).height = 18;
    const lg = dataUri(b.logo);
    if (lg) { const id = wb.addImage({ base64: lg.base64, extension: lg.ext }), W = Math.max(1, Number(b.logoW) || 300), H = Math.max(1, Number(b.logoH) || 80), k = Math.min(210 / W, 60 / H); ws.addImage(id, { tl: { col: 0.1, row: 0.2 }, ext: { width: W * k, height: H * k } }); }
    ws.mergeCells('D1:K1'); ws.getCell('D1').value = 'SOLICITUD DE PRECIO'; ws.getCell('D1').font = { name: 'Calibri', size: 20, bold: false, color: { argb: OSC } }; ws.getCell('D1').alignment = { horizontal: 'right', vertical: 'middle' };
    const datos = [['Proyecto', b.proyecto], ['Cliente', b.cliente], ['Dirección', b.direccion], ['Fecha', b.fecha || new Date().toLocaleDateString('es-ES')]];
    datos.forEach(([k, v], i) => { const r = 3 + i; ws.getCell('D' + r).value = k.toUpperCase(); ws.getCell('D' + r).font = { size: 8, bold: true, color: { argb: GRIS } }; ws.getCell('D' + r).alignment = { horizontal: 'right', vertical: 'middle' }; ws.mergeCells('E' + r + ':K' + r); ws.getCell('E' + r).value = String(v || '—'); ws.getCell('E' + r).font = { size: 10, bold: true, color: { argb: OSC } }; ws.getCell('E' + r).alignment = { vertical: 'middle' }; });
    ws.mergeCells('A7:K7'); ws.getRow(7).height = 32; ws.getCell('A7').value = String(b.intro || 'Por favor, indicadnos precio unitario, total y plazo de entrega de lo siguiente (sin IVA, indicando si incluye transporte e instalación).'); ws.getCell('A7').font = { size: 9, color: { argb: GRIS } }; ws.getCell('A7').alignment = { wrapText: true, vertical: 'middle' };
    for (let c = 1; c <= NC; c++) ws.getRow(8).getCell(c).border = { top: { style: 'medium', color: { argb: OSC } } };
    ws.getRow(8).height = 6;
    // — cabecera de la tabla —
    const cab = ['Foto', 'Código', 'Descripción', 'Referencia / marca', 'Medidas / detalle', 'Cantidad', 'Unidad', 'Observaciones', 'Precio unitario (€)', 'Total (€)', 'Plazo de entrega'];
    const rc = ws.getRow(9); rc.height = 26; cab.forEach((t, i) => { const c = rc.getCell(i + 1); c.value = t; c.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: OSC } }; c.alignment = { horizontal: i >= 5 && i <= 6 ? 'center' : 'left', vertical: 'middle', wrapText: true }; });
    // — líneas —
    let r = 10, grupo = null; const totales = [];
    for (const f of filas) {
      if (f.grupo !== grupo) { grupo = f.grupo; const g = ws.getRow(r); g.height = 20; ws.mergeCells('A' + r + ':K' + r); const c = ws.getCell('A' + r); c.value = String(grupo || '').toUpperCase(); c.font = { bold: true, size: 9, color: { argb: OSC } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BEIGE } }; c.alignment = { vertical: 'middle', indent: 1 }; r++; }
      const row = ws.getRow(r), ft = dataUri(f.foto && f.foto.uri), conFoto = !!ft;
      row.height = conFoto ? 66 : 34;
      const cant = Number(String(f.cant).replace(',', '.')) || 0;
      row.getCell(2).value = String(f.cod || ''); row.getCell(3).value = String(f.nombre || ''); row.getCell(4).value = String(f.ref || ''); row.getCell(5).value = String(f.medidas || '');
      row.getCell(6).value = cant; row.getCell(7).value = String(f.unid || 'ud'); row.getCell(8).value = String(f.obs || '');
      row.getCell(10).value = { formula: 'IF(I' + r + '="","",F' + r + '*I' + r + ')' }; row.getCell(9).numFmt = '#,##0.00 "€"'; row.getCell(10).numFmt = '#,##0.00 "€"'; row.getCell(6).numFmt = '#,##0.##';
      for (let c = 1; c <= NC; c++) { const cell = row.getCell(c); cell.border = { bottom: { style: 'thin', color: { argb: LIN } } }; cell.alignment = { vertical: 'middle', wrapText: true, horizontal: c === 6 || c === 7 ? 'center' : undefined }; cell.font = { size: c === 3 ? 10 : 9, bold: c === 2 || c === 3, color: { argb: c >= 4 && c !== 6 ? GRIS : OSC } }; }
      row.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBF0' } }; row.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBF0' } };
      if (ft) { try { const id = wb.addImage({ base64: ft.base64, extension: ft.ext }), W = Math.max(1, Number(f.foto.w) || 100), H = Math.max(1, Number(f.foto.h) || 100), k = Math.min(86 / W, 82 / H); ws.addImage(id, { tl: { col: 0.12, row: r - 1 + 0.08 }, ext: { width: Math.round(W * k), height: Math.round(H * k) } }); } catch { /* una foto que falla no tumba el Excel */ } }
      totales.push(r); r++;
    }
    // — total —
    const t = ws.getRow(r + 1); t.height = 24; ws.mergeCells('A' + (r + 1) + ':I' + (r + 1)); const tl = ws.getCell('A' + (r + 1)); tl.value = 'TOTAL (sin IVA)'; tl.font = { bold: true, size: 10, color: { argb: OSC } }; tl.alignment = { horizontal: 'right', vertical: 'middle' };
    const tt = ws.getCell('J' + (r + 1)); tt.value = { formula: 'SUM(J10:J' + (r - 1) + ')' }; tt.numFmt = '#,##0.00 "€"'; tt.font = { bold: true, size: 11, color: { argb: OSC } }; tt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BEIGE } }; tt.alignment = { vertical: 'middle' };
    ws.pageSetup.printTitlesRow = '9:9';
    const buf = await wb.xlsx.writeBuffer();
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="listado-precios.xlsx"' }); res.send(Buffer.from(buf));
  } catch (err) { console.error('xlsx-precios:', err); res.status(500).json({ error: 'No se pudo crear el Excel' }); }
});
router.post('/bloque-ia', async (req, res) => {
  try {
    const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.imagen || ''));
    if (!m) return res.status(400).json({ error: 'La imagen no es válida (usa PNG, JPG o WebP)' });
    const imagen = Buffer.from(m[2], 'base64');
    if (imagen.length > 12 * 1024 * 1024) return res.status(400).json({ error: 'La imagen pesa demasiado' });
    // más fotos del mismo producto (de frente, de lado, en perspectiva): con ellas el dibujo sale mucho mejor
    const imagenes = [imagen];
    for (const d of (Array.isArray(req.body?.imagenes) ? req.body.imagenes.slice(0, 4) : [])) {
      const mm = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(d || ''));
      if (!mm || mm[2] === m[2]) continue;
      const b = Buffer.from(mm[2], 'base64');
      if (b.length <= 12 * 1024 * 1024) imagenes.push(b);
    }
    let largo = Number(req.body.largo), fondo = Number(req.body.fondo), alto = Number(req.body.alto);
    const nombre = String(req.body.nombre || '').slice(0, 120);
    let estimadas = false;
    if (![largo, fondo, alto].every(n => n > 0 && n <= 5000)) {
      // sin medidas: la IA las estima viendo la foto (hay que revisarlas)
      const tipo = m[1] === 'png' ? 'image/png' : m[1] === 'webp' ? 'image/webp' : 'image/jpeg';
      const r = await callClaude({
        system: 'Eres un técnico de equipamiento de gimnasios y mobiliario. Te enseñan la foto de un objeto y estimas sus medidas reales típicas en centímetros. Responde SOLO con un JSON: {"largo":n,"fondo":n,"alto":n}. largo = lado más largo visto de frente (ancho), fondo = profundidad de delante a atrás, alto = altura total.',
        maxTokens: 200,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: tipo, data: m[2] } }, { type: 'text', text: 'Objeto: ' + (nombre || 'sin nombre') + '. Estima largo, fondo y alto en cm.' }] }],
      });
      const txt = (r.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
      let j = null;
      try { j = JSON.parse((txt.match(/\{[\s\S]*\}/) || [''])[0]); } catch { /* sin medidas */ }
      largo = Number(j?.largo); fondo = Number(j?.fondo); alto = Number(j?.alto);
      if (![largo, fondo, alto].every(n => n > 0 && n <= 5000)) return res.status(422).json({ error: 'No se pudieron estimar las medidas: escríbelas tú' });
      estimadas = true;
    }
    const b = await generarBloquesAuto({ imagen, imagenes, largo, fondo, alto, nombre });
    if (!b?.svg?.planta) return res.status(422).json({ error: 'No se pudo sacar un dibujo de esa imagen. Prueba con otra foto, con el objeto bien visible y fondo limpio.' });
    res.json({ bloque: { largo, fondo, alto, estimadas, svg: { planta: b.svg.planta || '', alzado: b.svg.alzado || '', lateral: b.svg.lateral || '' }, metodo: b.metodo || null, nota: b.nota || '' } });
  } catch (err) {
    console.error('medicion bloque-ia:', err);
    res.status(500).json({ error: err.message?.includes('clave de la IA') ? err.message : 'No se pudo generar el bloque. Inténtalo de nuevo.' });
  }
});

// ── Plano del cliente (imagen o PDF ya convertido a imagen) → estado actual ──
// La IA lee el plano y devuelve muros, puertas, ventanas y pilares en PÍXELES de la imagen enviada,
// más cotas de referencia para sacar la escala. No guarda nada: la herramienta lo dibuja y se ajusta a mano.
const TOOL_PLANO = {
  name: 'entregar_plano',
  description: 'Entrega el plano leído: muros, huecos y pilares en píxeles de la imagen, y cotas de referencia para la escala.',
  input_schema: {
    type: 'object',
    properties: {
      muros: { type: 'array', description: 'Segmentos de muro (eje central). Los muros que se encuentran DEBEN compartir exactamente las mismas coordenadas en el punto de unión. Incluye el perímetro y los tabiques interiores.', items: { type: 'object', properties: { x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, espesor_px: { type: 'number' } }, required: ['x1', 'y1', 'x2', 'y2'] } },
      puertas: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, ancho_px: { type: 'number', description: 'Ancho del hueco en píxeles' }, ancho_cm: { type: 'number', description: 'Si el plano lo indica o es una puerta típica' } }, required: ['x', 'y'] } },
      ventanas: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, ancho_px: { type: 'number' }, ancho_cm: { type: 'number' } }, required: ['x', 'y'] } },
      pilares: { type: 'array', items: { type: 'object', properties: { x: { type: 'number', description: 'Centro' }, y: { type: 'number' }, ancho_px: { type: 'number' }, fondo_px: { type: 'number' } }, required: ['x', 'y', 'ancho_px', 'fondo_px'] } },
      escala: { type: 'array', description: 'Cotas escritas en el plano que midas sobre la imagen (de punto a punto), para calcular cm por píxel. Mínimo 2 si las hay.', items: { type: 'object', properties: { x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, cm: { type: 'number' } }, required: ['x1', 'y1', 'x2', 'y2', 'cm'] } },
      aviso: { type: 'string', description: 'Dudas o partes que no se leen bien (en español, breve).' },
    },
    required: ['muros'],
  },
};
router.post('/plano-ia', async (req, res) => {
  try {
    const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.imagen || ''));
    if (!m) return res.status(400).json({ error: 'La imagen no es válida (usa PNG, JPG o WebP)' });
    if (Buffer.from(m[2], 'base64').length > 12 * 1024 * 1024) return res.status(400).json({ error: 'La imagen pesa demasiado' });
    const w = Math.round(Number(req.body.w)), h = Math.round(Number(req.body.h));
    if (!(w > 50 && w <= 4000 && h > 50 && h <= 4000)) return res.status(400).json({ error: 'Faltan las dimensiones de la imagen' });
    const tipo = m[1] === 'png' ? 'image/png' : m[1] === 'webp' ? 'image/webp' : 'image/jpeg';
    const r = await callClaude({
      system: 'Eres un delineante que pasa a limpio planos de planta de locales. Recibes la imagen de un plano que entrega un cliente y la transcribes con la herramienta entregar_plano. Reglas: las coordenadas son PÍXELES de la imagen (origen arriba-izquierda, x a la derecha, y hacia abajo); la imagen mide ' + w + ' x ' + h + ' px. Dibuja cada muro como un segmento sobre su eje central; los muros que se unen comparten exactamente el mismo punto. Divide un muro largo donde otro tabique se une a él. No inventes muros que no se ven; ignora muebles, cotas, textos, marco y cajetín. Puertas y ventanas: centro del hueco sobre el muro y su ancho. Pilares: solo los macizos dibujados dentro del local. En "escala" pon 2 a 4 cotas escritas en el plano (preferiblemente largas y en direcciones distintas), midiendo con cuidado sus extremos sobre la imagen. Si no hay ninguna cota legible, deja escala vacío.',
      maxTokens: 12000,
      tools: [TOOL_PLANO],
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: tipo, data: m[2] } }, { type: 'text', text: 'Transcribe este plano de la planta con entregar_plano.' + (req.body.nota ? ' Nota de quien lo sube: ' + String(req.body.nota).slice(0, 300) : '') }] }],
    });
    const uso = (r.content || []).find(c => c.type === 'tool_use' && c.name === 'entregar_plano');
    const p = uso?.input;
    if (!p || !Array.isArray(p.muros) || !p.muros.length) return res.status(422).json({ error: 'La IA no ha podido leer muros en ese plano. Prueba con una imagen más nítida o recortada solo a la planta.' });
    const n = (v) => Number.isFinite(Number(v)) ? Number(v) : null;
    const lista = (a, campos, max) => (Array.isArray(a) ? a : []).slice(0, max).map(o => {
      const r2 = {}; for (const c of campos) r2[c] = n(o?.[c]); return r2;
    }).filter(o => campos.every(c => c === 'cm' || c.startsWith('ancho') || c === 'fondo_px' || c === 'espesor_px' || o[c] !== null));
    res.json({
      w, h,
      muros: lista(p.muros, ['x1', 'y1', 'x2', 'y2', 'espesor_px'], 400),
      puertas: lista(p.puertas, ['x', 'y', 'ancho_px', 'ancho_cm'], 100),
      ventanas: lista(p.ventanas, ['x', 'y', 'ancho_px', 'ancho_cm'], 100),
      pilares: lista(p.pilares, ['x', 'y', 'ancho_px', 'fondo_px'], 100),
      escala: lista(p.escala, ['x1', 'y1', 'x2', 'y2', 'cm'], 8).filter(o => o.cm > 0),
      aviso: String(p.aviso || '').slice(0, 400),
    });
  } catch (err) {
    console.error('medicion plano-ia:', err);
    res.status(500).json({ error: err.message?.includes('clave de la IA') ? err.message : 'No se pudo leer el plano. Inténtalo de nuevo.' });
  }
});

// ── Biblioteca propia de bloques (importados desde DXF, etc.) ─────────────
const ETIQUETAS_PLANTA = new Set(['path', 'g', 'line', 'rect', 'circle', 'polygon']);
function plantaValida(frag) {
  if (typeof frag !== 'string' || !frag || frag.length > 120000) return false;
  const etiquetas = [...frag.matchAll(/<\s*\/?\s*([a-zA-Z][\w:-]*)/g)].map(m => m[1].toLowerCase());
  if (!etiquetas.length || etiquetas.some(t => !ETIQUETAS_PLANTA.has(t))) return false;
  return !/on\w+\s*=|javascript:|<\s*script|href\s*=|url\s*\(/i.test(frag);
}
function itemBiblioteca(r) {
  const vistas = [r.planta && 'planta', r.alzado && 'alzado', r.lado && 'lateral'].filter(Boolean);
  return {
    id: 'bib-' + r.id, nombre: r.nombre, tipo: 'gen', w: Number(r.largo), d: Number(r.fondo), alto: Number(r.alto) || null,
    categoria: r.categoria || 'Mi biblioteca', ref: r.origen || 'Biblioteca propia', biblioteca: true, vistas,
    ...(r.planta ? { bloque: { planta: r.planta, largo: Number(r.largo), fondo: Number(r.fondo) } } : {}),
  };
}
const COLS_BIB = 'id, nombre, categoria, largo, fondo, alto, planta, alzado, lado, origen';
// Supabase devuelve como mucho 1000 filas por consulta: se pide por páginas para que, cuando la biblioteca pase de mil bloques, no desaparezcan los últimos
async function pedirBiblioteca(columnas) {
  const filas = [];
  for (let desde = 0; desde < 20000; desde += 1000) {
    const { data, error } = await supabase.from('biblioteca_bloques').select(columnas).order('categoria').order('nombre').order('id').range(desde, desde + 999);
    if (error) return { error };
    filas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { data: filas };
}
async function cargarBiblioteca() {
  const mb = await leerModelosBib().catch(() => ({}));
  const conModelo = (it) => (mb[it.id]?.url ? { ...it, modelo3d: { url: mb[it.id].url, tipo: mb[it.id].tipo || 'glb', rot: Number(mb[it.id].rot) || 0, alineado: !!mb[it.id].alineado, fotos: Array.isArray(mb[it.id].fotos) ? mb[it.id].fotos.filter(u => typeof u === 'string').slice(0, 8) : [] } } : it);
  // En el catálogo solo viaja la planta; el alzado y el lateral se piden al colocarlos (/bloque/:id)
  const { data, error } = await pedirBiblioteca('id, nombre, categoria, largo, fondo, alto, planta, origen, alzado, lado');
  if (error) { // si la tabla aún no tiene las columnas de vistas (v73), se sigue con la planta
    const { data: d2, error: e2 } = await pedirBiblioteca('id, nombre, categoria, largo, fondo, alto, planta, origen');
    return e2 ? [] : (d2 || []).map(r => conModelo(itemBiblioteca(r)));
  }
  return (data || []).map(r => conModelo(itemBiblioteca(r)));
}
router.post('/biblioteca', async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 60) : [];
    const filas = [], modelos = [];
    for (const it of items) {
      const nombre = String(it?.nombre || '').trim().slice(0, 120);
      const largo = Number(it?.largo), fondo = Number(it?.fondo);
      const vistas = ['planta', 'alzado', 'lateral'];
      if (!nombre || !(largo >= 1 && largo <= 5000 && fondo >= 1 && fondo <= 5000)) continue;
      if (vistas.some(v => it?.[v] && !plantaValida(it[v])) || !vistas.some(v => it?.[v])) continue;
      filas.push({
        nombre, categoria: String(it.categoria || 'Mi biblioteca').trim().slice(0, 60) || 'Mi biblioteca',
        largo, fondo, alto: Number(it.alto) > 0 ? Number(it.alto) : 100,
        planta: it.planta || null, alzado: it.alzado || null, lado: it.lateral || null,
        origen: String(it.origen || 'Biblioteca propia').slice(0, 80), created_by: req.user?.id || null,
      });
      const m3 = it.modelo3d; modelos.push(m3 && typeof m3.url === 'string' && /\/storage\/v1\/object\/public\/project-documents\/modelos-3d\/gen-[\w.-]+\.glb$/.test(m3.url) ? { url: m3.url, tipo: 'glb', rot: Number(m3.rot) || 0, nombre: String(m3.nombre || 'Generado desde fotos').slice(0, 80), actualizado: new Date().toISOString() } : null);
    }
    if (!filas.length) return res.status(400).json({ error: 'No hay bloques válidos que guardar' });
    const { data, error } = await supabase.from('biblioteca_bloques').insert(filas).select(COLS_BIB);
    if (error) throw error;
    for (let i = 0; i < (data || []).length; i++) { if (modelos[i]) { try { await guardarModeloBib('bib-' + data[i].id, modelos[i]); } catch (e3) { console.error('modelo 3D de la biblioteca:', e3.message); } } }
    res.json({ items: (data || []).map(r => ({ ...itemBiblioteca(r), completo: { largo: Number(r.largo), fondo: Number(r.fondo), alto: Number(r.alto), svg: { planta: r.planta || '', alzado: r.alzado || '', lateral: r.lado || '' } } })) });
  } catch (err) {
    console.error('medicion biblioteca:', err);
    res.status(500).json({ error: 'No se pudieron guardar los bloques. ¿Están creadas las tablas de la biblioteca (migraciones v72 y v73)?' });
  }
});
// Cambiar el nombre o las categorías de una pieza de la biblioteca: solo el administrador
router.patch('/biblioteca/:id', requireAdminSuperior, async (req, res) => {
  try {
    const cambios = {};
    if (typeof req.body?.categoria === 'string') {
      const c = req.body.categoria.trim().slice(0, 200);
      if (!c) return res.status(400).json({ error: 'La categoría no puede estar vacía' });
      cambios.categoria = c;
    }
    if (typeof req.body?.nombre === 'string') {
      const n = req.body.nombre.trim().slice(0, 120);
      if (!n) return res.status(400).json({ error: 'El nombre no puede estar vacío' });
      cambios.nombre = n;
    }
    if (!Object.keys(cambios).length) return res.status(400).json({ error: 'Nada que cambiar' });
    const { data, error } = await supabase.from('biblioteca_bloques').update(cambios).eq('id', req.params.id).select('id, nombre, categoria').single();
    if (error) throw error;
    res.json({ ok: true, id: 'bib-' + data.id, nombre: data.nombre, categoria: data.categoria });
  } catch (err) {
    console.error('medicion biblioteca patch:', err);
    res.status(500).json({ error: 'No se pudo cambiar la pieza de la biblioteca' });
  }
});
router.delete('/biblioteca/:id', requireAdminSuperior, async (req, res) => {
  try {
    const { error } = await supabase.from('biblioteca_bloques').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo quitar el bloque de la biblioteca' });
  }
});

// Biblioteca de materiales de Ranuse (color + mapas PBR a 2K): un índice guardado en el almacenamiento, sin tablas nuevas
let cacheMatRanuse = { t: 0, lista: [] };
async function leerMaterialesRanuse() {
  if (Date.now() - cacheMatRanuse.t < 10 * 60 * 1000 && cacheMatRanuse.lista.length) return cacheMatRanuse.lista;
  try {
    const { data, error } = await supabase.storage.from('project-documents').download('materiales-ranuse/indice.json');
    if (error || !data) return cacheMatRanuse.lista;
    const j = JSON.parse(await data.text());
    cacheMatRanuse = { t: Date.now(), lista: Array.isArray(j) ? j : [] };
  } catch { /* se queda con lo anterior */ }
  return cacheMatRanuse.lista;
}
router.get('/materiales-ranuse', async (req, res) => { res.json({ materiales: await leerMaterialesRanuse() }); });
// HDRI de Ranuse (entornos para reflejos y luz ambiente)
let cacheHdri = { t: 0, lista: [] };
// Subir un HDRI propio (.hdr): se guarda en el almacenamiento y se añade al índice. Solo el administrador
router.post('/hdri-ranuse', requireAdminSuperior, uploadHdriFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta el archivo .hdr' });
    const id = 'mio-' + Date.now().toString(36), ruta = `materiales-ranuse/hdri/${id}.hdr`;
    const { error: eUp } = await supabase.storage.from('project-documents').upload(ruta, req.file.buffer, { contentType: 'application/octet-stream', upsert: true });
    if (eUp) throw eUp;
    let lista = [];
    try { const { data } = await supabase.storage.from('project-documents').download('materiales-ranuse/hdri.json'); if (data) lista = JSON.parse(await data.text()); } catch { /* índice nuevo */ }
    const nombre = String(req.body?.nombre || req.file.originalname.replace(/.hdr$/i, '')).trim().slice(0, 60) || 'Mi HDRI';
    const item = { id, nombre, tipo: 'mio', url: supabase.storage.from('project-documents').getPublicUrl(ruta).data.publicUrl, fuente: 'Subido por Ranuse' };
    lista.push(item);
    const { error } = await supabase.storage.from('project-documents').upload('materiales-ranuse/hdri.json', Buffer.from(JSON.stringify(lista)), { contentType: 'application/json', upsert: true, cacheControl: '0' });
    if (error) throw error;
    cacheHdri = { t: 0, lista: [] };
    res.status(201).json({ hdri: item });
  } catch (err) { console.error('hdri subir:', err); res.status(500).json({ error: 'No se pudo guardar el HDRI' }); }
});
router.get('/hdri-ranuse', async (req, res) => {
  if (Date.now() - cacheHdri.t > 10 * 60 * 1000 || !cacheHdri.lista.length) {
    try { const { data } = await supabase.storage.from('project-documents').download('materiales-ranuse/hdri.json'); if (data) { const j = JSON.parse(await data.text()); cacheHdri = { t: Date.now(), lista: Array.isArray(j) ? j : [] }; } } catch { /* se queda con lo anterior */ }
  }
  res.json({ hdri: cacheHdri.lista });
});

router.get('/catalogos', compression(), async (req, res) => { // comprimido: la biblioteca propia puede traer cientos de bloques
  try {
    const claveCat = req.user?.role === 'admin_superior' ? 'admin' : 'resto';
    const enCache = catalogoEnCache(claveCat);
    if (enCache) return res.json(enCache);
    const columnas = 'id, name, brand, category_id, longitud, ancho, altura, lumens, watts, color_temperature, photo_url, display_order, link';
    const pedirProductos = (cols) => supabase.from('catalog_products').select(cols).order('display_order', { ascending: true, nullsFirst: false });
    const [{ data: cats }, conBloques] = await Promise.all([
      supabase.from('catalog_categories').select('id, name, type'),
      pedirProductos(columnas + ', bloques'),
    ]);
    // Si la columna "bloques" aún no existe en la base de datos, se sigue sin ella
    const prods = conBloques.error ? (await pedirProductos(columnas)).data : conBloques.data;
    const catPorId = Object.fromEntries((cats || []).map(c => [c.id, c]));
    // series dentro de cada marca (columna opcional: si aún no existe la migración, se ignora)
    const { data: serRows, error: serErr } = await supabase.from('catalog_products').select('id, series');
    const serMap = serErr ? {} : Object.fromEntries((serRows || []).filter(r => r.series).map(r => [r.id, String(r.series)]));
    const { data: carRows, error: carErr } = await supabase.from('catalog_products').select('id, carga');
    const carMap = carErr ? {} : Object.fromEntries((carRows || []).filter(r => r.carga).map(r => [r.id, String(r.carga)]));

    const maquinas = [];
    const luminariasBase = [];
    for (const p of prods || []) {
      const cat = catPorId[p.category_id];
      if (!cat) continue;
      if (cat.type === 'mobiliario') {
        const tieneMedidas = p.longitud > 0 && p.ancho > 0;
        if (!tieneMedidas && !CATEGORIA_COLOCABLE.test(cat.name)) continue;
        maquinas.push({
          id: p.id,
          nombre: p.name,
          tipo: simboloMaquina(cat.name),
          w: tieneMedidas ? Number(p.longitud) : 100,
          d: tieneMedidas ? Number(p.ancho) : 80,
          categoria: limpiarCategoria(cat.name) || 'Equipamiento',
          marca: p.brand ? String(p.brand).trim() : '',
          serie: serMap[p.id] || '',
          carga: carMap[p.id] || '',
          ref: [p.brand, cat.name].filter(Boolean).join(' · '),
          sinMedidas: !tieneMedidas,
          // dibujo real de la planta (si el producto tiene bloque), a escala en cm
          foto: p.photo_url || null,
          fotos: Array.isArray(p.bloques?.fotos) ? p.bloques.fotos.filter(u => typeof u === 'string').slice(0, 6) : [],
          paso: p.bloques?.paso || null,
          enlace: /^https?:\/\//i.test(p.link || '') ? p.link : null,
          skp: p.bloques?.skp?.url ? { url: p.bloques.skp.url, rot: Number(p.bloques.skp.rot) || 0 } : null,
          modelo3d: p.bloques?.modelo3d?.url ? { url: p.bloques.modelo3d.url, tipo: p.bloques.modelo3d.tipo || 'glb', rot: Number(p.bloques.modelo3d.rot) || 0, alineado: !!p.bloques.modelo3d.alineado, bytes: Number(p.bloques.modelo3d.bytes) || 0, fotos: Array.isArray(p.bloques.modelo3d.fotos) ? p.bloques.modelo3d.fotos.filter(u => typeof u === 'string').slice(0, 8) : [] } : null,
          alto: Number(p.altura) > 0 ? Number(p.altura) : null,
          ...(p.bloques?.svg?.planta ? {
            bloque: { planta: p.bloques.svg.planta, largo: p.bloques.largo, fondo: p.bloques.fondo },
            vistas: ['planta', ...(p.bloques.svg.alzado ? ['alzado'] : []), ...(p.bloques.svg.lateral ? ['lateral'] : [])],
          } : (p.bloques?.svg?.alzado || p.bloques?.svg?.lateral) ? {
            vistas: [...(p.bloques.svg.alzado ? ['alzado'] : []), ...(p.bloques.svg.lateral ? ['lateral'] : [])],
          } : {}),
        });
      } else if (cat.type === 'iluminacion') {
        luminariasBase.push({ p, cat });
      }
    }
    maquinas.sort((a, b) => Number(a.sinMedidas) - Number(b.sinMedidas)); // primero las que ya tienen medidas
    maquinas.push(...await cargarBiblioteca());
    const luminarias = await Promise.all(luminariasBase.map(async ({ p, cat }) => {
      const foto = await fotoMiniatura(p.photo_url);
      const k = parseInt(String(p.color_temperature || '').replace(/[^\d]/g, ''), 10);
      return {
        id: p.id, ref: p.brand || '', n: p.name, sym: simboloLuminaria(cat.name, p.name),
        lm: p.lumens || 0, w: Number(p.watts) || 0, k: Number.isFinite(k) ? k : 0,
        ...(foto || {}),
      };
    }));
    // Materiales con foto → texturas para suelos, techos y paredes
    // Solo los materiales con una textura subida (la foto del producto no vale como textura: no se repite bien)
    const { data: texRows, error: texErr } = await supabase.from('catalog_products').select('id, textura_url');
    const texMap = texErr ? {} : Object.fromEntries((texRows || []).filter(r => r.textura_url).map(r => [r.id, r.textura_url]));
    const materialesBase = (prods || []).filter(p => texMap[p.id] && catPorId[p.category_id] && (catPorId[p.category_id].type === 'material' || ES_MATERIAL.test(catPorId[p.category_id].name)) && catPorId[p.category_id].type !== 'iluminacion');
    const materiales = (await Promise.all(materialesBase.map(async p => {
      const foto = await fotoMiniatura(texMap[p.id], true);
      if (!foto) return null;
      return { id: p.id, n: p.name, cat: limpiarCategoria(catPorId[p.category_id].name), tw: Number(p.ancho) > 5 && Number(p.ancho) < 500 ? Number(p.ancho) : 60, url: texMap[p.id], ...foto };
    }))).filter(Boolean);
    // Todos los productos (ligeros) para la memoria de calidades: mecanismos, grifería, sanitarios…
    const productos = (prods || []).map(p => {
      const cat = catPorId[p.category_id];
      return cat ? { id: p.id, n: p.name, m: p.brand || '', c: limpiarCategoria(cat.name), t: cat.type } : null;
    }).filter(Boolean).slice(0, 4000);
    const mbGen = await leerModelosBib().catch(() => ({}));
    const modelosGen = Object.fromEntries(Object.entries(mbGen).filter(([k, v]) => !k.startsWith('bib-') && v?.url).map(([k, v]) => [k, { url: v.url, tipo: v.tipo || 'glb', rot: Number(v.rot) || 0 }]));
    const cuerpo = { maquinas, modelosGen, luminarias, materiales, productos, admin: req.user?.role === 'admin_superior' };
    guardaCatalogo(claveCat, cuerpo);
    res.json(cuerpo);
  } catch (err) {
    console.error('medicion/catalogos:', err);
    res.status(500).json({ error: 'No se pudo cargar el catálogo' });
  }
});

// ── Dashboard de planos (todos, con o sin proyecto) ────────────────────────
// Miniaturas (data URI) de productos para la memoria de calidades
router.post('/miniaturas', async (req, res) => {
  try {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter(x => typeof x === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(x)).slice(0, 40); // solo ids de catálogo (UUID); los de la biblioteca interna del programa (lib-armario-…) no tienen foto y reventaban la consulta
    if (!ids.length) return res.json({ items: {} });
    const { data, error } = await supabase.from('catalog_products').select('id, photo_url').in('id', ids);
    if (error) throw error;
    const items = {};
    await Promise.all((data || []).map(async p => { const f = await fotoMiniatura(p.photo_url); if (f) items[p.id] = f; }));
    res.json({ items });
  } catch (err) {
    console.error('medicion miniaturas:', err);
    res.status(500).json({ error: 'No se pudieron cargar las fotos' });
  }
});

router.get('/dashboard', async (req, res) => {
  try {
    const { data, error } = await supabase.from('mediciones')
      .select('id, project_id, nombre, cliente, resumen, created_by, updated_by, created_at, updated_at, project:client_projects(id, client_name, project_name, client_address)')
      .order('updated_at', { ascending: false }).limit(500);
    if (error) throw error;
    const ids = [...new Set((data || []).flatMap(m => [m.updated_by, m.created_by]).filter(Boolean))];
    const nombres = {};
    if (ids.length) {
      const [{ data: emp }, { data: usr }] = await Promise.all([
        supabase.from('employees').select('id, name').in('id', ids),
        supabase.from('users').select('id, name').in('id', ids),
      ]);
      [...(usr || []), ...(emp || [])].forEach(x => { if (x?.id && x.name) nombres[x.id] = x.name; });
    }
    const emp = await disenadorDe(req); // diseñadores: solo planos de sus proyectos asignados o creados por ellos
    let visibles = data || [];
    if (emp) {
      const ids = new Set(await proyectosDe(emp));
      visibles = visibles.filter(m => (m.project_id && ids.has(m.project_id)) || m.created_by === req.user.id);
    }
    const planos = visibles.map(m => {
      const r = m.resumen || {};
      return {
        id: m.id, project_id: m.project_id, proyecto: m.project || null,
        nombre: m.nombre || 'Sin nombre', cliente: m.cliente || '',
        m2: Math.round(((r.salas || []).reduce((s, x) => s + (x.area_m2 || 0), 0)) * 10) / 10,
        salas: (r.salas || []).length,
        equipos: (r.equipos || []).reduce((s, x) => s + (x.n || 0), 0),
        luminarias: (r.luminarias || []).reduce((s, x) => s + (x.n || 0), 0),
        puertas: r.puertas || 0, ventanas: r.ventanas || 0,
        creado_por: nombres[m.created_by] || null, editado_por: nombres[m.updated_by] || null,
        created_at: m.created_at, updated_at: m.updated_at,
      };
    });
    res.json({ planos });
  } catch (err) {
    console.error('medicion dashboard:', err);
    res.status(500).json({ error: 'No se pudieron cargar los planos' });
  }
});

// Bloque completo (planta, alzado y lateral) de un producto, cuando se necesita colocar el alzado o el lateral
router.get('/bloque/:id', async (req, res) => {
  try {
    if (req.params.id.startsWith('bib-')) { // pieza de la biblioteca propia
      const { data: b, error: eb } = await supabase.from('biblioteca_bloques').select(COLS_BIB).eq('id', req.params.id.slice(4)).maybeSingle();
      if (eb) throw eb;
      if (!b) return res.status(404).json({ error: 'No existe esa pieza' });
      return res.json({ bloque: { largo: Number(b.largo), fondo: Number(b.fondo), alto: Number(b.alto) || 100, svg: { planta: b.planta || '', alzado: b.alzado || '', lateral: b.lado || '' } } });
    }
    const { data, error } = await supabase.from('catalog_products').select('id, bloques').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!data?.bloques?.svg) return res.status(404).json({ error: 'Este producto no tiene bloque' });
    const b = data.bloques;
    res.json({ bloque: { largo: b.largo, fondo: b.fondo, alto: b.alto, svg: b.svg } });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo cargar el bloque' });
  }
});

// ── Mediciones de un proyecto ──────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const { project_id } = req.query;
    if (!project_id) return res.status(400).json({ error: 'project_id requerido' });
    if (!(await proyectoPermitido(req, project_id))) return res.status(403).json({ error: 'Este proyecto no está asignado a ti.' });
    const { data, error } = await supabase.from('mediciones').select('id, data, updated_at').eq('project_id', project_id).order('updated_at', { ascending: false }).limit(30);
    if (error) throw error;
    res.json({ mediciones: (data || []).map(m => ({ ...m.data, id: m.id, updated: new Date(m.updated_at).getTime() })) });
  } catch (err) {
    console.error('medicion list:', err);
    res.status(500).json({ error: 'No se pudieron cargar las mediciones' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { project_id, data } = req.body || {};
    if (!data || typeof data !== 'object' || !Array.isArray(data.walls)) return res.status(400).json({ error: 'Datos de medición no válidos' });
    const ahora = new Date().toISOString();
    const { data: previa } = await supabase.from('mediciones').select('id, project_id, data').eq('id', req.params.id).maybeSingle();
    if (previa?.data?.escena3d) data.escena3d = previa.data.escena3d; // el editor 2D no la toca: no se pierde al guardar
    else delete data.escena3d;
    if (previa?.data?.zonasLamina) data.zonasLamina = previa.data.zonasLamina; // las categorías de las máquinas se cambian fuera de Planos: no se pisan al guardar
    const cam3 = previa?.data?.cambios3d, baseSrv = Number(data.srvBase) || 0;
    reaplicaOps3d(data, previa?.data?.ops3d, baseSrv); // lo hecho en el 3D después de cargar este Planos se vuelve a poner encima
    if (cam3 && typeof cam3 === 'object') {
      for (const [eqId, c] of Object.entries(cam3)) if (c && c.t > baseSrv) aplicaCambioEquipo(data, eqId, c);
      data.cambios3d = cam3;
    } else delete data.cambios3d;
    delete data.srvBase;
    const fila = {
      id: req.params.id, data, resumen: data.resumen || null,
      nombre: String(data.nombre || '').slice(0, 200) || null, cliente: String(data.cliente || '').slice(0, 200) || null,
      updated_by: req.user.id, updated_at: ahora,
    };
    if (!previa) { fila.created_by = req.user.id; fila.project_id = project_id || null; }
    const { error } = await supabase.from('mediciones').upsert(fila);
    if (error) throw error;
    res.json({ ok: true, updated: new Date(ahora).getTime() });
  } catch (err) {
    console.error('medicion save:', err);
    res.status(500).json({ error: 'No se pudo guardar la medición' });
  }
});

// Escena 3D de un plano: objetos que se colocan y modelan en el visor 3D (bloques de la biblioteca y cajas).
// Se guarda aparte del dibujo 2D para que ninguno de los dos editores pise al otro.
const TIPOS_OBJ3D = ['bloque', 'caja', 'luz', 'escalera', 'puerta', 'ventana', 'prisma', 'mueble', 'zona', 'falsotecho', 'barrido', 'logo', 'carril', 'led', 'imagen', 'sauna', 'revest', 'extr', 'linea3d', 'cubierta', 'cesped', 'rack', 'deco', 'escalada', 'cortina'];
const BUCKET_TEX = 'project-documents';
// Las luminarias que se ponen solo en el 3D (focos y colgantes de un carril, y objetos con nombre de lámpara) también se escriben en el plano,
// en su capa de iluminación. Llevan un id que empieza por «l3_»: cada vez que se guarda la escena 3D se vuelven a calcular.
function puntoEnCaminoSrv(pts, s) {
  let resto = Math.max(0, s);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (resto <= L || i === pts.length - 2) { const t = Math.min(1, resto / L); return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t }; }
    resto -= L;
  }
  return null;
}
function sincronizaLuces3d(data, objs) {
  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  const previos = Array.isArray(data.pts) ? data.pts : [];
  const resto = previos.filter(p => !String(p.id || '').startsWith('l3_'));
  const nuevos = [];
  const pon = (id, x, y, k, h) => {
    if (!nodes.length || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const nodo = nodes.reduce((m, n) => (Math.hypot(n.x - x, n.y - y) < Math.hypot(m.x - x, m.y - y) ? n : m), nodes[0]);
    nuevos.push({ id: 'l3_' + String(id).slice(0, 40), n: nodo.id, dx: Math.round((x - nodo.x) * 10) / 10, dy: Math.round((y - nodo.y) * 10) / 10, k, a: 0, h: Number.isFinite(h) ? Math.max(0, Math.min(600, Math.round(h))) : null, v: 'ilum', s: 'new' });
  };
  for (const o of objs) {
    if (o.tipo === 'carril' && Array.isArray(o.pts) && o.pts.length >= 2) {
      for (const f of o.focos || []) {
        const p = puntoEnCaminoSrv(o.pts, f.s); if (!p) continue;
        pon(o.id + '_' + f.id, p.x, p.y, f.t === 'colgante' || f.t === 'lineal' ? 'colg' : 'foco', o.z0 || 0);
      }
    } else if (['bloque', 'luz'].includes(o.tipo) && /p[eé]ndulo|colgante|l[aá]mpara|plaf[oó]n|aplique|luminaria|foco|downlight|spot/i.test((o.nombre || '') + ' ' + (o.etiqueta || ''))) {
      const t = ((o.nombre || '') + ' ' + (o.etiqueta || '')).toLowerCase();
      const k = /p[eé]ndulo|colgante/.test(t) ? 'colg' : /plaf[oó]n/.test(t) ? 'plaf' : /aplique/.test(t) ? 'aplq' : /pie|suelo/.test(t) ? 'pie' : 'foco';
      pon(o.id, o.cx, o.cy, k, (o.z0 || 0) + (k === 'colg' ? (o.alto || 0) : 0));
    }
  }
  data.pts = [...resto, ...nuevos];
}
router.put('/:id/escena3d', async (req, res) => {
  try {
    const objs = Array.isArray(req.body?.objetos) ? req.body.objetos.slice(0, 2000) : null;
    if (!objs) return res.status(400).json({ error: 'Escena no válida' });
    const num = (v, d = 0) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
    const hex = v => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : null);
    const acab = v => (hex(v) || (/^#[0-9a-fA-F]{6}!$/.test(v || '') ? v : null) || (/^tex:[\w-]{1,40}$/.test(v || '') ? v : null) || (/^tinte:#[0-9a-fA-F]{6}$/.test(v || '') ? v : null));
    // Los ángulos son periódicos: recortarlos cambia la orientación (270° no es 180°).
    const giro = v => ((num(v) % 360) + 540) % 360 - 180;
    const coordenadas = (puntos, dimensiones, max, min) => {
      if (!Array.isArray(puntos)) return undefined;
      const validos = puntos.slice(0, max).filter(p => Array.isArray(p) && p.length === dimensiones && p.every(Number.isFinite));
      return validos.length >= min ? validos.map(p => p.map(v => Math.round(v * 100) / 100)) : undefined;
    };
    const modeloForma = o => {
      const v3 = a => Array.isArray(a) ? [0, 1, 2].map(i => Math.round(num(a[i]) * 1e5) / 1e5) : [0, 0, 1];
      const pl = coordenadas(o.pl, 2, 300, 3);
      const rebajes = Array.isArray(o.rebajes) ? o.rebajes.slice(0, 40).map(r => ({
        c: coordenadas(r?.c, 3, 300, 3), prof: Math.max(0, Math.min(5000, num(r?.prof))),
      })).filter(r => r.c && r.prof > 0) : undefined;
      return {
        pl, o3: o.o3 && typeof o.o3 === 'object' ? { y: num(o.o3.y), u: v3(o.o3.u), v: v3(o.o3.v), n: v3(o.o3.n) } : undefined,
        dist: Math.max(-5000, Math.min(5000, num(o.dist))),
        hueco: coordenadas(o.hueco, 2, 300, 3), plBase: coordenadas(o.plBase, 2, 300, 3),
        marco: Number.isFinite(o.marco) ? Math.max(0, num(o.marco)) : undefined,
        radio: Number.isFinite(o.radio) ? Math.max(0, num(o.radio)) : undefined,
        radioArriba: o.radioArriba === true || undefined,
        carasOmitidas: Array.isArray(o.carasOmitidas) && pl
          ? [...new Set(o.carasOmitidas.slice(0, 302).filter(i => Number.isInteger(i) && i >= -2 && i < pl.length))] : undefined,
        rebajes,
      };
    };
    const corteForma = corte => {
      const a = corte?.antes, p = coordenadas(corte?.p, 2, 300, 2);
      if (!p || typeof corte.id !== 'string' || a?.tipo !== 'extr' || !a.id) return undefined;
      const forma = modeloForma(a);
      if (!forma.pl || !forma.o3) return undefined;
      return { id: corte.id.slice(0, 40), p, dist: num(corte.dist), antes: {
        ...forma, id: String(a.id).slice(0, 40), tipo: 'extr', modelado: true,
        nombre: String(a.nombre || 'Forma').slice(0, 120), color: acab(a.color), etiqueta: a.etiqueta ? String(a.etiqueta).slice(0, 40) : undefined,
        grupo: a.grupo ? String(a.grupo).slice(0, 30) : undefined, ip: Number.isInteger(a.ip) ? a.ip : undefined,
        cx: num(a.cx), cy: num(a.cy), z0: num(a.z0), rot: num(a.rot), w: num(a.w), d: num(a.d), alto: num(a.alto),
      } };
    };
    const limpios = objs.map(o => ({
      id: String(o.id || '').slice(0, 40),
      tipo: TIPOS_OBJ3D.includes(o.tipo) ? o.tipo : 'bloque',
      cid: o.cid ? String(o.cid).slice(0, 80) : null,
      url: o.tipo === 'imagen' && String(o.url || '').startsWith('http') ? String(o.url).slice(0, 500) : undefined,
      nombre: String(o.nombre || '').slice(0, 120),
      etiqueta: String(o.etiqueta || '').slice(0, 40),
      grupo: o.grupo ? String(o.grupo).slice(0, 30) : undefined,
      cx: num(o.cx), cy: num(o.cy), rot: num(o.rot), rotM: num(o.rotM), espejo: o.espejo ? true : undefined,
      inclinacionX: o.tipo === 'led' ? giro(o.inclinacionX) : undefined,
      inclinacionZ: o.tipo === 'led' ? giro(o.inclinacionZ) : undefined,
      w: Math.max(1, num(o.w, 100)), d: Math.max(1, num(o.d, 100)), alto: Math.max(1, num(o.alto, 100)),
      z0: num(o.z0), color: acab(o.color),
      lum: o.tipo === 'luz' ? Math.max(0, Math.min(100, num(o.lum, 40))) : undefined,
      k: o.tipo === 'luz' ? Math.max(1500, Math.min(10000, num(o.k, 3000))) : undefined,
      caras: o.caras && typeof o.caras === 'object' ? Object.fromEntries(Object.entries(o.caras).slice(0, 12).map(([k, v]) => [String(k).slice(0, 2), acab(v)]).filter(([, v]) => v)) : undefined,
      colorFrente: acab(o.colorFrente),
      bloqueado: o.bloqueado === true ? true : undefined,
      ocultosPartes: Array.isArray(o.ocultosPartes) && o.ocultosPartes.length ? o.ocultosPartes.slice(0, 60).map(x => String(x).slice(0, 80)) : undefined,
      partes: o.partes && typeof o.partes === 'object' ? Object.fromEntries(Object.entries(o.partes).slice(0, 40).map(([k, v]) => [String(k).slice(0, 60), acab(v)]).filter(([, v]) => v)) : undefined,
      revest: o.tipo === 'revest' && o.revest && typeof o.revest === 'object' ? (() => {
        const r = o.revest, p = r.p && typeof r.p === 'object' ? r.p : {}, n = (v, d, mn, mx) => Math.max(mn, Math.min(mx, num(v, d)));
        return {
          id: String(r.id || '').replace(/[^a-z0-9-]/g, '').slice(0, 24), tipo: ['lamas', 'cuadros', 'paneles', 'moldura', 'relieve'].includes(r.tipo) ? r.tipo : 'lamas',
          muroId: String(r.muroId || '').slice(0, 40), lado: r.lado < 0 ? -1 : 1, s0: n(r.s0, 0, 0, 100000), s1: n(r.s1, 100, 0, 100000),
          p: {
            dir: p.dir === 'h' ? 'h' : 'v', ancho: n(p.ancho, 4, 0.5, 300), grueso: n(p.grueso, 2.5, 0.2, 30), sep: n(p.sep, 2, 0, 100), forma: ['rect', 'redondo', 'piramide', 'hexa', 'cubos', 'triangulo'].includes(p.forma) ? p.forma : 'rect',
            fondo: ['oscuro', 'fieltro', 'ninguno'].includes(p.fondo) ? p.fondo : 'oscuro', filas: Math.round(n(p.filas, 1, 1, 6)), moldura: n(p.moldura, 4, 1, 20), relieve: n(p.relieve, 1.8, 0.3, 10), zocalo: n(p.zocalo, 0, 0, 200),
            alto: n(p.alto, 120, 10, 400), junta: n(p.junta, 0.6, 0, 10), perfil: String(p.perfil || '').slice(0, 40), pos: ['suelo', 'media', 'techo'].includes(p.pos) ? p.pos : 'suelo', altura: n(p.altura, 90, 0, 400), celda: n(p.celda, 12, 3, 60),
          },
          huecos: (Array.isArray(r.huecos) ? r.huecos : []).slice(0, 40).map(h => ({ x0: n(h?.x0, 0, -1e5, 1e5), x1: n(h?.x1, 0, -1e5, 1e5), y0: n(h?.y0, 0, -1e5, 1e5), y1: n(h?.y1, 0, -1e5, 1e5) })),
        };
      })() : undefined,
      sauna: o.tipo === 'sauna' && o.sauna && typeof o.sauna === 'object' ? (() => {
        const s = o.sauna, e = s.estufa || {}, ir = s.ir || {}, fr = s.frente || {};
        const precios = {}; if (s.precios && typeof s.precios === 'object') Object.keys(s.precios).slice(0, 30).forEach(k => { if (/^[a-z]{2,20}$/.test(k)) precios[k] = Math.max(0, Math.min(1e6, num(s.precios[k], 0))); });
        return {
          tipo: ['tradicional', 'hibrida', 'infrarrojos'].includes(s.tipo) ? s.tipo : 'tradicional',
          cabina: s.cabina === 'angular' ? 'angular' : 'rectangular', chaflan: Math.max(60, Math.min(250, num(s.chaflan, 85))),
          madera: ['abeto', 'aspen', 'cedro', 'hemlock', 'termo'].includes(s.madera) ? s.madera : 'abeto',
          niveles: Math.max(1, Math.min(3, Math.round(num(s.niveles, 2)))), forma: s.forma === 'L' ? 'L' : 'recto',
          estufa: { tipo: e.tipo === 'lena' ? 'lena' : 'electrica', lado: e.lado === 'izq' ? 'izq' : 'der', kw: Math.max(0, Math.min(30, num(e.kw, 0))) },
          ir: { fondo: Math.max(0, Math.min(6, Math.round(num(ir.fondo, 0)))), lateral: Math.max(0, Math.min(4, Math.round(num(ir.lateral, 0)))), bajoBanco: !!ir.bajoBanco },
          estilo: s.estilo === 'cabina' ? 'cabina' : 'estandar',
          frente: { tipo: fr.tipo === 'madera' ? 'madera' : 'cristal', puerta: Math.max(55, Math.min(120, num(fr.puerta, 70))), lado: fr.lado === 'der' ? 'der' : 'izq', pos: ['izq', 'centro', 'der'].includes(fr.pos) ? fr.pos : (fr.lado === 'der' ? 'der' : 'izq'), marco: !!fr.marco, asa: fr.asa === 'madera' ? 'madera' : 'barra', ventana: !!fr.ventana, lateralCristal: ['izq', 'der'].includes(fr.lateralCristal) ? fr.lateralCristal : 'ninguno' },
          techo: s.techo !== false, luz: s.luz !== false, respaldos: s.respaldos !== false, precios,
        };
      })() : undefined,
      cubierta: o.tipo === 'cubierta' && o.cubierta && typeof o.cubierta === 'object' ? (() => {
        const c = o.cubierta, pa = c.panel || {}, es = c.estructura || {}, ca = c.cargas || {}, su = c.suelo || {};
        const precios = {}; if (c.precios && typeof c.precios === 'object') Object.keys(c.precios).slice(0, 30).forEach(k => { if (/^[a-z]{2,20}$/.test(k)) precios[k] = Math.max(0, Math.min(1e6, num(c.precios[k], 0))); });
        return {
          tipo: ['dosaguas', 'unaagua', 'cuatroaguas', 'plana', 'marquesina'].includes(c.tipo) ? c.tipo : 'dosaguas',
          pend: Math.max(1, Math.min(60, num(c.pend, 15))), hAlero: Math.max(100, Math.min(1500, num(c.hAlero, 400))), vuelo: Math.max(0, Math.min(150, num(c.vuelo, 30))), sentido: c.sentido === 'w' ? 'w' : 'd',
          panel: { esp: [30, 40, 50, 60, 80, 100].includes(Number(pa.esp)) ? Number(pa.esp) : 40, color: /^#[0-9a-fA-F]{6}$/.test(pa.color || '') ? pa.color : '#e9e9e6' },
          estructura: { pilares: es.pilares !== false, zapatas: es.zapatas !== false, sepPorticos: Math.max(200, Math.min(1000, num(es.sepPorticos, 500))), sepCorreas: Math.max(0, Math.min(400, num(es.sepCorreas, 0))), verEstructura: es.verEstructura !== false, verPanel: es.verPanel !== false },
          cargas: { nieve: Math.max(0, Math.min(5, num(ca.nieve, 0.5))), estructura: Math.max(0, Math.min(1, num(ca.estructura, 0.12))) },
          suelo: { sigAdm: Math.max(50, Math.min(600, num(su.sigAdm, 200))) }, precios,
        };
      })() : undefined,
      ia: typeof o.ia === 'string' ? o.ia.slice(0, 60) : undefined,
      deco: o.tipo === 'deco' ? { kind: /^[a-z0-9_]{2,40}$/.test(String(o.deco?.kind || '')) ? o.deco.kind : 'planta', ...(/^#[0-9a-fA-F]{6}$/.test(String(o.deco?.luz || '')) || o.deco?.luz === 'off' ? { luz: o.deco.luz } : {}), ...(Number.isFinite(parseFloat(o.deco?.dens)) ? { dens: Math.max(0.3, Math.min(2, parseFloat(o.deco.dens))) } : {}), ...(hex(o.deco?.color2) ? { color2: hex(o.deco.color2) } : {}), ...(Number.isFinite(parseFloat(o.deco?.radio)) ? { radio: Math.max(0, Math.min(150, parseFloat(o.deco.radio))) } : {}), ...(Number.isFinite(parseFloat(o.deco?.marco)) ? { marco: Math.max(0, Math.min(12, parseFloat(o.deco.marco))) } : {}) } : undefined,
      rack: o.tipo === 'rack' && o.rack && typeof o.rack === 'object' ? (() => {
        const r = o.rack, hx = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d), n = (v, d, mn, mx) => Math.max(mn, Math.min(mx, num(v, d)));
        const precios = {}; if (r.precios && typeof r.precios === 'object') Object.keys(r.precios).slice(0, 30).forEach(k => { if (/^[a-z]{2,20}$/.test(k)) precios[k] = n(r.precios[k], 0, 0, 1e6); });
        const TB = ['libre', 'dominadas', 'estanteria', 'smith', 'poleas', 'vacia'], AC = ['kb', 'mancuernas', 'wallballs', 'discos', 'balones', 'sacos', 'vacio'];
        return {
          tipo: ['jaula', 'pared', 'estanteria'].includes(r.tipo) ? r.tipo : 'jaula', perfil: [50, 75, 100].includes(Number(r.perfil)) ? Number(r.perfil) : 75, color: hx(r.color, '#111111'), colorAcc: hx(r.colorAcc, '#1c1c1e'), agujeros: Number(r.agujeros) === 2.5 ? 2.5 : 5,
          anchoBahia: n(r.anchoBahia, 125, 60, 250), fondo: n(r.fondo, 120, 25, 250), alto: n(r.alto, 230, 120, 320), precios,
          bahias: (Array.isArray(r.bahias) ? r.bahias : []).slice(0, 8).map(b => ({ tipo: TB.includes(b?.tipo) ? b.tipo : 'libre', niveles: Math.round(n(b?.niveles, 3, 2, 6)), altJ: n(b?.altJ, 130, 60, 200), altSeg: n(b?.altSeg, 75, 30, 160), barra: !!b?.barra, accesorios: (Array.isArray(b?.accesorios) ? b.accesorios : []).slice(0, 6).map(a => (AC.includes(a) ? a : 'kb')) })),
        };
      })() : undefined,
      // Rocódromo (pared de escalada / monkey bars): mismos límites que normalizaEscalada del visor
      // Cortinas y estores: mismos límites que normalizaCortina del visor
      cortina: o.tipo === 'cortina' && o.cortina && typeof o.cortina === 'object' ? (() => {
        const r = o.cortina, hx = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d), n = (v, d, mn, mx) => Math.max(mn, Math.min(mx, num(v, d)));
        return { tipo: ['cortina', 'enrollable', 'paquete', 'japones', 'veneciana'].includes(r.tipo) ? r.tipo : 'cortina', ancho: n(r.ancho, 200, 30, 1200), alto: n(r.alto, 250, 40, 600), montaje: r.montaje === 'pared' ? 'pared' : 'techo', apertura: n(r.apertura, 0, 0, 100), lado: ['centro', 'izq', 'der'].includes(r.lado) ? r.lado : 'centro', tejido: ['visillo', 'translucido', 'opaco', 'blackout'].includes(r.tejido) ? r.tejido : 'translucido', color: hx(r.color, '#e9e1d3'), colorHerraje: hx(r.colorHerraje, '#2b2b2d'), hojas: Math.round(n(r.hojas, 3, 2, 8)), lama: n(r.lama, 25, 16, 50), giro: n(r.giro, 20, 0, 85) };
      })() : undefined,
      pintura: o.tipo === 'escalada' && o.pintura && typeof o.pintura === 'object' ? Object.fromEntries(Object.entries(o.pintura).filter(([k, v]) => ['todo', 'panel', 'presas', 'estructura', 'colchoneta', 'barras', 'placas'].includes(k) && typeof v === 'string' && /^(#[0-9a-fA-F]{6}|tex:[\w-]{1,80})$/.test(v))) : undefined,
      escalada: o.tipo === 'escalada' && o.escalada && typeof o.escalada === 'object' ? (() => {
        const r = o.escalada, hx = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d), n = (v, d, mn, mx) => Math.max(mn, Math.min(mx, num(v, d)));
        const precios = {}; if (r.precios && typeof r.precios === 'object') Object.keys(r.precios).slice(0, 30).forEach(k => { if (/^[a-z]{2,20}$/.test(k)) precios[k] = n(r.precios[k], 0, 0, 1e6); });
        if (r.tipo === 'monkey') {
          const altBarras = n(r.altBarras, 230, 150, 400);
          return { tipo: 'monkey', largo: n(r.largo, 360, 120, 800), ancho: n(r.ancho, 70, 40, 150), altBarras, altTecho: n(r.altTecho, 420, altBarras + 20, 900), sep: n(r.sep, 30, 20, 45), diam: n(r.diam, 3.2, 2.5, 4.5), soporte: r.soporte === 'postes' ? 'postes' : 'techo', colorBarras: hx(r.colorBarras, '#8a8a8a'), precios };
        }
        return { tipo: 'pared', ancho: n(r.ancho, 300, 80, 1200), alto: n(r.alto, 330, 150, 900), incl: n(r.incl, 0, 0, 45), colorPanel: hx(r.colorPanel, '#d9b98a'), presas: r.presas === 'multi' ? 'multi' : hx(r.presas, 'multi'), densidad: n(r.densidad, 18, 0, 40), semilla: Math.round(n(r.semilla, 7, 1, 9999)), colchoneta: r.colchoneta !== false, fondoColch: n(r.fondoColch, 150, 60, 400), grosColch: n(r.grosColch, 20, 5, 40), colorColch: hx(r.colorColch, '#1b6dd6'), precios };
      })() : undefined,
      cesped: o.tipo === 'cesped' && o.cesped && typeof o.cesped === 'object' ? (() => {
        const c = o.cesped, hx = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d);
        const precios = {}; if (c.precios && typeof c.precios === 'object') Object.keys(c.precios).slice(0, 20).forEach(k => { if (/^[a-z]{2,20}$/.test(k)) precios[k] = Math.max(0, Math.min(1e6, num(c.precios[k], 0))); });
        return {
          cesped: hx(c.cesped, '#d8d9d4'), linea: hx(c.linea, '#111111'), carriles: Math.max(1, Math.min(8, Math.round(num(c.carriles, 1)))), anchoCarril: Math.max(60, Math.min(400, num(c.anchoCarril, 200))),
          sep: Math.max(100, Math.min(5000, num(c.sep, 500))), grosorLinea: Math.max(2, Math.min(40, num(c.grosorLinea, 10))), numeros: c.numeros !== false, salida: c.salida !== false, lineasCarril: c.lineasCarril !== false, borde: c.borde !== false,
          grosor: Math.max(1, Math.min(8, num(c.grosor, 2.5))), precios, rotNum: [0, 90, 180, 270].includes(Number(c.rotNum)) ? Number(c.rotNum) : 90,
          distancia: ['metros', 'numero', 'indice', 'ninguna'].includes(c.distancia) ? c.distancia : (c.numeros === false ? 'ninguna' : 'metros'), separador: ['linea', 'discontinua', 'flecha', 'punto', 'marca_borde', 'ninguno'].includes(c.separador) ? c.separador : 'linea',
          elementos: (Array.isArray(c.elementos) ? c.elementos : []).slice(0, 12).map((e, i) => ({ id: String(e?.id || 'm' + i).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'm' + i, tipo: ['texto', 'numeracion', 'logo'].includes(e?.tipo) ? e.tipo : 'texto', texto: String(e?.texto || '').slice(0, 60), tam: Math.max(8, Math.min(250, num(e?.tam, 40))), color: hx(e?.color, '#ffffff'), pos: ['inicio', 'fin', 'centro', 'cada'].includes(e?.pos) ? e.pos : 'cada', cada: Math.max(100, Math.min(5000, num(e?.cada, 1000))), carril: Math.max(0, Math.min(8, Math.round(num(e?.carril, 0)))), rot: [0, 90, 180, 270].includes(Number(e?.rot)) ? Number(e.rot) : 0, logo: String(e?.logo || '').slice(0, 60) })),
        };
      })() : undefined,
      mueble: o.tipo === 'mueble' && o.mueble ? {
        hBase: Number(o.mueble.hBase) > 0 ? Math.min(300, Number(o.mueble.hBase)) : undefined, esp: Math.max(1, Math.min(5, num(o.mueble.esp, 1.8))), zocalo: Math.max(0, Math.min(30, num(o.mueble.zocalo, 10))), tirador: ['barra', 'asa', 'pomo', 'pomoplano', 'unero', 'gola', 'push', 'ninguno'].includes(o.mueble.tirador) ? o.mueble.tirador : 'barra', tiradorColor: acab(o.mueble.tiradorColor) || undefined, costados: o.mueble.costados && typeof o.mueble.costados === 'object' ? { izq: !!o.mueble.costados.izq, der: !!o.mueble.costados.der, esp: Math.max(1, Math.min(6, num(o.mueble.costados.esp, 1.8))) } : undefined, uneroColor: o.mueble.uneroColor === 'inox' ? 'inox' : (acab(o.mueble.uneroColor) || undefined),
        encimera: o.mueble.encimera && typeof o.mueble.encimera === 'object' ? { on: !!o.mueble.encimera.on, esp: Math.max(1, Math.min(12, num(o.mueble.encimera.esp, 3))), vuelo: Math.max(0, Math.min(15, num(o.mueble.encimera.vuelo, 2))), color: acab(o.mueble.encimera.color) || undefined } : undefined,
        ledBaldas: o.mueble.ledBaldas ? true : undefined, zocaloLed: o.mueble.zocaloLed ? true : undefined, lamas: o.mueble.lamas ? true : undefined, colorLed: /^#[0-9a-fA-F]{6}$/.test(String(o.mueble.colorLed || '')) ? String(o.mueble.colorLed) : undefined,
        modulos: (Array.isArray(o.mueble.modulos) ? o.mueble.modulos : []).slice(0, 40).map(m => ({
          t: ['puertas', 'cajones', 'abierto', 'hueco', 'nevera', 'regleta', 'columna', 'mesa'].includes(m?.t) ? m.t : 'puertas', h: Number(m?.h) > 0 ? Math.min(300, Number(m.h)) : undefined, elev: Number(m?.elev) > 0 ? Math.min(260, Number(m.elev)) : undefined, d: Number(m?.d) > 0 ? Math.max(8, Math.min(120, Number(m.d))) : undefined, secs: Array.isArray(m?.secs) ? m.secs.slice(0, 8).map(q => ({ t: ['puertas', 'cajones', 'horno', 'micro', 'abierto', 'hueco'].includes(q?.t) ? q.t : 'puertas', h: Number(q?.h) > 0 ? Math.min(250, Number(q.h)) : 0, n: Math.max(1, Math.min(8, Math.round(Number(q?.n) || 1))) })) : undefined, color: ['inox', 'negro'].includes(m?.color) ? m.color : undefined,
          w: Math.max(m?.t === 'regleta' ? 2 : 10, Math.min(300, num(m?.w, 60))), n: Math.max(0, Math.min(10, Math.round(num(m?.n, 1)))), nb: Math.max(0, Math.min(10, Math.round(num(m?.nb, 1)))), abierto: !!m?.abierto,
          pAb: Number(m?.pAb) > 0 ? Math.min(150, Number(m.pAb)) : undefined, pAr: Number(m?.pAr) > 0 ? Math.min(150, Number(m.pAr)) : undefined, nPu: m?.nPu === 2 ? 2 : undefined, // puertas de abajo y de arriba de un módulo abierto
        })),
      } : undefined,
      src2d: typeof o.src2d === 'string' && String(o.id).startsWith('r2d-') ? o.src2d.slice(0, 6000) : undefined,
      plano: ['suelo', 'techo', 'pared', 'vertical', 'horizontal'].includes(o.plano) ? o.plano : undefined,
      guia: o.tipo === 'zona' && o.guia && typeof o.guia === 'object' ? { eje: o.guia.eje === 'v' ? 'v' : 'h', v: num(o.guia.v) } : undefined,
      perfilNombre: o.tipo === 'barrido' ? String(o.perfilNombre || '').slice(0, 40) : undefined,
      perfil: o.tipo === 'barrido' && Array.isArray(o.perfil) ? o.perfil.slice(0, 40).map(p => [Math.max(-200, Math.min(200, num(p?.[0]))), Math.max(-200, Math.min(200, num(p?.[1])))]) : undefined,
      esc: o.tipo === 'barrido' ? Math.max(0.1, Math.min(20, num(o.esc, 1))) : undefined,
      cerrado: o.tipo === 'barrido' ? !!o.cerrado : undefined,
      texto: o.tipo === 'logo' && typeof o.texto === 'string' ? o.texto.slice(0, 120) : undefined,
      fuente: o.tipo === 'logo' && typeof o.fuente === 'string' ? o.fuente.split('').filter(ch => /[A-Za-z0-9_-]/.test(ch)).join('').slice(0, 40) : undefined,
      disp: o.tipo === 'logo' && ['vertical', 'vertical_giro', 'arco_arriba', 'arco_abajo'].includes(o.disp) ? o.disp : undefined,
      tv: o.tipo === 'logo' && Number.isFinite(parseFloat(o.tv)) ? Math.min(9, Math.max(0, Math.round(parseFloat(o.tv)))) : undefined,
      formas: o.tipo === 'logo' && Array.isArray(o.formas) ? (() => {
        let total = 0;
        const lim = a => (Array.isArray(a) ? a : []).slice(0, 700).map(p => [Math.round(num(p?.[0]) * 100) / 100, Math.round(num(p?.[1]) * 100) / 100]);
        return o.formas.slice(0, 160).map(f => ({ pts: lim(f?.pts), holes: (Array.isArray(f?.holes) ? f.holes : []).slice(0, 40).map(lim) })).filter(f => { total += f.pts.length + f.holes.reduce((s, h) => s + h.length, 0); return f.pts.length >= 3 && total <= 24000; });
      })() : undefined,
      muroId: o.muroId ? String(o.muroId).slice(0, 40) : undefined,
      lado: o.lado === -1 ? -1 : 1,
      prof: o.tipo === 'zona' && Number.isFinite(parseFloat(o.prof)) ? Math.max(-60, Math.min(100, parseFloat(o.prof))) : undefined,
      rr: o.tipo === 'zona' && Number.isFinite(parseFloat(o.rr)) ? Math.max(0, Math.min(300, parseFloat(o.rr))) : undefined,
      rect: o.tipo === 'zona' && o.rect && [o.rect.x0, o.rect.y0, o.rect.x1, o.rect.y1].every(v => Number.isFinite(parseFloat(v))) ? { x0: parseFloat(o.rect.x0), y0: parseFloat(o.rect.y0), x1: parseFloat(o.rect.x1), y1: parseFloat(o.rect.y1) } : undefined,
      cPlano: o.tipo === 'zona' && /^#[0-9a-fA-F]{6}$/.test(String(o.cPlano || '')) ? String(o.cPlano) : undefined,
      luzZ: o.tipo === 'zona' && /^#[0-9a-fA-F]{6}$/.test(String(o.luzZ || '')) ? String(o.luzZ) : undefined,
      h: Number.isFinite(parseFloat(o.h)) ? Math.max(0, Math.min(1000, parseFloat(o.h))) : undefined,
      ft: o.tipo === 'falsotecho' && o.ft ? { descenso: Math.max(-100, Math.min(100, num(o.ft.descenso, 15))), gap: Math.max(2, Math.min(60, num(o.ft.gap, 12))), luz: o.ft.luz !== false, k: Math.max(1500, Math.min(10000, num(o.ft.k, 3000))), ...(o.ft.lados && typeof o.ft.lados === 'object' ? { lados: { n: o.ft.lados.n !== false, s: o.ft.lados.s !== false, e: o.ft.lados.e !== false, o: o.ft.lados.o !== false } } : {}), ...(/^#[0-9a-fA-F]{6}$/.test(o.ft.colorLuz || '') ? { colorLuz: o.ft.colorLuz } : {}) } : undefined,
      ajuste: ['caber', 'estirar', 'nativo'].includes(o.ajuste) ? o.ajuste : undefined,
      ledDir: ['abajo', 'arriba', 'frente', 'atras', 'izq', 'der'].includes(o.ledDir) ? o.ledDir : undefined,
      led: o.tipo === 'led' ? { empotrado: !!o.led?.empotrado, superficie: typeof o.led?.superficie === 'string' ? o.led.superficie.slice(0,100) : undefined, profundidad: Math.max(.5, Math.min(5, num(o.led?.profundidad,1.5))), ancho: Math.max(0.3, Math.min(10, num(o.led?.ancho, 1.2))), k: Math.max(1500, Math.min(10000, num(o.led?.k, 3000))), lm: Math.max(0, Math.min(3000, num(o.led?.lm, 800))), dir: ['abajo', 'arriba', 'izq', 'der'].includes(o.led?.dir) ? o.led.dir : 'abajo', cerrado: !!o.led?.cerrado } : undefined,
      sistema: o.tipo === 'carril' ? (o.sistema === 'trifasico' ? 'trifasico' : 'magnetico') : undefined,
      suspendido: o.tipo === 'carril' ? !!o.suspendido : undefined,
      focos: o.tipo === 'carril' && Array.isArray(o.focos) ? o.focos.slice(0, 80).map(f => ({
        id: String(f?.id || '').slice(0, 20), t: ['spot', 'spotmini', 'proyector', 'lineal', 'colgante'].includes(f?.t) ? f.t : 'spot',
        s: Math.max(0, Math.min(50000, num(f?.s))), yaw: num(f?.yaw), tilt: Math.max(-90, Math.min(90, num(f?.tilt, 20))),
        lm: Math.max(0, Math.min(20000, num(f?.lm, 800))), k: Math.max(1500, Math.min(10000, num(f?.k, 3000))),
        ap: Math.max(5, Math.min(140, num(f?.ap, 36))), largo: Math.max(10, Math.min(300, num(f?.largo, 60))),
      })) : undefined,
      // formas dibujadas sobre una cara (espacio Modelar): contorno en un plano + distancia de empuje
      ...(o.tipo === 'extr' ? { ...modeloForma(o), corte: corteForma(o.corte) } : {}),
      p3: o.tipo === 'linea3d' ? coordenadas(o.p3, 3, 300, 2) : undefined,
      modelado: o.modelado === true ? true : undefined,
      emis: o.tipo === 'extr' && Number.isFinite(parseFloat(o.emis)) ? Math.max(0, Math.min(20, parseFloat(o.emis))) : undefined,
      emisK: o.tipo === 'extr' && Number.isFinite(parseFloat(o.emisK)) ? Math.max(1000, Math.min(12000, Math.round(parseFloat(o.emisK)))) : undefined,
      comp: o.comp ? String(o.comp).slice(0, 30) : undefined,
      compIdx: Number.isFinite(parseFloat(o.compIdx)) ? Math.max(0, Math.min(500, Math.round(parseFloat(o.compIdx)))) : undefined,
      pts: ['prisma', 'zona', 'falsotecho', 'barrido', 'carril', 'led'].includes(o.tipo) && Array.isArray(o.pts) ? o.pts.slice(0, 400).map(p => [num(p?.[0]), num(p?.[1])]) : undefined,
      skp: o.skp?.url ? { url: String(o.skp.url).slice(0, 500), rot: num(o.skp.rot) } : null,
      mod: /^https:\/\/[^\s]+\/storage\/v1\/object\/public\//.test(o.mod?.url || '') ? { url: String(o.mod.url).slice(0, 600), tipo: ['gltf', 'glb', 'obj', 'dae'].includes(o.mod.tipo) ? o.mod.tipo : 'gltf', rot: num(o.mod.rot) } : undefined,
    })).filter(o => o.id);
    const mapa = m => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).slice(0, 500).map(([k, v]) => [String(k).slice(0, 60), acab(v)]).filter(([, v]) => v));
    const a = req.body?.acabados || {};
    const serieOk = a.serie && typeof a.serie === 'object' ? { on: a.serie.on === true, estructura: hex(a.serie.estructura) || '#2b2b2e', tapizado: hex(a.serie.tapizado) || '#3a2f28', cromo: hex(a.serie.cromo) || '#cfd2d6', detalles: hex(a.serie.detalles) || '#18181a', clases: Object.fromEntries(Object.entries(a.serie.clases && typeof a.serie.clases === 'object' ? a.serie.clases : {}).slice(0, 400).filter(([, v]) => ['estructura', 'tapizado', 'cromo', 'detalles'].includes(v)).map(([k, v]) => [String(k).slice(0, 80), v])), marcas: Object.fromEntries(Object.entries(a.serie.marcas && typeof a.serie.marcas === 'object' ? a.serie.marcas : {}).slice(0, 40).map(([k, v]) => [String(k).slice(0, 40), Object.fromEntries(['estructura', 'tapizado', 'cromo', 'detalles'].map(c => [c, hex(v?.[c])]).filter(([, h]) => h))])) } : undefined;
    const acabados = { serie: serieOk, muros: mapa(a.muros), salas: mapa(a.salas), techos: mapa(a.techos), todosMuros: acab(a.todosMuros), todosSuelos: acab(a.todosSuelos), todosTechos: acab(a.todosTechos), equipos: mapa(a.equipos), pilares: mapa(a.pilares), todosPilares: acab(a.todosPilares), giros: a.giros && typeof a.giros === 'object' ? Object.fromEntries(Object.entries(a.giros).slice(0, 100).map(([k, v]) => [String(k).slice(0, 60), num(v)])) : undefined, planoSuelo: a.planoSuelo && typeof a.planoSuelo === 'object' ? Object.fromEntries(Object.entries(a.planoSuelo).slice(0, 500).map(([k, v]) => [String(k).slice(0, 60), String(v || '').slice(0, 90)])) : undefined, antirepSuelos: a.antirepSuelos === true ? true : undefined, modoSuelo: ['moteado', 'aguas', 'liso'].includes(a.modoSuelo) ? a.modoSuelo : undefined, modoSuelo: ['moteado', 'aguas', 'liso'].includes(a.modoSuelo) ? a.modoSuelo : undefined, regiones: Object.fromEntries(Object.entries(a.regiones && typeof a.regiones === 'object' ? a.regiones : {}).slice(0, 5000).map(([k, l]) => [String(k).slice(0, 90), (Array.isArray(l) ? l : []).slice(0, 60).map(r => ({ tri: Math.max(0, Math.floor(num(r?.tri))), valor: acab(r?.valor), ang: Math.max(2, Math.min(181, num(r?.ang, 25))) })).filter(r => r.valor)])), huecos: Object.fromEntries(Object.entries(a.huecos && typeof a.huecos === 'object' ? a.huecos : {}).slice(0, 500).map(([k, v]) => [String(k).slice(0, 60), { marco: acab(v?.marco), hoja: acab(v?.hoja), tapeta: acab(v?.tapeta), cristal: acab(v?.cristal) }])) };
    const paleta = (Array.isArray(req.body?.paleta) ? req.body.paleta : []).slice(0, 80).map(p => ({ nombre: String(p?.nombre || '').slice(0, 60), hex: hex(p?.hex) })).filter(p => p.hex);
    const rd = req.body?.rodapie || {};
    const rodapie = { on: !!rd.on, alto: Math.max(2, Math.min(30, num(rd.alto, 10))), grosor: Math.max(0.5, Math.min(5, num(rd.grosor, 1.5))), color: hex(rd.color) || '#ffffff' };
    const guias = (Array.isArray(req.body?.guias) ? req.body.guias : []).slice(0, 60).map(g => ({ x1: num(g?.x1), y1: num(g?.y1), x2: num(g?.x2), y2: num(g?.y2) }));
    const luces = Object.fromEntries(Object.entries(req.body?.luces && typeof req.body.luces === 'object' ? req.body.luces : {}).slice(0, 300).map(([k, v]) => [String(k).slice(0, 40), { ap: Math.max(5, Math.min(140, num(v?.ap, 60))), penumbra: Math.max(0, Math.min(1, num(v?.penumbra, 0.8))), k: Number.isFinite(parseFloat(v?.k)) ? Math.max(1500, Math.min(10000, parseFloat(v.k))) : undefined, lm: Number.isFinite(parseFloat(v?.lm)) ? Math.max(0, Math.min(20000, parseFloat(v.lm))) : undefined, v: ['gimbal', 'spot', 'proy'].includes(v?.v) ? v.v : undefined, tilt: Number.isFinite(parseFloat(v?.tilt)) ? Math.max(-90, Math.min(90, parseFloat(v.tilt))) : undefined, yaw: Number.isFinite(parseFloat(v?.yaw)) ? parseFloat(v.yaw) % 360 : undefined, proy: ['arriba_abajo', 'arriba', 'abajo', 'frontal', 'difusa', 'pared'].includes(v?.proy) ? v.proy : undefined, color: /^#[0-9a-fA-F]{6}$/.test(String(v?.color || '')) ? v.color : undefined, mod: String(v?.mod?.url || '').startsWith('http') ? { url: String(v.mod.url).slice(0, 500), tipo: String(v.mod.tipo || 'glb').slice(0, 8), rot: 0 } : undefined, mh: Number(v?.mh) > 0 ? Math.min(500, Number(v.mh)) : undefined, mrot: [90, 180, 270].includes(Number(v?.mrot)) ? Number(v.mrot) : undefined, rx: Number.isFinite(Number(v?.rx)) && Number(v.rx) ? Math.max(-180, Math.min(180, Number(v.rx))) : undefined, ry: Number.isFinite(Number(v?.ry)) && Number(v.ry) ? Math.max(-180, Math.min(180, Number(v.ry))) : undefined, rz: Number.isFinite(Number(v?.rz)) && Number(v.rz) ? Math.max(-180, Math.min(180, Number(v.rz))) : undefined, dim: v?.dim && typeof v.dim === 'object' ? Object.fromEntries(['w', 'h', 'd'].filter(k => Number(v.dim[k]) > 0).map(k => [k, Math.min(500, Math.max(0.5, Number(v.dim[k])))])) : undefined }]));
    const { data: fila, error } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const previa = fila.data?.escena3d || {};
    // ...previa: lo que este guardado no toca (p. ej. `ligera`: puntos de render, zonas, flechas, ocultas) se conserva
    const data = { ...fila.data, escena3d: { ...previa, objetos: limpios, acabados, paleta, rodapie, guias, luces, texturas: previa.texturas || [], renders: previa.renders || [], iaPrefs: previa.iaPrefs || null,
      modelosEq: req.body?.modelosEq === undefined ? (previa.modelosEq || {}) : Object.fromEntries(Object.entries(req.body.modelosEq && typeof req.body.modelosEq === 'object' ? req.body.modelosEq : {}).slice(0, 300).map(([k, v]) => [String(k).slice(0, 60), { modo: ['auto', 'caber', 'estirar', 'nativo'].includes(v?.modo) ? v.modo : 'estirar', rotM: [0, 90, 180, 270].includes(Number(v?.rotM)) ? Number(v.rotM) : 0, espejo: v?.espejo === 'z' ? 'z' : (v?.espejo ? 'x' : undefined), alin: v?.alin ? true : undefined, pos: (v?.pos && Number.isFinite(Number(v.pos.x)) && Number.isFinite(Number(v.pos.y))) ? { x: Math.round(Number(v.pos.x) * 10) / 10, y: Math.round(Number(v.pos.y) * 10) / 10 } : undefined, zM: Number.isFinite(Number(v?.zM)) && Number(v.zM) !== 0 ? Math.max(-500, Math.min(1000, Number(v.zM))) : undefined, medidas: (v?.medidas && [v.medidas.w, v.medidas.d, v.medidas.alto].every(n => Number(n) >= 5 && Number(n) <= 2000)) ? { w: Math.round(Number(v.medidas.w) * 10) / 10, d: Math.round(Number(v.medidas.d) * 10) / 10, alto: Math.round(Number(v.medidas.alto) * 10) / 10 } : undefined, v3: ['caja', 'otro', 'oculto'].includes(v?.v3) ? v.v3 : undefined, mod3: v?.v3 === 'otro' && String(v?.mod3?.url || '').startsWith('http') ? { url: String(v.mod3.url).slice(0, 500), tipo: String(v.mod3.tipo || 'glb').slice(0, 8), rot: Number(v.mod3.rot) || 0 } : undefined }])),
      huecosCfg: req.body?.huecosCfg === undefined ? (previa.huecosCfg || {}) : Object.fromEntries(Object.entries(req.body.huecosCfg && typeof req.body.huecosCfg === 'object' ? req.body.huecosCfg : {}).slice(0, 300).map(([k, v]) => [String(k).slice(0, 60), { abierta: Math.max(0, Math.min(110, num(v?.abierta, 0))), bisagra: v?.bisagra === 'der' ? 'der' : 'izq', sentido: v?.sentido === 'B' ? 'B' : 'A', estilo: ['lisa', 'moldurada', 'ranurada', 'vidrio_sup', 'vidrio_vert', 'vidrio_central', 'lamas'].includes(v?.estilo) ? v.estilo : undefined, manilla: ['palanca', 'barra', 'pomo', 'ninguna'].includes(v?.manilla) ? v.manilla : undefined, manillaColor: ['inox', 'negro', 'laton', 'blanco', 'cobre'].includes(v?.manillaColor) ? v.manillaColor : undefined, hojas: num(v?.hojas, 1) > 1 ? Math.min(8, Math.round(num(v?.hojas, 1))) : undefined, travesanos: num(v?.travesanos, 0) > 0 ? Math.min(6, Math.round(num(v?.travesanos, 0))) : undefined }])),
      tapetas: req.body?.tapetas === undefined ? (previa.tapetas || {}) : Object.fromEntries(Object.entries(req.body.tapetas && typeof req.body.tapetas === 'object' ? req.body.tapetas : {}).slice(0, 300).map(([k, v]) => [String(k).slice(0, 60), { on: !!v?.on, ancho: Math.max(2, Math.min(30, num(v?.ancho, 7))), vuelo: Math.max(0.3, Math.min(6, num(v?.vuelo, 1.2))), lados: ['ambos', 'a', 'b'].includes(v?.lados) ? v.lados : 'ambos', alfeizar: !!v?.alfeizar }])),
      escenas: Array.isArray(req.body?.escenas) ? req.body.escenas.slice(0, 40).map(e => ({ id: String(e?.id || '').slice(0, 20), nombre: String(e?.nombre || 'Escena').slice(0, 60), meta: limpiaMeta(e?.meta), ocultas: (Array.isArray(e?.ocultas) ? e.ocultas : []).slice(0, 60).map(x => String(x).slice(0, 50)) })).filter(e => e.id) : (previa.escenas || []), hora: Math.max(0, Math.min(24, num(req.body?.hora, 15))), updated: Date.now() } };
    sincronizaLuces3d(data, limpios);
    const { error: e2 } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (e2) throw e2;
    res.json({ ok: true });
  } catch (err) {
    console.error('medicion escena3d:', err);
    res.status(500).json({ error: 'No se pudo guardar la escena 3D' });
  }
});

// Texturas del plano (fotos de parquet, microcemento, tejidos…): se suben, se reducen y se guardan en la escena del plano
router.post('/:id/textura', uploadReferenceImageFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la imagen' });
    const buf = await sharp(req.file.buffer).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const idTex = 't' + Date.now().toString(36);
    const ruta = `texturas/${req.params.id}-${idTex}.jpg`;
    const { error: eUp } = await supabase.storage.from(BUCKET_TEX).upload(ruta, buf, { contentType: 'image/jpeg', upsert: true });
    if (eUp) throw eUp;
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_TEX).getPublicUrl(ruta);
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || { objetos: [] };
    const tam = Math.max(5, Math.min(1000, parseFloat(req.body?.tam) || 60));
    const tex = { id: idTex, nombre: String(req.body?.nombre || req.file.originalname || 'Textura').replace(/\.[^.]+$/, '').slice(0, 60), url: publicUrl, tam };
    const data = { ...fila.data, escena3d: { ...esc, texturas: [...(esc.texturas || []), tex].slice(-60), updated: Date.now() } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: tex });
  } catch (err) {
    console.error('medicion textura:', err);
    res.status(500).json({ error: 'No se pudo guardar la textura' });
  }
});
// Añade al plano un material de la biblioteca de Ranuse, con sus mapas PBR y sus ajustes de partida
router.post('/:id/textura-ranuse', async (req, res) => {
  try {
    const m = (await leerMaterialesRanuse()).find(x => x.id === req.body?.matId);
    if (!m) return res.status(404).json({ error: 'Ese material no está en la biblioteca' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || { objetos: [] }, ya = (esc.texturas || []).find(x => x.ranuse === m.id);
    if (ya) return res.json({ textura: ya });
    const tex = { id: 'r' + Date.now().toString(36), nombre: m.nombre, url: m.url, tam: m.tam || 100, maps: m.maps || undefined, ktx: m.ktx || undefined, pbr: m.pbr || undefined, ranuse: m.id };
    const data = { ...fila.data, escena3d: { ...esc, texturas: recortaTex([...(esc.texturas || []), tex], esc), updated: Date.now() } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: tex });
  } catch (err) { console.error('textura-ranuse:', err); res.status(500).json({ error: 'No se pudo añadir el material' }); }
});
// Material liso: un color con sus propios ajustes (rugosidad, metal…). Se guarda como una textura de un solo color para que se comporte como cualquier otra
// Imagen suelta para el 3D (con transparencia, como «importar imagen» de SketchUp): se guarda en PNG para conservar el fondo transparente
router.post('/:id/imagen3d', uploadReferenceImageFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la imagen' });
    const png = await sharp(req.file.buffer).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
    const ruta = 'imagenes3d/' + req.params.id + '-' + Date.now().toString(36) + '.png';
    const { error: eUp } = await supabase.storage.from(BUCKET_TEX).upload(ruta, png.data, { contentType: 'image/png', upsert: true });
    if (eUp) throw eUp;
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_TEX).getPublicUrl(ruta);
    res.status(201).json({ url: publicUrl, w: png.info.width, h: png.info.height });
  } catch (err) { console.error('imagen3d:', err); res.status(500).json({ error: 'No se pudo guardar la imagen' }); }
});
// Microcemento: imagen de 512 px que se repite sin costuras, con nubes suaves de tono (el «aguado» de las manos de llana), algo de veta y grano fino.
// El tono medio es exactamente el color pedido.
function imagenMicrocemento(hex, N = 512) {
  const base = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  let sd = 1234567;
  const rnd = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; };
  const capa = (gx, gy) => { // ruido de valores que se repite en los bordes
    const lat = new Float32Array(gx * gy); for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    const out = new Float32Array(N * N), sm = f => f * f * (3 - 2 * f);
    for (let y = 0; y < N; y++) {
      const fy = y / N * gy, y0 = Math.floor(fy), ty = sm(fy - y0), y1 = (y0 + 1) % gy, ya = y0 % gy;
      for (let x = 0; x < N; x++) {
        const fx = x / N * gx, x0 = Math.floor(fx), tx = sm(fx - x0), x1 = (x0 + 1) % gx, xa = x0 % gx;
        const a = lat[ya * gx + xa] + (lat[ya * gx + x1] - lat[ya * gx + xa]) * tx, b = lat[y1 * gx + xa] + (lat[y1 * gx + x1] - lat[y1 * gx + xa]) * tx;
        out[y * N + x] = a + (b - a) * ty;
      }
    }
    return out;
  };
  const c1 = capa(3, 3), c2 = capa(7, 7), c3 = capa(18, 18), vt = capa(4, 28), gr = capa(96, 96);
  const buf = Buffer.alloc(N * N * 3);
  for (let i = 0; i < N * N; i++) {
    const n = (c1[i] - 0.5) * 0.11 + (c2[i] - 0.5) * 0.08 + (c3[i] - 0.5) * 0.05 + (vt[i] - 0.5) * 0.012 + (gr[i] - 0.5) * 0.035 + (rnd() - 0.5) * 0.02;
    const f = 1 + n * 2;
    for (let k = 0; k < 3; k++) buf[i * 3 + k] = Math.max(0, Math.min(255, Math.round(base[k] * f)));
  }
  return sharp(buf, { raw: { width: N, height: N, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
}
router.post('/:id/textura-color', async (req, res) => {
  try {
    const hex = String(req.body?.hex || '').toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(hex)) return res.status(400).json({ error: 'Color no válido' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || { objetos: [] };
    const pb = req.body?.pbr && typeof req.body.pbr === 'object' ? req.body.pbr : {}, q = v => Math.max(0, Math.min(1, Number(v) || 0)), qr = (v, mx) => Math.max(0, Math.min(mx, Number(v) || 0)), pbr = {};
    if (pb.rough != null) pbr.rough = q(pb.rough); if (pb.metal != null) pbr.metal = q(pb.metal); if (pb.env != null) pbr.env = qr(pb.env, 3); if (Number(pb.clearcoat) > 0) pbr.clearcoat = q(pb.clearcoat);
    if (Number(pb.emis) > 0 && /^#[0-9a-fA-F]{6}$/.test(pb.emisHex || '')) { pbr.emis = qr(pb.emis, 3); pbr.emisHex = pb.emisHex; }
    if (!Object.keys(pbr).length) pbr.rough = 0.6;
    const micro = req.body?.acabado === 'microcemento';
    let url, tamTex = 100;
    if (micro) {
      const jpg = await imagenMicrocemento(hex), ruta = 'texturas-color/micro-' + req.params.id + '-' + hex.slice(1) + '-' + Date.now().toString(36) + '.jpg';
      const { error: eUp } = await supabase.storage.from(BUCKET_TEX).upload(ruta, jpg, { contentType: 'image/jpeg', upsert: true });
      if (eUp) throw eUp;
      url = supabase.storage.from(BUCKET_TEX).getPublicUrl(ruta).data.publicUrl; tamTex = 160;
    } else {
      const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: hex } }).png().toBuffer();
      url = 'data:image/png;base64,' + png.toString('base64');
    }
    const nom = String(req.body?.nombre || '').replace(/[^\p{L}\p{N} \-.,()/%·#+]/gu, '').trim().slice(0, 80);
    const tex = { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), nombre: nom || 'Color ' + hex.toUpperCase(), url, tam: tamTex, color: hex, pbr, ...(micro ? { micro: true } : {}) };
    const data = { ...fila.data, escena3d: { ...esc, texturas: recortaTex([...(esc.texturas || []), tex], esc), updated: Date.now() } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: tex });
  } catch (err) { console.error('textura-color:', err); res.status(500).json({ error: 'No se pudo crear el material' }); }
});
router.post('/:id/textura-biblioteca', async (req, res) => {
  try {
    const ind = await indiceBiblioteca3d();
    let t = (ind?.texturas || []).find(x => x.id === req.body?.texId) || (await leerTexturasMias()).find(x => x.id === req.body?.texId);
    // una de «Mis texturas» recién subida: si la lista aún no la trae, vale la que manda el visor siempre que la imagen esté en nuestra carpeta
    const urlMia = String(req.body?.url || '');
    if (!t && /^mt-[a-z0-9]+$/.test(String(req.body?.texId || '')) && urlMia.startsWith(supabase.storage.from('project-documents').getPublicUrl('biblioteca3d/mis-texturas/x').data.publicUrl.slice(0, -1))) t = { id: req.body.texId, nombre: String(req.body?.nombre || 'Mi textura').slice(0, 60), url: urlMia, tam: req.body?.tam };
    if (!t) return res.status(404).json({ error: 'Esa textura no está en la biblioteca' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || { objetos: [] };
    const idTex = 'b_' + t.id;
    if ((esc.texturas || []).some(x => x.id === idTex)) return res.json({ textura: esc.texturas.find(x => x.id === idTex) });
    const tex = { id: idTex, nombre: t.nombre, url: t.url, tam: Math.max(5, Math.min(1000, parseFloat(req.body?.tam) || t.tam || 100)) };
    const data = { ...fila.data, escena3d: { ...esc, texturas: recortaTex([...(esc.texturas || []), tex], esc), updated: Date.now() } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: tex });
  } catch (err) {
    console.error('medicion textura-biblioteca:', err);
    res.status(500).json({ error: 'No se pudo añadir la textura' });
  }
});
router.post('/:id/textura-catalogo', async (req, res) => {
  try {
    const { data: p } = await supabase.from('catalog_products').select('id, name, photo_url, ancho').eq('id', req.body?.prodId).maybeSingle();
    const { data: tx } = await supabase.from('catalog_products').select('textura_url').eq('id', req.body?.prodId).maybeSingle();
    const urlTex = tx?.textura_url || p?.photo_url;
    if (!urlTex) return res.status(404).json({ error: 'Ese material no tiene textura ni foto en el catálogo' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || { objetos: [] };
    const idTex = 'c_' + p.id;
    if ((esc.texturas || []).some(x => x.id === idTex)) return res.json({ textura: esc.texturas.find(x => x.id === idTex) });
    const tam = Number(p.ancho) > 5 && Number(p.ancho) < 500 ? Number(p.ancho) : Math.max(5, Math.min(1000, parseFloat(req.body?.tam) || 60));
    const tex = { id: idTex, nombre: p.name, url: urlTex, tam, prod: p.id };
    const data = { ...fila.data, escena3d: { ...esc, texturas: recortaTex([...(esc.texturas || []), tex], esc), updated: Date.now() } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: tex });
  } catch (err) {
    console.error('medicion textura-catalogo:', err);
    res.status(500).json({ error: 'No se pudo usar ese material' });
  }
});
router.patch('/:id/textura/:tid', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {}, t = (esc.texturas || []).find(x => x.id === req.params.tid);
    if (!t) return res.status(404).json({ error: 'No he encontrado esa textura' });
    const j = req.body?.junta;
    if (j && /^#[0-9a-fA-F]{6}$/.test(j.hex || '') && Number(j.mm) > 0) t.junta = { hex: j.hex, mm: Math.max(0.5, Math.min(30, Number(j.mm))) }; else delete t.junta;
    // color base de un material liso: se vuelve a generar su muestra de un solo color
    if (t.color && /^#[0-9a-fA-F]{6}$/.test(req.body?.color || '') && req.body.color.toLowerCase() !== t.color) {
      const hx = req.body.color.toLowerCase(), png = await sharp({ create: { width: 8, height: 8, channels: 3, background: hx } }).png().toBuffer();
      t.color = hx; t.url = 'data:image/png;base64,' + png.toString('base64'); t.nombre = 'Color ' + hx.toUpperCase();
    }
    if (Number.isFinite(parseFloat(req.body?.tam))) t.tam = Math.max(5, Math.min(1000, parseFloat(req.body.tam)));
    // formato no cuadrado: alto real de la imagen en cm (si no se pone, la imagen es cuadrada: alto = ancho)
    if (req.body && 'tamH' in req.body) { const v = parseFloat(req.body.tamH); if (Number.isFinite(v) && v >= 5) t.tamH = Math.min(1000, v); else delete t.tamH; }
    // propiedades del material: rugosidad, metal y relieve (0–1)
    if (req.body && 'pbr' in req.body) {
      const pb = req.body.pbr, q = v => Math.max(0, Math.min(1, Number(v) || 0));
      if (pb && typeof pb === 'object') { const o = {}; if (pb.espec != null) o.espec = q(pb.espec); if (pb.ao != null) o.ao = q(pb.ao); if (pb.rough != null) o.rough = q(pb.rough); if (pb.metal != null) o.metal = q(pb.metal); if (Number(pb.relieve) > 0) o.relieve = q(pb.relieve); const qr = (v, mx) => Math.max(0, Math.min(mx, Number(v) || 0)); if (pb.normal != null) o.normal = qr(pb.normal, 3); if (pb.env != null) o.env = qr(pb.env, 3); if (Number(pb.clearcoat) > 0) o.clearcoat = q(pb.clearcoat); if (Number(pb.opac) > 0 && Number(pb.opac) < 1) o.opac = Math.max(0.05, q(pb.opac)); if (/^#[0-9a-fA-F]{6}$/.test(pb.tinte || '')) o.tinte = pb.tinte; if (Number(pb.emis) > 0 && /^#[0-9a-fA-F]{6}$/.test(pb.emisHex || '')) { o.emis = qr(pb.emis, 3); o.emisHex = pb.emisHex; } const rg = (v, mn, mx) => Math.max(mn, Math.min(mx, Number(v) || 0)); if (Math.abs(Number(pb.bri)) > 0.01) o.bri = rg(pb.bri, -1, 1); if (pb.con != null && Math.abs(Number(pb.con) - 1) > 0.01) o.con = rg(pb.con, 0.3, 2); if (pb.sat != null && Math.abs(Number(pb.sat) - 1) > 0.01) o.sat = rg(pb.sat, 0, 2.5); if (Math.abs(Number(pb.hue)) > 0.5) o.hue = rg(pb.hue, -180, 180); if (Object.keys(o).length) t.pbr = o; else delete t.pbr; } else delete t.pbr;
    }
    // giro (°) y desplazamiento (cm) de la textura
    for (const [k, a, b] of [['rot', -360, 360], ['ox', -1000, 1000], ['oy', -1000, 1000]]) if (k in (req.body || {})) { const v = Math.max(a, Math.min(b, parseFloat(req.body[k]) || 0)); if (v) t[k] = v; else delete t[k]; }
    // despiece: la foto se corta en piezas de w×h cm con la junta elegida (recto o trabado)
    const d = req.body?.desp;
    if (d && ['recto', 'mitad', 'tercio'].includes(d.tipo) && Number(d.w) >= 2 && Number(d.h) >= 2) {
      const lim = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));
      t.desp = { tipo: d.tipo, w: lim(d.w, 2, 300), h: lim(d.h, 2, 300), corte: d.corte === 'material' ? 'material' : 'pieza', var: lim(d.var, 0, 40) };
    } else if (req.body && 'desp' in req.body) delete t.desp;
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: esc } }).eq('id', req.params.id);
    if (error) throw error;
    res.json({ textura: t });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo cambiar la textura' });
  }
});
// Despiece y cantidades de lo diseñado en el 3D
router.get('/:id/mediciones3d', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const e3 = filasEscena3d(fila.data?.escena3d, fila.data?.modelo3d);
    const filas = [...e3.filas];
    Object.values(e3.porCid).forEach(c => filas.push({ grupo: 'Mobiliario 3D (catálogo)', nombre: c.nombre, unidad: 'ud', cantidad: c.n }));
    Object.values(e3.porProd).forEach(c => Object.entries(c.partes || {}).forEach(([cat, a]) => filas.push({ grupo: 'Superficies · ' + cat, nombre: c.nombre + ' (catálogo)', unidad: 'm²', cantidad: Math.round(a * 100) / 100 })));
    res.json({ filas });
  } catch (err) {
    console.error('medicion mediciones3d:', err);
    res.status(500).json({ error: 'No se pudo calcular el despiece' });
  }
});
// Galería: renders con IA, renders HD y panoramas 360° guardados con la vista y los ajustes con los que se hicieron
const limpiaMeta = (m) => {
  const n = v => (Number.isFinite(parseFloat(v)) ? Math.round(parseFloat(v) * 1000) / 1000 : undefined), s = (v, l) => String(v || '').slice(0, l);
  const c = m?.camara || {};
  return {
    camara: { px: n(c.px), py: n(c.py), pz: n(c.pz), tx: n(c.tx), ty: n(c.ty), tz: n(c.tz), fov: n(c.fov) },
    shift: n(m?.shift), hora: n(m?.hora), exposicion: n(m?.exposicion), luces: n(m?.luces),
    estancia: s(m?.estancia, 80), estilo: s(m?.estilo, 120), extra: s(m?.extra, 400), libertad: ['fiel', 'equilibrado', 'creativo'].includes(m?.libertad) ? m.libertad : undefined,
    // el texto con el que se consiguió la imagen (uso interno: no se envía al cliente)
    ...(m?.prompt ? { prompt: s(m.prompt, 8000) } : {}),
    ...(Array.isArray(m?.retoques) && m.retoques.length ? { retoques: m.retoques.slice(-20).map(x => s(x, 1500)) } : {}),
    // vistas de la maqueta del cliente: ángulo, a qué tanda pertenecen y dónde cae cada render en la imagen
    ...(m?.grupo ? { az: n(m?.az), grupo: s(m.grupo, 40), pines: limpiaPines(m?.pines) } : {}),
  };
};
// Guarda una imagen en la galería de renders de un plano (la usan el visor y el render en la nube, que guarda solo aunque se cierre la página)
export async function guardaRenderGaleria(planoId, buf, { tipo, nombre, meta, tour, nota } = {}) {
    const req = { params: { id: planoId } };
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', planoId).maybeSingle();
    if (!fila) { const e = new Error('Plano no encontrado'); e.status = 404; throw e; }
    const t = ['ia', 'hd', '360', 'maqueta'].includes(tipo) ? tipo : 'ia', rid = 'r' + Date.now().toString(36);
    const full = await sharp(buf).resize({ width: t === '360' ? 8192 : 3840, withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    const thumb = await sharp(buf).resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
    const base = 'renders3d/' + req.params.id + '/' + rid;
    for (const [ruta, b] of [[base + '.jpg', full], [base + '-t.jpg', thumb]]) {
      const { error } = await supabase.storage.from(BUCKET_TEX).upload(ruta, b, { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
    }
    const url = supabase.storage.from(BUCKET_TEX).getPublicUrl(base + '.jpg').data.publicUrl, turl = supabase.storage.from(BUCKET_TEX).getPublicUrl(base + '-t.jpg').data.publicUrl;
    const render = { id: rid, tipo: t, nombre: String(nombre || '').slice(0, 80) || (t === '360' ? 'Panorama 360°' : t === 'maqueta' ? 'Maqueta' : t === 'hd' ? 'Render HD' : 'Render con IA'), url, thumb: turl, creado: new Date().toISOString(), meta: limpiaMeta(meta), ...(t === '360' && tour === true ? { tour: true } : {}), ...(nota ? { nota: String(nota).slice(0, 300) } : {}) };
    const esc = fila.data?.escena3d || { objetos: [] };
    const todos = [render, ...(esc.renders || [])], sobran = todos.slice(80);
    const data = { ...fila.data, escena3d: { ...esc, renders: todos.slice(0, 80), iaPrefs: t === 'ia' ? { estancia: render.meta.estancia, estilo: render.meta.estilo, extra: render.meta.extra, libertad: render.meta.libertad } : (esc.iaPrefs || null), updated: Date.now() } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    if (sobran.length) await supabase.storage.from(BUCKET_TEX).remove(sobran.flatMap(r => ['renders3d/' + req.params.id + '/' + r.id + '.jpg', 'renders3d/' + req.params.id + '/' + r.id + '-t.jpg'])).catch(() => {});
    return render;
}
router.post('/:id/render', async (req, res) => {
  try {
    const { imagen, tipo, nombre, meta, tour, nota } = req.body || {};
    const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(String(imagen || ''));
    if (!m) return res.status(400).json({ error: 'Falta la imagen' });
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 16e6) return res.status(413).json({ error: 'La imagen es demasiado grande' });
    res.status(201).json({ render: await guardaRenderGaleria(req.params.id, buf, { tipo, nombre, meta, tour, nota }) });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: 'Plano no encontrado' });
    console.error('medicion render:', err);
    res.status(500).json({ error: 'No se pudo guardar en la galería' });
  }
});
// Maqueta ligera: el editor ve todo (lo oculto marcado) y decide qué máquinas no se enseñan al cliente
router.get('/:id/ligera', async (req, res) => {
  try { const r = await datosLigera(req.params.id, true); if (!r) return res.status(404).json({ error: 'Plano no encontrado' }); res.json({ ...r, firma: firmaTour(req.params.id) }); }
  catch (err) { console.error('medicion ligera:', err); res.status(500).json({ error: 'No se pudo preparar la maqueta' }); }
});
// Lo que se oculta con el ojo en el modelo también se oculta en la distribución: el visor manda solo los cambios (añade / quita) para no pisar lo ocultado en otras sesiones
router.put('/:id/ligera-ocultas-editor', async (req, res) => {
  try {
    const ok = k => /^(id|obj):/.test(k) && k.length < 100, add = (Array.isArray(req.body?.anade) ? req.body.anade : []).map(String).filter(ok), quita = new Set((Array.isArray(req.body?.quita) ? req.body.quita : []).map(String));
    const { data: f } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = f.data?.escena3d || { objetos: [] }, lig = esc.ligera || {}, lista = [...new Set([...(lig.ocultasEditor || []).filter(k => !quita.has(k)), ...add])].slice(0, 600);
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: { ...esc, ligera: { ...lig, ocultasEditor: lista } } } }).eq('id', req.params.id); if (error) throw error;
    res.json({ ok: true });
  } catch (err) { console.error('medicion ligera ocultas editor:', err); res.status(500).json({ error: 'No se pudo guardar' }); }
});
// puntos de render de la distribución: imagen + sitio de la maqueta donde se pincha
const conSitio = r => r.tipo !== '360' && r.tipo !== 'maqueta' && r.url && Number.isFinite(r.meta?.camara?.px);

router.post('/:id/ligera-render', uploadReferenceImageFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la imagen' });
    const { data: f } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const px = Number(req.body?.px), pz = Number(req.body?.pz), ip = parseInt(req.body?.ip, 10); if (![px, pz, ip].every(Number.isFinite)) return res.status(400).json({ error: 'Falta la posición' });
    const buf = await sharp(req.file.buffer).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer(), idR = 'lr' + Date.now().toString(36), ruta = `ligera-renders/${req.params.id}-${idR}.jpg`;
    const { error: eUp } = await supabase.storage.from('project-documents').upload(ruta, buf, { contentType: 'image/jpeg', upsert: true }); if (eUp) throw eUp;
    const { data: { publicUrl } } = supabase.storage.from('project-documents').getPublicUrl(ruta);
    const esc = f.data?.escena3d || { objetos: [] }, lig = esc.ligera || {}, renders = [...(lig.renders || []), { id: idR, url: publicUrl, nombre: String(req.body?.nombre || 'Render').slice(0, 60), ip, px, pz }].slice(0, 40);
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: { ...esc, ligera: { ...lig, renders } } } }).eq('id', req.params.id); if (error) throw error;
    res.status(201).json({ ok: true });
  } catch (err) { console.error('ligera render:', err); res.status(500).json({ error: 'No se pudo guardar el render' }); }
});
router.patch('/:id/ligera-render/:rid', async (req, res) => {
  const { id, rid } = req.params;
  const nombre = typeof req.body?.nombre === 'string' ? req.body.nombre.trim() : '';
  if (!nombre || nombre.length > 80) return res.status(400).json({ error: 'Escribe un nombre de entre 1 y 80 caracteres.' });
  try {
    if (!await planoPermitido(req, id)) return res.status(403).json({ error: 'No tienes acceso a este plano.' });
    const { data: fila, error: lectura } = await supabase.from('mediciones').select('data').eq('id', id).maybeSingle();
    if (lectura) throw lectura;
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {};
    const punto = (esc.ligera?.renders || []).find(r => r.id === rid)
      || (esc.renders || []).find(r => r.id === rid && conSitio(r) && (r.enMaqueta ?? !!r.publicado));
    if (!punto) return res.status(404).json({ error: 'No se encontró el render en la distribución.' });
    if (punto.nombre !== nombre) {
      punto.nombre = nombre;
      const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: esc } }).eq('id', id);
      if (error) throw error;
    }
    res.json({ nombre });
  } catch (err) {
    console.error('ligera render renombrar:', err);
    res.status(500).json({ error: 'No se pudo guardar el nombre del render.' });
  }
});
router.delete('/:id/ligera-render/:rid', async (req, res) => {
  try {
    const { data: f } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = f.data?.escena3d || { objetos: [] }, lig = esc.ligera || {};
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: { ...esc, ligera: { ...lig, renders: (lig.renders || []).filter(r => r.id !== req.params.rid) } } } }).eq('id', req.params.id); if (error) throw error;
    res.json({ ok: true });
  } catch (err) { console.error('ligera render quitar:', err); res.status(500).json({ error: 'No se pudo quitar' }); }
});
// rótulos de zona de la distribución (recepción, vestuario…): se guarda la lista entera
router.put('/:id/ligera-etiquetas', async (req, res) => {
  try {
    const cambia = {};
    if (!Array.isArray(req.body?.etiquetas) && !Array.isArray(req.body?.flechas)) return res.status(400).json({ error: 'Lista no válida' });
    if (Array.isArray(req.body.flechas)) cambia.flechas = req.body.flechas.slice(0, 80).map(x => ({ id: String(x.id || '').slice(0, 30), ip: parseInt(x.ip, 10), pts: (Array.isArray(x.pts) ? x.pts : []).slice(0, 20).map(q => [Number(q[0]), Number(q[1])]) })).filter(x => x.id && Number.isFinite(x.ip) && x.pts.length > 1 && x.pts.every(q => q.every(Number.isFinite)));
    if (Array.isArray(req.body.etiquetas)) cambia.etiquetas = req.body.etiquetas.slice(0, 80).map(x => ({ id: String(x.id || '').slice(0, 30), nombre: String(x.nombre || '').slice(0, 40), ip: parseInt(x.ip, 10), px: Number(x.px), pz: Number(x.pz) })).filter(x => x.id && x.nombre && [x.ip, x.px, x.pz].every(Number.isFinite));
    const { data: f } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = f.data?.escena3d || { objetos: [] };
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: { ...esc, ligera: { ...(esc.ligera || {}), ...cambia } } } }).eq('id', req.params.id); if (error) throw error;
    res.json({ ok: true });
  } catch (err) { console.error('ligera etiquetas:', err); res.status(500).json({ error: 'No se pudo guardar' }); }
});
// «Entrega al cliente»: lo que hace falta para presentar el proyecto en su portal (renders con sitio en el 3D, PDF de planos y si está activado)
router.get('/:id/entrega', async (req, res) => {
  try {
    if (!await planoPermitido(req, req.params.id)) return res.status(403).json({ error: 'No tienes acceso a este plano.' });
    const { data: f } = await supabase.from('mediciones').select('data, project_id').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    let proyecto = null, planos = [];
    if (f.project_id) {
      const [{ data: p }, { data: docs }] = await Promise.all([
        supabase.from('client_projects').select('id, access_code').eq('id', f.project_id).maybeSingle(),
        supabase.from('project_documents').select('id, name, url').eq('project_id', f.project_id).eq('doc_type', 'plano').order('created_at', { ascending: false }),
      ]);
      if (p) proyecto = { id: p.id, code: p.access_code };
      planos = docs || [];
    }
    const esc = f.data?.escena3d || {};
    res.json({ proyecto, planos, activo: !!esc.ligera?.portal, aMano: esc.ligera?.renders?.length || 0,
      renders: (esc.renders || []).filter(conSitio).map(r => ({ id: r.id, url: r.url, nombre: r.nombre || 'Render', on: r.enMaqueta ?? !!r.publicado })) });
  } catch (err) { console.error('entrega:', err); res.status(500).json({ error: 'No se pudo cargar' }); }
});
router.put('/:id/entrega-renders', async (req, res) => {
  try {
    if (!await planoPermitido(req, req.params.id)) return res.status(403).json({ error: 'No tienes acceso a este plano.' });
    if (!Array.isArray(req.body?.ids)) return res.status(400).json({ error: 'Lista no válida' });
    const ids = new Set(req.body.ids.map(String));
    const { data: f } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = f.data?.escena3d || { objetos: [] };
    const renders = (esc.renders || []).map(r => conSitio(r) ? { ...r, enMaqueta: ids.has(String(r.id)) } : r);
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: { ...esc, renders } } }).eq('id', req.params.id); if (error) throw error;
    res.json({ ok: true });
  } catch (err) { console.error('entrega renders:', err); res.status(500).json({ error: 'No se pudo guardar' }); }
});
// «Publicar en la distribución»: el render sale (o deja de salir) como punto y miniatura en la distribución del cliente
router.put('/:id/render/:rid/distribucion', async (req, res) => {
  try {
    if (!await planoPermitido(req, req.params.id)) return res.status(403).json({ error: 'No tienes acceso a este plano.' });
    const { data: f } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = f.data?.escena3d || {}, r = (esc.renders || []).find(x => x.id === req.params.rid);
    if (!r) return res.status(404).json({ error: 'No he encontrado ese render' });
    if (!conSitio(r)) return res.status(409).json({ error: 'Este render no sabe desde dónde se hizo: en la distribución súbelo con «Añadir render» y pon su punto a mano.' });
    r.enMaqueta = !!req.body?.activo;
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: esc } }).eq('id', req.params.id); if (error) throw error;
    res.json({ enMaqueta: r.enMaqueta, portalActivo: !!esc.ligera?.portal });
  } catch (err) { console.error('render distribucion:', err); res.status(500).json({ error: 'No se pudo guardar' }); }
});
router.put('/:id/ligera-portal', async (req, res) => {
  try {
    if (!await planoPermitido(req, req.params.id)) return res.status(403).json({ error: 'No tienes acceso a este plano.' });
    const { data: f } = await supabase.from('mediciones').select('data, project_id').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = f.data?.escena3d || { objetos: [] }, activo = !!req.body?.activo;
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: { ...esc, ligera: { ...(esc.ligera || {}), portal: activo } } } }).eq('id', req.params.id); if (error) throw error;
    res.json({ activo, vinculado: !!f.project_id });
  } catch (err) { console.error('ligera portal:', err); res.status(500).json({ error: 'No se pudo guardar' }); }
});
router.put('/:id/ligera-ocultos', async (req, res) => {
  try {
    const lista = Array.isArray(req.body?.ocultos) ? req.body.ocultos.map(x => String(x).slice(0, 60)).slice(0, 500) : null; if (!lista) return res.status(400).json({ error: 'Lista no válida' });
    const { data: f } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle(); if (!f) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = f.data?.escena3d || { objetos: [] };
    const { error } = await supabase.from('mediciones').update({ data: { ...f.data, escena3d: { ...esc, ligera: { ...(esc.ligera || {}), ocultos: lista } } } }).eq('id', req.params.id); if (error) throw error;
    res.json({ ok: true });
  } catch (err) { console.error('medicion ligera ocultos:', err); res.status(500).json({ error: 'No se pudo guardar' }); }
});
// Giro de la maqueta (presentador): fotogramas renderizados con Blender alrededor de la casa. Se suben de uno en uno (k = posición en la órbita)
// y el presentador los muestra según van llegando. Cada fotograma guarda la cámara con la que se hizo (para colocar los puntos encima).
router.post('/:id/giro/frame', async (req, res) => {
  try {
    const { k, total, imagen, camara } = req.body || {};
    const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(String(imagen || '')), idx = Number(k), tot = Number(total);
    if (!m || !Number.isInteger(idx) || idx < 0 || idx > 143) return res.status(400).json({ error: 'Fotograma no válido' });
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 12e6) return res.status(413).json({ error: 'La imagen es demasiado grande' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const full = await sharp(buf).resize({ width: 1920, withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
    const ruta = 'giro/' + req.params.id + '/f' + String(idx).padStart(3, '0') + '.jpg';
    const { error: e1 } = await supabase.storage.from(BUCKET_TEX).upload(ruta, full, { contentType: 'image/jpeg', upsert: true });
    if (e1) throw e1;
    const url = supabase.storage.from(BUCKET_TEX).getPublicUrl(ruta).data.publicUrl + '?v=' + Date.now();
    const n = v => (Number.isFinite(parseFloat(v)) ? Math.round(parseFloat(v) * 1000) / 1000 : undefined), v3 = a => (Array.isArray(a) ? a.slice(0, 3).map(n) : undefined);
    const cam = camara ? { pos: v3(camara.pos), tg: v3(camara.tg), fov: n(camara.fov), aspect: n(camara.aspect) } : undefined;
    // se vuelve a leer justo antes de escribir para no pisar otros cambios del plano
    const { data: f2 } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    const esc = f2?.data?.escena3d || { objetos: [] }, g = esc.giro || { total: 0, frames: [] };
    const frames = Array.isArray(g.frames) ? g.frames.slice() : [];
    frames[idx] = { u: url, cam };
    const giro = { total: Number.isInteger(tot) && tot > 0 ? Math.min(tot, 144) : Math.max(g.total || 0, frames.length), frames, actualizado: new Date().toISOString() };
    const { error } = await supabase.from('mediciones').update({ data: { ...f2.data, escena3d: { ...esc, giro, updated: Date.now() } } }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ ok: true, hechos: frames.filter(Boolean).length, total: giro.total });
  } catch (err) {
    console.error('medicion giro frame:', err);
    res.status(500).json({ error: 'No se pudo guardar el fotograma' });
  }
});
// Variante para el renderizador local: 1) pide URLs firmadas de subida (una por fotograma) y 2) registra los fotogramas ya subidos con su cámara
router.post('/:id/giro/urls', async (req, res) => {
  try {
    const n = Math.max(1, Math.min(144, Number(req.body?.n) || 36)), urls = [];
    for (let k = 0; k < n; k++) { const { data, error } = await supabase.storage.from(BUCKET_TEX).createSignedUploadUrl('giro/' + req.params.id + '/f' + String(k).padStart(3, '0') + '.jpg'); if (error) throw error; urls.push(data.signedUrl); }
    res.json({ urls });
  } catch (err) { console.error('giro urls:', err); res.status(500).json({ error: 'No se pudieron preparar las subidas' }); }
});
router.post('/:id/giro/registrar', async (req, res) => {
  try {
    const { total, frames } = req.body || {}, tot = Number(total);
    if (!Array.isArray(frames) || !frames.length) return res.status(400).json({ error: 'Faltan fotogramas' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const n = v => (Number.isFinite(parseFloat(v)) ? Math.round(parseFloat(v) * 1000) / 1000 : undefined), v3 = a => (Array.isArray(a) ? a.slice(0, 3).map(n) : undefined);
    const esc = fila.data?.escena3d || { objetos: [] }, g = esc.giro || { total: 0, frames: [] }, lista = Array.isArray(g.frames) ? g.frames.slice() : [], ver = Date.now();
    for (const f of frames.slice(0, 144)) {
      const k = Number(f.k); if (!Number.isInteger(k) || k < 0 || k > 143) continue;
      const ruta = 'giro/' + req.params.id + '/f' + String(k).padStart(3, '0') + '.jpg';
      const cam = f.cam ? { pos: v3(f.cam.pos), tg: v3(f.cam.tg), fov: n(f.cam.fov), aspect: n(f.cam.aspect) } : undefined;
      lista[k] = { u: supabase.storage.from(BUCKET_TEX).getPublicUrl(ruta).data.publicUrl + '?v=' + ver, cam };
    }
    const giro = { total: Number.isInteger(tot) && tot > 0 ? Math.min(tot, 144) : Math.max(g.total || 0, lista.length), frames: lista, actualizado: new Date().toISOString() };
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: { ...esc, giro, updated: Date.now() } } }).eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true, hechos: lista.filter(Boolean).length, total: giro.total });
  } catch (err) { console.error('giro registrar:', err); res.status(500).json({ error: 'No se pudieron registrar los fotogramas' }); }
});
// Firma del enlace público del tour 360° (el visor arma la dirección con el dominio de la web)
router.get('/:id/tour-firma', (req, res) => res.json({ firma: firmaTour(req.params.id) }));
// Versiones fijas del tour: una copia congelada con su propio enlace; no cambia aunque luego se edite el modelo
router.get('/:id/tour-versiones', async (req, res) => {
  try { res.json({ versiones: await listarVersiones(req.params.id) }); }
  catch (err) { console.error('tour-versiones:', err); res.status(500).json({ error: 'No se pudieron cargar las versiones del tour' }); }
});
router.post('/:id/tour-version', async (req, res) => {
  try {
    const { data, error } = await supabase.from('mediciones').select('nombre, data, project_id').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Plano no encontrado' });
    const d = data.data || {}, paradas = paradasDeTour(d.escena3d);
    const { renders: _r, ...escSinRenders } = d.escena3d || {};
    const plano = { nombre: data.nombre || d.nombre || 'Tour', modelo3d: d.modelo3d || null, escena3d: d.escena3d ? escSinRenders : null, nodes: d.nodes || [], pts: (d.pts || []).filter(p => p.v === 'ilum'), id: req.params.id };
    if (!paradas.length && !plano.modelo3d) return res.status(400).json({ error: 'Todavía no hay paradas ni modelo 3D para generar el tour' });
    // presentación fija de la maqueta: renders publicados con su cámara + clasificación de zonas, todo congelado
    const maqueta = req.body?.maqueta === true;
    // antes de congelar, las máquinas sin clasificar se clasifican por zonas (lo que ya estaba corregido a mano no se toca)
    if (maqueta) { try { await aseguraZonas({ id: req.params.id, data: d }); } catch (e) { console.error('tour-version zonas:', e.message); } }
    const rendersMaq = maqueta ? (d.escena3d?.renders || []).filter(r => r.tipo !== '360' && r.tipo !== 'maqueta' && r.publicado && r.url && Number.isFinite(r.meta?.camara?.px)) : undefined;
    const nombre = String(req.body?.nombre || '').trim().slice(0, 60) || ('Versión del ' + new Date().toLocaleDateString('es-ES'));
    const meta = await crearVersion(req.params.id, nombre, { paradas, plano, catalogo: await catalogoDePlano(d), titulo: data.nombre || 'Tour', ...(maqueta ? { renders: rendersMaq, zonas: zonasDe(data.nombre, d) } : {}) });
    // la presentación también queda publicada en el panel del cliente (sustituye a la anterior de este mismo plano)
    let panel = false;
    const origen = String(req.body?.origen || '').trim();
    if (maqueta && data.project_id && /^https?:\/\/[\w.:-]+$/i.test(origen)) {
      try {
        await supabase.from('project_tours').delete().eq('project_id', data.project_id).like('url', '%/maqueta/' + req.params.id + '/%');
        const { error: eT } = await supabase.from('project_tours').insert({ project_id: data.project_id, name: 'Presentación del proyecto', url: origen + '/maqueta/' + encodeURIComponent(req.params.id) + '/v-' + meta.tid });
        panel = !eT;
      } catch (e) { console.error('tour-version panel cliente:', e.message); }
    }
    res.status(201).json({ version: meta, firma: 'v-' + meta.tid, panel });
  } catch (err) { console.error('tour-version:', err); res.status(500).json({ error: 'No se pudo generar el tour' }); }
});
// Paradas de un tour ya generado y cambio de la foto de una de ellas sin cambiar el enlace
router.get('/:id/tour-version/:tid/paradas', async (req, res) => {
  try {
    const snap = await leerVersion(req.params.id, req.params.tid);
    if (!snap) return res.status(404).json({ error: 'Ese tour ya no existe' });
    res.json({ paradas: snap.paradas || [] });
  } catch (err) { console.error('tour-version paradas:', err); res.status(500).json({ error: 'No se pudieron cargar las fotos del tour' }); }
});
// Foto nueva a partir de un render de la galería o de una imagen subida
async function origenFoto(id, { imagen, renderId }) {
  if (renderId) {
    const { data } = await supabase.from('mediciones').select('data').eq('id', id).maybeSingle();
    const r = (data?.data?.escena3d?.renders || []).find(x => x.id === renderId);
    return r ? { url: r.url } : null;
  }
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(String(imagen || ''));
  return m ? { buffer: Buffer.from(m[2], 'base64') } : null;
}
// Editor del tour: añadir otra imagen al mismo enlace, colocar los puntos de salto, renombrar y quitar imágenes
router.post('/:id/tour-version/:tid/parada', async (req, res) => {
  try {
    const origen = await origenFoto(req.params.id, req.body || {});
    if (!origen) return res.status(400).json({ error: 'Falta la imagen' });
    const paradas = await anadeParada(req.params.id, req.params.tid, origen, req.body?.nombre);
    if (!paradas) return res.status(404).json({ error: 'Ese tour ya no existe' });
    res.status(201).json({ paradas });
  } catch (err) { console.error('tour-version añadir:', err); res.status(err.status || 500).json({ error: err.status ? err.message : 'No se pudo añadir la imagen' }); }
});
router.put('/:id/tour-version/:tid/parada/:pid/enlaces', async (req, res) => {
  try {
    const paradas = await guardaEnlaces(req.params.id, req.params.tid, req.params.pid, req.body?.enlaces);
    if (!paradas) return res.status(404).json({ error: 'No he encontrado esa imagen del tour' });
    res.json({ paradas });
  } catch (err) { console.error('tour-version enlaces:', err); res.status(err.status || 500).json({ error: err.status ? err.message : 'No se pudieron guardar los puntos' }); }
});
router.put('/:id/tour-version/:tid/parada/:pid/nombre', async (req, res) => {
  try {
    const paradas = await renombraParada(req.params.id, req.params.tid, req.params.pid, req.body?.nombre);
    if (!paradas) return res.status(404).json({ error: 'No he encontrado esa imagen del tour' });
    res.json({ paradas });
  } catch (err) { res.status(500).json({ error: 'No se pudo cambiar el nombre' }); }
});
router.delete('/:id/tour-version/:tid/parada/:pid', async (req, res) => {
  try {
    const paradas = await quitaParada(req.params.id, req.params.tid, req.params.pid);
    if (!paradas) return res.status(404).json({ error: 'No he encontrado esa imagen del tour' });
    res.json({ paradas });
  } catch (err) { console.error('tour-version quitar:', err); res.status(err.status || 500).json({ error: err.status ? err.message : 'No se pudo quitar la imagen' }); }
});
router.put('/:id/tour-version/:tid/parada/:pid', async (req, res) => {
  try {
    const origen = await origenFoto(req.params.id, req.body || {});
    if (!origen) return res.status(400).json({ error: 'Falta la foto nueva' });
    const paradas = await cambiaFotoParada(req.params.id, req.params.tid, req.params.pid, origen);
    if (!paradas) return res.status(404).json({ error: 'No he encontrado esa foto del tour' });
    res.json({ paradas });
  } catch (err) { console.error('tour-version cambiar foto:', err); res.status(err.status || 500).json({ error: err.status ? err.message : 'No se pudo cambiar la foto' }); }
});
router.delete('/:id/tour-version/:tid', async (req, res) => {
  try { await borrarVersion(req.params.id, req.params.tid); res.json({ ok: true }); }
  catch (err) { res.status(500).json({ error: 'No se pudo borrar la versión' }); }
});
// ── Publicar un render en la historia del cliente (el portal del proyecto). El visor pide los capítulos, el diseñador elige uno y confirma.
router.get('/:id/historia', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('project_id, project:client_projects(id, client_name, project_name)').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    if (!fila.project_id) return res.json({ ligado: false, capitulos: [] });
    const { data: caps, error } = await supabase.from('capitulos').select('id, titulo, orden, visible, render_url').eq('proyecto_id', fila.project_id).order('orden');
    if (error) throw error;
    res.json({ ligado: true, proyecto: fila.project || null, capitulos: caps || [] });
  } catch (err) { res.status(500).json({ error: 'No se pudo leer la historia del proyecto' }); }
});
router.post('/:id/render/:rid/publicar', async (req, res) => {
  try {
    const { capituloId, titulo, texto, principal, mostrarCapitulo } = req.body || {};
    const { data: fila } = await supabase.from('mediciones').select('data, project_id').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    if (!fila.project_id) return res.status(409).json({ error: 'Este plano no está ligado a ningún proyecto de cliente' });
    const esc = fila.data?.escena3d || {}, r = (esc.renders || []).find(x => x.id === req.params.rid);
    if (!r || r.tipo === '360') return res.status(404).json({ error: 'No he encontrado ese render' });
    const { data: cap } = await supabase.from('capitulos').select('id, proyecto_id, visible').eq('id', String(capituloId || '')).maybeSingle();
    if (!cap || cap.proyecto_id !== fila.project_id) return res.status(404).json({ error: 'Ese capítulo no es de este proyecto' });
    // la imagen se copia al almacenamiento del proyecto: si luego se borra el render de la galería, el cliente sigue viéndolo
    const rf = await fetch(r.url); if (!rf.ok) throw new Error('No se pudo leer el render');
    const buf = Buffer.from(await rf.arrayBuffer());
    const urlProyecto = await uploadProjectRender(buf, 'render.jpg', 'image/jpeg', fila.project_id);
    const { data: ultimo } = await supabase.from('capitulo_bloques').select('orden').eq('capitulo_id', cap.id).order('orden', { ascending: false }).limit(1).maybeSingle();
    const { data: bloque, error } = await supabase.from('capitulo_bloques').insert({
      tipo: 'render', titulo: String(titulo || r.nombre || 'Render').trim().slice(0, 120) || null, texto: String(texto || '').trim().slice(0, 1000) || null, imagen_url: urlProyecto,
      visible: true, proyecto_id: fila.project_id, capitulo_id: cap.id, orden: (ultimo?.orden ?? 0) + 1,
    }).select('*').single();
    if (error) throw error;
    const cambios = { updated_at: new Date().toISOString() };
    if (principal === true) cambios.render_url = urlProyecto;
    if (mostrarCapitulo === true && cap.visible === false) cambios.visible = true;
    await supabase.from('capitulos').update(cambios).eq('id', cap.id);
    r.publicado = { capituloId: cap.id, bloqueId: bloque.id, en: new Date().toISOString(), principal: principal === true };
    if (conSitio(r)) r.enMaqueta = true; // lo publicado en la historia sale también en la distribución del cliente (punto y miniatura)
    const { error: e2 } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: esc } }).eq('id', req.params.id);
    if (e2) throw e2;
    res.json({ ok: true, render: r, bloque });
  } catch (err) {
    console.error('medicion publicar render:', err);
    res.status(500).json({ error: 'No se pudo publicar el render' + (err?.message ? ': ' + String(err.message).slice(0, 140) : '') });
  }
});
router.patch('/:id/render/:rid', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {}, r = (esc.renders || []).find(x => x.id === req.params.rid);
    if (!r) return res.status(404).json({ error: 'No he encontrado ese render' });
    if (typeof req.body?.nombre === 'string') r.nombre = req.body.nombre.slice(0, 80);
    if (typeof req.body?.nota === 'string') r.nota = req.body.nota.slice(0, 300);
    if (req.body?.publicado === false) delete r.publicado; // quitar su punto de la maqueta y del presentador (se puede volver a publicar)
    if (req.body?.publicadoBloque && req.body?.capituloId) r.publicado = { capituloId: String(req.body.capituloId), bloqueId: String(req.body.publicadoBloque), en: new Date().toISOString(), principal: req.body.principal === true }; // enlaza el render con un bloque que ya existe en el panel del cliente (sin crear otro)
    if (typeof req.body?.tour === 'boolean' && r.tipo === '360') { r.tour = req.body.tour; if (!r.tour) delete r.entrada; }
    if (typeof req.body?.entrada === 'boolean' && r.tipo === '360') { (esc.renders || []).forEach(x => { delete x.entrada; }); if (req.body.entrada) { r.entrada = true; r.tour = true; } }
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: esc } }).eq('id', req.params.id);
    if (error) throw error;
    res.json({ render: r, renders: esc.renders });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo cambiar el nombre' });
  }
});
// borrar varios de la galería de una vez (una sola escritura, para que no se pisen)
router.post('/:id/renders/borrar', async (req, res) => {
  try {
    if (!await planoPermitido(req, req.params.id)) return res.status(403).json({ error: 'No tienes acceso a este plano.' });
    const ids = new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String));
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {};
    const fuera = (esc.renders || []).filter(x => ids.has(x.id));
    if (!fuera.length) return res.json({ borrados: [] });
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: { ...esc, renders: (esc.renders || []).filter(x => !ids.has(x.id)) } } }).eq('id', req.params.id);
    if (error) throw error;
    await supabase.storage.from(BUCKET_TEX).remove(fuera.flatMap(x => ['renders3d/' + req.params.id + '/' + x.id + '.jpg', 'renders3d/' + req.params.id + '/' + x.id + '-t.jpg'])).catch(() => {});
    res.json({ borrados: fuera.map(x => x.id) });
  } catch (err) {
    console.error('borrar renders:', err);
    res.status(500).json({ error: 'No se pudo borrar' });
  }
});
router.delete('/:id/render/:rid', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {};
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: { ...esc, renders: (esc.renders || []).filter(x => x.id !== req.params.rid) } } }).eq('id', req.params.id);
    if (error) throw error;
    await supabase.storage.from(BUCKET_TEX).remove(['renders3d/' + req.params.id + '/' + req.params.rid + '.jpg', 'renders3d/' + req.params.id + '/' + req.params.rid + '-t.jpg']).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo borrar' });
  }
});
// Mapas PBR de una textura (normales, rugosidad, oclusión ambiental): se suben reducidos a 2K como máximo y se guardan en la propia textura
const TIPOS_MAPA = ['normal', 'rough', 'ao', 'metal', 'espec'];
router.post('/:id/textura/:tid/mapa', uploadReferenceImageFile, handleMulterError, async (req, res) => {
  try {
    const tipo = String(req.body?.tipo || '');
    if (!TIPOS_MAPA.includes(tipo)) return res.status(400).json({ error: 'Tipo de mapa no válido' });
    if (!req.file) return res.status(400).json({ error: 'Falta la imagen' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {}, t = (esc.texturas || []).find(x => x.id === req.params.tid);
    if (!t) return res.status(404).json({ error: 'No he encontrado esa textura' });
    const buf = await sharp(req.file.buffer).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    const ruta = `texturas/${req.params.id}-${t.id}-${tipo}.jpg`;
    const { error: eUp } = await supabase.storage.from(BUCKET_TEX).upload(ruta, buf, { contentType: 'image/jpeg', upsert: true });
    if (eUp) throw eUp;
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_TEX).getPublicUrl(ruta);
    t.maps = { ...(t.maps || {}), [tipo]: publicUrl + '?v=' + Date.now().toString(36) };
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: esc } }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: t });
  } catch (err) { console.error('medicion mapa:', err); res.status(500).json({ error: 'No se pudo guardar el mapa' }); }
});
// Cambiar la imagen base de un material (o convertir un color liso en textura)
router.post('/:id/textura/:tid/imagen', uploadReferenceImageFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la imagen' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {}, t = (esc.texturas || []).find(x => x.id === req.params.tid);
    if (!t) return res.status(404).json({ error: 'No he encontrado ese material' });
    const buf = await sharp(req.file.buffer).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const ruta = 'texturas/' + req.params.id + '-' + t.id + '-base.jpg';
    const { error: eUp } = await supabase.storage.from(BUCKET_TEX).upload(ruta, buf, { contentType: 'image/jpeg', upsert: true });
    if (eUp) throw eUp;
    const { data: { publicUrl } } = supabase.storage.from(BUCKET_TEX).getPublicUrl(ruta);
    t.url = publicUrl + '?v=' + Date.now().toString(36); delete t.color; delete t.desp;
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: esc } }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: t });
  } catch (err) { console.error('medicion imagen base:', err); res.status(500).json({ error: 'No se pudo cambiar la imagen' }); }
});
router.delete('/:id/textura/:tid/mapa/:tipo', async (req, res) => {
  try {
    if (!TIPOS_MAPA.includes(req.params.tipo)) return res.status(400).json({ error: 'Tipo de mapa no válido' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {}, t = (esc.texturas || []).find(x => x.id === req.params.tid);
    if (!t) return res.status(404).json({ error: 'No he encontrado esa textura' });
    if (t.maps) { delete t.maps[req.params.tipo]; if (!Object.keys(t.maps).length) delete t.maps; }
    const { error } = await supabase.from('mediciones').update({ data: { ...fila.data, escena3d: esc } }).eq('id', req.params.id);
    if (error) throw error;
    supabase.storage.from(BUCKET_TEX).remove([`texturas/${req.params.id}-${t.id}-${req.params.tipo}.jpg`]).catch(() => {});
    res.json({ textura: t });
  } catch (err) { res.status(500).json({ error: 'No se pudo quitar el mapa' }); }
});
router.post('/:id/textura/:tid/duplicar', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || { objetos: [] }, t = (esc.texturas || []).find(x => x.id === req.params.tid);
    if (!t) return res.status(404).json({ error: 'No he encontrado ese material' });
    const copia = JSON.parse(JSON.stringify(t));
    copia.id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
    copia.nombre = String(t.nombre || 'Material').replace(/ \(copia( \d+)?\)$/, '').slice(0, 60) + ' (copia)';
    delete copia.prod;
    const data = { ...fila.data, escena3d: { ...esc, texturas: recortaTex([...(esc.texturas || []), copia], esc), updated: Date.now() } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    res.status(201).json({ textura: copia });
  } catch (err) { console.error('textura duplicar:', err); res.status(500).json({ error: 'No se pudo duplicar el material' }); }
});
router.delete('/:id/textura/:tid', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const esc = fila.data?.escena3d || {};
    const data = { ...fila.data, escena3d: { ...esc, texturas: (esc.texturas || []).filter(t => t.id !== req.params.tid) } };
    const { error } = await supabase.from('mediciones').update({ data }).eq('id', req.params.id);
    if (error) throw error;
    await supabase.storage.from(BUCKET_TEX).remove([`texturas/${req.params.id}-${req.params.tid}.jpg`]).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo quitar la textura' });
  }
});

// Cambios hechos en el visor 3D sobre elementos del plano 2D (puertas, ventanas y máquinas): se escriben en el propio plano
// y en su modelo 3D guardado, así el 2D y el 3D siempre dicen lo mismo.
// una planta que no es la activa guarda su contenido completo en piso.b: sus máquinas y huecos también hay que encontrarlos ahí
const contenedoresPlano = (d) => [d, ...(Array.isArray(d.pisos) ? d.pisos.flatMap(p => [p, p && p.b && typeof p.b === 'object' ? p.b : null].filter(Boolean)) : [])];
const acota = (v, a, b) => Math.max(a, Math.min(b, parseFloat(v)));
router.patch('/:id/hueco', async (req, res) => {
  try {
    const { opId, muroId, p0, w0, cambios = {} } = req.body || {};
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {};
    const lim = { w: [20, 3000], h: [20, 1000], sill: [0, 400], p: [0, 5000] };
    const vals = {};
    for (const k of Object.keys(lim)) if (Number.isFinite(parseFloat(cambios[k]))) vals[k] = acota(cambios[k], lim[k][0], lim[k][1]);
    for (const k of ['tip', 'mat']) if (typeof cambios[k] === 'string' && cambios[k].trim() && cambios[k].length <= 40) vals[k] = cambios[k].trim();
    let hecho = false;
    for (const c of contenedoresPlano(data)) for (const o of c.ops || []) {
      if (opId ? o.id === opId : (o.wall === muroId && Math.abs(o.p - p0) < 1.5 && Math.abs(o.w - w0) < 1.5)) { Object.assign(o, vals); hecho = true; }
    }
    if (!hecho) return res.status(404).json({ error: 'No he encontrado ese hueco en el plano' });
    const m3 = data.modelo3d;
    if (m3) for (const pl of (m3.plantas || [m3])) for (const mu of pl.muros || []) if (mu.id === muroId) for (const ab of mu.ab || []) {
      if (opId ? ab.id === opId : (Math.abs(ab.p - p0) < 1.5 && Math.abs(ab.w - w0) < 1.5)) Object.assign(ab, vals);
    }
    const ahora = new Date().toISOString();
    data.updated = Date.now();
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('medicion hueco:', err);
    res.status(500).json({ error: 'No se pudo cambiar el hueco en el plano' });
  }
});
const nodoUsado = (data, nid, exceptoMuro) => {
  for (const k of Object.keys(data)) {
    if (k === 'nodes' || k === 'modelo3d' || k === 'escena3d' || !Array.isArray(data[k])) continue;
    for (const o of data[k]) {
      if (!o || typeof o !== 'object' || (k === 'walls' && o.id === exceptoMuro)) continue;
      if (o.a === nid || o.b === nid || o.n === nid) return true;
    }
  }
  return false;
};
const idCorto = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
// Toda escritura hecha desde el 3D pasa por aquí: se anota qué cambió para que un Planos con una copia vieja no lo deshaga al guardar
const guardaPlano = async (id, data) => {
  data.updated = Date.now();
  try { const { data: prev } = await supabase.from('mediciones').select('data').eq('id', id).maybeSingle(); if (prev?.data) registraOps3d(prev.data, data); } catch (e) { console.error('ops3d:', e.message); }
  return supabase.from('mediciones').update({ data, updated_at: new Date().toISOString() }).eq('id', id);
};
const muros3dDe = (data) => { const m3 = data.modelo3d; return m3 ? (m3.plantas || [m3])[0] : null; };
router.post('/:id/muro', async (req, res) => {
  try {
    const { x1, y1, x2, y2, t, h } = req.body || {};
    const v = [x1, y1, x2, y2].map(parseFloat);
    if (v.some(n => !Number.isFinite(n)) || Math.hypot(v[2] - v[0], v[3] - v[1]) < 5) return res.status(400).json({ error: 'El muro es demasiado corto' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {};
    data.nodes = Array.isArray(data.nodes) ? data.nodes : []; data.walls = Array.isArray(data.walls) ? data.walls : [];
    const nodoEn = (x, y) => data.nodes.find(n => Math.hypot(n.x - x, n.y - y) < 3);
    const crea = (x, y) => { const n = { id: idCorto('n'), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }; data.nodes.push(n); return n; };
    const A = nodoEn(v[0], v[1]) || crea(v[0], v[1]), B = nodoEn(v[2], v[3]) || crea(v[2], v[3]);
    if (A.id === B.id) return res.status(400).json({ error: 'El muro empieza y acaba en el mismo punto' });
    const w = { id: idCorto('w'), a: A.id, b: B.id, len: Math.round(Math.hypot(B.x - A.x, B.y - A.y) * 10) / 10, m: true, s: 'new', t: acota(t || 12, 5, 60) };
    if (Number.isFinite(parseFloat(h))) w.h = acota(h, 50, 1000);
    data.walls.push(w);
    const pl = muros3dDe(data);
    if (pl) (pl.muros = pl.muros || []).push({ id: w.id, a: [A.x, A.y], b: [B.x, B.y], t: w.t, h: w.h || pl.altura || 260, estado: 'new', ab: [] });
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.status(201).json({ ok: true, id: w.id });
  } catch (err) {
    console.error('medicion muro:', err);
    res.status(500).json({ error: 'No se pudo crear el muro en el plano' });
  }
});
router.patch('/:id/muro/:wid', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {}, w = (data.walls || []).find(q => q.id === req.params.wid);
    if (!w) return res.status(404).json({ error: 'No he encontrado ese muro en el plano' });
    if (Number.isFinite(parseFloat(req.body?.t))) w.t = acota(req.body.t, 5, 60);
    if (Number.isFinite(parseFloat(req.body?.h))) w.h = acota(req.body.h, 50, 1000);
    for (const [k, id] of [['a', w.a], ['b', w.b]]) {
      const p = req.body?.[k], n = (data.nodes || []).find(q => q.id === id);
      if (n && p && Number.isFinite(parseFloat(p.x)) && Number.isFinite(parseFloat(p.y))) { n.x = Math.round(parseFloat(p.x) * 10) / 10; n.y = Math.round(parseFloat(p.y) * 10) / 10; }
    }
    const nodo = id => (data.nodes || []).find(q => q.id === id);
    for (const q of data.walls || []) { const A = nodo(q.a), B = nodo(q.b); if (A && B) q.len = Math.round(Math.hypot(B.x - A.x, B.y - A.y) * 10) / 10; }
    const pl = muros3dDe(data);
    if (pl) for (const m of pl.muros || []) {
      const q = (data.walls || []).find(z => z.id === m.id); if (!q) continue;
      const A = nodo(q.a), B = nodo(q.b); if (A && B) { m.a = [A.x, A.y]; m.b = [B.x, B.y]; }
      if (q.t) m.t = q.t; if (q.h) m.h = q.h;
    }
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('medicion muro patch:', err);
    res.status(500).json({ error: 'No se pudo cambiar el muro' });
  }
});
router.delete('/:id/muro/:wid', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {}, w = (data.walls || []).find(q => q.id === req.params.wid);
    if (!w) return res.status(404).json({ error: 'No he encontrado ese muro en el plano' });
    data.walls = data.walls.filter(q => q.id !== w.id);
    data.ops = (data.ops || []).filter(o => o.wall !== w.id); // sus puertas y ventanas se van con él
    data.nodes = (data.nodes || []).filter(n => (n.id !== w.a && n.id !== w.b) || nodoUsado(data, n.id));
    const pl = muros3dDe(data);
    if (pl) pl.muros = (pl.muros || []).filter(m => m.id !== w.id);
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('medicion muro delete:', err);
    res.status(500).json({ error: 'No se pudo borrar el muro' });
  }
});
const KINDS_LUZ = ['foco', 'plaf', 'colg', 'aplq', 'pie', 'suel', 'esp', 'mue', 'spot', 'spotl'];
router.post('/:id/luminaria', async (req, res) => {
  try {
    const { x, y, kid, lid, h } = req.body || {};
    if (!Number.isFinite(parseFloat(x)) || !Number.isFinite(parseFloat(y))) return res.status(400).json({ error: 'Falta la posición' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {};
    if (!Array.isArray(data.nodes) || !data.nodes.length) return res.status(409).json({ error: 'El plano no tiene paredes todavía: dibuja alguna en Planos antes de colocar luces' });
    const X = parseFloat(x), Y = parseFloat(y);
    const nodo = data.nodes.reduce((m, n) => (Math.hypot(n.x - X, n.y - Y) < Math.hypot(m.x - X, m.y - Y) ? n : m), data.nodes[0]);
    const pt = { id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), n: nodo.id, dx: Math.round((X - nodo.x) * 10) / 10, dy: Math.round((Y - nodo.y) * 10) / 10, k: KINDS_LUZ.includes(kid) ? kid : 'foco', a: 0, h: Number.isFinite(parseFloat(h)) ? acota(h, 0, 600) : null, v: 'ilum' };
    if (lid) pt.lid = String(lid).slice(0, 80);
    (data.pts = Array.isArray(data.pts) ? data.pts : []).push(pt);
    data.updated = Date.now();
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.status(201).json({ ok: true, id: pt.id });
  } catch (err) {
    console.error('medicion luminaria:', err);
    res.status(500).json({ error: 'No se pudo colocar la luminaria en el plano' });
  }
});
router.patch('/:id/luminaria/:ptId', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {};
    const pt = (data.pts || []).find(p => p.id === req.params.ptId);
    if (!pt) return res.status(404).json({ error: 'No he encontrado esa luminaria en el plano' });
    if (Number.isFinite(parseFloat(req.body?.h))) pt.h = acota(req.body.h, 0, 600);
    if (Number.isFinite(parseFloat(req.body?.x)) && Number.isFinite(parseFloat(req.body?.y)) && data.nodes?.length) {
      const n = data.nodes.find(q => q.id === pt.n) || data.nodes[0];
      pt.dx = Math.round((parseFloat(req.body.x) - n.x) * 10) / 10; pt.dy = Math.round((parseFloat(req.body.y) - n.y) * 10) / 10;
    }
    data.updated = Date.now();
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo cambiar la luminaria' });
  }
});
router.delete('/:id/luminaria/:ptId', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {};
    data.pts = (data.pts || []).filter(p => p.id !== req.params.ptId);
    data.updated = Date.now();
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo quitar la luminaria' });
  }
});
// Quita una máquina del plano (y de su modelo 3D guardado)
router.delete('/:id/equipo/:eqId', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {}, eqId = req.params.eqId;
    let hecho = false;
    for (const c of contenedoresPlano(data)) if (Array.isArray(c.eq)) { const n = c.eq.length; c.eq = c.eq.filter(e => e.id !== eqId); if (c.eq.length !== n) hecho = true; }
    if (!hecho) return res.status(404).json({ error: 'No he encontrado esa máquina en el plano' });
    const m3 = data.modelo3d;
    if (m3) for (const pl of (m3.plantas || [m3])) if (Array.isArray(pl.equipos)) pl.equipos = pl.equipos.filter(e => e.id !== eqId);
    if (data.escena3d?.modelosEq) delete data.escena3d.modelosEq[eqId];
    data.updated = Date.now();
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('medicion equipo borrar:', err);
    res.status(500).json({ error: 'No se pudo eliminar la máquina' });
  }
});
// Cambios hechos desde la vista 3D en una máquina (medidas, giro, posición): se recuerdan para que un Planos abierto con una copia vieja del plano no los deshaga al guardar
function aplicaCambioEquipo(data, eqId, c) {
  let hecho = false;
  for (const cc of contenedoresPlano(data)) for (const e of cc.eq || []) if (e.id === eqId) {
    Object.assign(e, c.vals); hecho = true;
    if (c.px != null) { const nodo = (cc.nodes || data.nodes || []).find(n => n.id === e.n); if (nodo) { e.dx = Math.round((c.px - nodo.x) * 10) / 10; e.dy = Math.round((c.py - nodo.y) * 10) / 10; } }
  }
  const m3 = data.modelo3d;
  if (m3) for (const pl of (m3.plantas || [m3])) for (const e of pl.equipos || []) if (e.id === eqId) {
    Object.assign(e, c.vals);
    if (c.px != null) { e.cx = c.px; e.cy = c.py; }
    if (c.vals.w !== undefined) e.largo = c.vals.w;
    if (c.vals.d !== undefined) e.fondo = c.vals.d;
  }
  return hecho;
}
router.patch('/:id/equipo', async (req, res) => {
  try {
    const { eqId, cambios = {} } = req.body || {};
    if (!eqId) return res.status(400).json({ error: 'Falta el equipo' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {};
    const vals = {};
    if (Number.isFinite(parseFloat(cambios.w))) vals.w = acota(cambios.w, 0.5, 2000);
    if (Number.isFinite(parseFloat(cambios.d))) vals.d = acota(cambios.d, 0.5, 2000);
    if (Number.isFinite(parseFloat(cambios.rot))) vals.rot = ((parseFloat(cambios.rot) % 360) + 360) % 360;
    if (Number.isFinite(parseFloat(cambios.alto))) vals.alto = acota(cambios.alto, 0.5, 1000);
    if (Number.isFinite(parseFloat(cambios.z0))) vals.z0 = acota(cambios.z0, 0, 1000);
    const px = parseFloat(cambios.x), py = parseFloat(cambios.y), muevo = Number.isFinite(px) && Number.isFinite(py);
    let hecho = false;
    for (const c of contenedoresPlano(data)) for (const e of c.eq || []) if (e.id === eqId) {
      Object.assign(e, vals); hecho = true;
      if (muevo) { const nodo = (c.nodes || data.nodes || []).find(n => n.id === e.n); if (nodo) { e.dx = Math.round((px - nodo.x) * 10) / 10; e.dy = Math.round((py - nodo.y) * 10) / 10; } }
    }
    if (!hecho) return res.status(404).json({ error: 'No he encontrado ese equipo en el plano' });
    const m3 = data.modelo3d;
    if (m3) for (const pl of (m3.plantas || [m3])) for (const e of pl.equipos || []) if (e.id === eqId) {
      Object.assign(e, vals);
      if (muevo) { e.cx = px; e.cy = py; }
      if (vals.w !== undefined) e.largo = vals.w;
      if (vals.d !== undefined) e.fondo = vals.d;
    }
    const ahora = new Date().toISOString();
    data.updated = Date.now();
    data.cambios3d = Object.fromEntries(Object.entries({ ...(data.cambios3d || {}), [eqId]: { vals: { ...((data.cambios3d || {})[eqId]?.vals || {}), ...vals }, ...(muevo ? { px, py } : ((data.cambios3d || {})[eqId]?.px != null ? { px: data.cambios3d[eqId].px, py: data.cambios3d[eqId].py } : {})), t: Date.parse(ahora) } }).filter(([, c]) => c && c.t > Date.now() - 7 * 864e5).slice(-200));
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('medicion equipo:', err);
    res.status(500).json({ error: 'No se pudo cambiar el equipo en el plano' });
  }
});

// Mover o cambiar de medida, desde el 3D, una pieza a medida dibujada en Planos (logo, lamas, jardineras, espejos…)
router.patch('/:id/pieza', async (req, res) => {
  try {
    const { piezaId, cambios = {} } = req.body || {};
    if (!piezaId) return res.status(400).json({ error: 'Falta la pieza' });
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {}, m = cambiaPieza(data, contenedoresPlano(data), piezaId, cambios);
    if (!m) return res.status(404).json({ error: 'No he encontrado esa pieza en el plano' });
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true, pieza: { s0: m.s0, w: m.s1 - m.s0, y0: m.y0 || 0, h: m.h, d: m.d || 10, col: m.col || '', ...(m.k === 'frase' ? { al: m.al || '', tl: m.tl || 0 } : {}), ...(['frase', 'cort'].includes(m.k) ? { txt: m.sinTxt ? '' : (m.txt1 || '') } : {}) } });
  } catch (err) {
    console.error('medicion pieza:', err);
    res.status(500).json({ error: 'No se pudo mover la pieza en el plano' });
  }
});

// Quitar del plano, desde el 3D, una pieza a medida; la respuesta lleva lo quitado para poder recuperarla
router.delete('/:id/pieza/:piezaId', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {}, quitada = quitaPieza(data, contenedoresPlano(data), req.params.piezaId);
    if (!quitada) return res.status(404).json({ error: 'No he encontrado esa pieza en el plano' });
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true, quitada });
  } catch (err) {
    console.error('medicion pieza quitar:', err);
    res.status(500).json({ error: 'No se pudo quitar la pieza del plano' });
  }
});
router.post('/:id/pieza/reponer', async (req, res) => {
  try {
    const { data: fila } = await supabase.from('mediciones').select('data').eq('id', req.params.id).maybeSingle();
    if (!fila) return res.status(404).json({ error: 'Plano no encontrado' });
    const data = fila.data || {};
    if (!reponPieza(data, contenedoresPlano(data), req.body?.quitada)) return res.status(400).json({ error: 'No se pudo recuperar esa pieza' });
    const { error } = await guardaPlano(req.params.id, data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('medicion pieza reponer:', err);
    res.status(500).json({ error: 'No se pudo recuperar la pieza' });
  }
});

// Enlace para SketchUp de un plano (solo lectura)
router.post('/:id/sketchup', async (req, res) => {
  try {
    const { data } = await supabase.from('mediciones').select('id').eq('id', req.params.id).maybeSingle();
    if (!data) return res.status(404).json({ error: 'Guarda primero el plano (dibuja algo y espera al aviso de guardado)' });
    res.json({ url: urlSketchup(req, req.params.id) });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo crear el enlace' });
  }
});

// Solo la fecha de la última modificación: el visor 3D la mira cada pocos segundos y solo descarga el plano entero si ha cambiado
router.get('/:id/version', async (req, res) => {
  try {
    const { data, error } = await supabase.from('mediciones').select('updated_at').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Plano no encontrado' });
    res.json({ updated: new Date(data.updated_at).getTime() });
  } catch { res.status(500).json({ error: 'No se pudo comprobar' }); }
});
router.get('/:id', async (req, res) => {
  try {
    const { data, error } = await supabase.from('mediciones').select('id, project_id, data, updated_at').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Plano no encontrado' });
    // el modelo 3D guardado antes de que llevara el nombre de cada hueco: se le pone, para que «puerta de cristal» se vea como cristal
    try {
      const d0 = data.data || {}, m3 = d0.modelo3d;
      if (m3) for (const c of contenedoresPlano(d0)) { const por = Object.fromEntries((c.ops || []).filter(o => o.nm).map(o => [o.id, o.nm])); if (Object.keys(por).length) for (const pl of (m3.plantas || [m3])) for (const mu of pl.muros || []) for (const ab of mu.ab || []) if (!ab.nm && por[ab.id]) ab.nm = por[ab.id]; }
    } catch { /* sin nombres: se sigue */ }
    res.json({ plano: { ...data.data, id: data.id, updated: new Date(data.updated_at).getTime() }, project_id: data.project_id });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo cargar el plano' });
  }
});

router.patch('/:id/proyecto', async (req, res) => {
  try {
    const project_id = req.body?.project_id || null;
    if (project_id) {
      const { data: p } = await supabase.from('client_projects').select('id').eq('id', project_id).maybeSingle();
      if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    const { error } = await supabase.from('mediciones').update({ project_id }).eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo cambiar el proyecto del plano' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { error } = await supabase.from('mediciones').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo borrar la medición' });
  }
});

// ── Cantidades de un plano → filas para un presupuesto ─────────────────────
// Equipos y luminarias que existen en el catálogo salen como producto del
// catálogo (con precio); el resto de lo medido sale como partida libre.
router.get('/cantidades', async (req, res) => {
  try {
    const { project_id, plano_id } = req.query;
    if (!project_id) return res.status(400).json({ error: 'project_id requerido' });
    if (!(await proyectoPermitido(req, project_id))) return res.status(403).json({ error: 'Este proyecto no está asignado a ti.' });
    const { resumen, ...salida } = await cantidadesDePlano(project_id, plano_id);
    res.json(salida);
  } catch (err) {
    console.error('medicion cantidades:', err);
    res.status(500).json({ error: 'No se pudieron calcular las cantidades' });
  }
});

export default router;
