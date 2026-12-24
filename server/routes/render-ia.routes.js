import express from 'express';
import sharp from 'sharp';
import { authenticateToken, requirePermission } from '../middleware/auth.middleware.js';
import { callClaude } from '../utils/anthropic.js';
import { cuantoCambia } from '../utils/cambio-imagen.js';

// Render fotorrealista con IA de imágenes (Gemini, «Nano Banana»): recibe la imagen del visor 3D
// (render limpio con materiales y luz) más la paleta de colores y devuelve la imagen mejorada.
// Motores: ChatGPT / OpenAI (variable OPENAI_API_KEY, modelo OPENAI_IMAGE_MODEL, por defecto gpt-image-1) o Gemini (GEMINI_API_KEY, GEMINI_IMAGE_MODEL).
// Si no se indica motor, se usa OpenAI cuando hay clave y, si no, Gemini.
const router = express.Router();
router.use(authenticateToken, requirePermission('proyectos'));

const API = 'https://generativelanguage.googleapis.com/v1beta';

// Modelo de imagen de OpenAI: si el configurado ya no existe (OpenAI los renueva), se busca entre los que ve la cuenta el más nuevo con «image» en el nombre
let imagenOpenAI = null;
const versionDe = id => (String(id).match(/\d+(\.\d+)?/g) || ['0']).map(Number);
async function modelosImagenOpenAI(clave) {
  const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: 'Bearer ' + clave } });
  const j = await r.json().catch(() => ({}));
  const ids = (j.data || []).map(x => x.id).filter(id => /image/i.test(id) && !/dall-e|audio|realtime|transcribe/i.test(id));
  return ids.sort((a, b) => {
    const mini = (/mini/i.test(a) ? 1 : 0) - (/mini/i.test(b) ? 1 : 0); if (mini) return mini;
    const va = versionDe(a), vb = versionDe(b);
    for (let i = 0; i < Math.max(va.length, vb.length); i++) { const d = (vb[i] || 0) - (va[i] || 0); if (d) return d; }
    return b.localeCompare(a);
  });
}
// Colores dominantes de la vista del modelo (k-medias sobre una miniatura): se le dicen a la IA como colores que no puede cambiar,
// porque al «fotorrealizar» tiende a oscurecer o cambiar el tono de las paredes y los suelos.
async function coloresDominantes(buf, k = 6) {
  try {
    const { data, info } = await sharp(buf).resize(48, 48, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = []; for (let i = 0; i < info.width * info.height; i++) px.push([data[i * 3], data[i * 3 + 1], data[i * 3 + 2]]);
    let cs = Array.from({ length: k }, (_, i) => px[Math.floor(((i + 0.5) * px.length) / k)].slice()), asig = new Array(px.length).fill(0);
    for (let it = 0; it < 9; it++) {
      px.forEach((p, i) => { let b = 0, bd = Infinity; cs.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; b = j; } }); asig[i] = b; });
      cs = cs.map((c, j) => { const m = px.filter((_, i) => asig[i] === j); return m.length ? [0, 1, 2].map(ch => Math.round(m.reduce((a, p) => a + p[ch], 0) / m.length)) : c; });
    }
    const cuenta = new Array(k).fill(0); asig.forEach(j => { cuenta[j]++; });
    return cs.map((c, j) => ({ hex: '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''), pct: Math.round((cuenta[j] / px.length) * 100) })).filter(c => c.pct >= 4).sort((a, b) => b.pct - a.pct);
  } catch { return []; }
}
const modelo = () => process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';

// ¿Está configurada la clave? Y qué modelos de imagen ve la cuenta (sin enseñar la clave)
router.get('/estado', async (req, res) => {
  const clave = process.env.GEMINI_API_KEY;
  const openai = !!process.env.OPENAI_API_KEY;
  if (!clave) return res.json({ configurado: false, openai });
  try {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': clave } });
    if (!r.ok) return res.json({ configurado: true, valida: false, estado: r.status });
    const j = await r.json();
    const imagen = (j.models || []).map(m => String(m.name || '').replace(/^models\//, '')).filter(n => /image/i.test(n));
    res.json({ configurado: true, openai, valida: true, modelo: modelo(), modelosDeImagen: imagen });
  } catch (e) {
    res.json({ configurado: true, valida: false, error: 'No se pudo consultar a Google' });
  }
});

// Mejora el texto del diseñador: lo convierte en una instrucción precisa (dónde, qué y con qué escala) para que la IA del render no invente ni cambie nada más
router.post('/mejorar', async (req, res) => {
  try {
    const texto = String(req.body?.texto || '').trim().slice(0, 900); if (!texto) return res.status(400).json({ error: 'Escribe primero qué quieres añadir' });
    const estancia = String(req.body?.estancia || '').slice(0, 80), inv = (Array.isArray(req.body?.inventario) ? req.body.inventario : []).slice(0, 30).map(v => String(v).slice(0, 80));
    const im = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(String(req.body?.imagen || ''));
    const img64 = im ? (await sharp(Buffer.from(im[2], 'base64')).resize({ width: 1200, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString('base64') : null;
    const sistema = 'Eres director de arte de interiorismo deportivo (gimnasios, estudios y espacios de lujo). Reescribes la petición de un diseñador para una IA que edita un render 3D. Devuelve SOLO la instrucción final en español, en 2 a 4 frases, sin comillas ni títulos. Debe decir: (1) DÓNDE exacto: si dice «este mueble» o «esa pared», identifícalo en la imagen y descríbelo (posición izquierda/centro/derecha, material, tamaño aproximado); (2) QUÉ se añade: objetos concretos y creíbles con cantidad, tamaño real en cm y materiales y colores coherentes con el espacio (decoración sobria y realista, nada recargado); (3) que todo lo demás queda IDÉNTICO. Desarrolla con buen gusto lo que pidió el diseñador; no añadas nada que no haya pedido.';
    const pedido = 'Petición del diseñador: ' + texto + (estancia ? '\nEstancia: ' + estancia : '') + (inv.length ? '\nElementos que existen en el modelo: ' + inv.join('; ') : '');
    let salida = '';
    try {
      const rc = await callClaude({ system: sistema, maxTokens: 600, messages: [{ role: 'user', content: [...(img64 ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img64 } }] : []), { type: 'text', text: pedido }] }] });
      salida = (rc.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    } catch (e1) {
      if (!process.env.OPENAI_API_KEY) throw e1;
      const rr = await fetch('https://api.openai.com/v1/responses', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: process.env.OPENAI_CHAT_MODEL || 'gpt-5', instructions: sistema, input: [{ role: 'user', content: [{ type: 'input_text', text: pedido }, ...(img64 ? [{ type: 'input_image', image_url: 'data:image/jpeg;base64,' + img64 }] : [])] }] }) });
      const jj = await rr.json().catch(() => ({})); if (!rr.ok) throw new Error(jj?.error?.message || 'No se pudo mejorar el texto');
      salida = (jj.output || []).filter(o => o.type === 'message').flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('\n').trim();
    }
    if (!salida) return res.status(502).json({ error: 'La IA no ha devuelto ningún texto' });
    res.json({ texto: salida.replace(/^["«]|["»]$/g, '').slice(0, 900) });
  } catch (e) { console.error('render-ia mejorar:', e); res.status(500).json({ error: 'No se pudo mejorar el texto: ' + String(e.message || '').slice(0, 140) }); }
});

router.post('/', async (req, res) => {
  const { proveedor } = req.body || {};
  const prov = proveedor === 'gemini' ? 'gemini' : proveedor === 'openai' ? 'openai' : (process.env.OPENAI_API_KEY ? 'openai' : 'gemini');
  const clave = prov === 'openai' ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY;
  if (!clave) return res.status(503).json({ error: 'Falta configurar ' + (prov === 'openai' ? 'OPENAI_API_KEY' : 'GEMINI_API_KEY') + ' en el servidor' });
  try {
    const { imagen, estancia, estilo, paleta, extra, libertad, materiales, inventario, modo, ajustes, iluminacion, aspecto, anadir } = req.body || {};
    const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(String(imagen || ''));
    if (!m) return res.status(400).json({ error: 'Falta la imagen del visor (png, jpg o webp)' });
    const colores = Array.isArray(paleta) ? paleta.filter(p => p && p.nombre).slice(0, 12).map(p => `${String(p.nombre).slice(0, 40)}${p.hex ? ' (' + String(p.hex).slice(0, 9) + ')' : ''}`) : [];
    // Cuánto puede inventar la IA: fiel (solo pule), equilibrado (ambiente y luz) o creativo (decora y amuebla con criterio)
    const nivel = ['fiel', 'equilibrado', 'creativo'].includes(libertad) ? libertad : 'equilibrado';
    const NIVELES = {
      fiel: 'Respeta EXACTAMENTE la composición, la perspectiva, las proporciones y la posición de cada elemento. NO añadas, quites ni muevas NADA: ni muebles, repisas, estantes, cuadros, plantas, alfombras, cortinas, cables, rótulos, tiradores ni decoración. Si una pared o una zona está vacía en la imagen, se queda vacía y lisa. Solo mejora la luz, los materiales y las texturas.',
      equilibrado: 'Respeta la distribución, la perspectiva, las proporciones y TODOS los objetos de la imagen: ni uno más ni uno menos. NO añadas objetos nuevos (muebles, repisas, estantes, cuadros, plantas, alfombras, cortinas, decoración, aparatos ni luminarias); una pared vacía se queda vacía. Sí puedes mejorar la luz natural, los reflejos, las sombras suaves y las texturas realistas de suelos y paredes, sin cambiar el color base de ninguna superficie. Las paredes y techos de pintura lisa deben quedar perfectamente uniformes: sin manchas, nubes, «aguas», vetas, ruido ni textura añadida (un degradado suave de la luz sí es normal).',
      creativo: 'Mantén la arquitectura (muros, huecos, medidas y perspectiva) y la distribución general, pero decora con criterio de interiorista: textiles, plantas, iluminación ambiente, accesorios y detalles que hagan que el espacio parezca vivido y de revista. No cambies el encuadre.',
    };
    // Muestras reales de los materiales de la escena (imagen + descripción) para que la IA los reconozca y no invente otros
    const muestras = (Array.isArray(materiales) ? materiales : []).slice(0, 12).map(x => ({ zona: String(x?.zona || '').slice(0, 60), descr: String(x?.descr || '').slice(0, 300), ref: /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(String(x?.ref || '')) })).filter(x => x.descr || x.ref);
    const conRef = muestras.filter(x => x.ref);
    const txtMateriales = muestras.length ? 'MATERIALES REALES DEL PROYECTO (reprodúcelos con exactitud en cada zona: mismo color, veta, dibujo, tamaño de pieza y junta; no cambies de material ni inventes otros): ' + muestras.map(x => x.zona + ': ' + x.descr + (x.ref ? ' [muestra en la imagen ' + (conRef.indexOf(x) + 2) + ']' : '')).join(' | ') + '.' + (conRef.length ? ' Las imágenes 2 a ' + (conRef.length + 1) + ' son solo muestras de material (no forman parte de la escena): no las pongas en la foto.' : '') : '';
    const txtInventario = Array.isArray(inventario) && inventario.length ? 'EQUIPAMIENTO Y ELEMENTOS QUE EXISTEN en la escena (no añadas ni quites ninguno, ni cambies su forma): ' + inventario.slice(0, 40).map(v => String(v).slice(0, 80)).join('; ') + '.' : '';
    // Modo «mejora»: la imagen ya es un render terminado; la IA solo la retoca técnicamente y no cambia nada de lo que hay
    const aj = ajustes && typeof ajustes === 'object' ? ajustes : {};
    const instMejora = [
      'Eres un retocador fotográfico profesional. La imagen es un render de interiorismo ya terminado. Tu único trabajo es mejorarla técnicamente, sin cambiar su contenido.',
      'REGLAS ABSOLUTAS: no cambies la geometría, la perspectiva, el encuadre ni las proporciones. No cambies los materiales, los colores ni los acabados. No añadas, quites ni muevas ningún objeto, máquina, mueble, persona o elemento decorativo. No cambies textos ni logotipos. Si dudas, deja la imagen como está.',
      aj.nitidez !== false ? 'Aumenta la nitidez y el detalle fino de las texturas, y limpia el ruido y el grano de la imagen.' : '',
      aj.luz ? 'Retoca la luz con suavidad: mejora el contraste, el rango dinámico, las sombras y los reflejos, sin cambiar la dirección ni la intensidad general de la luz.' : '',
      'Entrega la imagen con la mayor resolución y calidad posibles, con aspecto de fotografía real pero idéntica en contenido.',
    ].filter(Boolean).join(' ');
    // Modo «panorama»: la imagen es una panorámica 360° equirrectangular (estirada a 3:2); se fotorrealiza sin cambiar la proyección
    const fielPano = req.body?.fiel === true ? ' MODO FIEL (obligatorio): tu único trabajo es dar realismo fotográfico a los materiales, la luz y las texturas que YA están en la imagen. NO inventes nada: no añadas ni quites ni muevas ni cambies de forma ningún objeto, máquina, mueble, persona, ventana, puerta, pilar, luminaria, cartel ni decoración; no cambies los colores generales de paredes, suelo y techo, ni el número ni la posición de nada. Lo que se ve borroso o simple se queda igual de simple pero con textura y luz real. Si dudas, no cambies.' : '';
    const instPano = 'Esta imagen es una panorámica 360° equirrectangular de un interior, tal como la leen los visores 360 (la línea del horizonte recta en el centro, el suelo abajo y el techo arriba, deformada en los extremos). Conviértela en una fotografía profesional realista de interiorismo con luz natural cálida, sombras suaves, reflejos creíbles y materiales con textura real, MANTENIENDO EXACTAMENTE la misma proyección equirrectangular, el mismo encuadre completo, la misma distribución y la posición de cada elemento. El borde izquierdo y el derecho deben seguir encajando entre sí (es un círculo completo). No recortes, no cambies la perspectiva ni añadas bordes. ' + [NIVELES.fiel, extra ? String(extra).slice(0, 300) : ''].join(' ');
    const txtLuz = typeof iluminacion === 'string' && iluminacion.trim() ? 'ILUMINACIÓN REAL DEL PROYECTO (reprodúcela con realismo físico y no la inventes): ' + iluminacion.trim().slice(0, 3500) + ' REGLAS DE LUZ: NO añadas ninguna luminaria, aplique, lámpara, tira de luz ni punto de luz que no esté en esa lista (una pared sin aplique en la lista se queda sin aplique); respeta el número, el tipo y la posición de las luminarias que se ven (no añadas luminarias que no existan ni apagues las que sí); cada foco o spot proyecta un haz con la apertura indicada y deja su cono de luz y su pared iluminada (scallop) coherentes con la altura de montaje; la intensidad y la temperatura de color de cada luz deben corresponder a los lúmenes y a los kelvin indicados (3000 K cálida, 4000 K neutra); la luz natural entra solo por los huecos indicados, con la dirección y la dureza que corresponde a la hora; las sombras deben ser coherentes con esas fuentes; no aclares ni oscurezcas la estancia por tu cuenta.' : '';
    const dom = (modo === 'mejora' || modo === 'panorama') ? [] : await coloresDominantes(Buffer.from(m[2], 'base64'));
    const txtDominantes = dom.length ? 'COLORES DOMINANTES DEL MODELO que debes respetar (color y % de la imagen): ' + dom.map(c => c.hex + ' (' + c.pct + '%)').join(', ') + '. Las paredes, el suelo y el techo deben seguir teniendo estos tonos.' : '';
    // Panorama con referencias: hasta 3 renders ya aprobados de otras vistas del mismo espacio; la IA copia el acabado (materiales, color, luz), no la composición
    const vistasPano = modo === 'panorama' ? (Array.isArray(req.body?.vistas) ? req.body.vistas : []).slice(0, 3).map(x => /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(String(x || ''))).filter(Boolean) : [];
    const txtVistas = vistasPano.length ? ' REFERENCIAS DE ACABADO (obligatorio): las imágenes 2 a ' + (vistasPano.length + 1) + ' son renders ya APROBADOS de OTRAS vistas de este mismo espacio. Úsalas solo como referencia del acabado: reproduce en la panorámica los mismos materiales, colores, texturas, tipo de luz y ambiente que ves en ellas, para que parezca el mismo proyecto fotografiado por el mismo fotógrafo. No copies su composición, no pegues sus objetos en la panorámica y no añadas nada que no esté en la imagen 1: la imagen 1 conserva exactamente su geometría, su proyección y su contenido.' : '';
    const instrucciones = modo === 'panorama' ? instPano + fielPano + txtVistas : modo === 'mejora' ? instMejora : [
      aspecto === 'atmosfera' ? 'Convierte esta imagen de un modelo 3D de interiorismo en una fotografía publicitaria de revista de un gimnasio de lujo, con MUCHA atmósfera: luz cálida de tarde entrando por las ventanas con haces de luz suaves y sombras largas sobre el suelo y las máquinas, el brillo cálido de las tiras LED lavando las paredes y los paneles, reflejos suaves en el suelo, ligera profundidad de campo, contraste rico, color cinematográfico cálido y sensación de hotel boutique. La CÁMARA, la distribución, la posición y el número de las máquinas, los muebles, los paneles y el logo se quedan EXACTAMENTE como en la imagen: cambias la luz, el ambiente y el realismo de los materiales, no la composición. Debe parecer una foto real de un fotógrafo de arquitectura profesional, no un render.' : aspecto === 'revista' ? 'Convierte esta imagen de un modelo 3D de interiorismo en una fotografía profesional de revista de interiorismo y arquitectura: realista, nítida, con luz natural cálida, sombras suaves, reflejos creíbles, materiales con textura real y profundidad de campo, como hecha con una cámara réflex y un objetivo gran angular. Debe parecer una foto real, no un render ni una ilustración.'
        : 'Convierte esta imagen de un modelo 3D de interiorismo en una fotografía arquitectónica REALISTA y NEUTRA, como la haría un fotógrafo de arquitectura para un catálogo o una inmobiliaria: exposición equilibrada y espacio bien iluminado (se distinguen los detalles en las zonas oscuras y no se queman las claras), luz difusa y natural, contraste moderado, colores fieles al modelo y sin filtros, materiales con textura real y reflejos discretos. NADA dramático: sin efecto cinematográfico, sin viñeta, sin niebla ni resplandores exagerados, sin contraluces teatrales ni ambiente de película, sin oscurecer la estancia ni acentuar los focos. Debe parecer una foto real hecha con una cámara de arquitectura y un objetivo de 24 mm, no un render ni una ilustración.',
      'REGLA DE COLOR (obligatoria): cada pared, suelo, techo, mueble y objeto debe conservar el MISMO color base que tiene en la imagen del modelo. Solo puedes variar su luminosidad por la luz y las sombras, nunca su tono: una pared clara sigue siendo clara y una oscura sigue siendo oscura. No cambies de color ninguna pared. Una superficie de color liso es PINTURA LISA y uniforme: no le añadas textura, desgaste, microcemento, manchas ni vetas.',
      txtDominantes,
      txtLuz,
      NIVELES[nivel],
      'ELEMENTOS ESQUEMÁTICOS DEL MODELO (obligatorio): las plantas, la hiedra colgante, la vegetación, las personas y los objetos decorativos del modelo 3D son simplificados y de color plano. Conviértelos en versiones naturales y fotorrealistas, EN EL MISMO SITIO, con la misma forma general, tamaño y cantidad: follaje con hojas reales de pothos o hiedra (verde natural apagado, no verde fosforito), tonos y brillos variados, sombras suaves; la madera con veta y poro reales; el microcemento con su pátina; los metales con reflejos creíbles. No añadas objetos nuevos por esto.',
      anadir && String(anadir).trim() ? 'AÑADIDOS PEDIDOS POR EL USUARIO (es la única excepción a la regla de no añadir objetos): añade SOLO lo que se describe aquí, con realismo, escala correcta y bien integrado en la luz y las sombras de la escena. Todo lo demás se queda idéntico a la imagen: ' + String(anadir).trim().slice(0, 800) : '',
      colores.length ? 'Respeta con la máxima fidelidad estos colores y acabados: ' + colores.join('; ') + '.' : 'Mantén los colores de los materiales tal y como aparecen en la imagen.',
      txtMateriales,
      txtInventario,
      estancia ? 'Estancia: ' + String(estancia).slice(0, 80) + '.' : '',
      estilo ? 'Estilo: ' + String(estilo).slice(0, 120) + '.' : '',
      extra ? String(extra).slice(0, 400) : '',
    ].filter(Boolean).join(' ');
    if (prov === 'openai') {
      let modeloO = process.env.OPENAI_IMAGE_MODEL || imagenOpenAI || 'gpt-image-1';
      const llamar = async (fidelidad, refs = true) => {
        const fd = new FormData();
        fd.append('model', modeloO); fd.append('prompt', instrucciones); fd.append('size', modo === 'panorama' ? (process.env.OPENAI_PANO_SIZE || '1536x1024') : 'auto'); fd.append('quality', process.env.OPENAI_IMAGE_QUALITY || 'high'); fd.append('n', '1');
        if (fidelidad) fd.append('input_fidelity', 'high');
        const usa = refs && (conRef.length || vistasPano.length);
        fd.append(usa ? 'image[]' : 'image', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), 'vista.' + (m[1] === 'image/png' ? 'png' : 'jpg'));
        if (usa) conRef.forEach((x, i) => fd.append('image[]', new Blob([Buffer.from(x.ref[2], 'base64')], { type: x.ref[1] }), 'muestra' + (i + 2) + '.' + (x.ref[1] === 'image/png' ? 'png' : 'jpg')));
        if (usa) vistasPano.forEach((x, i) => fd.append('image[]', new Blob([Buffer.from(x[2], 'base64')], { type: x[1] }), 'referencia' + (i + 2) + '.' + (x[1] === 'image/png' ? 'png' : 'jpg')));
        const rr = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: 'Bearer ' + clave }, body: fd });
        return { rr, jj: await rr.json().catch(() => ({})) };
      };
      let { rr, jj } = await llamar(true);
      if (!rr.ok && !process.env.OPENAI_IMAGE_MODEL && /does not exist|model_not_found|do not have access|not found/i.test(JSON.stringify(jj?.error || {}))) {
        const lista = await modelosImagenOpenAI(clave).catch(() => []);
        if (lista.length && lista[0] !== modeloO) { modeloO = lista[0]; imagenOpenAI = modeloO; console.log('render-ia: modelo de imagen de OpenAI →', modeloO); ({ rr, jj } = await llamar(true)); }
        else if (!lista.length) jj = { error: { message: String(jj?.error?.message || '') + ' (y tu cuenta no ve ningún modelo de imagen: comprueba el saldo y el acceso en platform.openai.com)' } };
      }
      if (!rr.ok && /input_fidelity|unknown|unsupported/i.test(JSON.stringify(jj?.error || {}))) ({ rr, jj } = await llamar(false));
      if (!rr.ok && (conRef.length || vistasPano.length)) ({ rr, jj } = await llamar(false, false)); // si no admite varias imágenes, se manda solo la vista (las muestras siguen descritas en el texto)
      if (!rr.ok) { console.error('render-ia OpenAI', rr.status, jj?.error?.message); return res.status(502).json({ error: 'ChatGPT (OpenAI) no ha podido generar la imagen' + (jj?.error?.message ? ': ' + String(jj.error.message).slice(0, 220) : '') }); }
      const b64 = jj?.data?.[0]?.b64_json;
      if (!b64) return res.status(502).json({ error: 'OpenAI no ha devuelto ninguna imagen' });
      return res.json({ imagen: 'data:image/png;base64,' + b64, prompt: instrucciones });
    }
    // Tamaño de salida (1K, 2K o 4K) con GEMINI_IMAGE_SIZE: solo lo admiten los modelos Pro; si el modelo no lo acepta se reintenta sin él
    const tam = ['1K', '2K', '4K'].includes(process.env.GEMINI_IMAGE_SIZE) ? process.env.GEMINI_IMAGE_SIZE : null;
    const llamarG = async (t) => {
      const rr = await fetch(`${API}/models/${modelo()}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': clave },
        body: JSON.stringify({
          contents: [{ parts: [{ text: instrucciones }, { inlineData: { mimeType: m[1], data: m[2] } }, ...conRef.map(x => ({ inlineData: { mimeType: x.ref[1], data: x.ref[2] } }))] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(t ? { imageConfig: { imageSize: t } } : {}) },
        }),
      });
      return { rr, jj: await rr.json().catch(() => ({})) };
    };
    let { rr: r, jj: j } = await llamarG(tam);
    if (!r.ok && tam && /imageConfig|imageSize|unknown name|invalid json/i.test(JSON.stringify(j?.error || {}))) ({ rr: r, jj: j } = await llamarG(null));
    if (!r.ok) {
      console.error('render-ia Gemini', r.status, j?.error?.message);
      return res.status(502).json({ error: 'Gemini no ha podido generar la imagen' + (j?.error?.message ? ': ' + String(j.error.message).slice(0, 200) : '') });
    }
    const partes = j?.candidates?.[0]?.content?.parts || [];
    const img = partes.find(p => p.inlineData?.data || p.inline_data?.data);
    if (!img) return res.status(502).json({ error: 'Gemini no ha devuelto ninguna imagen' + (partes.find(p => p.text)?.text ? ': ' + partes.find(p => p.text).text.slice(0, 200) : '') });
    const d = img.inlineData || img.inline_data;
    res.json({ imagen: `data:${d.mimeType || d.mime_type || 'image/png'};base64,${d.data}`, prompt: instrucciones });
  } catch (e) {
    console.error('render-ia:', e);
    res.status(500).json({ error: 'No se pudo generar el render' });
  }
});

// ── Editor de post-producción: edita un render con una instrucción y, si se manda una máscara (la zona pintada), solo esa zona.
// La máscara es un PNG del mismo tamaño que la imagen: los píxeles transparentes son los que se editan. Opcionalmente, hasta 3 imágenes de referencia.
// Fusión de tono: del resultado de la IA se toma el DETALLE (nitidez, limpieza) y de la imagen original los TONOS y colores de cada zona (baja frecuencia).
// Así, si el usuario oscureció un material a mano, la IA no puede aclararlo al regenerar.
async function fusionaTono(baseBuf, iaBuf, sigma = 10) {
  const meta = await sharp(iaBuf).metadata(), W = meta.width, H = meta.height;
  const lee = (b, blur) => { let p = sharp(b).removeAlpha().resize(W, H, { fit: 'fill' }); if (blur) p = p.blur(blur); return p.raw().toBuffer(); };
  const [ia, iaL, baseL] = await Promise.all([lee(iaBuf, 0), lee(iaBuf, sigma), lee(baseBuf, sigma)]);
  const out = Buffer.alloc(ia.length);
  for (let i = 0; i < ia.length; i++) { const v = baseL[i] + (ia[i] - iaL[i]); out[i] = v < 0 ? 0 : v > 255 ? 255 : v; }
  return sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}
// Con zona marcada, lo que queda FUERA de la máscara se devuelve idéntico al original (la IA repinta toda la imagen y puede subir o bajar la exposición en el resto).
async function fueraDeMascaraOriginal(baseBuf, iaBuf, mascaraB64) {
  const meta = await sharp(iaBuf).metadata(), W = meta.width, H = meta.height;
  const rgb = b => sharp(b).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer();
  const peso = await sharp(Buffer.from(mascaraB64, 'base64')).ensureAlpha().extractChannel(3).resize(W, H, { fit: 'fill' }).blur(2).raw().toBuffer(); // 255 = se conserva el original; 0 = zona editada
  const [ia, base] = await Promise.all([rgb(iaBuf), rgb(baseBuf)]);
  const out = Buffer.alloc(ia.length);
  for (let p = 0; p < W * H; p++) { const k = peso[p] / 255; for (let c = 0; c < 3; c++) { const i = p * 3 + c; out[i] = ia[i] * (1 - k) + base[i] * k; } }
  return sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}
const DATA_IMG = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/;
// Peticiones de cambiar textura o acabado: la regla de «paredes lisas y uniformes» no se aplica
const PIDE_TEXTURA = /rugos|textur|\bvetas?\b|veteado|relieve|grano|gotel|estuc|microcement|acabado|satinad|rústic|rustic|más\s+liso|mas\s+liso|áspero|aspero/i;
// Modelo de Gemini para EDITAR: el más nuevo de la familia «pro … image» que vea la cuenta («Nano Banana Pro»); si no hay, el de imagen normal
let edicionGemini = null;
export async function modeloEdicionGemini(clave) {
  if (process.env.GEMINI_EDIT_MODEL) return process.env.GEMINI_EDIT_MODEL;
  if (edicionGemini) return edicionGemini;
  try {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': clave } });
    const j = await r.json().catch(() => ({}));
    const ids = (j.models || []).filter(m => (m.supportedGenerationMethods || ['generateContent']).includes('generateContent')).map(m => String(m.name || '').replace(/^models\//, '')).filter(n => /image/i.test(n) && !/imagen|embed|tts|veo/i.test(n));
    const orden = (a, b) => { const pv = (/preview|exp/i.test(a) ? 1 : 0) - (/preview|exp/i.test(b) ? 1 : 0); if (pv) return pv; const va = versionDe(a), vb = versionDe(b); for (let i = 0; i < Math.max(va.length, vb.length); i++) { const d = (vb[i] || 0) - (va[i] || 0); if (d) return d; } return b.localeCompare(a); };
    const pro = ids.filter(n => /pro/i.test(n) && !/lite/i.test(n)).sort(orden), resto = ids.filter(n => !/pro/i.test(n)).sort(orden);
    edicionGemini = pro[0] || resto[0] || null;
  } catch { /* se usa el de siempre */ }
  return edicionGemini || modelo();
}
// Modo «prueba barata»: el modelo de imagen rápido (flash) más nuevo, sin el «pro»; cuesta varias veces menos
let edicionGeminiEco = null;
async function modeloEcoGemini(clave) {
  if (process.env.GEMINI_EDIT_MODEL_ECO) return process.env.GEMINI_EDIT_MODEL_ECO;
  if (edicionGeminiEco) return edicionGeminiEco;
  try {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': clave } });
    const j = await r.json().catch(() => ({}));
    const ids = (j.models || []).map(m => String(m.name || '').replace(/^models\//, '')).filter(n => /flash/i.test(n) && /image/i.test(n) && !/pro|lite|imagen|embed|tts|veo/i.test(n));
    const orden = (a, b) => { const pv = (/preview|exp/i.test(a) ? 1 : 0) - (/preview|exp/i.test(b) ? 1 : 0); if (pv) return pv; const va = versionDe(a), vb = versionDe(b); for (let i = 0; i < Math.max(va.length, vb.length); i++) { const d = (vb[i] || 0) - (va[i] || 0); if (d) return d; } return a.localeCompare(b); };
    edicionGeminiEco = ids.sort(orden)[0] || null;
  } catch { /* se usa el normal */ }
  return edicionGeminiEco || modeloEdicionGemini(clave);
}
const PROPORCIONES = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const proporcionGemini = r => PROPORCIONES.map(p => { const [a, b] = p.split(':').map(Number); return { p, d: Math.abs(Math.log(a / b / r)) }; }).sort((x, y) => x.d - y.d)[0].p;
// Modo chat del editor: Claude conversa con el diseñador, mira la imagen y convierte lo que pide (con lo ya hablado) en una instrucción completa para el editor de imagen
// separa «RESPUESTA: … INSTRUCCION: …»; si la IA no respeta el formato, todo el texto vale como instrucción
function leeConversa(salida) {
  const i = salida.search(/INSTRUCCI[OÓ]N\s*\**\s*:/i);
  const limpia = t => t.replace(/^[\s*]*(RESPUESTA|INSTRUCCI[OÓ]N)\s*\**\s*:\**/i, '').replace(/[\s*]+$/, '').trim();
  if (i >= 0) return { respuesta: limpia(salida.slice(0, i)), instruccion: limpia(salida.slice(i)) };
  if (/^[\s*]*RESPUESTA/i.test(salida)) return { respuesta: limpia(salida), instruccion: '' };
  return { respuesta: 'Hecho.', instruccion: salida };
}
router.post('/conversa', async (req, res) => {
  try {
    const m = DATA_IMG.exec(String(req.body?.imagen || ''));
    const mensajes = (Array.isArray(req.body?.mensajes) ? req.body.mensajes : []).slice(-12).map(x => ({ role: x?.role === 'assistant' ? 'assistant' : 'user', content: String(x?.content || '').slice(0, 6000) })).filter(x => x.content);
    while (mensajes.length && mensajes[0].role !== 'user') mensajes.shift();
    if (!mensajes.length || mensajes[mensajes.length - 1].role !== 'user') return res.status(400).json({ error: 'Escribe qué quieres cambiar' });
    if (m) {
      const img64 = (await sharp(Buffer.from(m[2], 'base64')).resize({ width: 1400, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()).toString('base64');
      const u = mensajes[mensajes.length - 1];
      u.content = [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img64 } }, { type: 'text', text: u.content }];
    }
    const sistema = 'Eres director de arte de interiorismo y ayudas a un diseñador a retocar un render conversando con él, en español. La imagen adjunta es la versión ACTUAL. Tu trabajo: entender lo que quiere (teniendo en cuenta lo hablado antes) y escribir la instrucción que recibirá una IA de edición de imagen. La instrucción debe ser concreta y decidida: dónde exactamente (descríbelo según se ve en la imagen), qué cambia, materiales, texturas, luz y acabado realista, y qué se conserva. Empieza SIEMPRE por el cambio principal, nombrando qué hay ahora en esa zona y que hay que borrarlo y volver a dibujarlo entero (la IA de imagen tiende a dejarlo todo igual); lo que se conserva va al final y en una sola frase corta. Si el diseñador repite una petición o se queja de que no ha cambiado, sé mucho más radical que la vez anterior. Puedes proponer los detalles que hagan que quede como una fotografía de interiorismo, sin añadir objetos que no haya pedido. La IA de imagen no recuerda la conversación: la instrucción debe entenderse sola.' + (req.body?.panorama === true ? ' La imagen es un panorama 360° equirrectangular: las líneas curvas son normales.' : '') + ' Si da un código de color (NCS, RAL, Pantone; al dictar puede llegar partido, p. ej. «NCS 2005 y 50R» es NCS S 2005-Y50R), pon en la instrucción el código, el color descrito con palabras y su HEX aproximado. Contesta EXACTAMENTE con este formato, sin nada más:\nRESPUESTA: una o dos frases cortas y llanas al diseñador\nINSTRUCCION: la instrucción completa, máximo 3500 caracteres; si el diseñador ha escrito un encargo largo con varios puntos, recógelos TODOS con sus colores, medidas y prohibiciones, sin resumir ninguno\nSi el mensaje es solo una pregunta o falta un dato imprescindible, deja INSTRUCCION vacía y contéstale o pregúntale en RESPUESTA.';
    const rc = await callClaude({ system: sistema, maxTokens: 4000, messages: mensajes });
    const salida = (rc.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    if (!salida) { console.error('render-ia conversa: respuesta vacía', rc.stop_reason); return res.status(502).json({ error: 'La IA no ha contestado, prueba otra vez' }); }
    const { respuesta, instruccion } = leeConversa(salida);
    res.json({ respuesta: respuesta.slice(0, 600), instruccion: instruccion.slice(0, 5000) });
  } catch (e) { console.error('render-ia conversa:', e); res.status(500).json({ error: 'No se pudo conversar: ' + String(e.message || '').slice(0, 160) }); }
});
router.post('/editar', async (req, res) => {
  const motor = req.body?.motor === 'gemini' ? 'gemini' : 'openai';
  const clave = motor === 'gemini' ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY;
  if (!clave) return res.status(503).json({ error: motor === 'gemini' ? 'Falta la clave de Google en el servidor (variable GEMINI_API_KEY en Railway).' : 'Falta la clave de OpenAI en el servidor (variable OPENAI_API_KEY en Railway).' });
  try {
    const { imagen, mascara, instruccion, referencias, calidad: soloCalidad, altaResolucion, coherencia } = req.body || {};
    const eco = req.body?.economico === true;
    const m = DATA_IMG.exec(String(imagen || ''));
    if (!m) return res.status(400).json({ error: 'Falta la imagen (png, jpg o webp)' });
    const texto = String(instruccion || '').trim().slice(0, 6000);
    if (!texto) return res.status(400).json({ error: 'Escribe qué quieres cambiar' });
    const mk = /^data:image\/png;base64,(.+)$/.exec(String(mascara || ''));
    const refs = (Array.isArray(referencias) ? referencias : []).slice(0, 3).map(x => DATA_IMG.exec(String(x || ''))).filter(Boolean);
    // otras vistas del MISMO espacio (ya editadas): lo que cambió en ellas debe verse igual aquí cuando esa parte salga en la imagen
    const coh = (Array.isArray(coherencia) ? coherencia : []).slice(0, 3).map(x => DATA_IMG.exec(String(x || ''))).filter(Boolean);
    // imágenes de CONTEXTO (planta desde arriba, 360° entero en pequeño): solo para entender el espacio
    const ctx = (Array.isArray(req.body?.contexto) ? req.body.contexto : []).slice(0, 2).map(x => DATA_IMG.exec(String(x || ''))).filter(Boolean);
    let prompt = [
      'Eres un retocador profesional de renders de interiorismo. Edita la primera imagen aplicando SOLO este cambio: «' + texto + '».',
      req.body?.panorama === true ? 'IMPORTANTE: la primera imagen es un PANORAMA 360° EQUIRRECTANGULAR (proyección esférica, proporción 2:1), no una foto normal. Las líneas rectas del espacio (bordes de techo, tiras LED, marcos, rodapiés) se ven CURVAS por la proyección: es correcto y debe quedar igual; el borde izquierdo y el derecho son el mismo punto y deben seguir empalmando; la franja de arriba es el techo y la de abajo el suelo, estirados. Aplica el cambio pedido con DECISIÓN (que se note claramente, como en un render normal), siguiendo esa misma deformación esférica en cada zona, sin enderezar líneas, sin recortar y sin cambiar el encuadre ni la proporción.' : '',
      mk ? 'El cambio se limita a la zona marcada con la máscara: no toques nada fuera de ella.' : 'Aplica el cambio conservando todo lo demás.',
      'Mantén exactamente la composición, la perspectiva, la iluminación, los materiales y todos los elementos que no se mencionan.',
      refs.length ? 'Las imágenes adicionales son referencias de lo que hay que incorporar (' + refs.length + '): no las pegues tal cual, intégralas con la perspectiva, la escala, la luz y las sombras de la escena.' : '',
      ctx.length ? 'Después de la primera imagen' + (refs.length ? ' y de las referencias' : '') + ' van ' + ctx.length + ' imagen(es) de CONTEXTO del mismo espacio (una planta vista desde arriba y/o el panorama 360° entero en pequeño): sirven SOLO para que entiendas el espacio completo (qué hay en cada sitio, qué queda a la espalda y qué hay al otro lado de puertas y ventanas). No las copies ni cambies el encuadre de la primera imagen.' : '',
      PIDE_TEXTURA.test(texto)
        ? 'El usuario pide CAMBIAR la textura, la rugosidad o el acabado de una superficie: aplícalo de forma CLARA y VISIBLE (no sutil), de manera uniforme y realista en toda la superficie indicada, con relieve y microsombras coherentes con la luz de la imagen, conservando la geometría, el color base y todo lo demás. Esta petición tiene prioridad sobre cualquier regla de mantener las superficies lisas.'
        : 'Las paredes y techos de pintura lisa deben quedar perfectamente uniformes: sin manchas, nubes, «aguas», vetas, ruido ni textura añadida (un degradado suave de la luz sí es normal).',
      coh.length ? 'Las ÚLTIMAS ' + coh.length + ' imágenes adjuntas son OTRAS VISTAS del mismo espacio, ya con los cambios aprobados. La primera imagen debe quedar COHERENTE con ellas: (1) la misma iluminación (misma temperatura de color, misma intensidad y mismo efecto de los focos, las tiras LED y los halos), (2) los mismos colores y acabados de paredes, suelos, techos y materiales, (3) la misma decoración y los mismos objetos en las zonas que se vean también en esas vistas, y (4) las MISMAS MÁQUINAS: cada máquina o equipo que aparezca en alguna de esas vistas debe ser exactamente el mismo modelo (misma forma, color, acabado, detalles, rótulos y logotipos) cuando salga en la primera imagen. ORIENTACIÓN Y POSICIÓN: de las vistas de referencia toma SOLO el diseño, el color, los detalles y los rótulos de cada máquina; su posición, su orientación (hacia dónde mira), su escala y su perspectiva son las de la PRIMERA imagen y no se tocan. No gires, no espejes y no muevas ninguna máquina ni objeto. No inventes nada que no aparezca en la primera imagen ni en esas vistas. No copies su encuadre ni su composición: mantén el de la primera imagen.' : '',
      'RESPETA LA ILUMINACIÓN EXISTENTE: los focos y downlights, las tiras LED, las luces indirectas y su brillo, los halos, los reflejos y las sombras deben quedar exactamente como están (misma intensidad, misma posición, misma temperatura). No añadas, quites, apagues ni intensifiques ninguna luz, y no aclares ni oscurezcas la escena.',
      'No cambies la exposición, el contraste, la saturación ni el balance de color general de la imagen, salvo que el cambio pedido lo exija: el resto debe quedar con el mismo tono y brillo que la imagen original.',
      'El resultado debe parecer una fotografía real.',
    ].filter(Boolean).join(' ');
    // modo chat: la instrucción ya viene desarrollada y no se añaden las reglas que frenan los cambios
    const libre = req.body?.libre === true && !soloCalidad;
    if (libre) prompt = [
      'Edita la primera imagen, un render de interiorismo, para que quede como una fotografía real. Haz este cambio con decisión, que se note: «' + texto + '».',
      req.body?.panorama === true ? 'La primera imagen es un panorama 360° equirrectangular (2:1): conserva la proyección, las líneas curvas, el encuadre y que el borde izquierdo y derecho sigan empalmando.' : '',
      mk ? 'El cambio se limita a la zona marcada con la máscara.' : '',
      'Conserva el encuadre, la distribución y la forma del espacio.',
      refs.length ? 'Las imágenes adicionales son referencias de lo que hay que incorporar: intégralas con la perspectiva, la escala y la luz de la escena.' : '',
      coh.length ? 'Las ÚLTIMAS ' + coh.length + ' imágenes adjuntas son OTRAS VISTAS YA APROBADAS de este mismo espacio, desde otros puntos. Mandan en el acabado: copia de ellas el material y el color de paredes, techo y suelo, el color de los tapizados, el modelo y el color de las máquinas, la luz y lo que se ve al otro lado de los cristales. No copies su encuadre ni la posición de las cosas: eso lo marca la primera imagen.' : '',
    ].filter(Boolean).join(' ');
    const alta = altaResolucion === true && soloCalidad === true && !mk;
    let tamSalida = 'auto';
    if (alta) {
      const meta = await sharp(Buffer.from(m[2], 'base64')).metadata();
      const ratio = meta.width / meta.height;
      if (!Number.isFinite(ratio) || ratio < 1 / 3 || ratio > 3) return res.status(400).json({ error: 'La mejora admite proporciones entre 1:3 y 3:1.' });
      const lado = Math.min(3840, Math.floor(Math.sqrt(8294400 * Math.max(ratio, 1 / ratio)) / 16) * 16);
      const corto = Math.floor(lado / Math.max(ratio, 1 / ratio) / 16) * 16;
      tamSalida = ratio >= 1 ? lado + 'x' + corto : corto + 'x' + lado;
    }
    let modeloO = alta ? 'gpt-image-2' : process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2';
    let b64g = null;
    if (motor === 'gemini') {
      modeloO = eco ? await modeloEcoGemini(clave) : await modeloEdicionGemini(clave);
      const meta0 = await sharp(Buffer.from(m[2], 'base64')).metadata();
      const prop = proporcionGemini(meta0.width / meta0.height);
      // la zona marcada se le enseña como una imagen en blanco y negro (blanco = lo que se cambia); después, fuera de ella se vuelve a poner el original
      let mascaraBN = null;
      if (mk) { try { mascaraBN = (await sharp(Buffer.from(mk[1], 'base64')).ensureAlpha().extractChannel(3).negate().png().toBuffer()).toString('base64'); } catch { /* sin guía de zona */ } }
      const partes = [{ text: prompt + (mascaraBN ? ' La imagen en blanco y negro que va después del render indica la zona a cambiar (blanco = zona que cambia, negro = no se toca); no la dibujes en el resultado.' : '') + ' Devuelve la imagen editada completa, con el mismo encuadre y proporción.' }, { inlineData: { mimeType: m[1], data: m[2] } }];
      if (mascaraBN) partes.push({ inlineData: { mimeType: 'image/png', data: mascaraBN } });
      refs.concat(ctx, coh).forEach(x => partes.push({ inlineData: { mimeType: x[1], data: x[2] } }));
      const llamarG = async (cfg) => {
        const rg = await fetch(`${API}/models/${modeloO}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': clave }, body: JSON.stringify({ contents: [{ parts: partes }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(cfg ? { imageConfig: cfg } : {}) } }) });
        return { rg, jg: await rg.json().catch(() => ({})) };
      };
      let { rg, jg } = await llamarG({ aspectRatio: prop, imageSize: alta || req.body?.grande === true ? '4K' : eco ? '1K' : '2K' });
      if (!rg.ok && /imageConfig|imageSize|aspect|unknown name|invalid/i.test(JSON.stringify(jg?.error || {}))) ({ rg, jg } = await llamarG({ aspectRatio: prop }));
      if (!rg.ok && /imageConfig|aspect|unknown name|invalid/i.test(JSON.stringify(jg?.error || {}))) ({ rg, jg } = await llamarG(null));
      if (!rg.ok) { console.error('render-ia editar Gemini', rg.status, jg?.error?.message); edicionGemini = null; return res.status(502).json({ error: 'Gemini no ha podido editar la imagen' + (jg?.error?.message ? ': ' + String(jg.error.message).slice(0, 220) : '') }); }
      const ps = jg?.candidates?.[0]?.content?.parts || [], im = ps.find(p => p.inlineData?.data || p.inline_data?.data);
      if (!im) return res.status(502).json({ error: 'Gemini no ha devuelto ninguna imagen' + (ps.find(p => p.text)?.text ? ': ' + ps.find(p => p.text).text.slice(0, 200) : '') });
      b64g = (im.inlineData || im.inline_data).data;
      // A veces Gemini devuelve la misma imagen casi sin tocar: en modo chat se detecta y se repite UNA vez pidiéndolo con más decisión; se queda la que más cambia
      if (req.body?.libre === true && !soloCalidad && !mk && req.body?.panorama !== true) {
        try {
          const orig = Buffer.from(m[2], 'base64'), c1 = await cuantoCambia(orig, Buffer.from(b64g, 'base64'));
          if (c1 < 9.5) {
            partes.push({ text: 'ATENCIÓN: en el intento anterior devolviste la primera imagen prácticamente igual y no sirve. El cambio pedido tiene que verse a simple vista. Borra por completo lo que haya ahora en la zona que se pide cambiar y vuelve a dibujarla desde cero según la descripción, aunque quede muy distinta de como estaba. Fuera de esa zona, conserva el encuadre y la posición de las cosas.' });
            const { rg: r2, jg: j2 } = await llamarG({ aspectRatio: prop, imageSize: req.body?.grande === true ? '4K' : eco ? '1K' : '2K' });
            const im2 = r2.ok && (j2?.candidates?.[0]?.content?.parts || []).find(p => p.inlineData?.data || p.inline_data?.data);
            const d2 = im2 && (im2.inlineData || im2.inline_data).data, c2 = d2 ? await cuantoCambia(orig, Buffer.from(d2, 'base64')) : 0;
            console.log('render-ia editar Gemini: casi sin cambios (' + c1.toFixed(1) + '), repetido: ' + c2.toFixed(1));
            if (c2 > c1) b64g = d2;
          }
        } catch (e5) { console.error('render-ia editar (repetir):', e5.message); }
      }
    }
    const llamar = async ({ fidelidad = true, conRefs = true } = {}) => {
      const fd = new FormData();
      fd.append('model', modeloO); fd.append('prompt', prompt); fd.append('size', tamSalida); fd.append('quality', alta ? 'high' : eco ? 'medium' : process.env.OPENAI_IMAGE_QUALITY || 'high'); fd.append('n', '1');
      if (fidelidad && modeloO !== 'gpt-image-2') fd.append('input_fidelity', 'high');
      const usa = conRefs && (refs.length || coh.length);
      fd.append(usa ? 'image[]' : 'image', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), 'render.' + (m[1] === 'image/png' ? 'png' : 'jpg'));
      if (usa) { refs.forEach((x, i) => fd.append('image[]', new Blob([Buffer.from(x[2], 'base64')], { type: x[1] }), 'referencia' + (i + 1) + '.' + (x[1] === 'image/png' ? 'png' : 'jpg'))); ctx.forEach((x, i) => fd.append('image[]', new Blob([Buffer.from(x[2], 'base64')], { type: x[1] }), 'contexto' + (i + 1) + '.' + (x[1] === 'image/png' ? 'png' : 'jpg'))); coh.forEach((x, i) => fd.append('image[]', new Blob([Buffer.from(x[2], 'base64')], { type: x[1] }), 'vista' + (i + 1) + '.' + (x[1] === 'image/png' ? 'png' : 'jpg'))); }
      if (mk) fd.append('mask', new Blob([Buffer.from(mk[1], 'base64')], { type: 'image/png' }), 'mascara.png');
      const rr = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: 'Bearer ' + clave }, body: fd });
      return { rr, jj: await rr.json().catch(() => ({})) };
    };
    let { rr, jj } = b64g ? { rr: { ok: true }, jj: { data: [{ b64_json: b64g }] } } : await llamar();
    if (!rr.ok && !alta && !process.env.OPENAI_IMAGE_MODEL && /does not exist|model_not_found|do not have access|not found/i.test(JSON.stringify(jj?.error || {}))) {
      const lista = await modelosImagenOpenAI(clave).catch(() => []);
      if (lista.length && lista[0] !== modeloO) { modeloO = lista[0]; imagenOpenAI = modeloO; ({ rr, jj } = await llamar()); }
    }
    if (!rr.ok && /input_fidelity|unknown|unsupported/i.test(JSON.stringify(jj?.error || {}))) ({ rr, jj } = await llamar({ fidelidad: false }));
    if (!rr.ok && !b64g && modeloO === 'gpt-image-2' && !alta) { console.error('render-ia editar gpt-image-2', rr.status, jj?.error?.message); modeloO = imagenOpenAI || 'gpt-image-1'; ({ rr, jj } = await llamar()); } // si el nuevo no puede (p. ej. con máscara), se usa el anterior
    if (!rr.ok && (refs.length || coh.length)) ({ rr, jj } = await llamar({ fidelidad: false, conRefs: false })); // si no admite varias imágenes, se edita sin las referencias
    if (!rr.ok) { console.error('render-ia editar', rr.status, jj?.error?.message); return res.status(502).json({ error: 'ChatGPT no ha podido editar la imagen' + (jj?.error?.message ? ': ' + String(jj.error.message).slice(0, 220) : '') }); }
    const b64 = jj?.data?.[0]?.b64_json;
    if (!b64) return res.status(502).json({ error: 'OpenAI no ha devuelto ninguna imagen' });
    // Cada edición con IA vuelve a pintar toda la imagen y tiende a subir contraste y saturación; encadenando varias, el render se «quema».
    // Se compensa: el brillo, el contraste y el color medios del resultado se acercan a los de la imagen de entrada, salvo que el cambio pedido sea de luz.
    let salida = Buffer.from(b64, 'base64'), corregida = false;
    if (mk) {
      try { salida = await fueraDeMascaraOriginal(Buffer.from(m[2], 'base64'), salida, mk[1]); corregida = true; } catch (e4) { console.error('render-ia editar (máscara):', e4.message); }
    } else if (libre) {
      // modo chat: el resultado se deja tal cual lo genera la IA
    } else if (soloCalidad === true && !coh.length) {
      try { salida = await fusionaTono(Buffer.from(m[2], 'base64'), salida); corregida = true; } catch (e3) { console.error('render-ia editar (fusión de tono):', e3.message); }
    } else if (soloCalidad === true || !/luz|ilumin|brillo|oscur|clar[oa]|exposic|hora|noche|d[ií]a|atardecer|sol|sombra|c[aá]lid|fr[ií]o|tono|color|saturaci/i.test(texto)) {
      try {
        const base = Buffer.from(m[2], 'base64'), pequena = x => sharp(x).resize({ width: 600, withoutEnlargement: true }).removeAlpha();
        const [a0, b, ...rs] = await Promise.all([pequena(base).stats(), pequena(salida).stats(), ...coh.map(x => pequena(Buffer.from(x[2], 'base64')).stats())]);
        // con vistas de referencia, el objetivo de brillo y contraste es mitad la imagen original y mitad la media de esas vistas (misma iluminación en todas)
        const wc = rs.length ? 0.5 : 0, a = { channels: [0, 1, 2].map(c => ({ mean: a0.channels[c].mean * (1 - wc) + (rs.length ? rs.reduce((t, x) => t + x.channels[c].mean, 0) / rs.length : 0) * wc, stdev: a0.channels[c].stdev * (1 - wc) + (rs.length ? rs.reduce((t, x) => t + x.channels[c].stdev, 0) / rs.length : 0) * wc })) };
        const K_MEDIA = 0.85, K_CONTRASTE = 0.7, g = [], o = [];
        for (let c = 0; c < 3; c++) {
          const sd = Math.max(1, b.channels[c].stdev), ganancia = 1 + (Math.min(1.25, Math.max(0.8, a.channels[c].stdev / sd)) - 1) * K_CONTRASTE;
          const mediaObj = b.channels[c].mean + (a.channels[c].mean - b.channels[c].mean) * K_MEDIA;
          g.push(ganancia); o.push(mediaObj - ganancia * b.channels[c].mean);
        }
        salida = await sharp(salida).linear(g, o).png().toBuffer(); corregida = true;
      } catch (e2) { console.error('render-ia editar (corrección de tono):', e2.message); }
    }
    res.json({ imagen: 'data:image/png;base64,' + salida.toString('base64'), modelo: modeloO, corregida });
  } catch (e) {
    console.error('render-ia editar:', e);
    res.status(500).json({ error: 'No se pudo editar la imagen: ' + String(e.message || e).slice(0, 200) });
  }
});

// ── Motor «Fiel»: mejorador con control de creatividad (Replicate, clarity-upscaler). No vuelve a dibujar la imagen:
// mejora texturas, luz y nitidez sobre los mismos píxeles (sigue los bordes del render), así no se inventa objetos.
let versionFiel = null;
const MODELO_FIEL = process.env.REPLICATE_FIEL_MODEL || 'philz1337x/clarity-upscaler';
async function versionModeloFiel(token) {
  if (process.env.REPLICATE_FIEL_VERSION) return process.env.REPLICATE_FIEL_VERSION;
  if (versionFiel) return versionFiel;
  const r = await fetch('https://api.replicate.com/v1/models/' + MODELO_FIEL, { headers: { Authorization: 'Bearer ' + token } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.latest_version?.id) throw new Error('Replicate no encuentra el modelo ' + MODELO_FIEL + (j.detail ? ': ' + j.detail : ''));
  return (versionFiel = j.latest_version.id);
}
const CREATIVIDAD = { baja: { creativity: 0.2, resemblance: 1.2 }, media: { creativity: 0.35, resemblance: 0.85 }, alta: { creativity: 0.5, resemblance: 0.6 } };
router.post('/fiel', async (req, res) => {
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) return res.status(503).json({ error: 'Falta la clave de Replicate en el servidor (variable REPLICATE_API_TOKEN en Railway).' });
  try {
    const { imagen, instruccion, creatividad, escala } = req.body || {};
    const m = DATA_IMG.exec(String(imagen || ''));
    if (!m) return res.status(400).json({ error: 'Falta la imagen (png, jpg o webp)' });
    // la imagen se manda en JPEG de buena calidad (más ligera); como mucho 2048 px de lado
    const lado = req.body?.grande === true ? 4096 : 2048; // panorama entero para subirlo a 8K: se admite más grande
    const buf = await sharp(Buffer.from(m[2], 'base64')).resize({ width: lado, height: lado, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    const cfg = CREATIVIDAD[creatividad] || CREATIVIDAD.baja;
    let extra = String(instruccion || '').trim().slice(0, 600);
    // lo que escribe el usuario (en español) se traduce a etiquetas en inglés, que es lo que entiende este motor
    const deseo = String(req.body?.deseo || '').trim().slice(0, 400);
    if (deseo) {
      let en = deseo;
      try {
        const { callClaude } = await import('../utils/anthropic.js');
        const out = await callClaude({ system: 'Translate the user request about an interior render into short comma-separated English prompt tags for a Stable Diffusion upscaler. Output ONLY the tags, nothing else.', messages: [{ role: 'user', content: deseo }], maxTokens: 120 });
        en = (out.content || []).filter(b => b.type === 'text').map(b => b.text).join(' ').trim().replace(/\s+/g, ' ').slice(0, 300) || deseo;
      } catch (e) { console.error('render-ia fiel traducción', e.message); }
      extra = (extra ? extra + ', ' : '') + '(' + en + ':1.2)';
    }
    // si pide textura o rugosidad, se quitan las reglas de «paredes lisas y limpias» (chocan con lo pedido)
    const pideTex = !!deseo && PIDE_TEXTURA.test(deseo);
    if (pideTex) extra = extra.replace(/perfectly smooth clean uniform painted walls and ceiling,?\s*/i, '');
    // Replicate solo acepta bien imágenes pequeñas pegadas en la petición: si pesa más, se sube antes como archivo
    let imagenIn = 'data:image/jpeg;base64,' + buf.toString('base64');
    if (buf.length > 250000) {
      try {
        const fd = new FormData(); fd.append('content', new Blob([buf], { type: 'image/jpeg' }), 'cara.jpg');
        const up = await fetch('https://api.replicate.com/v1/files', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: fd });
        const ju = await up.json().catch(() => ({}));
        if (up.ok && ju.urls?.get) imagenIn = ju.urls.get; else console.error('render-ia fiel subida', up.status, ju.detail);
      } catch (e) { console.error('render-ia fiel subida', e.message); }
    }
    const input = {
      image: imagenIn,
      prompt: 'masterpiece, best quality, highres, photorealistic interior photography, realistic materials, fine detailed textures, matte surfaces where matte, natural soft light, sharp focus' + (extra ? ', ' + extra : ''),
      negative_prompt: '(worst quality, low quality, normal quality:2), cartoon, painting, illustration, blurry, deformed, extra objects, text, watermark, glossy, shiny, wet look, specular highlights, plastic look, oversaturated, stains, blotches, damp, mold, peeling paint, dirty walls, smooth blurry wood, plastic wood' + (pideTex ? '' : ', cracks, grunge, textured plain walls'),
      scale_factor: Math.max(1, Math.min(4, Number(escala) || 2)),
      dynamic: 5, sharpen: 0, output_format: 'jpg', num_inference_steps: 18,
      ...cfg,
    };
    const version = await versionModeloFiel(token);
    let r = await fetch('https://api.replicate.com/v1/predictions', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'wait=60' }, body: JSON.stringify({ version, input }) });
    let p = await r.json().catch(() => ({}));
    if (!r.ok) { versionFiel = null; return res.status(502).json({ error: 'Replicate: ' + String(p.detail || p.error || r.status).slice(0, 220) }); }
    const t0 = Date.now();
    while (p.status && !['succeeded', 'failed', 'canceled'].includes(p.status) && Date.now() - t0 < 280000) {
      await new Promise(ok => setTimeout(ok, 2500));
      r = await fetch(p.urls?.get || ('https://api.replicate.com/v1/predictions/' + p.id), { headers: { Authorization: 'Bearer ' + token } });
      p = await r.json().catch(() => ({}));
    }
    if (p.status !== 'succeeded') return res.status(502).json({ error: 'El motor Fiel no ha terminado: ' + String(p.error || p.status || 'tiempo agotado').slice(0, 220) });
    const url = Array.isArray(p.output) ? p.output[0] : p.output;
    if (!url) return res.status(502).json({ error: 'El motor Fiel no ha devuelto imagen' });
    const img = Buffer.from(await (await fetch(url)).arrayBuffer());
    const out = await sharp(img).jpeg({ quality: 92 }).toBuffer();
    res.json({ imagen: 'data:image/jpeg;base64,' + out.toString('base64'), segundos: p.metrics?.predict_time || null });
  } catch (e) {
    console.error('render-ia fiel', e);
    res.status(500).json({ error: 'No se pudo mejorar con el motor Fiel: ' + String(e.message || e).slice(0, 200) });
  }
});

export default router;
