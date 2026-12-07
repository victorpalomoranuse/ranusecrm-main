// Estructuras modulares de gimnasio (racks perforados): jaula de 4 patas, media jaula a pared o solo estantería, con bahías a elegir
// (peso libre, dominadas, estantería con accesorios, Smith, poleas con pesas). Se dibuja en el visor 3D y calcula la lista de piezas.
import * as THREE from 'three';

const CM = 0.01;
export const COLORES_RACK = { '#111111': 'Negro', '#2b2b2b': 'Grafito', '#8a8a8a': 'Gris', '#c8102e': 'Rojo', '#1b6dd6': 'Azul', '#f2c200': 'Amarillo', '#f5f5f5': 'Blanco' };
export const PERFILES_RACK = { 50: 'Ligero 50×50 mm', 75: 'Pesado 75×75 mm', 100: 'XL 100×100 mm' };
export const TIPOS_RACK = {
  jaula: { n: 'Jaula · 4 patas', fondo: 120, alto: 230 },
  pared: { n: 'Media jaula a pared', fondo: 45, alto: 230 },
  estanteria: { n: 'Solo estantería', fondo: 50, alto: 200 },
  media: { n: 'Media jaula exenta (half rack)', fondo: 100, alto: 230 },
  dos: { n: 'Rack de 2 montantes', fondo: 110, alto: 230 },
  cali: { n: 'Calistenia: 2 pilares y barra de dominadas', fondo: 90, alto: 250 },
  paralelas: { n: 'Paralelas', fondo: 120, alto: 120, ancho: 60 },
};
export const TIPOS_BAHIA = { libre: 'Peso libre (J-cups y seguridad)', dominadas: 'Dominadas', estanteria: 'Estantería con accesorios', smith: 'Smith', poleas: 'Poleas con pesas', vacia: 'Vacía (solo estructura)' };
export const ACCESORIOS = { kb: 'Kettlebells', mancuernas: 'Mancuernas', wallballs: 'Wall balls', discos: 'Discos', balones: 'Balones medicinales', sacos: 'Sacos de arena', vacio: 'Vacío' };

const num = (v, d, mn, mx) => { const n = Number(v); return Math.max(mn, Math.min(mx, Number.isFinite(n) ? n : d)); };
const hx = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d);

export function bahiaPorDefecto(tipo = 'libre') {
  return { tipo, niveles: 3, accesorios: ['kb', 'mancuernas', 'wallballs', 'discos', 'balones'], altJ: 130, altSeg: 75, barra: false };
}
export function rackPorDefecto(tipo = 'jaula') {
  const t = TIPOS_RACK[tipo] || TIPOS_RACK.jaula;
  const bahias = tipo === 'estanteria' ? [bahiaPorDefecto('estanteria'), bahiaPorDefecto('estanteria')] : tipo === 'cali' ? [bahiaPorDefecto('dominadas')] : tipo === 'paralelas' ? [bahiaPorDefecto('vacia')] : [bahiaPorDefecto('libre'), bahiaPorDefecto('dominadas')];
  const rack = { tipo, perfil: 75, color: '#111111', agujeros: 5, anchoBahia: t.ancho || 125, fondo: t.fondo, alto: t.alto, bahias, precios: {} };
  return { rack, ...dimRack(rack) };
}
export function normalizaRack(o) {
  const r = (o && o.rack) || {};
  const tipo = TIPOS_RACK[r.tipo] ? r.tipo : 'jaula', t = TIPOS_RACK[tipo];
  const bahias = (Array.isArray(r.bahias) && r.bahias.length ? r.bahias : [bahiaPorDefecto('libre')]).slice(0, 8).map(b => {
    const d = bahiaPorDefecto(TIPOS_BAHIA[b && b.tipo] ? b.tipo : 'libre');
    return {
      tipo: d.tipo, niveles: Math.round(num(b && b.niveles, 3, 2, 6)), altJ: num(b && b.altJ, 130, 60, 200), altSeg: num(b && b.altSeg, 75, 30, 160), barra: !!(b && b.barra),
      accesorios: Array.from({ length: 6 }, (_, i) => (ACCESORIOS[b && b.accesorios && b.accesorios[i]] ? b.accesorios[i] : d.accesorios[i % d.accesorios.length])),
    };
  });
  const precios = {}; if (r.precios && typeof r.precios === 'object') Object.keys(r.precios).slice(0, 30).forEach(k => { if (/^[a-z]{2,20}$/.test(k)) precios[k] = Math.max(0, Math.min(1e6, num(r.precios[k], 0, 0, 1e6))); });
  return { tipo, perfil: [50, 75, 100].includes(Number(r.perfil)) ? Number(r.perfil) : 75, color: hx(r.color, '#111111'), colorAcc: hx(r.colorAcc, '#1c1c1e'), agujeros: Number(r.agujeros) === 2.5 ? 2.5 : 5, anchoBahia: num(r.anchoBahia, 125, 60, 250), fondo: num(r.fondo, t.fondo, 25, 250), alto: num(r.alto, t.alto, 120, 320), bahias, precios };
}
export function dimRack(r) {
  const R = normalizaRack({ rack: r }), p = R.perfil / 10;
  return { w: Math.round((R.bahias.length * R.anchoBahia + p) * 10) / 10, d: R.fondo, alto: R.alto };
}

// ── materiales y geometrías compartidas ──
const cacheMat = new Map(), cacheTex = new Map();
function texPerforada(altoCm, paso, ancho) {
  const k = Math.round(altoCm) + '|' + paso;
  if (cacheTex.has(k)) return cacheTex.get(k);
  const cv = document.createElement('canvas'); cv.width = 32; cv.height = 32;
  const cx = cv.getContext('2d'); cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, 32, 32); cx.fillStyle = '#1a1a1a'; cx.beginPath(); cx.arc(16, 16, 5.5, 0, Math.PI * 2); cx.fill();
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, altoCm / paso); t.colorSpace = THREE.SRGBColorSpace;
  cacheTex.set(k, t); return t;
}
function mat(color, extra = {}) {
  const k = color + JSON.stringify(extra);
  if (!cacheMat.has(k)) cacheMat.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.3, ...extra }));
  return cacheMat.get(k);
}
const caja = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w * CM, h * CM, d * CM), m); o.position.set(x * CM, y * CM, z * CM); o.castShadow = o.receiveShadow = true; return o; };
const cil = (r, largo, m, x, y, z, eje = 'y') => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r * CM, r * CM, largo * CM, 14), m); o.position.set(x * CM, y * CM, z * CM);
  if (eje === 'x') o.rotation.z = Math.PI / 2; else if (eje === 'z') o.rotation.x = Math.PI / 2;
  o.castShadow = o.receiveShadow = true; return o;
};
const esfera = (r, m, x, y, z) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r * CM, 18, 12), m); o.position.set(x * CM, y * CM, z * CM); o.castShadow = o.receiveShadow = true; return o; };

export const nAccesorios = (tipo, bw) => Math.max(0, tipo === 'kb' ? Math.floor((bw - 4) / 26) : tipo === 'mancuernas' ? Math.floor((bw - 4) / 13) : tipo === 'wallballs' ? Math.floor((bw - 4) / 36) : tipo === 'discos' ? Math.floor((bw - 6) / 5) : tipo === 'balones' ? Math.floor((bw - 4) / 26) : tipo === 'sacos' ? Math.floor((bw - 4) / 27) : 0);

function accesorios(g, tipo, xc, yTab, zc, bw, prof, colAcc = '#1c1c1e') {
  const n = nAccesorios(tipo, bw); if (!n) return;
  // colores apagados, de material real (hierro fundido, cuero, goma): los colores vivos hacían que parecieran de juguete
  const oscuro = new THREE.Color(colAcc).multiplyScalar(0.55).getStyle();
  const costuras = (rad, x, y, z, col) => { const mc = mat(col, { roughness: 0.9, metalness: 0 }); for (const rot of [0, Math.PI / 2]) { const t = new THREE.Mesh(new THREE.TorusGeometry(rad * CM * 1.003, rad * CM * 0.035, 6, 32), mc); t.position.set(x * CM, y * CM, z * CM); t.rotation.y = rot; g.add(t); } };
  const paso = tipo === 'discos' ? 5 : (bw - 4) / n, x0 = xc - ((n - 1) * paso) / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * paso;
    if (tipo === 'kb') {
      // pesa rusa de hierro fundido: cuerpo negro mate algo achatado, base plana y asa gruesa
      const r = 8.5 + (i % 3) * 1.6, m = mat(colAcc, { roughness: 0.62, metalness: 0.3 });
      const cuerpo = esfera(r, m, x, yTab + r * 0.93, zc); cuerpo.scale.set(1, 0.9, 1); g.add(cuerpo);
      const base = cil(r * 0.62, 1.2, m, x, yTab + 0.6, zc, 'y'); g.add(base);
      const asa = new THREE.Mesh(new THREE.TorusGeometry(r * 0.5 * CM, r * 0.17 * CM, 10, 20), m); asa.scale.set(1, 1.12, 1); asa.position.set(x * CM, (yTab + r * 1.95) * CM, zc * CM); asa.castShadow = true; g.add(asa);

    } else if (tipo === 'mancuernas') {
      // mancuerna hexagonal: asa cromada y dos cabezas hexagonales; tumbadas con el eje hacia el frente, una al lado de otra
      const m = mat(colAcc, { roughness: 0.55, metalness: 0.35 }), hex = (rad, largo, zz) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(rad * CM, rad * CM, largo * CM, 6), m); c.rotation.x = Math.PI / 2; c.position.set(x * CM, (yTab + 5.4) * CM, zz * CM); c.castShadow = c.receiveShadow = true; g.add(c); };
      g.add(cil(1.4, 17, mat('#b9bcc0', { roughness: 0.3, metalness: 0.9 }), x, yTab + 5.4, zc, 'z')); hex(6.2, 7.5, zc - 6.2); hex(6.2, 7.5, zc + 6.2);
    } else if (tipo === 'wallballs') {
      g.add(esfera(16, mat(colAcc, { roughness: 0.9, metalness: 0 }), x, yTab + 16, zc)); costuras(16, x, yTab + 16, zc, oscuro);
    } else if (tipo === 'discos') {
      g.add(cil(22.5, 3.5, mat(colAcc, { roughness: 0.6, metalness: 0.3 }), x, yTab + 22.5, zc, 'z'));
    } else if (tipo === 'sacos') {
      // saco de arena (sandbag): cilindro de lona con los extremos redondeados, tumbado de delante hacia atrás, con dos asas y una costura
      const rad = 10.5, largo = Math.min(prof - 10, 44), mS = mat(colAcc, { roughness: 0.96, metalness: 0 });
      const cuerpo = new THREE.Mesh(new THREE.CapsuleGeometry(rad * CM, Math.max(4, largo - 2 * rad) * CM, 6, 16), mS); cuerpo.rotation.x = Math.PI / 2; cuerpo.scale.set(1, 1, 0.85); cuerpo.position.set(x * CM, (yTab + rad * 0.85) * CM, zc * CM); cuerpo.castShadow = cuerpo.receiveShadow = true; g.add(cuerpo);
      const asa = new THREE.Mesh(new THREE.TorusGeometry(rad * 0.5 * CM, 0.9 * CM, 6, 14, Math.PI), mat(oscuro, { roughness: 0.9, metalness: 0 })); asa.position.set(x * CM, (yTab + rad * 1.6) * CM, (zc - largo * 0.22) * CM); g.add(asa);
      const asa2 = asa.clone(); asa2.position.z = (zc + largo * 0.22) * CM; g.add(asa2);
      for (const dz of [-0.5, 0.5]) { const c = new THREE.Mesh(new THREE.TorusGeometry(rad * 0.99 * CM, 0.5 * CM, 5, 18), mat(oscuro, { roughness: 0.9, metalness: 0 })); c.position.set(x * CM, (yTab + rad * 0.85) * CM, (zc + dz * (largo - 2 * rad) * 0.9) * CM); c.scale.set(1, 0.85, 1); g.add(c); }
    } else if (tipo === 'balones') {
      g.add(esfera(11, mat(colAcc, { roughness: 0.9, metalness: 0 }), x, yTab + 11, zc)); costuras(11, x, yTab + 11, zc, oscuro);
    }
  }
}

export function construirRack(o) {
  const R = normalizaRack(o), g = new THREE.Group(), p = R.perfil / 10, n = R.bahias.length, W = n * R.anchoBahia + p, D = R.fondo, H = R.alto;
  const mP = new THREE.MeshStandardMaterial({ color: R.color, roughness: 0.5, metalness: 0.35, map: texPerforada(H, R.agujeros, p) });
  const mL = mat(R.color, { roughness: 0.5, metalness: 0.35 }), mM = mat('#9aa0a6', { roughness: 0.25, metalness: 0.9 }), mD = mat('#202020', { roughness: 0.5, metalness: 0.4 });
  const xs = Array.from({ length: n + 1 }, (_, i) => -W / 2 + p / 2 + i * R.anchoBahia);
  const pared = R.tipo === 'pared', uno = R.tipo === 'dos' || R.tipo === 'cali', una = pared || uno, zf = D / 2 - p / 2, zr = -D / 2 + p / 2;
  // postes
  const poste = (x, z) => { const o = caja(p, H, p, mP, x, H / 2, z); g.add(o); };
  xs.forEach(x => { poste(x, zr); if (!una) poste(x, zf); });
  // travesaños y pies
  if (R.tipo === 'jaula') {
    [zf, zr].forEach(z => g.add(caja(W, p, p, mL, 0, H - p / 2, z)));
    xs.forEach(x => { g.add(caja(p, p, D, mL, x, H - p / 2, 0)); g.add(caja(p, p, D, mL, x, p / 2, 0)); });
  } else if (R.tipo === 'media') {
    g.add(caja(W, p, p, mL, 0, H - p / 2, zr));
    xs.forEach(x => g.add(caja(p, p, D, mL, x, p / 2, 0)));
  } else if (R.tipo === 'paralelas') {
    [zf, zr].forEach(z => g.add(caja(W, p, p, mL, 0, p / 2, z)));
    xs.forEach(x => g.add(cil(2.2, D + 8, mM, x, H + 2.2, 0, 'z')));
  } else if (uno) {
    xs.forEach(x => g.add(caja(p, p, D, mL, x, p / 2, 0)));
    g.add(caja(W, p, p, mL, 0, p / 2, zr));
    if (R.tipo === 'dos') g.add(caja(W, p, p, mL, 0, H - p / 2, zr));
  } else if (pared) {
    g.add(caja(W, p, p, mL, 0, H - p / 2, zr));
    // a pared no lleva bases en el suelo: se sujeta al muro con placas de anclaje (arriba, en medio y abajo) y solo apoya en una pequeña placa
    xs.forEach(x => {
      g.add(caja(p + 6, 1, p + 6, mD, x, 0.5, zr));
      [30, H / 2, H - 30].forEach(y => { g.add(caja(p + 8, 16, 0.8, mD, x, y, -D / 2 + 0.4)); [-1, 1].forEach(s => g.add(cil(0.9, 1.4, mM, x + s * (p / 2 + 1.5), y + 5, -D / 2 + 1.1, 'z'))); });
    });
  } else {
    g.add(caja(W, p * 0.6, p * 0.6, mL, 0, H - p * 0.3, zr)); g.add(caja(W, p * 0.6, p * 0.6, mL, 0, H - p * 0.3, zf));
  }
  // bahías
  R.bahias.forEach((b, k) => {
    const x1 = xs[k], x2 = xs[k + 1], xc = (x1 + x2) / 2, bw = R.anchoBahia - p, zJ = una ? zr + p / 2 + 5 : zf;
    if (b.tipo === 'libre') {
      [x1 + p / 2 + 2.5, x2 - p / 2 - 2.5].forEach((x, i) => {
        g.add(caja(5, 7, 10, mM, x, b.altJ, zJ + (una ? 0 : -1))); g.add(caja(5, 5, 2, mM, x, b.altJ + 5, zJ + (una ? 5 : 4)));
        if (una) g.add(caja(4, 4, 38, mL, x, b.altSeg, zr + p / 2 + 19));
        else g.add(cil(1.6, D - p, mM, x, b.altSeg, 0, 'z'));
        void i;
      });
      if (b.barra) {
        g.add(cil(1.4, 220, mM, xc, b.altJ + 7, zJ, 'x'));
        [-1, 1].forEach(s => { for (let j = 0; j < 2; j++) g.add(cil(22.5, 3.2, mD, xc + s * (bw / 2 + 4 + j * 3.6), b.altJ + 7, zJ, 'x')); });
      }
    } else if (b.tipo === 'dominadas') {
      if (pared) { [x1 + p / 2 + 2, x2 - p / 2 - 2].forEach(x => g.add(caja(4, 4, 30, mL, x, H - 10, zr + p / 2 + 15))); g.add(cil(1.6, bw, mM, xc, H - 10, zr + p / 2 + 30, 'x')); }
      else g.add(cil(1.6, bw, mM, xc, H - p - 6, uno ? zr : zf, 'x'));
    } else if (b.tipo === 'estanteria') {
      const niv = b.niveles, prof = una ? 36 : D - p, zc = una ? zr + p / 2 + prof / 2 : 0, y0 = 28, y1 = H - 28;
      for (let j = 0; j < niv; j++) {
        const y = niv === 1 ? y0 : y0 + (j * (y1 - y0)) / (niv - 1);
        if (b.accesorios[j] === 'mancuernas') {
          const gi = new THREE.Group(); gi.position.set(xc * CM, y * CM, zc * CM); gi.rotation.x = 0.2; // ~11°: baja hacia delante
          gi.add(caja(bw, 2.5, prof, mD, 0, 0, 0)); gi.add(caja(bw, 4, 1.5, mD, 0, 2.5, prof / 2 - 0.75));
          accesorios(gi, 'mancuernas', 0, 1.25, 0, bw, prof, R.colorAcc); g.add(gi);
        } else {
          g.add(caja(bw, 2.5, prof, mD, xc, y, zc));
          accesorios(g, b.accesorios[j], xc, y + 1.25, zc, bw, prof, R.colorAcc);
        }
      }
    } else if (b.tipo === 'smith') {
      const zS = una ? zr + p / 2 + 12 : 0, sep = Math.min(bw / 2 - 8, 60);
      [-sep, sep].forEach(s => { g.add(cil(1.3, H - 20, mM, xc + s, (H - 20) / 2 + 8, zS)); g.add(caja(3, 3, 3, mD, xc + s, 125, zS)); });
      g.add(cil(1.4, sep * 2 + 40, mM, xc, 125, zS + 1, 'x'));
      [-sep, sep].forEach(s => g.add(caja(5, 8, 4, mL, xc + s, 70, zS)));
    } else if (b.tipo === 'poleas') {
      const zP = zr + p / 2 + 3, sep = Math.min(bw / 2 - 12, 42);
      [-sep, sep].forEach(s => {
        g.add(caja(3, H - 24, 3, mL, xc + s, (H - 24) / 2 + 6, zP)); g.add(cil(6, 2, mM, xc + s, H - 16, zP + 4, 'z')); g.add(cil(6, 2, mM, xc + s, 24, zP + 4, 'z'));
        g.add(caja(6, 8, 6, mM, xc + s, 115, zP + 4)); g.add(cil(0.35, 90, mD, xc + s + 1, 70, zP + 4)); g.add(cil(1.2, 14, mM, xc + s, 70, zP + 10, 'z'));
        for (let i = 0; i < 9; i++) g.add(caja(20, 10, 18, mD, xc + s, 8 + i * 11.5, zP - 12));
      });
    }
  });
  g.userData.dim = { w: W, d: D, alto: H };
  return g;
}

export function calculosRack(o) {
  const R = normalizaRack(o), p = R.perfil / 10, n = R.bahias.length, pared = R.tipo === 'pared', una = pared || R.tipo === 'dos' || R.tipo === 'cali', avisos = [];
  const postes = (n + 1) * (una ? 1 : 2), lista = [];
  const add = (k, nombre, q, u) => { if (q > 0) lista.push([k, nombre, q, u]); };
  add('postes', 'Postes perforados ' + R.perfil + ' mm × ' + R.alto + ' cm (agujeros cada ' + R.agujeros + ' cm)', postes, 'ud');
  if (R.tipo === 'jaula') { add('travesanos', 'Travesaños superiores en largo (' + Math.round(n * R.anchoBahia + p) + ' cm)', 2, 'ud'); add('laterales', 'Travesaños laterales y bases (' + R.fondo + ' cm)', (n + 1) * 2, 'ud'); }
  if (pared) { add('travesanos', 'Travesaño superior (' + Math.round(n * R.anchoBahia + p) + ' cm)', 1, 'ud'); add('anclajes', 'Placas de anclaje a muro (arriba, en medio y abajo de cada poste) con sus tornillos', (n + 1) * 3, 'ud'); }
  if (R.tipo === 'estanteria') add('travesanos', 'Travesaños superiores en largo', 2, 'ud');
  if (R.tipo === 'media') { add('travesanos', 'Travesaño superior trasero (' + Math.round(n * R.anchoBahia + p) + ' cm)', 1, 'ud'); add('laterales', 'Bases en el suelo (' + R.fondo + ' cm)', n + 1, 'ud'); }
  if (R.tipo === 'dos' || R.tipo === 'cali') { add('laterales', 'Pies en el suelo (' + R.fondo + ' cm)', n + 1, 'ud'); add('travesanos', 'Travesaño de base trasero (' + Math.round(n * R.anchoBahia + p) + ' cm)', 1, 'ud'); if (R.tipo === 'dos') add('travesanos2', 'Travesaño superior (' + Math.round(n * R.anchoBahia + p) + ' cm)', 1, 'ud'); }
  if (R.tipo === 'paralelas') { add('barrasp', 'Barras de paralelas (' + (R.fondo + 8) + ' cm)', n + 1, 'ud'); add('laterales', 'Bases en el suelo (' + Math.round(n * R.anchoBahia + p) + ' cm)', 2, 'ud'); }
  let jc = 0, seg = 0, barras = 0, dom = 0, bal = 0, smith = 0, pol = 0; const acc = { kb: 0, mancuernas: 0, wallballs: 0, discos: 0, balones: 0, sacos: 0 };
  R.bahias.forEach(b => {
    if (b.tipo === 'libre') { jc++; seg++; if (b.barra) barras++; } else if (b.tipo === 'dominadas') dom++;
    else if (b.tipo === 'estanteria') { bal += b.niveles; for (let j = 0; j < b.niveles; j++) { const a = b.accesorios[j]; if (acc[a] !== undefined) acc[a] += nAccesorios(a, R.anchoBahia - p); } }
    else if (b.tipo === 'smith') smith++; else if (b.tipo === 'poleas') pol++;
  });
  add('jcups', 'Pares de J-cups', jc, 'par'); add('seguridad', pared ? 'Pares de brazos de seguridad' : 'Pares de barras de seguridad', seg, 'par'); add('dominadas', 'Barras de dominadas', dom, 'ud');
  add('baldas', 'Baldas de estantería (' + Math.round(R.anchoBahia - p) + ' cm)', bal, 'ud'); add('smith', 'Máquinas Smith (guías y barra)', smith, 'ud'); add('poleas', 'Torres de poleas con pila de pesas', pol, 'ud'); add('barra', 'Barras olímpicas con discos', barras, 'ud');
  add('kb', 'Kettlebells', acc.kb, 'ud'); add('sacos', 'Sacos de arena', acc.sacos, 'ud'); add('manc', 'Mancuernas (unidades)', acc.mancuernas * 2, 'ud'); add('wall', 'Wall balls', acc.wallballs, 'ud'); add('discos', 'Discos', acc.discos, 'ud'); add('balones', 'Balones medicinales', acc.balones, 'ud');
  let total = 0; lista.forEach(([k, , q]) => { total += (R.precios[k] || 0) * q; });
  if (pared) avisos.push('A pared: comprueba que el muro aguanta los anclajes (hormigón o bloque macizo).');
  if (R.alto > 260) avisos.push('Con más de 260 cm de alto, comprueba la altura libre de la sala.');
  if (R.bahias.some(b => b.tipo === 'poleas') && R.fondo < 90 && !pared) avisos.push('Las torres de poleas piden fondo: 90 cm o más.');
  avisos.push('Es un diseño orientativo: las medidas reales dependen del fabricante.');
  return { R, lista, total, avisos, ...dimRack(R) };
}
export function textoRack(o) {
  const { R, lista, total, avisos, w, d, alto } = calculosRack(o), f = v => Number(v).toLocaleString('es-ES', { maximumFractionDigits: 2 });
  return ['Rack modular · ' + TIPOS_RACK[R.tipo].n + ' · ' + f(w) + ' × ' + f(d) + ' × ' + f(alto) + ' cm', 'Bahías: ' + R.bahias.map((b, i) => (i + 1) + ' ' + TIPOS_BAHIA[b.tipo]).join(' | '), '', ...lista.map(([k, n, q, u]) => '- ' + n + ': ' + f(q) + ' ' + u + (R.precios[k] ? ' (' + f(R.precios[k] * q) + ' €)' : '')), ...(total > 0 ? ['', 'Total: ' + f(total) + ' €'] : []), '', ...avisos.map(a => '* ' + a)].join('\n');
}
