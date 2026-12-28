import { construirFosaYeso } from './fosaYeso3d';
import { esPiezaRanuse, construirPiezaRanuse, NOMBRES_RANUSE, MEDIDAS_RANUSE } from './piezasRanuse3d';
import { PIEZAS_ARQUITECTURA, geometriaArquitectura } from './piezasArquitectura3d';
// Piezas de decoración «libres»: plantas, esculturas, bancos, cuadros y columnas de luz que se construyen aquí mismo, sin depender de la biblioteca 3D.
// La IA las puede proponer aunque en la biblioteca no haya nada parecido.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const CM = 0.01;
export const KINDS_DECO = {
  ...PIEZAS_ARQUITECTURA, ...NOMBRES_RANUSE, fosa_yeso:'Fosa de techo de yeso',
  planta: 'Planta grande en maceta', planta_alta: 'Planta alta o palmera', arbusto: 'Jardinera con arbusto',
  escultura_esfera: 'Escultura de esferas apiladas', escultura_arco: 'Escultura en arco', escultura_monolito: 'Monolito escultórico',
  banco: 'Banco', columna_luz: 'Columna de luz', cuadro: 'Cuadro grande',
  persona_de_pie: 'Persona de pie', persona_andando: 'Persona andando', persona_corriendo: 'Persona corriendo', persona_mancuernas: 'Persona con mancuernas',
  sofa_modular: 'Sofá modular', sofa_esquina: 'Sofá en esquina', butaca: 'Butaca', puf: 'Puf', mesa_centro: 'Mesa de centro', mesa_alta: 'Mesa alta (barra)', taburete_alto: 'Taburete alto',
  banco_vestuario: 'Banco de vestuario', taquillas: 'Taquillas', mostrador_recepcion: 'Mostrador de recepción', estanteria_abierta: 'Estantería abierta', aparador: 'Aparador bajo', escritorio: 'Escritorio',
  espejo_pie: 'Espejo de pie', espejo_pared: 'Espejo de pared', lampara_pie: 'Lámpara de pie', lampara_colgante: 'Lámpara colgante de aro', alfombra: 'Alfombra', panel_lamas: 'Panel de lamas de madera', tv_mural: 'Televisión en pared',
  jardinera_hiedra: 'Jardinera mural con hiedra y luz', toallas: 'Toallas dobladas', jarra_agua: 'Jarra de agua con vasos',
  persona_sentadilla: 'Persona haciendo sentadilla', persona_sentada: 'Persona sentada', persona_estirando: 'Persona estirando', grupo_hablando: 'Dos personas hablando',
};
export const KINDS_MOBILIARIO = ['jardinera_hiedra', 'planta', 'planta_alta', 'arbusto', 'sofa_modular', 'sofa_esquina', 'butaca', 'puf', 'mesa_centro', 'mesa_alta', 'taburete_alto', 'banco_vestuario', 'taquillas', 'mostrador_recepcion', 'estanteria_abierta', 'aparador', 'escritorio', 'espejo_pie', 'espejo_pared', 'lampara_pie', 'lampara_colgante', 'alfombra', 'panel_lamas', 'tv_mural', 'toallas', 'jarra_agua'];
export const KINDS_PERSONAS = ['persona_de_pie', 'persona_andando', 'persona_corriendo', 'persona_mancuernas', 'persona_sentadilla', 'persona_sentada', 'persona_estirando', 'grupo_hablando'];
// Medidas habituales (cm) para cuando la IA no las da
export const MEDIDAS_DECO = {
  ...MEDIDAS_RANUSE,
  toallas: [34, 26, 24], jarra_agua: [40, 22, 27],
  fosa_yeso:[400,300,20], paso_curvo:[250,25,280], arco_apuntado:[320,25,300], arco_redondo:[300,25,280], celosia_calada:[120,4,260],
  planta: [55, 55, 150], planta_alta: [60, 60, 230], arbusto: [90, 45, 110], escultura_esfera: [50, 50, 140], escultura_arco: [110, 30, 160],
  escultura_monolito: [40, 40, 190], banco: [150, 45, 45], columna_luz: [25, 25, 220], cuadro: [140, 4, 100],
  persona_de_pie: [55, 35, 175], persona_andando: [55, 70, 175], persona_corriendo: [55, 85, 175], persona_mancuernas: [60, 35, 175],
  persona_sentadilla: [60, 70, 175], persona_sentada: [55, 70, 130], persona_estirando: [60, 110, 150], grupo_hablando: [65, 110, 175],
  sofa_modular: [220, 92, 76], sofa_esquina: [270, 170, 76], butaca: [82, 82, 78], puf: [60, 60, 40], mesa_centro: [100, 60, 38], mesa_alta: [140, 60, 105], taburete_alto: [40, 40, 75],
  banco_vestuario: [180, 40, 46], taquillas: [150, 50, 190], mostrador_recepcion: [280, 75, 110], estanteria_abierta: [120, 35, 200], aparador: [170, 42, 76], escritorio: [150, 70, 75],
  jardinera_hiedra: [120, 22, 95], espejo_pie: [80, 6, 190], espejo_pared: [140, 4, 180], lampara_pie: [40, 40, 170], lampara_colgante: [70, 70, 110], alfombra: [260, 180, 2], panel_lamas: [120, 6, 240], tv_mural: [140, 6, 82],
};
// Poses (ángulos en radianes en el plano lateral): inclinación del tronco, pierna [cadera, rodilla], brazo [hombro, codo]; 0 = colgando recto, positivo = hacia delante
const POSES = {
  persona_de_pie: { lean: 0.02, legL: [0.03, 0.04], legR: [-0.03, 0.04], armL: [0.05, 0.12], armR: [-0.05, 0.12] },
  persona_andando: { lean: 0.06, legL: [0.5, 0.12], legR: [-0.4, 0.45], armL: [-0.45, 0.3], armR: [0.45, 0.3] },
  persona_corriendo: { lean: 0.3, legL: [1.0, 1.0], legR: [-0.75, 1.3], armL: [-0.9, 1.4], armR: [0.85, 1.4] },
  persona_mancuernas: { lean: 0, legL: [0.03, 0.04], legR: [-0.03, 0.04], armL: [0.12, 1.75], armR: [0.12, 1.75], mancuernas: true },
  persona_sentadilla: { lean: 0.6, legL: [1.15, 1.95], legR: [1.15, 1.95], armL: [-0.55, 2.3], armR: [-0.55, 2.3], barra: true },
  persona_sentada: { lean: 0.02, legL: [1.5, 1.5], legR: [1.5, 1.5], armL: [0.3, 0.9], armR: [0.3, 0.9], banco: true },
  persona_estirando: { lean: 0.35, legL: [1.05, 1.1], legR: [-0.55, 0.15], armL: [0.4, 0.2], armR: [0.4, 0.2] },
  grupo_hablando: { lean: 0.03, legL: [0.03, 0.04], legR: [-0.03, 0.04], armL: [0.05, 0.12], armR: [0.55, 1.25] },
};
const hexOk = (v, d) => (/^#[0-9a-fA-F]{6}/.test(v || '') ? String(v).slice(0, 7) : d);

// Figura humana sencilla (maniquí) con la pose dada: sirve para dar vida y ESCALA; el render con IA es el que le da el realismo
function figuraHumana(h, P, cTop, cLeg, cSkin) {
  const g = new THREE.Group(), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const mat = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
  const limb = (a, b, r, c) => { const d = new THREE.Vector3().subVectors(b, a), L = d.length() || 0.001, m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.88, L, 10), mat(c)); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); m.castShadow = true; g.add(m); };
  const bola = (p, r, c) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat(c)); m.position.copy(p); m.castShadow = true; g.add(m); };
  const L1 = 0.245 * h, L2 = 0.245 * h, Lt = 0.30 * h, La = 0.17 * h, Lf = 0.15 * h, ancla = 0.04 * h;
  const sale = (hip, ang, flex, l1, l2) => { const k = V(hip.x, hip.y - l1 * Math.cos(ang), hip.z + l1 * Math.sin(ang)); return { k, t: V(k.x, k.y - l2 * Math.cos(ang - flex), k.z + l2 * Math.sin(ang - flex)) }; };
  const caida = (ang, flex) => L1 * Math.cos(ang) + L2 * Math.cos(ang - flex);
  const hy = Math.max(caida(P.legL[0], P.legL[1]), caida(P.legR[0], P.legR[1])) + ancla;
  const hipX = 0.055 * h, cadera = V(0, hy, 0), t = P.lean || 0;
  const sh0 = V(0, hy + Lt * Math.cos(t), Lt * Math.sin(t)), cab = V(0, sh0.y + 0.095 * h * Math.cos(t), sh0.z + 0.095 * h * Math.sin(t));
  limb(cadera, sh0, 0.075 * h, cTop); bola(sh0, 0.085 * h, cTop); bola(cab, 0.062 * h, cSkin); limb(sh0, V(0, cab.y - 0.04 * h, cab.z), 0.026 * h, cSkin);
  const pel = new THREE.Mesh(new THREE.BoxGeometry(0.2 * h, 0.07 * h, 0.12 * h), mat(cLeg)); pel.position.copy(cadera); g.add(pel);
  [[-1, P.legL, P.armL], [1, P.legR, P.armR]].forEach(([sx, leg, arm]) => {
    const hp = V(sx * hipX, hy, 0), { k, t: tob } = sale(hp, leg[0], leg[1], L1, L2);
    limb(hp, k, 0.052 * h, cLeg); limb(k, tob, 0.042 * h, cLeg);
    const pie = new THREE.Mesh(new THREE.BoxGeometry(0.075 * h, 0.04 * h, 0.15 * h), mat('#202022')); pie.position.set(tob.x, tob.y - 0.01 * h, tob.z + 0.045 * h); pie.castShadow = true; g.add(pie);
    const hs = V(sx * 0.115 * h, sh0.y - 0.01 * h, sh0.z), cod = V(hs.x, hs.y - La * Math.cos(arm[0]), hs.z + La * Math.sin(arm[0])), man = V(cod.x, cod.y - Lf * Math.cos(arm[0] + arm[1]), cod.z + Lf * Math.sin(arm[0] + arm[1]));
    limb(hs, cod, 0.034 * h, cTop); limb(cod, man, 0.03 * h, cSkin); bola(man, 0.032 * h, cSkin);
    if (P.mancuernas) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * h, 0.03 * h, 0.12 * h, 10), mat('#2a2a2c', 0.4)); d.rotation.z = Math.PI / 2; d.position.copy(man); g.add(d); }
  });
  if (P.barra) { const hs = V(0, sh0.y + 0.03 * h, sh0.z - 0.06 * h), b = new THREE.Mesh(new THREE.CylinderGeometry(0.012 * h, 0.012 * h, 0.9 * h, 10), mat('#9a9a9e', 0.3)); b.rotation.z = Math.PI / 2; b.position.copy(hs); g.add(b); for (const sx of [-1, 1]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * h, 0.11 * h, 0.04 * h, 20), mat('#1f1f21', 0.5)); d.rotation.z = Math.PI / 2; d.position.set(sx * 0.4 * h, hs.y, hs.z); g.add(d); } }
  if (P.banco) { const bk = new THREE.Mesh(new THREE.BoxGeometry(0.5 * h, 0.05 * h, 0.4 * h), mat('#2a2a2c', 0.6)); bk.position.set(0, hy - 0.06 * h, 0.02 * h); g.add(bk); }
  return g;
}

// rectángulo de lados w × h centrado en el origen con las esquinas redondeadas a radio rad (0 = esquinas rectas)
function rectRedondo(w, h, rad) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2, q = Math.max(0, Math.min(rad, Math.min(w, h) / 2 - 0.0005));
  if (q < 0.0005) { s.moveTo(x, y); s.lineTo(x + w, y); s.lineTo(x + w, y + h); s.lineTo(x, y + h); s.closePath(); return s; }
  s.moveTo(x + q, y); s.lineTo(x + w - q, y); s.absarc(x + w - q, y + q, q, -Math.PI / 2, 0, false); s.lineTo(x + w, y + h - q); s.absarc(x + w - q, y + h - q, q, 0, Math.PI / 2, false);
  s.lineTo(x + q, y + h); s.absarc(x + q, y + h - q, q, Math.PI / 2, Math.PI, false); s.lineTo(x, y + q); s.absarc(x + q, y + q, q, Math.PI, Math.PI * 1.5, false);
  return s;
}
// ── Jardinera mural con hiedra colgante (pothos): caja con luz LED por debajo y hojas generadas por el programa (instancias: pocas llamadas de dibujo).
// La forma es siempre la misma para el mismo objeto (semilla = su id). Medidas: largo = w, fondo = d, alto total = alto (la caja arriba y la hiedra colgando hasta abajo).
let _texHoja = null, _texLuz = null, _geoHoja = null;
function texHoja() {
  if (_texHoja || typeof document === 'undefined') return _texHoja;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const cx = cv.getContext('2d');
  const gr = cx.createRadialGradient(64, 56, 6, 64, 64, 70); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#cfcfcf'); cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 9; i++) { cx.fillStyle = 'rgba(255,250,200,' + (0.18 + Math.random() * 0.25) + ')'; cx.beginPath(); cx.ellipse(30 + Math.random() * 68, 24 + Math.random() * 80, 8 + Math.random() * 14, 6 + Math.random() * 10, Math.random() * 3, 0, 6.3); cx.fill(); }
  cx.strokeStyle = 'rgba(255,255,255,0.9)'; cx.lineWidth = 3; cx.beginPath(); cx.moveTo(64, 4); cx.lineTo(64, 120); cx.stroke();
  cx.strokeStyle = 'rgba(150,150,150,0.55)'; cx.lineWidth = 1.2;
  for (let k = 0; k < 6; k++) { const y = 20 + k * 15; for (const sx of [-1, 1]) { cx.beginPath(); cx.moveTo(64, y); cx.quadraticCurveTo(64 + sx * 22, y - 4, 64 + sx * (40 - k * 3), y + 10); cx.stroke(); } }
  _texHoja = new THREE.CanvasTexture(cv); _texHoja.colorSpace = THREE.SRGBColorSpace; return _texHoja;
}
export function texLuzMural() {
  if (_texLuz || typeof document === 'undefined') return _texLuz;
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const cx = cv.getContext('2d');
  const v = cx.createLinearGradient(0, 0, 0, 256); v.addColorStop(0, 'rgba(255,255,255,0.95)'); v.addColorStop(0.18, 'rgba(255,255,255,0.55)'); v.addColorStop(0.55, 'rgba(255,255,255,0.14)'); v.addColorStop(1, 'rgba(255,255,255,0)'); cx.fillStyle = v; cx.fillRect(0, 0, 128, 256);
  cx.globalCompositeOperation = 'destination-in'; const hz = cx.createLinearGradient(0, 0, 128, 0); hz.addColorStop(0, 'rgba(255,255,255,0)'); hz.addColorStop(0.12, 'rgba(255,255,255,1)'); hz.addColorStop(0.88, 'rgba(255,255,255,1)'); hz.addColorStop(1, 'rgba(255,255,255,0)'); cx.fillStyle = hz; cx.fillRect(0, 0, 128, 256);
  _texLuz = new THREE.CanvasTexture(cv); _texLuz.colorSpace = THREE.SRGBColorSpace; return _texLuz;
}
function geoHoja() { // corazón con la punta hacia abajo, de unos 2 × 2 unidades; se escala al tamaño de cada hoja
  if (_geoHoja) return _geoHoja;
  const pts = []; for (let i = 0; i < 16; i++) { const t = (i / 16) * Math.PI * 2; pts.push(new THREE.Vector2(16 * Math.sin(t) ** 3 / 16, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16 + 0.18)); }
  const vertices = [0, 0, 0.24], uv = [0.5, 0.5], indices = [];
  pts.forEach(({ x, y }, i) => {
    vertices.push(x, y, 0.08 * y - 0.16 * x * x);
    uv.push((x + 1) / 2, (y + 1) / 2);
    indices.push(0, 1 + (i + 1) % pts.length, i + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return (_geoHoja = g);
}
function jardineraHiedra(o, w, dd, h, c1, c2, iluminado) {
  const g = new THREE.Group(), dens = Math.max(0.3, Math.min(2, parseFloat(o.deco?.dens) || 1)), wCm = w / CM;
  let seed = 7; for (const ch of String(o.id || 'x')) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const boxH = Math.min(0.26, h * 0.32), yTop = h, e = new THREE.Euler(), q = new THREE.Quaternion(), M4 = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  // caja (madera oscura) y tierra
  const caja = new THREE.Mesh(new RoundedBoxGeometry(w, boxH, dd, 3, 0.008), new THREE.MeshStandardMaterial({ color: c1, roughness: 0.75, metalness: 0.05 })); caja.position.set(0, yTop - boxH / 2, 0); caja.castShadow = caja.receiveShadow = true; g.add(caja);
  const tierra = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.02, dd * 0.8), new THREE.MeshStandardMaterial({ color: '#2a211b', roughness: 1 })); tierra.position.set(0, yTop - 0.004, 0); g.add(tierra);
  // luz LED bajo la caja: cinta fina y baño de luz cálido sobre la pared (efecto, sin luces reales)
  const luz = o.deco?.luz;
  if (iluminado && luz !== 'off') {
    const lc = new THREE.Color(hexOk(luz, '#ffd9a0'));
    const cinta = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.007, 0.012), new THREE.MeshBasicMaterial({ color: lc })); cinta.position.set(0, yTop - boxH - 0.002, dd / 2 - 0.03); g.add(cinta);
    const tx = texLuzMural(); if (tx) { const baño = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.1, Math.min(0.5, h * 0.55)), new THREE.MeshBasicMaterial({ map: tx, color: lc.clone().multiplyScalar(0.55), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })); baño.position.set(0, yTop - boxH - Math.min(0.5, h * 0.55) / 2 + 0.01, -dd / 2 + 0.004); g.add(baño); }
  }
  const hojas = [], tallos = [], base = c2.clone();
  const color = (claro = false) => { const col = base.clone(); col.offsetHSL((rnd() - 0.5) * 0.03 - (claro ? 0.015 : 0), (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.12 + (claro ? 0.1 : 0) + (rnd() < 0.16 ? 0.1 : 0)); return col; };
  const hoja = (x, y, z, s, yaw, tilt, roll, col) => { e.set(tilt, yaw, roll, 'YXZ'); q.setFromEuler(e); hojas.push({ x, y, z, s, q: q.clone(), col }); };
  const hebra = (x0, z0, L, paso, tam, fina) => {
    const n = Math.max(3, Math.round(L / paso)), fase = rnd() * 6.3, deriva = (rnd() - 0.5) * 0.05, y0 = yTop - boxH * 0.5; let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + Math.sin(t * 3.1 + fase) * 0.012 * (fina ? 1.6 : 1) + deriva * t, y = y0 - t * L, z = z0 + 0.03 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5) + (fina ? 0.01 : 0);
      if (prev) tallos.push([prev, [x, y, z]]);
      const lado = i % 2 ? 1 : -1, s = tam * (0.75 + rnd() * 0.5) * (1 - 0.3 * t);
      hoja(x + lado * 0.011, y, z + 0.012, s, lado * (0.2 + rnd() * 0.9), -0.15 + rnd() * 0.5, (rnd() - 0.5) * 0.7, color(fina));
      if (!fina && rnd() < 0.3) hoja(x - lado * 0.011, y - paso * 0.5, z + 0.016, s * 0.9, -lado * (0.2 + rnd() * 0.8), -0.1 + rnd() * 0.45, (rnd() - 0.5) * 0.7, color());
      prev = [x, y, z];
    }
  };
  const N = Math.max(4, Math.round((wCm / 6.5) * dens)), Lmax = Math.max(0.15, h - 0.15);
  for (let i = 0; i < N; i++) hebra(-w * 0.46 + (i + rnd()) * (w * 0.92) / N, dd / 2 - 0.02 - rnd() * dd * 0.35, Lmax * (0.14 + 0.86 * Math.pow(rnd(), 1.15)), 0.06, 0.05 + rnd() * 0.022, false);
  const F = Math.round(N * 1.5); for (let i = 0; i < F; i++) hebra(-w * 0.47 + rnd() * w * 0.94, dd / 2 - 0.01 - rnd() * dd * 0.3, Lmax * (0.35 + 0.65 * rnd()), 0.024, 0.013 + rnd() * 0.009, true);
  const K = Math.round((wCm * 0.95) * dens); for (let i = 0; i < K; i++) hoja(-w * 0.47 + rnd() * w * 0.94, yTop + rnd() * 0.11, (rnd() - 0.5) * dd * 0.8, 0.055 + rnd() * 0.04, (rnd() - 0.5) * 2.6, -(0.35 + rnd() * 0.8), (rnd() - 0.5) * 0.9, color());
  const tx = texHoja();
  if (hojas.length) {
    const im = new THREE.InstancedMesh(geoHoja(), new THREE.MeshStandardMaterial({ map: tx || null, roughness: 0.55, metalness: 0, side: THREE.DoubleSide }), hojas.length);
    hojas.forEach((l, i) => { P.set(l.x, l.y, l.z); S.set(l.s, l.s, l.s); M4.compose(P, l.q, S); im.setMatrixAt(i, M4); im.setColorAt(i, l.col); });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.frustumCulled = false; g.add(im);
  }
  if (tallos.length) {
    const st = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 5), new THREE.MeshStandardMaterial({ color: '#2f4a2a', roughness: 0.85 }), tallos.length), a = new THREE.Vector3(), b = new THREE.Vector3();
    tallos.forEach(([p0, p1], i) => { a.set(...p0); b.set(...p1); const d = new THREE.Vector3().subVectors(b, a), L = d.length() || 0.001; q.setFromUnitVectors(UP, d.normalize()); P.copy(a).addScaledVector(d, L / 2); S.set(0.0022, L, 0.0022); M4.compose(P, q, S); st.setMatrixAt(i, M4); });
    st.instanceMatrix.needsUpdate = true; st.frustumCulled = false; g.add(st);
  }
  return g;
}
export function construirDeco(o, iluminado = true) {
  if (esPiezaRanuse(o.deco?.kind)) return construirPiezaRanuse(o, iluminado);
  const w = (o.w || 50) * CM, dd = (o.d || 50) * CM, h = (o.alto || 100) * CM, r = Math.min(w, dd) / 2, kind = o.deco?.kind || 'planta';
  const c1 = new THREE.Color(hexOk(o.color, kind.startsWith('planta') || kind === 'arbusto' ? '#8a5a3c' : '#c9b9a0')), c2 = new THREE.Color(hexOk(o.deco?.color2, '#3f7d3a'));
  const mat = (c, rough = 0.7, met = 0.05) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: met });
  const g = new THREE.Group();
  const add = (geo, m, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = me.receiveShadow = true; g.add(me); return me; };
  const hojas = (n, rx, ry, rz, yMin, yMax, rad, col) => { for (let i = 0; i < n; i++) { const ang = i * 2.399, k = i / Math.max(1, n - 1), me = add(new THREE.SphereGeometry(1, 14, 10), mat(col.clone().offsetHSL(0, 0, (i % 3 - 1) * 0.04), 0.85, 0), Math.cos(ang) * rad * (0.35 + 0.65 * ((i * 7) % n) / n), yMin + (yMax - yMin) * (0.15 + 0.85 * k), Math.sin(ang) * rad * (0.35 + 0.65 * ((i * 5) % n) / n)); me.scale.set(rx * (0.8 + 0.4 * ((i * 3) % 5) / 5), ry, rz * (0.8 + 0.4 * ((i * 2) % 5) / 5)); } };
  switch (kind) {
    case 'fosa_yeso': { g.add(construirFosaYeso(w,dd,h,o.deco,iluminado,c1));break; }
    case 'paso_curvo': case 'arco_apuntado': case 'arco_redondo': case 'celosia_calada': { add(geometriaArquitectura(kind,w,h,dd,o.deco),mat(c1),0,0,0);
      if(kind==='paso_curvo' && o.deco?.led) {
        const border=Math.max(.02,Math.min(w*.4,h*.3,(o.deco.marco??15)/100)),x=w/2-border,y=h-border,rr=Math.max(0,Math.min(x,y,(o.deco.radio??35)/100)),p=new THREE.Path();
        p.moveTo(-x,0);p.lineTo(-x,y-rr);p.quadraticCurveTo(-x,y,-x+rr,y);p.lineTo(x-rr,y);p.quadraticCurveTo(x,y,x,y-rr);p.lineTo(x,0);
        const pts=p.getPoints(48),path=new THREE.CurvePath();for(let i=1;i<pts.length;i++)path.add(new THREE.LineCurve3(new THREE.Vector3(pts[i-1].x,pts[i-1].y,dd/2+.006),new THREE.Vector3(pts[i].x,pts[i].y,dd/2+.006)));
        const led=new THREE.MeshStandardMaterial({color:'#fff0cc',emissive:'#ffcf85',emissiveIntensity:iluminado?(o.deco.intensidadLed??2):0,roughness:.5});
        const strip=add(new THREE.TubeGeometry(path,Math.max(64,pts.length*2),.004,6,false),led,0,0,0);strip.castShadow=false;
      }
      break; }
    case 'planta': {
      const hp = h * 0.28; add(new THREE.CylinderGeometry(r * 0.62, r * 0.48, hp, 28), mat(c1, 0.6, 0.05), 0, hp / 2, 0); add(new THREE.CylinderGeometry(r * 0.58, r * 0.58, 0.01, 24), mat(new THREE.Color('#2b211c'), 1, 0), 0, hp, 0);
      hojas(9, r * 0.6, (h - hp) * 0.2, r * 0.6, hp, h * 0.92, r * 0.5, c2); break;
    }
    case 'toallas': { // pila de toallas dobladas, con el lomo redondeado hacia delante
      const n = Math.max(1, Math.round(h / 0.06)), a = h / n;
      for (let i = 0; i < n; i++) {
        const t = new THREE.Mesh(new RoundedBoxGeometry(w * (i % 2 ? 0.97 : 1), a * 0.94, dd * (i % 2 ? 1 : 0.97), 4, a * 0.42), new THREE.MeshStandardMaterial({ color: o.color || '#efe9df', roughness: 1 }));
        t.position.y = a * (i + 0.5); t.castShadow = t.receiveShadow = true; g.add(t);
      }
      break;
    }
    case 'jarra_agua': { // bandeja con una jarra de cristal y tres vasos
      const vidrio = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }), agua = new THREE.MeshPhysicalMaterial({ color: 0xcfe6ea, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false });
      const pon = (geo, m, x, y, z) => { const t = new THREE.Mesh(geo, m); t.position.set(x, y, z); g.add(t); return t; };
      const ban = pon(new RoundedBoxGeometry(w, 0.016, dd, 3, 0.007), new THREE.MeshStandardMaterial({ color: o.color || '#2a211b', roughness: 0.6 }), 0, 0.008, 0); ban.castShadow = ban.receiveShadow = true;
      const H = h - 0.02, r = Math.min(0.055, dd * 0.27), jx = -w * 0.25;
      const perfil = [[r * 0.85, 0], [r, H * 0.12], [r, H * 0.5], [r * 0.68, H * 0.78], [r * 0.8, H]].map(p => new THREE.Vector2(p[0], p[1]));
      pon(new THREE.LatheGeometry(perfil, 32), vidrio, jx, 0.017, 0);
      pon(new THREE.CylinderGeometry(r * 0.95, r * 0.82, H * 0.55, 32), agua, jx, 0.018 + H * 0.275, 0);
      const asa = pon(new THREE.TorusGeometry(H * 0.2, 0.005, 8, 24, Math.PI), vidrio, jx - r * 0.82, 0.017 + H * 0.6, 0); asa.rotation.z = Math.PI / 2;
      [[-0.012, 0.03], [0.035, -0.02], [-0.02, -0.035]].forEach(([x, z], i) => { const l = pon(new THREE.CylinderGeometry(0.02, 0.02, 0.004, 20), new THREE.MeshStandardMaterial({ color: 0xf2d24a, roughness: 0.6 }), jx + x * 0.7, 0.05 + H * 0.13 * i, z * 0.7); l.rotation.set(1.2, 0, i); });
      [[w * 0.08, -dd * 0.18], [w * 0.3, -dd * 0.18], [w * 0.19, dd * 0.2]].forEach(([x, z]) => { pon(new THREE.CylinderGeometry(0.031, 0.026, Math.min(0.1, H * 0.5), 24, 1, true), vidrio, x, 0.017 + Math.min(0.1, H * 0.5) / 2, z); });
      break;
    }
    case 'planta_alta': {
      const hp = h * 0.14; add(new THREE.CylinderGeometry(r * 0.55, r * 0.42, hp, 28), mat(c1, 0.6, 0.05), 0, hp / 2, 0);
      add(new THREE.CylinderGeometry(r * 0.05, r * 0.08, h * 0.62, 10), mat(new THREE.Color('#6b4f36'), 0.9, 0), 0, hp + h * 0.31, 0);
      for (let i = 0; i < 8; i++) { const hoja = add(new THREE.ConeGeometry(r * 0.16, h * 0.34, 8), mat(c2.clone().offsetHSL(0, 0, (i % 3 - 1) * 0.04), 0.8, 0), 0, 0, 0); hoja.position.set(Math.cos(i * 0.785) * r * 0.25, hp + h * 0.66, Math.sin(i * 0.785) * r * 0.25); hoja.rotation.set(Math.sin(i * 0.785) * 1.1, 0, -Math.cos(i * 0.785) * 1.1); }
      break;
    }
    case 'arbusto': {
      const hp = h * 0.35; add(new THREE.BoxGeometry(w, hp, dd), mat(c1, 0.55, 0.05), 0, hp / 2, 0);
      hojas(7, w * 0.3, (h - hp) * 0.5, dd * 0.55, hp, h * 0.7, Math.max(w, dd) * 0.28, c2); break;
    }
    case 'escultura_esfera': {
      const m = mat(c1, 0.25, 0.6); add(new THREE.CylinderGeometry(r * 0.7, r * 0.8, h * 0.06, 28), mat(new THREE.Color('#2a2a2c'), 0.6, 0.2), 0, h * 0.03, 0);
      const rs = [r * 0.62, r * 0.46, r * 0.32]; let y = h * 0.06; rs.forEach((q, i) => { y += q; add(new THREE.SphereGeometry(q, 28, 20), m, (i % 2 ? 1 : -1) * r * 0.08, y, 0); y += q * 0.9; }); break;
    }
    case 'escultura_arco': {
      const m = mat(c1, 0.3, 0.55), R = Math.min(w, h) * 0.38; add(new THREE.BoxGeometry(w * 0.7, h * 0.04, dd * 1.2), mat(new THREE.Color('#2a2a2c'), 0.6, 0.2), 0, h * 0.02, 0);
      const t = add(new THREE.TorusGeometry(R, Math.min(dd, R) * 0.16, 16, 48, Math.PI), m, 0, h * 0.04, 0); t.rotation.z = 0; break;
    }
    case 'escultura_monolito': {
      const m = mat(c1, 0.35, 0.3), me = add(new THREE.CylinderGeometry(r * 0.55, r * 0.85, h, 4), m, 0, h / 2, 0); me.rotation.y = Math.PI / 4; break;
    }
    // ── mobiliario moderno de la casa: formas limpias, tapizados suaves (esquinas redondeadas), color principal = el del objeto, color 2 = patas y herrajes
    case 'sofa_modular': case 'sofa_esquina': case 'butaca': {
      const esq = kind === 'sofa_esquina', but = kind === 'butaca', pata = 0.09, mt = mat(c1, 0.92, 0), mp = mat(c2, 0.45, 0.5), asientoH = h * 0.2, baseH = h * 0.2, rb = (x, y, z, rd = 0.03) => new RoundedBoxGeometry(x, y, z, 4, Math.min(rd, x / 2.2, y / 2.2, z / 2.2));
      const fila = (ancho, prof, ox, oz, rot) => { const gg = new THREE.Group(); gg.position.set(ox, 0, oz); gg.rotation.y = rot || 0; g.add(gg); const ad = (geo, m, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = me.receiveShadow = true; gg.add(me); return me; };
        const n = Math.max(1, Math.round(ancho / 0.78)), cw = (ancho - 0.2) / n;
        ad(rb(ancho, baseH, prof, 0.04), mt, 0, pata + baseH / 2, 0);
        for (let i = 0; i < n; i++) { ad(rb(cw - 0.01, asientoH, prof * 0.8, 0.05), mt, -ancho / 2 + 0.1 + cw * (i + 0.5), pata + baseH + asientoH / 2, prof * 0.1); ad(rb(cw - 0.02, h * 0.42, prof * 0.2, 0.05), mt, -ancho / 2 + 0.1 + cw * (i + 0.5), pata + baseH + asientoH + h * 0.16, -prof * 0.36).rotation.x = -0.12; }
        for (const sx of [-1, 1]) ad(rb(0.1, h * 0.55, prof, 0.04), mt, sx * (ancho / 2 - 0.05), pata + h * 0.27 + baseH * 0.5, 0);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) ad(new THREE.CylinderGeometry(0.02, 0.016, pata, 10), mp, sx * (ancho / 2 - 0.08), pata / 2, sz * (prof / 2 - 0.08)); };
      if (but) fila(w, dd, 0, 0, 0); else if (esq) { fila(w, dd * 0.5, 0, -dd / 2 + dd * 0.25, 0); fila(dd * 0.5 * 1.0, dd * 0.5, -w / 2 + dd * 0.25 - 0.1, dd * 0.25 - 0.05, Math.PI / 2 * 0 + 0); } else fila(w, dd, 0, 0, 0);
      break;
    }
    case 'puf': {
      add(new RoundedBoxGeometry(w, h, dd, 4, Math.min(w, dd, h) * 0.3), mat(c1, 0.94, 0), 0, h / 2, 0); break;
    }
    case 'mesa_centro': case 'mesa_alta': case 'escritorio': case 'taburete_alto': {
      const alta = kind === 'mesa_alta', tab = kind === 'taburete_alto', esc = kind === 'escritorio', gr = tab ? 0.035 : 0.04;
      if (tab) { add(new THREE.CylinderGeometry(w / 2, w / 2 * 0.95, gr, 32), mat(c1, 0.6, 0.05), 0, h - gr / 2, 0); for (const k of [0, 1, 2, 3]) add(new THREE.CylinderGeometry(0.014, 0.014, h - gr, 8), mat(c2, 0.4, 0.6), Math.cos(k * 1.5708 + 0.785) * w * 0.34, (h - gr) / 2, Math.sin(k * 1.5708 + 0.785) * w * 0.34); add(new THREE.TorusGeometry(w * 0.3, 0.008, 6, 24), mat(c2, 0.4, 0.6), 0, h * 0.35, 0).rotation.x = Math.PI / 2; break; }
      add(new RoundedBoxGeometry(w, gr, dd, 3, 0.012), mat(c1, 0.55, 0.05), 0, h - gr / 2, 0);
      if (esc) { for (const sx of [-1, 1]) { add(new THREE.BoxGeometry(0.035, h - gr, dd * 0.9), mat(c2, 0.45, 0.4), sx * (w / 2 - 0.05), (h - gr) / 2, 0); } add(new THREE.BoxGeometry(w - 0.1, h * 0.28, 0.02), mat(c2, 0.5, 0.3), 0, h * 0.62, -dd / 2 + 0.05); }
      else for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.CylinderGeometry(0.02, alta ? 0.02 : 0.016, h - gr, 10), mat(c2, 0.4, 0.6), sx * (w / 2 - 0.07), (h - gr) / 2, sz * (dd / 2 - 0.07));
      break;
    }
    case 'banco_vestuario': {
      const n = Math.max(3, Math.round(w / 0.1)), lw = w / n;
      for (let i = 0; i < n; i++) add(new THREE.BoxGeometry(lw - 0.012, 0.03, dd), mat(c1, 0.65, 0), -w / 2 + lw * (i + 0.5), h - 0.015, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.035, h - 0.03, 0.035), mat(c2, 0.4, 0.5), sx * (w / 2 - 0.1), (h - 0.03) / 2, sz * (dd / 2 - 0.05));
      add(new THREE.BoxGeometry(w - 0.2, 0.03, 0.03), mat(c2, 0.4, 0.5), 0, h * 0.3, 0); break;
    }
    case 'taquillas': {
      const n = Math.max(2, Math.round(w / 0.3)), cw = w / n, mm = mat(c1, 0.5, 0.3), mh = mat(c2, 0.35, 0.7);
      add(new THREE.BoxGeometry(w, h - 0.12, dd), mm, 0, 0.12 + (h - 0.12) / 2, 0); add(new THREE.BoxGeometry(w, 0.12, dd * 0.9), mat('#1d1d1f', 0.6, 0.2), 0, 0.06, 0);
      for (let i = 0; i < n; i++) { const x = -w / 2 + cw * (i + 0.5); add(new THREE.BoxGeometry(cw - 0.008, h - 0.16, 0.012), mat(i % 2 ? c1.clone().offsetHSL(0, 0, -0.03) : c1, 0.45, 0.35), x, 0.12 + (h - 0.12) / 2, dd / 2 + 0.006); for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(cw * 0.5, 0.008, 0.004), mh, x, h - 0.2 - k * 0.025, dd / 2 + 0.014); add(new THREE.BoxGeometry(0.012, 0.09, 0.014), mh, x + cw * 0.3, h * 0.55, dd / 2 + 0.018); }
      break;
    }
    case 'mostrador_recepcion': {
      add(new RoundedBoxGeometry(w, h * 0.9, dd * 0.55, 3, 0.02), mat(c1, 0.55, 0.08), 0, h * 0.45, dd * 0.22); add(new THREE.BoxGeometry(w + 0.04, 0.045, dd), mat(c2, 0.4, 0.15), 0, h * 0.9 + 0.022, 0);
      add(new THREE.BoxGeometry(w * 0.98, h * 0.62, 0.02), mat(c1.clone().offsetHSL(0, 0, 0.05), 0.4, 0.25), 0, h * 0.46, dd * 0.5 + 0.005);
      add(new THREE.BoxGeometry(w * 0.9, 0.012, 0.012), new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: new THREE.Color('#ffd9a0'), emissiveIntensity: 2.2 }), 0, 0.03, dd * 0.5 + 0.012); // tira LED al pie del frente
      break;
    }
    case 'estanteria_abierta': {
      const m = mat(c2, 0.4, 0.5), n = 5;
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.03, h, dd), m, sx * (w / 2 - 0.015), h / 2, 0);
      for (let i = 0; i < n; i++) add(new THREE.BoxGeometry(w, 0.03, dd), mat(c1, 0.6, 0.05), 0, 0.04 + (i * (h - 0.08)) / (n - 1), 0);
      add(new THREE.BoxGeometry(w, h, 0.012), mat(c2, 0.5, 0.3), 0, h / 2, -dd / 2 + 0.006); break;
    }
    case 'aparador': {
      add(new RoundedBoxGeometry(w, h - 0.12, dd, 3, 0.012), mat(c1, 0.55, 0.05), 0, 0.12 + (h - 0.12) / 2, 0);
      const n = Math.max(2, Math.round(w / 0.55));
      for (let i = 1; i < n; i++) add(new THREE.BoxGeometry(0.006, h - 0.2, 0.004), mat('#151515', 0.8, 0), -w / 2 + (w * i) / n, 0.12 + (h - 0.12) / 2, dd / 2 + 0.001);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.CylinderGeometry(0.018, 0.012, 0.12, 8), mat(c2, 0.4, 0.6), sx * (w / 2 - 0.08), 0.06, sz * (dd / 2 - 0.06)); break;
    }
    case 'espejo_pie': case 'espejo_pared': {
      const pie = kind === 'espejo_pie', fr = Math.max(0, Math.min(0.12, (Number.isFinite(parseFloat(o.deco?.marco)) ? parseFloat(o.deco.marco) : 3.5) * CM)), mf = mat(c2, 0.4, 0.6), radC = Math.max(0, Math.min(Math.min(w, h) / 2, (parseFloat(o.deco?.radio) || 0) * CM)), yc = pie ? h / 2 + 0.05 : h / 2;
      // la luna y el marco siguen la misma forma: rectángulo con esquinas redondeadas (radio) hasta llegar a óvalo
      const gLuna = new THREE.ExtrudeGeometry(rectRedondo(w - fr * 2, h - fr * 2, Math.max(0, radC - fr)), { depth: 0.008, bevelEnabled: false }); gLuna.translate(0, 0, -0.004);
      const luna = add(gLuna, new THREE.MeshStandardMaterial({ color: '#dfe6ea', roughness: 0.04, metalness: 1, envMapIntensity: 1.6 }), 0, yc, 0.01);
      luna.userData.espejoDeco = true;
      if (fr > 0) { // marco: anillo con la misma forma que la luna
        const sMarco = rectRedondo(w, h, radC); sMarco.holes.push(new THREE.Path(rectRedondo(w - fr * 2, h - fr * 2, Math.max(0, radC - fr)).getPoints(24)));
        const gMarco = new THREE.ExtrudeGeometry(sMarco, { depth: 0.03, bevelEnabled: false }); gMarco.translate(0, 0, -0.01); add(gMarco, mf, 0, yc, 0.005);
      }
      if (pie) for (const sx of [-1, 1]) { const p = add(new THREE.BoxGeometry(0.03, h * 0.5, 0.03), mf, sx * w * 0.38, h * 0.22, -0.12); p.rotation.x = 0.3; }
      break;
    }
    case 'lampara_pie': {
      add(new THREE.CylinderGeometry(0.14, 0.15, 0.015, 24), mat(c2, 0.4, 0.6), 0, 0.008, 0); add(new THREE.CylinderGeometry(0.008, 0.008, h * 0.82, 8), mat(c2, 0.4, 0.7), 0, h * 0.42, 0);
      add(new THREE.CylinderGeometry(r * 0.75, r, h * 0.2, 28, 1, true), new THREE.MeshStandardMaterial({ color: c1, emissive: c1, emissiveIntensity: 0.9, roughness: 0.9, side: THREE.DoubleSide }), 0, h * 0.88, 0); break;
    }
    case 'lampara_colgante': {
      const rr = r * 0.9; add(new THREE.TorusGeometry(rr, 0.018, 10, 48), new THREE.MeshStandardMaterial({ color: c1, emissive: c1, emissiveIntensity: 1.6, roughness: 0.4 }), 0, h * 0.2, 0).rotation.x = Math.PI / 2;
      add(new THREE.TorusGeometry(rr, 0.022, 10, 48), mat(c2, 0.35, 0.7), 0, h * 0.2 + 0.03, 0).rotation.x = Math.PI / 2;
      for (const a of [0, 2.094, 4.188]) add(new THREE.CylinderGeometry(0.003, 0.003, h * 0.8, 4), mat('#1a1a1a', 0.5, 0.5), Math.cos(a) * rr * 0.9, h * 0.6, Math.sin(a) * rr * 0.9); break;
    }
    case 'alfombra': {
      add(new RoundedBoxGeometry(w, Math.max(0.012, h), dd, 2, 0.005), mat(c1, 0.98, 0), 0, Math.max(0.012, h) / 2, 0);
      add(new THREE.BoxGeometry(w * 0.9, Math.max(0.014, h) + 0.001, dd * 0.9), mat(c1.clone().offsetHSL(0, 0, -0.08), 0.98, 0), 0, Math.max(0.014, h) / 2, 0); break;
    }
    case 'panel_lamas': {
      const n = Math.max(6, Math.round(w / 0.06)), lw = w / n;
      add(new THREE.BoxGeometry(w, h, 0.012), mat('#2a2a2c', 0.9, 0), 0, h / 2, 0);
      for (let i = 0; i < n; i++) add(new THREE.BoxGeometry(lw * 0.62, h, dd * 0.8), mat(c1, 0.6, 0), -w / 2 + lw * (i + 0.5), h / 2, dd * 0.4); break;
    }
    case 'tv_mural': {
      add(new THREE.BoxGeometry(w, h, dd), mat('#0c0c0d', 0.3, 0.4), 0, h / 2, 0); add(new THREE.BoxGeometry(w - 0.03, h - 0.03, 0.004), new THREE.MeshStandardMaterial({ color: '#0a0f1a', roughness: 0.08, metalness: 0.6 }), 0, h / 2, dd / 2 + 0.001); break;
    }
    case 'banco': {
      add(new THREE.BoxGeometry(w, h * 0.16, dd), mat(c1, 0.65, 0.05), 0, h * 0.92, 0);
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(w * 0.06, h * 0.84, dd * 0.9), mat(c2.clone().set(hexOk(o.deco?.color2, '#1f1f21')), 0.5, 0.4), sx * w * 0.38, h * 0.42, 0); break;
    }
    case 'columna_luz': {
      add(new THREE.CylinderGeometry(r * 1.3, r * 1.3, h * 0.03, 24), mat(new THREE.Color('#1f1f21'), 0.6, 0.3), 0, h * 0.015, 0);
      const me = add(new THREE.CylinderGeometry(r * 0.7, r * 0.7, h * 0.94, 24), new THREE.MeshStandardMaterial({ color: c1, emissive: new THREE.Color(hexOk(o.deco?.color2, '#ffd9a0')), emissiveIntensity: 1.6, roughness: 0.4 }), 0, h * 0.5, 0); me.castShadow = false; break;
    }
    case 'cuadro': {
      add(new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.04), mat(new THREE.Color('#1c1c1e'), 0.5, 0.3), 0, h / 2, 0);
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = Math.max(64, Math.round(256 * h / w)); const cx = cv.getContext('2d'), gr = cx.createLinearGradient(0, 0, cv.width, cv.height);
      gr.addColorStop(0, '#' + c1.getHexString()); gr.addColorStop(1, '#' + c2.getHexString()); cx.fillStyle = gr; cx.fillRect(0, 0, cv.width, cv.height);
      for (let i = 0; i < 5; i++) { cx.fillStyle = 'rgba(255,255,255,' + (0.05 + i * 0.03) + ')'; cx.beginPath(); cx.arc(cv.width * (0.2 + 0.15 * i), cv.height * (0.3 + 0.1 * ((i * 3) % 4)), cv.width * (0.08 + 0.03 * i), 0, 6.283); cx.fill(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const me = add(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }), 0, h / 2, 0.022); me.castShadow = false; break;
    }
    case 'jardinera_hiedra': { g.add(jardineraHiedra(o, w, dd, h, c1, c2, iluminado)); break; }
    default: {
      if (kind === 'grupo_hablando') {
        const a = figuraHumana(h, POSES.persona_de_pie, c1, new THREE.Color(hexOk(o.deco?.color2, '#2a2a3a')), new THREE.Color('#c9a98c')), b = figuraHumana(h * 0.94, POSES.grupo_hablando, c1.clone().offsetHSL(0.12, 0, 0), new THREE.Color('#2f3a4a'), new THREE.Color('#b88f72'));
        a.position.z = -0.42; b.position.z = 0.42; b.rotation.y = Math.PI; g.add(a, b);
      } else if (POSES[kind]) {
        g.add(figuraHumana(h, POSES[kind], c1, new THREE.Color(hexOk(o.deco?.color2, '#2a2a3a')), new THREE.Color('#c9a98c')));
      }
      break;
    }
  }
  return g;
}
