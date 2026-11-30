// Cortinas y estores: cortina de onda (con riel al techo o barra a pared), estor enrollable, estor de paquete,
// panel japonés y veneciana. Ancho, alto, apertura, tejido (opacidad) y colores se ajustan en el panel del 3D.
import * as THREE from 'three';

const CM = 0.01;
export const TIPOS_CORTINA = {
  cortina: { n: 'Cortina (ondas)' },
  enrollable: { n: 'Estor enrollable' },
  paquete: { n: 'Estor de paquete (plegable)' },
  japones: { n: 'Panel japonés' },
  veneciana: { n: 'Veneciana (lamas)' },
};
export const TEJIDOS_CORTINA = { visillo: 'Visillo (muy translúcido)', translucido: 'Translúcido', opaco: 'Opaco', blackout: 'Blackout (no pasa luz)' };
export const MONTAJES_CORTINA = { techo: 'Al techo', pared: 'A pared (sobre el hueco)' };
export const COLORES_CORTINA = { '#f4f1ea': 'Blanco roto', '#e9e1d3': 'Lino', '#cdbfa8': 'Arena', '#9a9186': 'Topo', '#5d5a55': 'Gris marengo', '#2b2b2d': 'Negro', '#6d7d6a': 'Verde salvia', '#8a5a44': 'Terracota' };
const OPACIDAD = { visillo: 0.45, translucido: 0.75, opaco: 0.97, blackout: 1 };

const num = (v, d, mn, mx) => { const n = Number(v); return Math.max(mn, Math.min(mx, Number.isFinite(n) ? n : d)); };
const hx = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d);

export function normalizaCortina(o) {
  const r = (o && o.cortina) || {};
  return {
    tipo: TIPOS_CORTINA[r.tipo] ? r.tipo : 'cortina',
    ancho: num(r.ancho, 200, 30, 1200), alto: num(r.alto, 250, 40, 600),
    montaje: r.montaje === 'pared' ? 'pared' : 'techo',
    apertura: num(r.apertura, 0, 0, 100), lado: ['centro', 'izq', 'der'].includes(r.lado) ? r.lado : 'centro',
    tejido: OPACIDAD[r.tejido] !== undefined ? r.tejido : 'translucido',
    color: hx(r.color, '#e9e1d3'), colorHerraje: hx(r.colorHerraje, '#2b2b2d'),
    hojas: Math.round(num(r.hojas, 3, 2, 8)), lama: num(r.lama, 25, 16, 50), giro: num(r.giro, 20, 0, 85),
  };
}
export function cortinaPorDefecto(tipo = 'cortina') {
  const base = { tipo, ancho: 200, alto: 250, montaje: 'techo', apertura: 0, lado: 'centro', tejido: tipo === 'cortina' ? 'translucido' : 'opaco', color: '#e9e1d3', colorHerraje: '#2b2b2d' };
  if (tipo === 'enrollable' || tipo === 'paquete' || tipo === 'veneciana') { base.ancho = 120; base.alto = 150; base.montaje = 'pared'; }
  const cortina = normalizaCortina({ cortina: base });
  return { cortina, ...dimCortina(cortina) };
}
export function dimCortina(r) {
  const C = normalizaCortina({ cortina: r });
  const fondo = C.tipo === 'cortina' ? 16 : C.tipo === 'japones' ? 4 + C.hojas * 2 : C.tipo === 'veneciana' ? 6 : 8;
  return { w: Math.round(C.ancho + (C.tipo === 'cortina' && C.montaje === 'pared' ? 30 : 0)), d: fondo, alto: Math.round(C.alto) };
}

const matTela = (C) => new THREE.MeshStandardMaterial({ color: C.color, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, transparent: OPACIDAD[C.tejido] < 1, opacity: OPACIDAD[C.tejido], depthWrite: OPACIDAD[C.tejido] >= 0.9 });
const matHerraje = (C) => new THREE.MeshStandardMaterial({ color: C.colorHerraje, roughness: 0.35, metalness: 0.6 });
const caja = (w, h, d, m, x, y, z, zona) => { const o = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.2) * CM, Math.max(h, 0.2) * CM, Math.max(d, 0.2) * CM), m); o.position.set(x * CM, y * CM, z * CM); o.castShadow = true; o.receiveShadow = true; o.userData.zonaCort = zona; return o; };
const cil = (r, largo, m, x, y, z, zona) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r * CM, r * CM, largo * CM, 18), m); o.rotation.z = Math.PI / 2; o.position.set(x * CM, y * CM, z * CM); o.castShadow = true; o.userData.zonaCort = zona; return o; };

// lienzo con ondas verticales (cortina) u horizontales (estor de paquete)
function lienzoOndas(ancho, alto, ondaCm, amp, eje, m) {
  const segX = Math.max(8, Math.round(ancho / 4)), segY = eje === 'h' ? Math.max(8, Math.round(alto / 4)) : 4;
  const g = new THREE.PlaneGeometry(ancho * CM, alto * CM, eje === 'v' ? segX : 4, segY), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / CM, y = p.getY(i) / CM;
    const z = eje === 'v' ? Math.sin((x / ondaCm) * Math.PI * 2) * amp : Math.max(0, Math.sin(((y + alto / 2) / ondaCm) * Math.PI)) * amp;
    p.setZ(i, z * CM);
  }
  g.computeVertexNormals();
  const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; o.userData.zonaCort = 'tela'; return o;
}

export function construirCortina(o) {
  const C = normalizaCortina(o), g = new THREE.Group(), mT = matTela(C), mH = matHerraje(C), W = C.ancho, H = C.alto, ap = C.apertura / 100;
  const pared = C.montaje === 'pared';
  if (C.tipo === 'cortina') {
    // riel al techo (perfil fino) o barra a pared con soportes
    if (pared) { g.add(cil(1.4, W + 30, mH, 0, H + 4, 4, 'herraje')); [-1, 1].forEach(s => g.add(caja(2, 2, 10, mH, s * (W / 2 + 8), H + 4, -1, 'herraje'))); }
    else g.add(caja(W + 4, 2.5, 4, mH, 0, H + 1.25, 0, 'herraje'));
    const altoTela = H - (pared ? 0 : 1), cerrado = Math.max(0.12, 1 - ap); // la tela recogida ocupa como mínimo un 12 %
    const panel = (anchoTela, cx) => { const m = lienzoOndas(anchoTela, altoTela, Math.max(6, 10 * cerrado + 4 * (1 - cerrado)), 3 + 4 * (1 - cerrado), 'v', mT); m.position.set(cx * CM, (altoTela / 2) * CM, 2 * CM); return m; };
    if (C.lado === 'centro') { const a = (W / 2) * cerrado; g.add(panel(a, -W / 2 + a / 2)); g.add(panel(a, W / 2 - a / 2)); }
    else { const a = W * cerrado, s = C.lado === 'izq' ? -1 : 1; g.add(panel(a, s * (W / 2 - a / 2))); }
  } else if (C.tipo === 'enrollable') {
    const caida = Math.max(4, H * (1 - ap));
    g.add(cil(3, W + 2, mT, 0, H - 3, 0, 'tela'));
    [-1, 1].forEach(s => g.add(caja(2, 7, 7, mH, s * (W / 2 + 1), H - 3, 0, 'herraje')));
    const t = new THREE.Mesh(new THREE.PlaneGeometry(W * CM, caida * CM), mT); t.position.set(0, (H - 3 - caida / 2) * CM, 3 * CM); t.castShadow = true; t.userData.zonaCort = 'tela'; g.add(t);
    g.add(caja(W, 2.5, 1.5, mH, 0, H - 3 - caida, 3, 'herraje'));
  } else if (C.tipo === 'paquete') {
    const caida = Math.max(15, H * (1 - ap)), pliegue = 25, nP = Math.max(1, Math.round(caida / pliegue));
    g.add(caja(W, 4, 5, mH, 0, H - 2, 0, 'herraje'));
    const t = lienzoOndas(W, caida, caida / nP, 2.5 + ap * 4, 'h', mT); t.position.set(0, (H - 4 - caida / 2) * CM, 3 * CM); g.add(t);
    g.add(caja(W, 1.5, 1.5, mH, 0, H - 4 - caida, 3, 'herraje'));
  } else if (C.tipo === 'japones') {
    const nH = C.hojas, aH = W / nH + 3;
    g.add(caja(W + 6, 3, nH * 2 + 3, mH, 0, H + 1.5, 0, 'herraje'));
    for (let i = 0; i < nH; i++) {
      // abiertos: los paneles se apilan a un lado
      const x0 = -W / 2 + aH / 2 + i * (W - aH) / Math.max(1, nH - 1), xA = (C.lado === 'der' ? 1 : -1) * (W / 2 - aH / 2), x = x0 + (xA - x0) * ap, z = (i - (nH - 1) / 2) * 2;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(aH * CM, (H - 4) * CM), mT); p.position.set(x * CM, ((H - 4) / 2 + 1) * CM, z * CM); p.castShadow = true; p.userData.zonaCort = 'tela'; g.add(p);
      g.add(caja(aH, 3, 1, mH, x, 1.5, z, 'herraje'));
    }
  } else { // veneciana
    const caida = Math.max(8, H * (1 - ap)), paso = C.lama * 0.85, n = Math.max(1, Math.floor((caida - 6) / paso));
    g.add(caja(W, 4, 5, mH, 0, H - 2, 0, 'herraje'));
    const gL = new THREE.BoxGeometry(W * CM, 0.2 * CM, C.lama * CM), mL = new THREE.MeshStandardMaterial({ color: C.color, roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide });
    for (let i = 0; i < n; i++) { const l = new THREE.Mesh(gL, mL); l.position.set(0, (H - 6 - i * paso) * CM, 0); l.rotation.x = (C.giro * Math.PI) / 180; l.castShadow = true; l.userData.zonaCort = 'tela'; g.add(l); }
    g.add(caja(W, 2, 3, mH, 0, H - 6 - n * paso, 0, 'herraje'));
  }
  g.userData.dim = dimCortina(C);
  return g;
}

export function textoCortina(o) {
  const C = normalizaCortina(o);
  return TIPOS_CORTINA[C.tipo].n + ' · ' + Math.round(C.ancho) + ' × ' + Math.round(C.alto) + ' cm · ' + TEJIDOS_CORTINA[C.tejido].split(' (')[0] + ' · ' + MONTAJES_CORTINA[C.montaje].toLowerCase();
}
