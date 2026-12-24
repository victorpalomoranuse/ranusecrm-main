import { useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { MicButton } from './MicButton';

// Editor de post-producción con IA: se abre un render, se pinta con el pincel la zona que se quiere cambiar, se escribe qué cambiar (y si se quiere
// se suben o pegan imágenes de referencia) y ChatGPT cambia solo esa zona. Cada resultado es una versión nueva: se puede volver atrás, comparar con el
// original, seguir editando sobre él y guardar la que guste en la galería. Sin zona marcada, la instrucción se aplica a toda la imagen.
const ORO = '#c9a46c';
const carga = src => new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ko(new Error('No se pudo cargar la imagen')); i.src = src; });
// Solo lo que ha cambiado: la IA repinta TODA la imagen en cada edición y, encadenando cambios, se va manchando y perdiendo detalle.
// Se compara el resultado con la imagen anterior y solo se toma de la IA la zona que de verdad cambia (o la zona pintada);
// el resto se copia tal cual de la versión anterior a tamaño completo. Si cambia casi todo (p. ej. «hazlo de noche»), se deja el resultado entero.
const soloLoCambiado = (base, sal, W0, H0, pintura) => {
  const out = document.createElement('canvas'); out.width = W0; out.height = H0; const go = out.getContext('2d');
  const mk = document.createElement('canvas'); mk.width = W0; mk.height = H0; const gm = mk.getContext('2d');
  if (pintura) {
    gm.filter = 'blur(' + Math.max(2, Math.round(W0 / 600)) + 'px)'; gm.drawImage(pintura, 0, 0, W0, H0);
  } else {
    const w = 384, h = Math.max(8, Math.round(384 * H0 / W0));
    const lee = im => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.filter = 'blur(1.5px)'; g.drawImage(im, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const a = lee(base), b = lee(sal), n = w * h, med = [0, 0, 0];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) med[c] += (b[i * 4 + c] - a[i * 4 + c]) / n; // desvío global de color (se ignora: no es un cambio de objeto)
    let m = new Uint8Array(n), cambiados = 0;
    for (let i = 0; i < n; i++) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(b[i * 4 + c] - a[i * 4 + c] - med[c])); m[i] = d > 22 ? 1 : 0; cambiados += m[i]; }
    if (cambiados / n > 0.55) return null;
    for (let it = 0; it < 4; it++) { const m2 = m.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (m[y * w + x]) continue; if ((x > 0 && m[y * w + x - 1]) || (x < w - 1 && m[y * w + x + 1]) || (y > 0 && m[(y - 1) * w + x]) || (y < h - 1 && m[(y + 1) * w + x])) m2[y * w + x] = 1; } m = m2; } // se ensancha un poco la zona
    const pc = document.createElement('canvas'); pc.width = w; pc.height = h; const gp = pc.getContext('2d'), id = gp.createImageData(w, h);
    for (let i = 0; i < n; i++) id.data[i * 4 + 3] = m[i] ? 255 : 0;
    gp.putImageData(id, 0, 0);
    gm.filter = 'blur(' + Math.max(3, Math.round(W0 / 160)) + 'px)'; gm.drawImage(pc, 0, 0, W0, H0);
  }
  gm.filter = 'none'; gm.globalCompositeOperation = 'source-in'; gm.drawImage(sal, 0, 0, W0, H0);
  go.drawImage(base, 0, 0, W0, H0); go.drawImage(mk, 0, 0);
  return out.toDataURL('image/jpeg', 0.96);
};
// Zona pintada pequeña dentro de una imagen grande (p. ej. un panorama 8K): se recorta esa zona a resolución completa para la IA
// (que trabaja a ~1536 px) y luego se pega en su sitio, así lo editado no pierde detalle. null si la zona es casi toda la imagen.
const recorteZona = (pintura, W0, H0) => {
  const sw = 512, sh = Math.max(8, Math.round(512 * H0 / W0)), c = document.createElement('canvas'); c.width = sw; c.height = sh;
  const g = c.getContext('2d'); g.drawImage(pintura, 0, 0, sw, sh); const d = g.getImageData(0, 0, sw, sh).data;
  let x0 = sw, y0 = sh, x1 = -1, y1 = -1;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (d[(y * sw + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const kx = W0 / sw, ky = H0 / sh; let rx = x0 * kx, ry = y0 * ky, rw = (x1 - x0 + 1) * kx, rh = (y1 - y0 + 1) * ky;
  const mx = Math.max(rw * 0.35, W0 * 0.03), my = Math.max(rh * 0.35, H0 * 0.03); rx -= mx; ry -= my; rw += 2 * mx; rh += 2 * my; // margen: la IA ve el entorno
  const objetivo = rw / rh > 1.25 ? 1.5 : rw / rh < 0.8 ? 1 / 1.5 : 1; // se ensancha hasta un formato que admita la IA
  if (rw / rh < objetivo) { const n = rh * objetivo; rx -= (n - rw) / 2; rw = n; } else { const n = rw / objetivo; ry -= (n - rh) / 2; rh = n; }
  rw = Math.min(rw, W0); rh = Math.min(rh, H0); rx = Math.max(0, Math.min(W0 - rw, rx)); ry = Math.max(0, Math.min(H0 - rh, ry));
  if (rw * rh > W0 * H0 * 0.5 || Math.max(rw, rh) < 700) return null; // zona grande o imagen pequeña: se manda entera, como siempre
  return { x: Math.round(rx), y: Math.round(ry), w: Math.round(rw), h: Math.round(rh) };
};
const pegaRecorte = (base, sal, W0, H0, r, pintura) => {
  const out = document.createElement('canvas'); out.width = W0; out.height = H0; const go = out.getContext('2d');
  const mk = document.createElement('canvas'); mk.width = r.w; mk.height = r.h; const gm = mk.getContext('2d');
  const pk = pintura.width / W0; gm.filter = 'blur(' + Math.max(8, Math.round(r.w / 45)) + 'px)'; // borde muy suave: que no se note dónde acaba lo editado
  gm.drawImage(pintura, r.x * pk, r.y * pk, r.w * pk, r.h * pk, 0, 0, r.w, r.h);
  gm.filter = 'none'; gm.globalCompositeOperation = 'source-in'; gm.drawImage(sal, 0, 0, r.w, r.h);
  go.drawImage(base, 0, 0, W0, H0); go.drawImage(mk, r.x, r.y);
  return out.toDataURL('image/jpeg', 0.96);
};
const aDataUrl = (img, ancho, alto, tipo = 'image/png', calidad) => { const c = document.createElement('canvas'); c.width = ancho; c.height = alto; c.getContext('2d').drawImage(img, 0, 0, ancho, alto); return c.toDataURL(tipo, calidad); };
const leeArchivo = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(f); });

// Ajustes de imagen sin IA (gratis y al instante): brillo, contraste, saturación, temperatura, tinte, luces altas, sombras y viñeta, sobre los píxeles de la imagen
const AJ0 = { exp: 0, con: 1, sat: 1, temp: 0, tint: 0, luc: 0, som: 0, vig: 0, tono: '', tonoK: 1 };
const AJUSTES = [['exp', 'Brillo', -2, 2, 0.05], ['con', 'Contraste', 0.5, 1.8, 0.02], ['sat', 'Saturación', 0, 2, 0.02], ['temp', 'Temperatura (frío ↔ cálido)', -1, 1, 0.02], ['tint', 'Tinte (verde ↔ magenta)', -1, 1, 0.02], ['luc', 'Luces altas', -1, 1, 0.02], ['som', 'Sombras', -1, 1, 0.02], ['vig', 'Viñeta', 0, 1, 0.02]];
const PRESETS_AJ = [['Recuperar quemada', { con: 0.97, sat: 0.9, som: 0.1, luc: -0.1 }], ['Cálido', { temp: 0.35, sat: 1.08 }], ['Frío', { temp: -0.35 }], ['Más contraste', { con: 1.2, sat: 1.05 }], ['Levantar sombras', { som: 0.5, luc: -0.2 }], ['Mate', { con: 0.88, sat: 0.92, som: 0.25 }]];
// El brillo y los colores se aplican en luz lineal (como una cámara) y las luces altas se comprimen con un hombro suave en vez de cortarse: así subir el brillo no «quema» la imagen
const A_LIN = new Float32Array(256); for (let i = 0; i < 256; i++) { const v = i / 255; A_LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
const DE_LIN = new Float32Array(4097); for (let i = 0; i <= 4096; i++) { const v = i / 4096; DE_LIN[i] = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }
const hombro = v => (v <= 0.8 ? (v < 0 ? 0 : v) : 0.8 + 0.2 * (1 - Math.exp(-(v - 0.8) / 0.2)));
// Con máscara (zona pintada), los ajustes solo afectan a esa zona, con el borde suavizado. m = opacidad 0..1 de cada píxel
const alfaMascara = (lienzoEl, W, H) => { if (!lienzoEl || !lienzoEl.width) return null; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.filter = 'blur(' + Math.max(1, Math.round(W / 450)) + 'px)'; g.drawImage(lienzoEl, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data, m = new Float32Array(W * H); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255; return m; };
function procesaAjustes(d, W, H, a, m) {
  // cambio de color de la superficie: se pone el color elegido conservando la luz y las sombras de la imagen (como pintar encima sin tapar el relieve)
  const hx = /^#([0-9a-f]{6})$/i.exec(a.tono || ''), T = hx ? [parseInt(hx[1].slice(0, 2), 16) / 255, parseInt(hx[1].slice(2, 4), 16) / 255, parseInt(hx[1].slice(4, 6), 16) / 255] : null, Tl = T ? Math.max(0.04, 0.299 * T[0] + 0.587 * T[1] + 0.114 * T[2]) : 1, tk = a.tonoK == null ? 1 : a.tonoK;
  const ex = Math.pow(2, a.exp), cx = W / 2, cy = H / 2, rm = Math.hypot(cx, cy), cl = v => (v < 0 ? 0 : v > 1 ? 1 : v), mezcla = Math.max(0, Math.min(1, (ex - 1) * 2)), gam = v => DE_LIN[Math.min(4096, ((mezcla ? hombro(v) * mezcla + cl(v) * (1 - mezcla) : cl(v)) * 4096) | 0)]; // el hombro suave solo entra al subir el brillo: sin ajustes la imagen queda idéntica
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const mk = m ? m[p] : 1; if (mk < 0.004) continue;
    let r = A_LIN[d[i]] * ex, g = A_LIN[d[i + 1]] * ex, b = A_LIN[d[i + 2]] * ex;
    if (a.temp) { r *= 1 + 0.3 * a.temp; b *= 1 - 0.3 * a.temp; }
    if (a.tint) g *= 1 - 0.2 * a.tint;
    r = gam(r); g = gam(g); b = gam(b);
    if (a.som || a.luc) { const l0 = cl(0.299 * r + 0.587 * g + 0.114 * b), add = a.som * (1 - l0) * (1 - l0) * 0.35 + a.luc * l0 * l0 * 0.35; r += add; g += add; b += add; }
    if (a.con !== 1) { r = (r - 0.5) * a.con + 0.5; g = (g - 0.5) * a.con + 0.5; b = (b - 0.5) * a.con + 0.5; }
    if (a.sat !== 1) { const l = 0.299 * r + 0.587 * g + 0.114 * b; r = l + (r - l) * a.sat; g = l + (g - l) * a.sat; b = l + (b - l) * a.sat; }
    if (T) { const l = 0.299 * r + 0.587 * g + 0.114 * b, k = l / Tl; r += (cl(T[0] * k) - r) * tk; g += (cl(T[1] * k) - g) * tk; b += (cl(T[2] * k) - b) * tk; }
    if (a.vig) { const x = (p % W) - cx, y = ((p / W) | 0) - cy, t = cl((Math.hypot(x, y) / rm - 0.35) / 0.65), fv = 1 - a.vig * t * t; r *= fv; g *= fv; b *= fv; }
    if (mk >= 0.996) { d[i] = cl(r) * 255; d[i + 1] = cl(g) * 255; d[i + 2] = cl(b) * 255; } else { d[i] += (cl(r) * 255 - d[i]) * mk; d[i + 1] += (cl(g) * 255 - d[i + 1]) * mk; d[i + 2] += (cl(b) * 255 - d[i + 2]) * mk; }
  }
}
// lo que se le ha ido pidiendo a la IA hasta una versión (la primera es la imagen de partida)
const cambiosDe = versiones => versiones.slice(1).map(v => v.texto).filter(Boolean);

export default function EditorRender({ src, nombre, onCerrar, onGuardar, galeria = [], onElegir, renderInicial, onPublicar, onBorrar, panorama = false }) {
  const [historia, setHistoria] = useState([{ src: src + (src.startsWith('data:') ? '' : (src.includes('?') ? '&' : '?') + 'cors=1'), guardada: !!renderInicial, render: renderInicial || null }]);
  const [idx, setIdx] = useState(0);
  const [pincel, setPincel] = useState(36);
  const [borrando, setBorrando] = useState(false);
  const [texto, setTexto] = useState('');
  const [modoChat, setModoChat] = useState(!panorama);
  const [refs, setRefs] = useState([]);
  const [coh, setCoh] = useState([]); // vistas de la galería que se mandan como contexto del resto del espacio (ids)
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const [comparar, setComparar] = useState(false);
  // motor de IA: ChatGPT, Gemini (el Pro) o los dos a la vez para comparar (cada uno sale como una versión)
  const [motor, setMotor] = useState(() => { try { return localStorage.getItem('editorRenderMotor') || 'openai'; } catch { return 'openai'; } });
  const ponMotor = v => { setMotor(v); try { localStorage.setItem('editorRenderMotor', v); } catch { /* sin memoria */ } };
  const NOMBRE_MOTOR = { openai: 'ChatGPT', gemini: 'Gemini' };
  const [pintado, setPintado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [autoGuardar, setAutoGuardar] = useState(() => { try { return localStorage.getItem('editorRenderAuto') !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem('editorRenderAuto', autoGuardar ? '1' : '0'); } catch { /* sin almacenamiento */ } }, [autoGuardar]);
  const img = useRef(null), lienzo = useRef(null), dibujando = useRef(null), prev = useRef(null), pequena = useRef(null);
  const [aj, setAj] = useState(AJ0), [aplicandoAj, setAplicandoAj] = useState(false), [mv, setMv] = useState(0), [verMarca, setVerMarca] = useState(false), [gotero, setGotero] = useState(false), [tol, setTol] = useState(28);
  const ajActivo = Object.keys(AJ0).some(k => aj[k] !== AJ0[k]);

  const actual = historia[idx];
  const chat = actual.chat || [];
  const guardaConversacion = (mensajes, respuestaId) => {
    setHistoria(h => h.map((v, i) => i === idx ? { ...v, chat: mensajes, respuestaId } : v));
  };
  useEffect(() => {
    if (!ajActivo) return; let vivo = true;
    (async () => {
      if (pequena.current?.src !== actual.src) {
        const im = await carga(actual.src); if (!vivo) return;
        const k = Math.min(1, 1000 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        pequena.current = { src: actual.src, cv };
      }
      const { cv } = pequena.current, p = prev.current; if (!p || !vivo) return;
      p.width = cv.width; p.height = cv.height; const g = p.getContext('2d'); g.drawImage(cv, 0, 0);
      const id = g.getImageData(0, 0, p.width, p.height); procesaAjustes(id.data, p.width, p.height, pintado ? aj : { ...aj, tono: '' }, pintado ? alfaMascara(lienzo.current, p.width, p.height) : null); g.putImageData(id, 0, 0);
    })().catch(() => {});
    return () => { vivo = false; };
  }, [aj, actual.src, mv, pintado]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setAj(AJ0); }, [idx]);
  // aplicar los ajustes a la imagen completa: crea una versión nueva (sin gastar nada de OpenAI)
  const aplicarAjustes = async () => {
    setAplicandoAj(true); setError('');
    try {
      const im = await carga(actual.src), k = Math.min(1, 3840 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
      const g = cv.getContext('2d'); g.drawImage(im, 0, 0, cv.width, cv.height); const id = g.getImageData(0, 0, cv.width, cv.height); procesaAjustes(id.data, cv.width, cv.height, pintado ? aj : { ...aj, tono: '' }, pintado ? alfaMascara(lienzo.current, cv.width, cv.height) : null); g.putImageData(id, 0, 0);
      const url = cv.toDataURL('image/jpeg', 0.94), nombreAj = pintado ? 'Ajustes de la zona marcada' : 'Ajustes de imagen';
      setHistoria(h => [...h.slice(0, idx + 1), { src: url, guardada: false, texto: nombreAj }]); setIdx(idx + 1); setAj(AJ0);
      if (autoGuardar) { try { const rr = await onGuardar?.(url, (nombre || 'Render') + ' · v' + (idx + 2), cambiosDe([...historia.slice(0, idx + 1), { texto: nombreAj }])); if (rr) setHistoria(h => h.map((v, i) => (i === idx + 1 ? { ...v, guardada: true, render: rr } : v))); } catch { /* se puede guardar a mano */ } }
    } catch (e) { setError(e.message || 'No se pudieron aplicar los ajustes'); }
    setAplicandoAj(false);
  };
  // el lienzo de pintura tiene el tamaño real de la imagen
  const ajustaLienzo = () => { const i = img.current, c = lienzo.current; if (!i || !c || !i.naturalWidth) return; if (c.width !== i.naturalWidth || c.height !== i.naturalHeight) { c.width = i.naturalWidth; c.height = i.naturalHeight; } };
  // Invertir: lo pintado pasa a ser lo protegido (se queda idéntico) y todo lo demás pasa a ser la zona que se edita
  const invertirMascara = () => { ajustaLienzo(); const c = lienzo.current; if (!c || !c.width) return; const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; t.getContext('2d').drawImage(c, 0, 0); const g = c.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, c.width, c.height); g.fillStyle = '#ff3b3b'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(t, 0, 0); g.globalCompositeOperation = 'source-over'; setPintado(true); setMv(x => x + 1); };
  const limpiaMascara = () => { const c = lienzo.current; if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height); setPintado(false); setMv(x => x + 1); };
  useEffect(() => { limpiaMascara(); }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const punto = e => { const c = lienzo.current, r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height, c.width / r.width]; };
  const trazo = (a, b, k) => {
    const c = lienzo.current, g = c.getContext('2d');
    g.globalCompositeOperation = borrando ? 'destination-out' : 'source-over'; g.strokeStyle = '#ff3b3b'; g.fillStyle = '#ff3b3b'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = pincel * k;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    if (a[0] === b[0] && a[1] === b[1]) { g.beginPath(); g.arc(b[0], b[1], (pincel * k) / 2, 0, Math.PI * 2); g.fill(); }
  };
  // Gotero: al pulsar sobre una superficie se selecciona todo ese material (zona continua de color parecido, siguiendo los degradados de luz)
  const seleccionaMaterial = e => {
    const im = img.current, c = lienzo.current; if (!im || !c || !im.naturalWidth) return; ajustaLienzo(); setError('');
    const k = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
    const wc = document.createElement('canvas'); wc.width = w; wc.height = h; const g = wc.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, w, h);
    let d; try { d = g.getImageData(0, 0, w, h).data; } catch { setError('El navegador no deja leer esta imagen para el gotero. Recarga la página e inténtalo otra vez.'); return; }
    const rc = c.getBoundingClientRect(), sx = Math.min(w - 1, Math.max(0, Math.floor(((e.clientX - rc.left) / rc.width) * w))), sy = Math.min(h - 1, Math.max(0, Math.floor(((e.clientY - rc.top) / rc.height) * h)));
    let sr = 0, sg = 0, sb = 0, n = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = Math.min(w - 1, Math.max(0, sx + dx)), y = Math.min(h - 1, Math.max(0, sy + dy)), i = (y * w + x) * 4; sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++; }
    sr /= n; sg /= n; sb /= n;
    const paso = Math.max(4, tol * 0.28), tope = tol * 1.6, vis = new Uint8Array(w * h), sel = new Uint8Array(w * h), pila = [sy * w + sx]; vis[pila[0]] = 1; let cuenta = 0;
    while (pila.length) {
      const p = pila.pop(); sel[p] = 1; cuenta++; const x = p % w, y = (p / w) | 0, i = p * 4;
      const vecinos = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of vecinos) { if (q < 0 || vis[q]) continue; vis[q] = 1; const j = q * 4; if (Math.hypot(d[j] - d[i], d[j + 1] - d[i + 1], d[j + 2] - d[i + 2]) <= paso && Math.hypot(d[j] - sr, d[j + 1] - sg, d[j + 2] - sb) <= tope) pila.push(q); }
    }
    if (cuenta < 20) { setError('No se ha podido seleccionar esa zona. Sube la tolerancia o pulsa en otro punto de la superficie.'); return; }
    const mc = document.createElement('canvas'); mc.width = w; mc.height = h; const mg = mc.getContext('2d'), id = mg.createImageData(w, h);
    for (let p = 0; p < w * h; p++) if (sel[p]) { id.data[p * 4] = 255; id.data[p * 4 + 1] = 59; id.data[p * 4 + 2] = 59; id.data[p * 4 + 3] = 255; }
    mg.putImageData(id, 0, 0);
    const lg = c.getContext('2d'); lg.globalCompositeOperation = borrando ? 'destination-out' : 'source-over'; lg.imageSmoothingEnabled = true; lg.drawImage(mc, 0, 0, c.width, c.height);
    if (!borrando) setPintado(true); setMv(x => x + 1);
  };
  const abajo = e => { if (trabajando) return; if (gotero) { seleccionaMaterial(e); return; } ajustaLienzo(); e.currentTarget.setPointerCapture(e.pointerId); const p = punto(e); dibujando.current = p; trazo(p, p, p[2]); if (!borrando) setPintado(true); };
  const mueve = e => { if (!dibujando.current) return; const p = punto(e); trazo(dibujando.current, p, p[2]); dibujando.current = p; };
  const arriba = () => { if (dibujando.current) setMv(x => x + 1); dibujando.current = null; };

  const anadirRefs = async fs => {
    const lista = Array.from(fs || []).filter(f => String(f.type).startsWith('image')).slice(0, 3 - refs.length);
    const nuevas = [];
    for (const f of lista) { try { const u = await leeArchivo(f), i = await carga(u), k = Math.min(1, 1024 / Math.max(i.naturalWidth, i.naturalHeight)); nuevas.push(aDataUrl(i, Math.round(i.naturalWidth * k), Math.round(i.naturalHeight * k), 'image/jpeg', 0.9)); } catch { /* imagen no válida */ } }
    if (nuevas.length) setRefs(a => [...a, ...nuevas].slice(0, 3));
  };
  useEffect(() => {
    const pega = e => { const fs = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/')); if (fs.length) { e.preventDefault(); anadirRefs(fs); } };
    window.addEventListener('paste', pega); return () => window.removeEventListener('paste', pega);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // «Mejorar calidad»: regenera la imagen igual (sin zona, sin referencias) pidiendo solo más definición y limpieza
  const TEXTO_CALIDAD = 'Regenera esta misma imagen en la máxima calidad SIN cambiar absolutamente nada: mismos objetos, composición, encuadre, colores y exactamente la misma iluminación (focos, tiras LED, brillos y sombras idénticos, sin aclarar ni oscurecer). Solo mejora la definición: elimina ruido, manchas, «aguas», bandas y artefactos de compresión, afila los bordes y deja las superficies lisas perfectamente uniformes.';
  const TEXTO_COHERENTE = 'Mejora esta imagen en calidad, nitidez y limpieza SIN añadir objetos nuevos ni cambiar el encuadre, y hazla coherente con las otras vistas adjuntas del mismo espacio: misma iluminación y color, misma decoración y exactamente las mismas máquinas (mismo modelo, forma, color, detalles y rótulos) en lo que se vea también en esas vistas.';
  // «Igualar a la vista elegida»: un clic, sin escribir. Esta imagen es el mismo espacio visto desde otro punto: cada elemento toma el acabado que ya tiene en la vista aprobada
  const TEXTO_IGUALAR = 'La primera imagen es un render 3D en bruto de un espacio. Las otras imágenes adjuntas son OTRAS VISTAS DEL MISMO ESPACIO, ya terminadas con su acabado final. Convierte la primera en una fotografía real con exactamente el mismo acabado: identifica cada elemento de la primera imagen (suelo, paredes, techo, puertas, cortinas, paneles, tiras de luz, máquinas, decoración) y dale el mismo material, color, textura y luz que ese mismo elemento tiene en las vistas de referencia. Si un elemento no aparece en las referencias, deduce su acabado de los materiales de al lado, sin cambiar su naturaleza (unas cortinas siguen siendo de tela, un suelo gris sigue siendo gris, una pared lisa sigue siendo lisa). Mantén EXACTAMENTE la geometría, el encuadre y la posición de todo lo de la primera imagen: no añadas, quites ni muevas nada. Misma iluminación, misma temperatura de color y mismo ambiente que las referencias.';
  const aplicar = async (fijo) => {
    const calidadSola = typeof fijo === 'string', forzado = fijo && typeof fijo === 'object' && typeof fijo.texto === 'string' ? fijo.texto : null, instr = (calidadSola ? fijo : forzado ?? texto).trim();
    if (!instr) { setError('Escribe qué quieres cambiar.'); return; }
    setError(''); setTrabajando(true);
    try {
      const libre = modoChat && !calidadSola && forzado === null;
      const directo = libre && !pintado && !panorama && motor === 'openai';
      const base = await carga(actual.src), W0 = base.naturalWidth, H0 = base.naturalHeight, asp = W0 / H0;
      // OpenAI trabaja con 1536×1024, 1024×1536 o 1024×1024: se ajusta el formato (con un estirado leve que luego se deshace)
      const altaResolucion = calidadSola && !pintado;
      const kEntrada = Math.min(1, 3840 / Math.max(W0, H0));
      let rec = null; try { rec = !calidadSola && pintado ? recorteZona(lienzo.current, W0, H0) : null; } catch { rec = null; }
      const aspE = rec ? rec.w / rec.h : asp;
      const [tw, th] = altaResolucion ? [Math.round(W0 * kEntrada), Math.round(H0 * kEntrada)] : aspE > 1.25 ? [1536, 1024] : aspE < 0.8 ? [1024, 1536] : [1024, 1024];
      let imagen;
      if (rec) { const c = document.createElement('canvas'); c.width = tw; c.height = th; c.getContext('2d').drawImage(base, rec.x, rec.y, rec.w, rec.h, 0, 0, tw, th); imagen = c.toDataURL('image/png'); }
      else if (!directo) imagen = aDataUrl(base, tw, th);
      let mascara;
      if (pintado) {
        const mk = document.createElement('canvas'); mk.width = tw; mk.height = th; const g = mk.getContext('2d');
        g.fillStyle = '#000'; g.fillRect(0, 0, tw, th); g.globalCompositeOperation = 'destination-out';
        if (rec) { const pk = lienzo.current.width / W0; g.drawImage(lienzo.current, rec.x * pk, rec.y * pk, rec.w * pk, rec.h * pk, 0, 0, tw, th); }
        else g.drawImage(lienzo.current, 0, 0, tw, th);
        mascara = mk.toDataURL('image/png');
      }
      // Gemini sí admite el formato real de la imagen: sin zona pintada se le manda sin estirar y con más detalle
      let imagenGemini = null;
      if (!pintado && !altaResolucion && !directo) { const k = Math.min(1, 2048 / Math.max(W0, H0)); imagenGemini = aDataUrl(base, Math.round(W0 * k), Math.round(H0 * k), 'image/jpeg', 0.95); }
      let coherencia = [];
      if (coh.length) {
        for (const gid of coh) { const g = galeria.find(x => x.id === gid); if (!g) continue; try { const u = g.url || g.thumb, im = await carga(u + (String(u).includes('?') ? '&' : '?') + 'cors=1'), k = Math.min(1, 1024 / Math.max(im.naturalWidth, im.naturalHeight)); coherencia.push(aDataUrl(im, Math.round(im.naturalWidth * k), Math.round(im.naturalHeight * k), 'image/jpeg', 0.9)); } catch { if (directo) throw new Error('No se pudo cargar la vista de referencia «' + (g.nombre || 'Render') + '».'); } }
      }
      let orden = instr, charla = null, respuesta = null;
      if (directo) {
        const k = Math.min(1, 2560 / Math.max(W0, H0));
        const render = aDataUrl(base, Math.max(1, Math.round(W0 * k)), Math.max(1, Math.round(H0 * k)), 'image/jpeg', 0.96);
        const { data } = await api.post('/estudio-ideas/chat', {
          motor: 'openai', postproduccion: true, texto: instr, imagenes: [render, ...refs, ...coherencia],
          numeroReferencias: refs.length, previousResponseId: actual.respuestaId,
          historial: chat.slice(-12).map(m => ({ rol: m.role === 'assistant' ? 'ia' : 'usuario', texto: m.content })),
        }, { timeout: 290000 });
        const imagenEditada = data.imagenes?.[0];
        const contestacion = data.texto || (imagenEditada ? 'He preparado una versión nueva.' : '');
        if (!contestacion) throw new Error('ChatGPT no devolvió un resultado.');
        charla = [...chat, { role: 'user', content: instr }, { role: 'assistant', content: contestacion }];
        if (!imagenEditada) { guardaConversacion(charla, data.id); setTexto(''); return; }
        respuesta = { url: imagenEditada, mo: 'openai', respuestaId: data.id };
      } else if (libre) {
        charla = [...chat, { role: 'user', content: instr }];
        const k = Math.min(1, 1400 / Math.max(W0, H0));
        const c = await api.post('/render-ia/conversa', { imagen: aDataUrl(base, Math.round(W0 * k), Math.round(H0 * k), 'image/jpeg', 0.85), mensajes: charla, panorama }, { timeout: 90000 });
        orden = c.data.instruccion;
        charla = [...charla, { role: 'assistant', content: c.data.respuesta || 'Hecho.' }];
        if (!orden) { guardaConversacion(charla); setTexto(''); return; }
      }
      const motores = motor === 'ambos' ? ['openai', 'gemini'] : [motor];
      const resultados = respuesta ? [respuesta] : await Promise.all(motores.map(async mo => {
        try {
          const r = await api.post('/render-ia/editar', { imagen: mo === 'gemini' && imagenGemini ? imagenGemini : imagen, mascara, instruccion: orden, libre, grande: libre && panorama && !rec, referencias: calidadSola ? [] : refs, calidad: calidadSola, altaResolucion, coherencia, motor: mo, panorama: panorama && !rec }, { timeout: 280000 });
          const sal = await carga(r.data.imagen);
          // Gemini puede devolver otra proporción o tamaño: siempre se vuelve al tamaño del original
          let url = null;
          if (rec) { url = pegaRecorte(base, sal, W0, H0, rec, lienzo.current); }
          // en un panorama sin zona pintada no se mezcla con la anterior: si la IA mueve algo un poco, se verían las dos versiones superpuestas
          if (!url && !calidadSola && !((panorama || libre) && !pintado)) { try { url = soloLoCambiado(base, sal, W0, H0, pintado ? lienzo.current : null); } catch { /* imagen sin permiso de lectura: se usa entera */ } }
          if (!url) url = altaResolucion && mo === 'openai' ? r.data.imagen : aDataUrl(sal, W0, H0, 'image/jpeg', 0.95);
          return { url, mo };
        } catch (e) { return { error: NOMBRE_MOTOR[mo] + ': ' + (e.response?.data?.error || e.message || 'no se pudo editar') }; }
      }));
      const bien = resultados.filter(x => x.url), fallos = resultados.filter(x => x.error).map(x => x.error);
      if (fallos.length) setError(fallos.join(' · '));
      if (bien.length) {
        const nuevas = bien.map(x => ({ src: x.url, guardada: false, chat: charla || [], respuestaId: x.respuestaId, texto: (calidadSola ? 'Mejora de calidad' : instr) + ' · ' + NOMBRE_MOTOR[x.mo] }));
        setHistoria(h => [...h.slice(0, idx + 1), ...nuevas]); setIdx(idx + nuevas.length);
        if (!calidadSola) { setTexto(''); setRefs([]); }
        if (autoGuardar) {
          for (let k = 0; k < nuevas.length; k++) {
            try { const rr = await onGuardar?.(nuevas[k].src, (nombre || 'Render') + ' · v' + (idx + 2 + k) + ' · ' + NOMBRE_MOTOR[bien[k].mo], cambiosDe([...historia.slice(0, idx + 1), nuevas[k]])); if (rr) setHistoria(h => h.map((v, i) => (i === idx + 1 + k ? { ...v, guardada: true, render: rr } : v))); } catch { /* se puede guardar a mano */ }
          }
        }
      }
    } catch (e) { setError(e.response?.data?.error || e.message || 'No se pudo editar la imagen'); }
    finally { setTrabajando(false); }
  };
  // Panoramas: la versión actual se sube a 8K con el motor Fiel (Replicate): no redibuja, solo amplía y pule (texturas y nitidez)
  const subir8k = async (creatividad = 'baja') => {
    setError(''); setTrabajando(true);
    try {
      let base = await carga(actual.src), n = idx;
      // Fiel no puede añadir ni cambiar cosas: si se ha escrito algo, primero lo aplica la IA de edición y después se sube a 8K el resultado
      const pedido = creatividad !== 'baja' ? texto.trim() : '';
      if (pedido) {
        const mo = motor === 'openai' ? 'openai' : 'gemini';
        const e = await api.post('/render-ia/editar', { imagen: aDataUrl(base, mo === 'openai' ? 1536 : 2048, 1024), instruccion: pedido, libre: true, grande: true, panorama: true, motor: mo }, { timeout: 280000 });
        const editada = aDataUrl(await carga(e.data.imagen), 4096, 2048, 'image/jpeg', 0.94), paso = { src: editada, guardada: false, texto: pedido.slice(0, 60) + ' · ' + NOMBRE_MOTOR[mo] };
        // queda como versión propia: si luego falla la subida a 8K, el cambio no se pierde
        setHistoria(h => [...h.slice(0, idx + 1), paso]); setIdx(idx + 1); setTexto('');
        n = idx + 1; base = await carga(editada);
      }
      const W = Math.min(4096, base.naturalWidth), H = Math.round(W / 2);
      const r = await api.post('/render-ia/fiel', { imagen: aDataUrl(base, W, H, 'image/jpeg', 0.92), instruccion: creatividad === 'baja' ? '' : 'photorealistic gym interior, real materials, matte finishes, perfectly smooth clean uniform painted walls and ceiling, but keep every wood grain, stone, fabric and metal texture sharp and detailed, soft diffuse realistic lighting', creatividad, escala: Math.min(4, Math.ceil(8192 / W)), grande: true }, { timeout: 300000 });
      const sal = await carga(r.data.imagen), url = aDataUrl(sal, 8192, 4096, 'image/jpeg', 0.93);
      const nueva = { src: url, guardada: false, texto: creatividad === 'baja' ? 'Subida a 8K · Fiel' : 'Subida a 8K · Fiel + realismo' + (pedido ? ' · ' + pedido.slice(0, 40) : '') };
      setHistoria(h => [...h.slice(0, n + 1), nueva]); setIdx(n + 1);
      if (autoGuardar) { try { const rr = await onGuardar?.(url, (nombre || 'Panorama') + ' · 8K Fiel', cambiosDe([...historia.slice(0, n + 1), { texto: '8K Fiel' }])); if (rr) setHistoria(h => h.map((v, i) => (i === n + 1 ? { ...v, guardada: true, render: rr } : v))); } catch { /* se puede guardar a mano */ } }
    } catch (e) { setError('No se pudo subir a 8K: ' + (e.response?.data?.error || e.message || 'error')); }
    setTrabajando(false);
  };
  const guardar = async () => {
    setGuardando(true);
    let rr = null;
    try { rr = await onGuardar?.(actual.src, (nombre || 'Render') + ' · v' + (idx + 1), cambiosDe(historia.slice(0, idx + 1))); if (rr) setHistoria(h => h.map((v, i) => (i === idx ? { ...v, guardada: true, render: rr } : v))); } catch { setError('No se pudo guardar'); }
    setGuardando(false);
    return rr;
  };
  // publicar en la historia del cliente: la versión que se ve se guarda primero en la galería (si no lo estaba) y se abre el cuadro de publicación
  const publicar = async () => { const rr = actual.render || (await guardar()); if (rr) onPublicar?.(rr); else setError('Primero hay que guardar la versión en la galería'); };

  const boton = { background: '#2c2824', color: '#fff', border: '1px solid #4a443f', borderRadius: 6, padding: '6px 12px', cursor: 'pointer', fontSize: 13 };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, background: '#141210', color: '#fff', display: 'flex', flexDirection: 'column', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', borderBottom: '1px solid #2b2724' }}>
        <b>✏️ Editor de render con IA</b><span style={{ opacity: 0.6, fontSize: 12 }}>{nombre}</span>
        <span style={{ flex: 1 }} />
        <button style={boton} disabled={idx === 0} onClick={() => setIdx(idx - 1)} title="Versión anterior">↶</button>
        <span style={{ fontSize: 12, opacity: 0.8 }}>v{idx + 1} de {historia.length}</span>
        <button style={boton} disabled={idx >= historia.length - 1} onClick={() => setIdx(idx + 1)} title="Versión siguiente">↷</button>
        <button style={{ ...boton, ...(comparar ? { background: ORO, color: '#000' } : {}) }} disabled={idx === 0} onPointerDown={() => setComparar(true)} onPointerUp={() => setComparar(false)} onPointerLeave={() => setComparar(false)} title="Mantén pulsado para ver el original">Ver original</button>
        <a style={{ ...boton, textDecoration: 'none' }} href={actual.src} download={(nombre || 'render') + '-v' + (idx + 1) + '.jpg'} onClick={async e => { // imagen de otro dominio: «download» se ignora, así que se baja como archivo
          if (actual.src.startsWith('data:')) return; e.preventDefault();
          try { const b = await (await fetch(actual.src)).blob(), u = URL.createObjectURL(b), l = document.createElement('a'); l.href = u; l.download = String(nombre || 'render').replace(/[\\/:*?"<>|]+/g, '-') + '-v' + (idx + 1) + '.jpg'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
          catch { window.open(actual.src, '_blank'); }
        }}>Descargar</a>
        <button style={{ ...boton, background: actual.guardada ? '#2a6b3a' : '#8c8076' }} disabled={guardando || actual.guardada} onClick={guardar}>{actual.guardada ? 'Guardada ✓' : '⭐ Guardar en la galería'}</button>
        {onPublicar && <button style={{ ...boton, background: '#2f5f8a' }} disabled={guardando || trabajando} onClick={publicar} title="Publica esta versión en la distribución del cliente, sin descargarla">📌 Publicar en la distribución</button>}
        <button style={boton} onClick={onCerrar}>Cerrar</button>
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 14, minWidth: 0, overflow: 'auto' }}>
          <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
            <img ref={img} src={comparar ? historia[0].src : actual.src} alt="" crossOrigin="anonymous" onLoad={ajustaLienzo} draggable={false} style={{ maxWidth: 'calc(100vw - 360px)', maxHeight: 'calc(100vh - 150px)', display: 'block', borderRadius: 4, userSelect: 'none' }} />
            <canvas ref={prev} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', display: ajActivo && !comparar ? 'block' : 'none', borderRadius: 4 }} />
            <canvas ref={lienzo} onPointerDown={abajo} onPointerMove={mueve} onPointerUp={arriba} onPointerCancel={arriba}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: comparar || (!verMarca && ajActivo) ? 0 : 0.5, cursor: trabajando ? 'wait' : gotero ? 'cell' : 'crosshair', touchAction: 'none' }} />
            {trabajando && <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'grid', placeItems: 'center', lineHeight: 1.4, fontSize: 15 }}>{motor === 'ambos' ? 'ChatGPT y Gemini están editando' : NOMBRE_MOTOR[motor] + ' está editando'}… (puede tardar un minuto)</div>}
          </div>
        </div>
        {galeria.length > 0 && (
          <div style={{ borderTop: '1px solid #2b2724', padding: '6px 12px 8px', flex: '0 0 auto' }}>
            <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 4 }}>🖼 Galería de renders de este plano · pulsa uno para editarlo</div>
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
              {galeria.map(g => (
                <div key={g.id} style={{ position: 'relative', flex: '0 0 auto', lineHeight: 0 }}>
                  <img src={g.thumb || g.url} alt={g.nombre} title={g.nombre} onClick={() => { if (!trabajando) onElegir?.(g); }} style={{ height: 62, borderRadius: 4, cursor: 'pointer', outline: src.startsWith(g.url) ? '2px solid ' + ORO : 'none' }} />
                  {onBorrar && <span onClick={async e => { e.stopPropagation(); if (trabajando) return; if (window.confirm('¿Borrar «' + (g.nombre || 'esta versión') + '» de la galería?' + (src.startsWith(g.url) ? ' Es la imagen que estás editando: seguirás viéndola aquí, pero ya no estará guardada en la galería.' : ''))) { try { await onBorrar(g); } catch { setError('No se pudo borrar'); } } }} title="Borrar de la galería" style={{ position: 'absolute', top: 2, right: 2, background: 'rgba(122,43,43,0.92)', color: '#fff', borderRadius: 9, width: 18, height: 18, display: 'grid', placeItems: 'center', fontSize: 11, lineHeight: 1, cursor: 'pointer' }}>✕</span>}
                </div>
              ))}
            </div>
          </div>
        )}
        </div>
        <div style={{ width: 310, borderLeft: '1px solid #2b2724', padding: 12, overflowY: 'auto', fontSize: 13 }}>
          <details style={{ marginBottom: 12, background: '#1d1a17', borderRadius: 8, padding: '8px 10px' }} open>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>🎚 Ajustes de imagen <span style={{ fontWeight: 400, opacity: 0.6, fontSize: 11 }}>· sin IA, gratis</span></summary>
            <div style={{ fontSize: 11, margin: '6px 0 0', color: pintado ? '#8fd19e' : '#9a9a9a' }}>{pintado ? '✔ Solo se ajusta la zona que has pintado en rojo.' : 'Sin zona pintada, se ajusta toda la imagen. Pinta una superficie abajo (paso 1) para ajustar solo esa.'}</div>
            {pintado && <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, marginTop: 4, cursor: 'pointer' }}><input type="checkbox" checked={verMarca} onChange={e => setVerMarca(e.target.checked)} /> Ver la marca roja mientras ajusto</label>}
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', margin: '8px 0' }}>
              {PRESETS_AJ.map(([n, p]) => <button key={n} style={{ ...boton, padding: '2px 8px', fontSize: 11 }} onClick={() => setAj({ ...AJ0, ...p })}>{n}</button>)}
            </div>
            {AJUSTES.map(([k, n, mn, mx, st]) => (
              <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, fontSize: 12 }}>
                <span style={{ width: 112, opacity: 0.8 }}>{n}</span>
                <input type="range" min={mn} max={mx} step={st} value={aj[k]} onChange={e => setAj(a => ({ ...a, [k]: parseFloat(e.target.value) }))} onDoubleClick={() => setAj(a => ({ ...a, [k]: AJ0[k] }))} style={{ flex: 1 }} title="Doble clic para volver a 0" />
              </label>
            ))}
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #2b2724' }}>
              <div style={{ fontSize: 12, marginBottom: 4, opacity: 0.85 }}>🎨 Cambiar el color de la zona seleccionada</div>
              {!pintado && <div style={{ fontSize: 11, color: '#e0b25a', marginBottom: 4 }}>Primero elige la superficie con el gotero (o píntala con el pincel). El color solo se aplica a la zona elegida.</div>}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="color" value={aj.tono || '#6b6159'} onChange={e => setAj(a => ({ ...a, tono: e.target.value }))} style={{ width: 46, height: 28, padding: 0, border: '1px solid #4a443f', borderRadius: 4, background: 'none', cursor: 'pointer' }} title="Elige el color" />
                <input type="range" min="0.1" max="1" step="0.05" value={aj.tonoK} onChange={e => setAj(a => ({ ...a, tonoK: parseFloat(e.target.value), tono: a.tono || '#6b6159' }))} style={{ flex: 1 }} title="Intensidad del color" />
                <button style={{ ...boton, padding: '2px 8px', fontSize: 11 }} disabled={!aj.tono} onClick={() => setAj(a => ({ ...a, tono: '', tonoK: 1 }))}>Quitar</button>
              </div>
              <div style={{ opacity: 0.5, fontSize: 11, marginTop: 3 }}>Mantiene las luces y sombras de la superficie: solo cambia el color.</div>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <button style={{ ...boton, flex: 1, fontSize: 12 }} disabled={!ajActivo} onClick={() => setAj(AJ0)}>Restablecer</button>
              <button style={{ ...boton, flex: 2, fontSize: 12, background: ajActivo ? '#2f5f8a' : undefined, fontWeight: 700 }} disabled={!ajActivo || aplicandoAj || trabajando} onClick={aplicarAjustes}>{aplicandoAj ? 'Aplicando…' : '✔ Aplicar ajustes'}</button>
            </div>
            <div style={{ opacity: 0.5, fontSize: 11, marginTop: 5 }}>Se ve en directo. Al aplicar se crea una versión nueva, como con la IA, sin gastar nada. Doble clic en un deslizador lo pone a 0.</div>
          </details>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>🤖 Motor de IA</div>
          <div style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
            {[['openai', 'ChatGPT'], ['gemini', 'Gemini Pro'], ['ambos', 'Los dos']].map(([v, t]) => (
              <button key={v} style={{ ...boton, flex: 1, padding: '6px 4px', ...(motor === v ? { background: ORO, color: '#000', fontWeight: 700 } : {}) }} disabled={trabajando} onClick={() => ponMotor(v)}>{t}</button>
            ))}
          </div>
          <div style={{ opacity: 0.55, fontSize: 11, marginBottom: 10 }}>{motor === 'ambos' ? 'Se hace con los dos a la vez: salen 2 versiones (mira el nombre en ↶ ↷) y te quedas con la mejor. Gasta el doble.' : motor === 'gemini' ? 'Gemini Pro («Nano Banana Pro») de Google: suele respetar mejor la imagen y mancha menos.' : 'ChatGPT (OpenAI), el de siempre.'}</div>
          <button style={{ ...boton, width: '100%', marginBottom: 12, background: '#2f5f8a', fontWeight: 700, padding: '9px 12px', opacity: trabajando ? 0.6 : 1 }} disabled={trabajando} onClick={() => aplicar(coh.length ? TEXTO_COHERENTE : TEXTO_CALIDAD)} title="Regenera la imagen idéntica pero más nítida y limpia, sin cambiar nada">{coh.length ? '✨ Mejorar calidad y hacerla coherente (' + coh.length + ' vista' + (coh.length > 1 ? 's' : '') + ')' : '✨ Mejorar calidad (sin cambiar nada)'}</button>
          {panorama && <button style={{ ...boton, width: '100%', marginBottom: 12, background: '#2f6b3a', fontWeight: 700, padding: '9px 12px', opacity: trabajando ? 0.6 : 1 }} disabled={trabajando} onClick={() => subir8k('baja')} title="Amplía la versión que estás viendo a 8K sin redibujarla (motor Fiel, Replicate). Úsalo al final, cuando la estética ya te guste. Unos 1–3 min">🔍 Subir a 8K con Fiel (esta versión)</button>}
          {panorama && <button style={{ ...boton, width: '100%', marginBottom: 12, background: '#6b4fa0', fontWeight: 700, padding: '9px 12px', opacity: trabajando ? 0.6 : 1 }} disabled={trabajando} onClick={() => subir8k('media')} title="Igual que el anterior, pero Fiel además da realismo (texturas y luz de foto real). Si escribes algo en la caja de «qué cambiar», primero lo hace la IA y luego sube a 8K">📸 Subir a 8K con más realismo{texto.trim() ? ' + tu texto' : ''}</button>}
          {panorama && <div style={{ fontSize: 11, opacity: 0.6, marginTop: -8, marginBottom: 12, lineHeight: 1.4 }}>Si escribes algo en la caja de «qué cambiar» (p. ej. «añade una planta y que entre más luz por la ventana»), el botón de realismo primero lo hace con la IA y después sube a 8K. Son dos pasos: tarda y cuesta algo más.</div>}
          <div style={{ fontWeight: 700, marginBottom: 6 }}>1 · Marca la zona (opcional)</div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <button style={{ ...boton, ...(borrando ? {} : { background: ORO, color: '#000' }) }} onClick={() => setBorrando(false)}>🖌 Pintar</button>
            <button style={{ ...boton, ...(borrando ? { background: ORO, color: '#000' } : {}) }} onClick={() => setBorrando(true)}>⌫ Borrar</button>
            <button style={boton} onClick={limpiaMascara} disabled={!pintado}>Limpiar</button>
            <button style={boton} onClick={invertirMascara} title="Lo pintado pasa a estar protegido (queda idéntico) y todo lo demás es lo que se edita. Útil para proteger las máquinas: píntalas y pulsa Invertir">↔ Invertir</button>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <button style={{ ...boton, flex: 1, ...(gotero ? { background: '#2f5f8a', fontWeight: 700 } : {}) }} onClick={() => setGotero(v => !v)} title="Pulsa sobre una pared o material y se selecciona entero">💧 Gotero: elegir un material</button>
          </div>
          {gotero && <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, fontSize: 12 }}><span style={{ width: 70, opacity: 0.8 }}>Tolerancia</span><input type="range" min="8" max="90" value={tol} onChange={e => setTol(parseInt(e.target.value, 10))} style={{ flex: 1 }} title="Más alta = coge más superficie parecida" /></label>}
          {gotero && <div style={{ opacity: 0.6, fontSize: 11, marginBottom: 6 }}>Pulsa sobre la pared o el material. Si coge de menos, sube la tolerancia; si se pasa, bájala y pulsa otra vez (Limpiar para empezar de nuevo). Puedes pulsar en varios sitios para sumarlos. Con «Borrar» activado, resta.</div>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>Grosor <input type="range" min="8" max="140" value={pincel} onChange={e => setPincel(parseInt(e.target.value, 10))} style={{ flex: 1 }} /></label>
          <div style={{ opacity: 0.55, fontSize: 11, marginBottom: 12 }}>{pintado ? 'Solo se cambiará lo pintado en rojo (con «↔ Invertir», lo pintado queda protegido y se cambia el resto).' : 'Sin zona marcada, el cambio se aplica a toda la imagen.'}</div>

          <div style={{ fontWeight: 700, marginBottom: 6 }}>2 · Qué quieres cambiar</div>
          <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
            {[[false, '🎯 Cambio exacto'], [true, '💬 Modo chat']].map(([v, t]) => (
              <button key={t} style={{ ...boton, flex: 1, padding: '6px 4px', ...(modoChat === v ? { background: ORO, color: '#000', fontWeight: 700 } : {}) }} disabled={trabajando} onClick={() => setModoChat(v)}>{t}</button>
            ))}
          </div>
          {modoChat && <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 6, lineHeight: 1.4 }}>{motor === 'openai' && !pintado && !panorama ? 'Habla con ChatGPT sobre esta versión. Puedes pedir un cambio o seguir afinándolo en otro mensaje.' : 'El chat prepara el retoque para el motor y la zona que has elegido.'}</div>}
          {modoChat && chat.length > 0 && (
            <div style={{ maxHeight: 180, overflowY: 'auto', background: '#1d1a17', borderRadius: 8, padding: 8, marginBottom: 6, fontSize: 12, lineHeight: 1.4 }}>
              {chat.map((c, i) => <div key={i} style={{ marginBottom: 6, color: c.role === 'user' ? '#fff' : ORO }}><b>{c.role === 'user' ? 'Tú' : 'IA'}:</b> {c.content}</div>)}
              <button style={{ ...boton, padding: '2px 8px', fontSize: 11 }} disabled={trabajando} onClick={() => guardaConversacion([], undefined)}>Empezar de cero</button>
            </div>
          )}
          <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={4} placeholder="Ej.: cambia el suelo por microcemento oscuro; pon aquí el cuadro de la imagen de referencia; quita la planta…" style={{ ...boton, width: '100%', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit' }} />
          <MicButton disabled={trabajando} etiqueta="Hablar" onResult={t => setTexto(v => (v ? v.trimEnd() + ' ' : '') + t)} style={{ ...boton, width: '100%', marginTop: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} />
          <div style={{ fontWeight: 700, margin: '10px 0 6px' }}>3 · Referencias (opcional)</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            {refs.map((r, i) => <div key={i} style={{ position: 'relative' }}><img src={r} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 4 }} /><span onClick={() => setRefs(a => a.filter((_, j) => j !== i))} style={{ position: 'absolute', top: -5, right: -5, background: '#000c', borderRadius: 9, padding: '0 5px', fontSize: 11, cursor: 'pointer' }}>✕</span></div>)}
            {refs.length < 3 && <label style={{ ...boton, display: 'grid', placeItems: 'center', width: 64, height: 64, boxSizing: 'border-box', padding: 0, textAlign: 'center', fontSize: 11 }}>＋ Subir<input type="file" multiple accept="image/*" style={{ display: 'none' }} onChange={e => { anadirRefs(e.target.files); e.target.value = ''; }} /></label>}
          </div>
          <div style={{ opacity: 0.55, fontSize: 11, marginBottom: 10 }}>También puedes pegar imágenes con Ctrl+V (hasta 3): un cuadro, un material, un mueble…</div>
          {galeria.length > 1 && (
            <details style={{ marginBottom: 10, background: '#1d1a17', borderRadius: 8, padding: '6px 8px' }} open={coh.length > 0 || panorama}>
              <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 12 }}>🔗 Coherencia con otras vistas {coh.length ? '(' + coh.length + ')' : '(opcional)'}</summary>
              <div style={{ opacity: 0.6, fontSize: 11, margin: '4px 0 6px' }}>Elige hasta 3 vistas del mismo espacio donde ya está el cambio que aprobaste. La IA lo mantendrá igual en esta imagen si esa parte se ve.</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {galeria.filter(g => !src.startsWith(g.url)).slice(0, 18).map(g => { const on = coh.includes(g.id); return <img key={g.id} src={g.thumb || g.url} alt={g.nombre} title={g.nombre} onClick={() => setCoh(c => (on ? c.filter(x => x !== g.id) : c.length >= 3 ? c : [...c, g.id]))} style={{ width: 70, height: 46, objectFit: 'cover', borderRadius: 4, cursor: 'pointer', outline: on ? '2px solid ' + ORO : '1px solid #3a3531', opacity: on ? 1 : 0.7 }} />; })}
              </div>
              {coh.length > 0 && <button style={{ ...boton, width: '100%', marginTop: 8, background: '#2f6b3a', fontWeight: 700, padding: '9px 12px', opacity: trabajando ? 0.6 : 1 }} disabled={trabajando} onClick={() => aplicar({ texto: TEXTO_IGUALAR })} title="Esta imagen es el mismo espacio desde otro punto: toma el acabado de la vista elegida, sin escribir nada">🔗 Igualar a la vista elegida (un clic)</button>}
              {coh.length > 0 && <button style={{ ...boton, padding: '2px 8px', fontSize: 11, marginTop: 6 }} onClick={() => setCoh([])}>Quitar selección</button>}
            </details>
          )}
          <button style={{ ...boton, width: '100%', background: ORO, color: '#000', fontWeight: 700, padding: '9px 12px', opacity: trabajando ? 0.6 : 1 }} disabled={trabajando} onClick={aplicar}>{trabajando ? 'Editando…' : modoChat ? '💬 Enviar' : '✨ Aplicar cambio'}</button>
          {error && <div style={{ color: '#ff9c8a', marginTop: 8 }}>{error}</div>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, fontSize: 12, cursor: 'pointer' }}><input type="checkbox" checked={autoGuardar} onChange={e => setAutoGuardar(e.target.checked)} /> Guardar cada versión en la galería automáticamente</label>
          <div style={{ opacity: 0.5, fontSize: 11, marginTop: 10, lineHeight: 1.4 }}>Cada cambio es una versión nueva y se edita sobre la versión que estás viendo. Puedes volver atrás con ↶ y comparar con el original. Cada aplicación se cobra en tu cuenta de OpenAI.</div>

          {historia.length > 1 && (
            <>
              <div style={{ fontWeight: 700, margin: '14px 0 6px' }}>Versiones</div>
              {historia.map((v, i) => (
                <div key={i} onClick={() => setIdx(i)} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 4, borderRadius: 6, cursor: 'pointer', background: i === idx ? '#2c2824' : 'transparent' }}>
                  <img src={v.src} alt="" style={{ width: 56, height: 40, objectFit: 'cover', borderRadius: 3 }} />
                  <div style={{ fontSize: 12, minWidth: 0 }}><b>v{i + 1}</b>{v.guardada && i > 0 ? ' ✓' : ''}<div style={{ opacity: 0.65, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{i === 0 ? 'Original' : v.texto}</div></div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
