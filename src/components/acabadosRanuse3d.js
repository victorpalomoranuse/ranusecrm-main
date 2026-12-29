// Acabados con textura propia para las piezas «Estilo Ranuse»: se dibujan aquí (sin descargar nada) y siempre salen igual.
// Cada uno devuelve un MeshStandardMaterial cuya textura cubre `tam` metros; las piezas llevan sus coordenadas en metros (ver uvMetros).
import * as THREE from 'three';

export const ACABADOS = {
  liso: { n: 'Liso mate', c: '#d9cfc0' },
  microcemento: { n: 'Microcemento', c: '#cbbba4', tam: 2.4, rough: 0.85 },
  mortero: { n: 'Mortero rugoso', c: '#bfa88d', tam: 2, rough: 1, bump: 3 },
  hormigon: { n: 'Hormigón encofrado', c: '#8f8a82', tam: 2.4, rough: 0.9, bump: 1.5 },
  oxido: { n: 'Óxido / corten', c: '#7a452f', tam: 2.4, rough: 0.95, bump: 1 },
  piedra: { n: 'Piedra gris', c: '#8b857c', tam: 2, rough: 0.6 },
  marmol: { n: 'Mármol con veta', c: '#5a1f2a', tam: 2.4, rough: 0.25 },
  nogal: { n: 'Nogal', c: '#6b4630', tam: 1.2, rough: 0.6 },
  roble: { n: 'Roble claro', c: '#b08c64', tam: 1.2, rough: 0.6 },
  ladrillo: { n: 'Ladrillo', c: '#a5563a', tam: 1, rough: 0.95, bump: 2 },
  bucle: { n: 'Tejido bucle', c: '#e4dccf', tam: 0.35, rough: 1, bump: 2.5 },
  cuero: { n: 'Tapizado chocolate', c: '#5a3826', tam: 0.5, rough: 0.5, bump: 0.8 },
  caucho: { n: 'Caucho negro mate', c: '#232324', tam: 1, rough: 0.95, bump: 0.8 },
  ceramica: { n: 'Cerámica artesana', c: '#cdbfa9', tam: 0.8, rough: 0.28, bump: 1.2 },
};
// Colores que se repiten en las fotos de referencia de Víctor
export const PALETA = [['Arena', '#cbbba4'], ['Crema', '#e8dfd0'], ['Terracota', '#b5694a'], ['Óxido', '#7a452f'], ['Burdeos', '#5a1f2a'], ['Chocolate', '#4c3021'], ['Topo', '#7a6a5c'], ['Nogal', '#6b4630'], ['Verde oliva', '#4d5340'], ['Antracita', '#33343a'], ['Negro', '#17171a']];

const S = 512;
const azar = (sem) => { let s = sem >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// manchas suaves que casan por los cuatro lados (la textura se repite sin costura)
function manchas(x, r, n, rMin, rMax, tonos) {
  for (let i = 0; i < n; i++) {
    const R = rMin + r() * r() * (rMax - rMin), px = r() * S, py = r() * S, t = tonos[i % tonos.length];
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      if (px + dx + R < 0 || px + dx - R > S || py + dy + R < 0 || py + dy - R > S) continue;
      const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, R);
      g.addColorStop(0, 'rgba(' + t + ')'); g.addColorStop(1, 'rgba(' + t.replace(/[\d.]+$/, '0') + ')');
      x.fillStyle = g; x.fillRect(px + dx - R, py + dy - R, 2 * R, 2 * R);
    }
  }
}
function grano(x, r, fuerza) {
  const d = x.getImageData(0, 0, S, S), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const n = (r() - 0.5) * fuerza; p[i] += n; p[i + 1] += n; p[i + 2] += n; }
  x.putImageData(d, 0, 0);
}
const CLARO = a => '255,250,240,' + a, OSCURO = a => '30,20,12,' + a;
const DIBUJA = {
  microcemento: (x, r) => {
    const h = String(x.baseColor || '').slice(1), lum = h.length === 6 ? (parseInt(h.slice(0, 2), 16) * 0.3 + parseInt(h.slice(2, 4), 16) * 0.59 + parseInt(h.slice(4, 6), 16) * 0.11) / 255 : 1, f = Math.max(0.22, Math.min(1, lum * 1.6)); // en colores oscuros el velo claro se nota mucho más
    manchas(x, r, 70, 40, 190, [CLARO(0.055 * f), OSCURO(0.045)]); manchas(x, r, 160, 6, 40, [CLARO(0.05 * f), OSCURO(0.05)]); grano(x, r, 7 * Math.max(0.5, f));
  },
  mortero: (x, r) => {
    manchas(x, r, 60, 40, 170, [CLARO(0.07), OSCURO(0.07)]);
    for (let i = 0; i < 420; i++) { // llanazos
      const px = r() * S, py = r() * S, l = 20 + r() * 90, a = r() * 6.28;
      x.strokeStyle = 'rgba(' + (i % 2 ? CLARO(0.10) : OSCURO(0.12)) + ')'; x.lineWidth = 1 + r() * 5; x.beginPath(); x.arc(px, py, l, a, a + 0.5 + r() * 0.5); x.stroke();
    }
    grano(x, r, 26);
  },
  hormigon: (x, r) => {
    manchas(x, r, 80, 30, 170, [CLARO(0.10), OSCURO(0.13)]); manchas(x, r, 240, 1.5, 5, [OSCURO(0.35)]); grano(x, r, 12);
    x.fillStyle = 'rgba(20,18,16,.55)'; x.fillRect(0, 0, S, 2); x.fillRect(0, 0, 2, S); x.fillRect(S / 2, 0, 2, S); // paneles de 120 × 240 cm
    for (const px of [S * 0.08, S * 0.42, S * 0.58, S * 0.92]) for (const py of [S * 0.14, S * 0.5, S * 0.86]) { // tirantes del encofrado
      x.fillStyle = 'rgba(15,13,11,.8)'; x.beginPath(); x.arc(px, py, 4.2, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 1.2; x.beginPath(); x.arc(px, py, 5.6, 0, 7); x.stroke();
    }
  },
  oxido: (x, r) => { manchas(x, r, 60, 50, 190, ['168,92,52,.28', '40,22,18,.34', '120,70,58,.25']); manchas(x, r, 500, 3, 26, ['186,108,62,.2', '34,18,14,.24']); grano(x, r, 24); },
  piedra: (x, r) => { manchas(x, r, 60, 30, 180, [CLARO(0.13), OSCURO(0.13)]); vetas(x, r, 14, [CLARO(0.22), OSCURO(0.2)], 1.6); grano(x, r, 14); },
  marmol: (x, r) => { manchas(x, r, 40, 50, 200, [CLARO(0.08), OSCURO(0.2)]); vetas(x, r, 16, ['240,214,205,.5', '240,214,205,.2'], 2.2); grano(x, r, 5); },
  nogal: veta, roble: veta,
  ladrillo: (x, r) => {
    const f = 12, a = S / f, l = S / 4; x.fillStyle = 'rgba(214,202,186,.75)'; x.fillRect(0, 0, S, S); const base = x.baseColor;
    for (let j = 0; j < f; j++) for (let i = -1; i < 5; i++) {
      const px = i * l + (j % 2 ? l / 2 : 0), v = Math.imul(((i + 4) % 4) + 1, 73856093) ^ Math.imul(j + 1, 19349663), k = ((v >>> 0) % 100) / 100;
      x.fillStyle = base; x.fillRect(px + 2, j * a + 2, l - 4, a - 4); x.fillStyle = k > 0.5 ? 'rgba(255,220,190,' + (k - 0.5) * 0.4 + ')' : 'rgba(30,10,5,' + (0.5 - k) * 0.5 + ')'; x.fillRect(px + 2, j * a + 2, l - 4, a - 4);
    }
    grano(x, r, 26);
  },
  cuero: (x, r) => { manchas(x, r, 60, 40, 170, [CLARO(0.012), OSCURO(0.05)]); for (let i = 0; i < 5200; i++) { x.strokeStyle = 'rgba(' + (i % 2 ? CLARO(0.05) : OSCURO(0.11)) + ')'; x.lineWidth = 0.8; x.beginPath(); x.arc(r() * S, r() * S, 2 + r() * 4, r() * 6, r() * 6 + 2.4); x.stroke(); } grano(x, r, 5); },
  caucho: (x, r) => { for (let i = 0; i < 7000; i++) { x.fillStyle = 'rgba(' + (i % 3 ? OSCURO(0.35) : '150,150,150,.16') + ')'; x.fillRect(r() * S, r() * S, 1 + r() * 2.4, 1 + r() * 2.4); } grano(x, r, 12); },
  ceramica: (x, r) => { // azulejo de 10 × 10 cm hecho a mano: cada pieza con su tono y su brillo
    const n = 8, a = S / n, base = x.baseColor; x.fillStyle = 'rgba(70,62,52,.55)'; x.fillRect(0, 0, S, S);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = r() - 0.5, g = x.createLinearGradient(i * a, j * a, (i + 1) * a, (j + 1) * a); x.fillStyle = base; x.fillRect(i * a + 1.5, j * a + 1.5, a - 3, a - 3); g.addColorStop(0, 'rgba(' + (k > 0 ? CLARO(0.1 + k * 0.4) : OSCURO(0.04 - k * 0.3)) + ')'); g.addColorStop(1, 'rgba(' + OSCURO(0.03 + r() * 0.1) + ')'); x.fillStyle = g; x.fillRect(i * a + 1.5, j * a + 1.5, a - 3, a - 3); }
    grano(x, r, 6);
  },
  bucle: (x, r) => { for (let i = 0; i < 2600; i++) { x.strokeStyle = 'rgba(' + (i % 2 ? CLARO(0.35) : OSCURO(0.13)) + ')'; x.lineWidth = 2; x.beginPath(); x.arc(r() * S, r() * S, 3 + r() * 5, r() * 6, r() * 6 + 3); x.stroke(); } },
};
function vetas(x, r, n, tonos, grosor) {
  for (let i = 0; i < n; i++) {
    let px = r() * S, py = r() * S, a = 0.6 + r() * 0.9; x.strokeStyle = 'rgba(' + tonos[i % tonos.length] + ')'; x.lineWidth = 0.4 + r() * grosor; x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 26; k++) { a += (r() - 0.5) * 0.7; px += Math.cos(a) * 16; py += Math.sin(a) * 16; x.lineTo(px, py); } x.stroke();
  }
}
function veta(x, r) {
  for (let i = 0; i < 230; i++) {
    const px = r() * S; x.strokeStyle = i % 3 ? 'rgba(35,18,8,' + (0.05 + r() * 0.2) + ')' : 'rgba(255,222,180,' + (0.04 + r() * 0.12) + ')';
    x.lineWidth = 0.6 + r() * 3.2; x.beginPath(); x.moveTo(px, -8); const q = (r() - 0.5) * 26; x.bezierCurveTo(px + q, S * 0.33, px - q, S * 0.66, px, S + 8); x.stroke();
  }
}

// lienzos en memoria: las piezas iguales comparten textura (no se liberan al redibujar la escena)
const cache = new Map();
function texturasDe(id, color) {
  const clave = id + color;
  if (cache.has(clave)) return cache.get(clave);
  const A = ACABADOS[id], hacer = (base) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d', { willReadFrequently: true });
    x.fillStyle = base; x.fillRect(0, 0, S, S); x.baseColor = base; DIBUJA[id](x, azar(id.length * 977 + 13));
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(1 / A.tam, 1 / A.tam); return t;
  };
  const map = hacer(color); map.colorSpace = THREE.SRGBColorSpace;
  const r = { map, bump: A.bump ? hacer('#808080') : null };
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  cache.set(clave, r); return r;
}
export function matAcabado(id, color, extra = {}) {
  const A = ACABADOS[id] || ACABADOS.liso, c = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : A.c;
  if (!A.tam || typeof document === 'undefined') return new THREE.MeshStandardMaterial({ color: c, roughness: A.rough ?? 0.9, ...extra });
  const t = texturasDe(ACABADOS[id] ? id : 'liso', c);
  return new THREE.MeshStandardMaterial({ map: t.map, roughness: A.rough ?? 0.9, ...(t.bump ? { bumpMap: t.bump, bumpScale: A.bump } : {}), ...extra });
}

// Coordenadas de textura en metros según hacia dónde mira cada cara: la textura mide lo mismo en todas las piezas y no se estira
export function uvMetros(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo; if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, uv = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); n.subVectors(b, a).cross(c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    [a, b, c].forEach((v, k) => { uv[(i + k) * 2] = ay >= ax && ay >= az ? v.x : az >= ax ? v.x : v.z; uv[(i + k) * 2 + 1] = ay >= ax && ay >= az ? v.z : v.y; });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

// muestra pequeña del acabado para los botones del panel
const minis = new Map();
export function miniAcabado(id, color) {
  const A = ACABADOS[id]; if (!A?.tam || typeof document === 'undefined') return null;
  const c = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : A.c, k = id + c;
  if (!minis.has(k)) { const cv = document.createElement('canvas'); cv.width = cv.height = 96; cv.getContext('2d').drawImage(texturasDe(id, c).map.image, 0, 0, S * 0.6, S * 0.6, 0, 0, 96, 96); minis.set(k, cv.toDataURL('image/jpeg', 0.8)); }
  return minis.get(k);
}
