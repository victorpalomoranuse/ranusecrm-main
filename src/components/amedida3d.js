// Obra a medida dibujada en Planos (muebles, teles, jardineras, espejos, logos, fachada) y tomas eléctricas, en 3D.
// Cada pieza llega como su huella en planta (pts: trasera A, trasera B, frente B, frente A, en cm) y su altura z0–z1.
import * as THREE from 'three';
import { LOGO_RANUSE } from './logoRanuse.js';

const CM = 0.01;
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });

// veta de madera dibujada en un lienzo (siempre igual)
function lienzo(tipo, baseColor) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const cx = cv.getContext('2d'), az = i => { const v = Math.sin(i * 91.7) * 43758.5453; return v - Math.floor(v); };
  cx.fillStyle = baseColor; cx.fillRect(0, 0, 512, 512);
  if (tipo === 'madera') for (let i = 0; i < 260; i++) {
    const x = az(i) * 512;
    cx.strokeStyle = i % 3 ? 'rgba(45,22,8,' + (0.05 + az(i + 3) * 0.2) + ')' : 'rgba(255,220,175,' + (0.05 + az(i + 5) * 0.12) + ')';
    cx.lineWidth = 0.6 + az(i + 1) * 3.5; cx.beginPath(); cx.moveTo(x, -10);
    cx.bezierCurveTo(x + (az(i + 2) - 0.5) * 30, 170, x + (az(i + 4) - 0.5) * 30, 340, x + (az(i + 6) - 0.5) * 18, 522); cx.stroke();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
const madera = (color, extra = {}) => mat(0xffffff, { map: lienzo('madera', color), roughness: 0.55, ...extra });
// tira LED a lo largo del pie de una pieza, por delante de su cara
const tira = (g, W, y, z, luz) => { if (luz) caja(g, W - 8, 2, 1.5, 0, y, z, luz('#ffd48a')); };

// Chapa de acero corten: marrón óxido apagado, manchas suaves, picaduras y grano, en planchas con junta (la textura cubre 240 cm de ancho)
function corten() {
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const x = cv.getContext('2d'), az = i => { const v = Math.sin(i * 91.7) * 43758.5453; return v - Math.floor(v); };
  x.fillStyle = '#5f3022'; x.fillRect(0, 0, S, S);
  const mancha = (n, sem, rMin, rMax, cols, a) => {
    for (let i = 0; i < n; i++) {
      const k = sem + i * 7, r = rMin + az(k + 2) * az(k + 3) * (rMax - rMin), px = az(k) * S, py = az(k + 1) * S, c = cols[i % cols.length];
      for (const dx of [-S, 0, S]) {
        const g = x.createRadialGradient(px + dx, py, 0, px + dx, py, r);
        g.addColorStop(0, 'rgba(' + c + ',' + a + ')'); g.addColorStop(1, 'rgba(' + c + ',0)');
        x.fillStyle = g; x.fillRect(px + dx - r, py - r, 2 * r, 2 * r);
      }
    }
  };
  mancha(80, 1, 90, 340, ['120,60,38', '60,34,28', '104,48,30', '98,68,66'], 0.34);
  mancha(900, 500, 5, 50, ['132,70,42', '46,26,20', '112,56,34', '112,80,76'], 0.24);
  for (let i = 0; i < 110; i++) { // velos verticales muy suaves
    const px = az(i + 9000) * S, w = 6 + az(i + 9001) * az(i + 9002) * 44, y0 = az(i + 9004) * S * 0.9 - S * 0.1, l = S * (0.15 + az(i + 9005) * 0.5);
    const c = i % 3 ? '48,24,18' : '128,92,88', g = x.createLinearGradient(0, y0, 0, y0 + l);
    g.addColorStop(0, 'rgba(' + c + ',0)'); g.addColorStop(0.5, 'rgba(' + c + ',' + (0.05 + az(i + 9006) * 0.07) + ')'); g.addColorStop(1, 'rgba(' + c + ',0)');
    x.fillStyle = g; x.fillRect(px, y0, w, l);
  }
  for (let i = 0; i < 2600; i++) { // picaduras en racimos
    const k = 20000 + i * 3, gr = Math.floor(i / 60);
    const px = az(gr * 11 + 5) * S + (az(k) - 0.5) * 170, py = az(gr * 13 + 7) * S + (az(k + 1) - 0.5) * 170;
    x.fillStyle = 'rgba(28,14,10,' + (0.2 + az(k + 2) * 0.45) + ')'; x.beginPath(); x.arc(px, py, 0.6 + az(k + 2) * az(k) * 2.6, 0, 7); x.fill();
  }
  const d = x.getImageData(0, 0, S, S), p = d.data; let sem = 7;
  for (let i = 0; i < p.length; i += 4) {
    sem = (sem * 16807) % 2147483647;
    const n = (sem / 2147483647 - 0.5) * 24;
    p[i] += n; p[i + 1] += n * 0.75; p[i + 2] += n * 0.6;
  }
  x.putImageData(d, 0, 0);
  for (const j of [0, S / 2]) { x.fillStyle = 'rgba(18,8,5,.7)'; x.fillRect(j, 0, 4, S); x.fillStyle = 'rgba(190,130,100,.22)'; x.fillRect(j + 4, 0, 2, S); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

// Coloca un grupo en la trasera de la pieza: x a lo largo (centrado), y hacia arriba, z hacia fuera de la pared
function marco(pts) {
  const [a, b, c, d] = pts;
  const atras = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], frente = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2];
  const D = Math.hypot(frente[0] - atras[0], frente[1] - atras[1]) || 1;
  const g = new THREE.Group();
  g.position.set(atras[0] * CM, 0, atras[1] * CM);
  g.rotation.y = Math.atan2((frente[0] - atras[0]) / D, (frente[1] - atras[1]) / D);
  return { g, W: Math.hypot(b[0] - a[0], b[1] - a[1]), D };
}
// caja en cm: centro en x, base en y, desde z0 hasta z0+fondo
function caja(g, w, h, d, x, y, z, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w * CM, h * CM, d * CM), material);
  m.position.set(x * CM, (y + h / 2) * CM, (z + d / 2) * CM);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}
function plano(g, geo, x, y, z, material) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x * CM, y * CM, z * CM);
  g.add(m);
  return m;
}
// hojas: bolitas facetadas repartidas de forma fija (siempre la misma planta)
function follaje(g, x0, x1, y, alto, z0, z1, n, cuelga = 0) {
  const geo = new THREE.IcosahedronGeometry(9 * CM, 0);
  const tonos = [0x3f6b35, 0x52823f, 0x6b9a4b].map(c => mat(c, { roughness: 0.95, flatShading: true }));
  const az = i => { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); };
  tonos.forEach((m, t) => {
    const cuantas = Math.ceil(n / 3), malla = new THREE.InstancedMesh(geo, m, cuantas), o = new THREE.Object3D();
    for (let i = 0; i < cuantas; i++) {
      const k = i * 3 + t + 1;
      o.position.set((x0 + az(k) * (x1 - x0)) * CM, (y - cuelga * az(k + 7) + alto * az(k + 3) * az(k + 5)) * CM, (z0 + az(k + 11) * (z1 - z0)) * CM);
      o.rotation.set(az(k + 1) * 3, az(k + 2) * 3, az(k + 4) * 3);
      o.scale.setScalar(0.7 + az(k + 9) * 0.9);
      o.updateMatrix(); malla.setMatrixAt(i, o.matrix);
    }
    malla.castShadow = true; g.add(malla);
  });
}
// marca las mallas de una pieza que cambian con su color (am.col); dim = medidas en cm para repetir una textura
const tinta = (malla, dim, extra) => { malla.userData.pinta = { dim, extra }; return malla; };
// logotipo de 8 gotas apuntando al centro
function gotas(g, R, x, y, z, material) {
  for (let i = 0; i < 8; i++) {
    const r = R * (i % 2 ? 0.15 : 0.19), c = R * (i % 2 ? 0.62 : 0.68), s = new THREE.Shape();
    s.moveTo(0, R * 0.12 * CM);
    s.lineTo(r * 0.92 * CM, (c - r * 0.4) * CM);
    s.absarc(0, c * CM, r * CM, -0.4, Math.PI + 0.4, false);
    s.lineTo(0, R * 0.12 * CM);
    const m = plano(g, new THREE.ShapeGeometry(s), x, y, z, material);
    m.rotation.z = i * Math.PI / 4;
  }
}
// logo real de Ranuse (contornos del DXF): 8 pétalos azul / naranja / verde con su hueco; S = tamaño en cm
const COL_LOGO = { AZUL: '#2f6fe0', NARANJA: '#f5892a', VERDE: '#3fae55' };
function logoReal(g, S, x, y, z, hacerMat, escala = 1, brillo = null) {
  const k = S * escala / 100 * CM, dentro = (p, poly) => { let d = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) d = !d; } return d; };
  const area = p => Math.abs(p.reduce((t, q, i) => t + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0) / 2);
  Object.keys(COL_LOGO).forEach(capa => {
    const polis = LOGO_RANUSE.filter(o => o.l === capa).map(o => o.p).sort((a, b) => area(b) - area(a));
    const fuera = polis.filter(p => !polis.some(o => o !== p && area(o) > area(p) && dentro(p[0], o)));
    fuera.forEach(p => {
      const sh = new THREE.Shape(p.map(q => new THREE.Vector2(q[0] * k, q[1] * k)));
      polis.filter(h => h !== p && dentro(h[0], p) && area(h) < area(p)).forEach(h => sh.holes.push(new THREE.Path(h.map(q => new THREE.Vector2(q[0] * k, q[1] * k)))));
      const pet = plano(g, new THREE.ShapeGeometry(sh), x, y, z, hacerMat(COL_LOGO[capa]));
      if (brillo !== null) tinta(pet, null, { brillo });
    });
  });
}
// letras en relieve color piedra sobre el corten (como los rótulos de fachada de referencia): serif elegante, muy espaciada, con sombra para dar volumen
let fuenteRotulo = null;
function letrero(texto, alto) {
  const cv = document.createElement('canvas'); cv.width = 1536; cv.height = 512;
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const pinta = () => {
    const cx = cv.getContext('2d'); cx.clearRect(0, 0, 1536, 512);
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const px = 300; cx.font = '600 ' + px + 'px Cinzel, "Trajan Pro", "Times New Roman", serif';
    if ('letterSpacing' in cx) cx.letterSpacing = Math.round(px * 0.28) + 'px';
    const w = cx.measureText(texto).width, k = w > 1440 ? 1440 / w : 1;
    cx.save(); cx.translate(768 + (('letterSpacing' in cx) ? px * 0.14 : 0), 270); cx.scale(k, k);
    cx.shadowColor = 'rgba(0,0,0,0.55)'; cx.shadowBlur = 14; cx.shadowOffsetX = 5; cx.shadowOffsetY = 7;
    cx.fillStyle = '#d9cdb5'; cx.fillText(texto, 0, 0);
    cx.shadowColor = 'transparent'; cx.fillStyle = '#efe6d3'; cx.fillText(texto, -2, -2);
    cx.restore(); t.needsUpdate = true;
  };
  pinta();
  if (!fuenteRotulo && typeof FontFace !== 'undefined') fuenteRotulo = new FontFace('Cinzel', 'url(/fonts/Cinzel.ttf)').load().then(ff => { document.fonts.add(ff); return true; }).catch(() => false);
  if (fuenteRotulo) fuenteRotulo.then(ok => { if (ok) pinta(); });
  return new THREE.Mesh(new THREE.PlaneGeometry(alto * 3 * CM, alto * CM), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.7, metalness: 0, alphaTest: 0.02 }));
}

const PIEZAS = {
  est(g, am, W, D, z0, H, luz) {
    const roble = madera('#86603d'), fondo = madera('#6d4b2e'), cols = Math.max(1, Math.round(W / 60)), cw = W / cols, puerta = Math.min(80, H * 0.36);
    caja(g, W - 4, 8, D - 6, 0, z0, 0, mat(0x55555a));
    tinta(caja(g, W, H - 8, 2, 0, z0 + 8, 0, fondo), [W, H]);
    // como en la ficha de Planos: hornacinas de 26 cm de fondo con una tira LED bajo cada balda
    const prof = Math.min(26, D - 8), baldas = [puerta + (H - puerta) / 3, puerta + (H - puerta) * 2 / 3, H - 2.5];
    tinta(caja(g, W - 5, H - 8 - puerta, D - prof, 0, z0 + puerta, 0, fondo), [W, H]);
    for (let i = 0; i <= cols; i++) tinta(caja(g, 2.5, H - 8, D, -W / 2 + i * cw + (i === 0 ? 1.25 : i === cols ? -1.25 : 0), z0 + 8, 0, roble), [D, H]);
    [8, puerta, puerta + (H - puerta) / 3, puerta + (H - puerta) * 2 / 3, H - 2.5].forEach(y => tinta(caja(g, W, 2.5, D, 0, z0 + y, 0, roble), [W, D]));
    for (let i = 0; i < cols; i++) {
      const x = -W / 2 + cw * (i + 0.5);
      tinta(caja(g, cw - 3, puerta - 10, 2, x, z0 + 10, D - 2, roble), [cw, puerta]);
      // tirador negro vertical en el canto alto de la puerta (en el del medio, a la izquierda; en los demás, a la derecha), como en el alzado
      caja(g, 1.4, 16, 2, i === 1 ? -W / 2 + cw * i + 6 : -W / 2 + cw * (i + 1) - 6, z0 + puerta - 40, D, mat(0x1c1c1e));
      if (luz) baldas.forEach(y => caja(g, cw - 8, 1, 1.5, x, z0 + y - 3.5, D - prof + 1, luz('#ffd48a')));
    }
  },
  tv(g, am, W, D, z0, H) {
    caja(g, W, H, 4, 0, z0, 0, mat(0x111114, { roughness: 0.4 }));
    caja(g, W - 3, H - 3, 0.4, 0, z0 + 1.5, 4, mat(0x23262d, { roughness: 0.15, metalness: 0.4 }));
  },
  jar(g, am, W, D, z0, H) {
    tinta(caja(g, W, 22, D, 0, z0, 0, mat(0x2b2723)), [W, 22]);
    follaje(g, -W / 2 + 5, W / 2 - 5, z0 + 26, H - 30, 4, D + 8, Math.round(W * 0.9), 45);
  },
  jard(g, am, W, D, z0, H, luz) {
    tinta(caja(g, W, H, D, 0, z0, 0, mat(am.c || 0xc9a98a, { roughness: 0.95 })), [W, H]);
    caja(g, W - 14, 1, D - 14, 0, z0 + H, 7, mat(0x3a2a1c));
    if (!am.sinLed) tira(g, W, z0 + 3, D + 0.2, luz);
    follaje(g, -W / 2 + 10, W / 2 - 10, z0 + H + 6, am.selva ? 90 : 40, 10, D - 10, Math.round(W * (am.selva ? 0.7 : 0.4)));
  },
  pan(g, am, W, D, z0, H, luz) {
    if (!am.esp) { tinta(caja(g, W, H, D, 0, z0, 0, mat(am.c || 0xb9a58c)), [W, H]); return; }
    // retroiluminado: resplandor cálido que se derrama por la pared alrededor del espejo, y el filo encendido
    const M = 34, k = 3, cv = document.createElement('canvas'); cv.width = Math.round((W + 2 * M) * k); cv.height = Math.round((H + 2 * M) * k);
    const x = cv.getContext('2d'); x.fillStyle = '#ffc877'; x.shadowColor = '#ffb95c'; x.shadowBlur = M * k * 0.75;
    for (let i = 0; i < 3; i++) x.fillRect((M - 3) * k, (M - 3) * k, (W + 6) * k, (H + 6) * k);
    x.globalCompositeOperation = 'destination-out'; x.shadowBlur = 0; x.shadowColor = 'transparent'; x.fillRect((M + 8) * k, (M + 8) * k, (W - 16) * k, (H - 16) * k); // hueco detrás del espejo: así el halo nunca se ve por delante
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
    plano(g, new THREE.PlaneGeometry((W + 2 * M) * CM, (H + 2 * M) * CM), 0, z0 + H / 2, 0.7, luz.halo ? luz.halo(tx) : new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, toneMapped: false }));
    plano(g, new THREE.PlaneGeometry((W + 5) * CM, (H + 5) * CM), 0, z0 + H / 2, 1, luz('#fff0d0'));
    const m = caja(g, W, H, 2, 0, z0, D - 2, mat(0xdfe6ea, { roughness: 0.04, metalness: 1, envMapIntensity: 1.6 }));
    m.userData.espejoDeco = true;
  },
  // círculo rehundido del logo: aro de luz, fondo y gotas, enrasado con la cara del trasdosado
  logo(g, am, W, D, z0, H, luz) {
    const R = Math.min(W, H) / 2, y = z0 + H / 2;
    if (am.vol) { // disco volado: tablero redondo separado 4 cm de la pared, con la luz escondida detrás
      const M = 36, cv = document.createElement('canvas'); cv.width = cv.height = 1024;
      const x = cv.getContext('2d'), k = 512 / (R + M), gr = x.createRadialGradient(512, 512, (R - 2) * k, 512, 512, 512);
      gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(0.16, 'rgba(255,205,135,.8)'); gr.addColorStop(0.5, 'rgba(255,196,120,.3)'); gr.addColorStop(1, 'rgba(255,190,110,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 1024, 1024);
      x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(512, 512, (R - 8) * k, 0, 7); x.fill(); // detrás del disco no hace falta y así nunca se cuela por delante
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      const halo = plano(g, new THREE.PlaneGeometry(2 * (R + M) * CM, 2 * (R + M) * CM), 0, y, D + 1.2, luz.halo ? luz.halo(tx) : new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, toneMapped: false }));
      halo.userData.ledPerim = true; halo.raycast = () => {};
      for (let i = 0; i < 24; i++) { const t = (i + 0.5) / 24 * 2 * Math.PI, mk = new THREE.Object3D(); mk.position.set(Math.cos(t) * (R - 3) * CM, (y + Math.sin(t) * (R - 3)) * CM, (D + 3) * CM); mk.rotation.z = t + Math.PI / 2; mk.userData.ledSeg = { len: 2 * Math.PI * (R - 3) / 24 * CM, col: '#ffd27a', lado: 1 }; g.add(mk); } // luz real al exportar a D5 o Blender
      const aro = plano(g, new THREE.TorusGeometry((R - 3) * CM, 0.6 * CM, 8, 128), 0, y, D + 3, luz('#ffd27a')); aro.castShadow = false;
      const disco = plano(g, new THREE.CylinderGeometry(R * CM, R * CM, 3 * CM, 128), 0, y, D + 5.5, mat(0x3a2c22, { roughness: 0.85 }));
      disco.rotation.x = Math.PI / 2; disco.castShadow = disco.receiveShadow = true; tinta(disco, [W, H]);
      if (!am.sg) logoReal(g, R * 1.4, 0, y, D + 7.2, () => mat(0xe7d4b7, { roughness: 0.5 }));
      return;
    }
    plano(g, new THREE.CircleGeometry(R * CM, 64), 0, y, D + 0.3, mat(0x6e5f4e));
    plano(g, new THREE.RingGeometry((R - 8) * CM, (R - 3) * CM, 64), 0, y, D + 0.6, luz('#ffd27a'));
    plano(g, new THREE.CircleGeometry((R - 8) * CM, 64), 0, y, D + 0.6, mat(0xe9dfcd));
    if (!am.sg) logoReal(g, (R - 8) * 1.5, 0, y, D + 1, c => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.55, roughness: 0.6 }), 1, 0.55);
  },
  logoc(g, am, W, D, z0, H, luz) {
    const R = Math.min(W, H) / 2, y = z0 + H / 2;
    logoReal(g, R * 2.06, 0, y, D - 1, () => luz('#ffb347'));
    logoReal(g, R * 2, 0, y, D, () => mat(0xffd98a, { emissive: 0x8a5a20, roughness: 0.5 }), 1, 0.5);
  },
  lam(g, am, W, D, z0, H, luz) {
    const listón = madera('#94653e'), paso = 10, n = Math.max(1, Math.floor(W / paso));
    for (let i = 0; i < n; i++) tinta(caja(g, 5.5, H, D, -W / 2 + (i + 0.5) * (W / n), z0, 0, listón), [5.5, H]);
    tira(g, W, z0 + 1, D + 0.4, luz);
  },
  cort(g, am, W, D, z0, H, luz) {
    if (am.chapa) { caja(g, W, H, D, 0, z0, 0, mat(am.chapa, { roughness: 0.7, metalness: 0.15 })); tira(g, W, z0 + 1, D + 0.4, luz); return; } // chapa lacada: las letras son un objeto aparte de la escena
    const oxido = corten(); oxido.repeat.set(W / 240, 1);
    tinta(caja(g, W, H, D, 0, z0, 0, mat(0xffffff, { map: oxido, roughness: 0.9, metalness: 0.1 })), [W, H]);
    tira(g, W, z0 + 1, D + 0.4, luz);
    if (!am.txt) return;
    const t = letrero(am.txt, Math.min(H * 0.2, W * 0.12));
    t.position.set(0, (z0 + H * 0.58) * CM, (D + 0.5) * CM); g.add(t);
  },
};
// banco de obra: base de fábrica retranqueada y asiento de listones de madera
const LETRA_FRASE = 'Montserrat, "Helvetica Neue", Arial, sans-serif';
// tamaño de letra (cm) con el que caben todas las líneas en un ancho de W cm, sin pasar de «max»
export function tamFrase(lineas, W, max) {
  const x = document.createElement('canvas').getContext('2d'); x.font = '400 100px ' + LETRA_FRASE;
  const ancho = Math.max(1, ...lineas.map(t => x.measureText(t).width + Math.max(0, t.length - 1) * 20)); // separación entre letras: 0,2 de su tamaño
  return Math.min(max, (W - 2) * 100 / ancho);
}
// reparte una frase en n líneas de largo parecido, sin partir palabras
export function parteFrase(texto, n) {
  const ps = texto.split(/[\s|]+/).filter(Boolean); n = Math.max(1, Math.min(n, ps.length));
  const largo = (i, j) => ps.slice(i, j).join(' ').length, memo = {};
  const f = (i, k) => memo[i + ',' + k] || (memo[i + ',' + k] = (() => {
    if (k === 1) return [largo(i, ps.length), [ps.slice(i).join(' ')]];
    let mejor = null;
    for (let j = i + 1; j <= ps.length - k + 1; j++) { const r = f(j, k - 1), m = Math.max(largo(i, j), r[0]); if (!mejor || m < mejor[0]) mejor = [m, [ps.slice(i, j).join(' '), ...r[1]]]; }
    return mejor;
  })());
  return ps.length ? f(0, n)[1].join('|') : '';
}
// frase decorativa en letras finas, con un velo de luz cálida detrás
PIEZAS.frase = (g, am, W, D, z0, H) => {
  const tono = /^#[0-9a-f]{6}/i.test(am.col || '') ? am.col.slice(0, 7) : null;
  if (am.tl > 0) { // frase con tamaño de letra y alineación elegidos en el visor: una o varias líneas en letra fina
    const lineas = String(am.txt || '').split('|'), k = Math.min(16, 4096 / W), AN = Math.round(W * k), al = Math.max(16, Math.round(H * k));
    const c = document.createElement('canvas'); c.width = AN; c.height = al;
    const x = c.getContext('2d'), em = tamFrase(lineas, W, am.tl) * k, sep = em * 0.2, paso = al / lineas.length;
    x.textBaseline = 'middle'; x.fillStyle = tono || '#2f2014'; x.shadowColor = 'rgba(255,206,130,.6)'; x.shadowBlur = 14;
    x.font = '400 ' + em + 'px ' + LETRA_FRASE; if ('letterSpacing' in x) x.letterSpacing = sep + 'px'; else x.textAlign = 'left';
    lineas.forEach((t, i) => { const an = x.measureText(t).width - ('letterSpacing' in x ? sep : 0), hueco = AN - an - 8 * k * 0.2; x.fillText(t, am.al === 'l' ? k * 0.8 : am.al === 'r' ? hueco : (AN - an) / 2, paso * (i + 0.5)); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    plano(g, new THREE.PlaneGeometry(W * CM, H * CM), 0, z0 + H / 2, D + 0.4, new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false }));
    return;
  }
  // en una sola línea: letra fina, muy espaciada, como rótulo de interiorismo
  if (!String(am.txt || '').includes('|')) {
    const AN = 4096, al = Math.max(64, Math.round(AN * H / W)), c = document.createElement('canvas'); c.width = AN; c.height = al;
    const x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = tono || '#2f2014'; x.shadowColor = 'rgba(255,206,130,.6)'; x.shadowBlur = 14;
    const corto = String(am.txt || '').length <= 8; // rótulo breve (p. ej. GYM): letra fina muy espaciada, más elegante
    let px = Math.round(al * 0.62); const fuente = () => { x.font = (corto ? '300 ' : '400 ') + px + 'px Montserrat, "Helvetica Neue", Arial, sans-serif'; if ('letterSpacing' in x) x.letterSpacing = Math.round(px * (corto ? 0.5 : 0.2)) + 'px'; };
    fuente(); const ancho = x.measureText(am.txt || '').width; if (ancho > AN - 60) { px = Math.floor(px * (AN - 60) / ancho); fuente(); }
    x.fillText(am.txt || '', AN / 2, al / 2);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    plano(g, new THREE.PlaneGeometry(W * CM, H * CM), 0, z0 + H / 2, D + 0.4, new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false }));
    return;
  }
  const lineas = String(am.txt || '').split('|'), alto = Math.round(2048 * H / W);
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = alto;
  const cx = cv.getContext('2d'), paso = alto / (lineas.length + 0.2);
  cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillStyle = tono || '#2f1b0e'; cx.shadowColor = 'rgba(255,206,130,.55)'; cx.shadowBlur = 10;
  if ('letterSpacing' in cx) cx.letterSpacing = '8px';
  lineas.forEach((t, i) => { cx.font = (i ? '600 ' : '700 ') + Math.round(paso * 0.64) + 'px Montserrat, "Helvetica Neue", Arial, sans-serif'; cx.fillText(t, 1024, paso * (i + 0.6), 2000); });
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
  plano(g, new THREE.PlaneGeometry(W * CM, H * CM), 0, z0 + H / 2, D + 0.4, new THREE.MeshBasicMaterial({ map: tx, transparent: true, toneMapped: false }));
};
PIEZAS.baj = (g, am, W, D, z0, H, luz) => {
  tinta(caja(g, W, H - 6, D - 8, 0, z0, 0, mat(am.c || 0xc9a98a, { roughness: 0.95 })), [W, H]);
  const liston = madera('#8a5f3c'), n = 4, paso = D / n;
  liston.map.rotation = Math.PI / 2;
  for (let i = 0; i < n; i++) caja(g, W, 6, paso - 1.2, 0, z0 + H - 6, i * paso, liston);
  tira(g, W, z0 + 2, D - 7.8, luz);
};
PIEZAS.mueble = PIEZAS.faldon = (g, am, W, D, z0, H) => { caja(g, W, H, D, 0, z0, 0, mat(am.c || 0xc9a98a, { roughness: 0.92 })); };

// Armarios y mostradores de la biblioteca (no tienen modelo 3D): mueble de roble con puertas, tiradores negros, zócalo y, si es bajo, encimera de piedra.
// Medidas en cm; queda centrado en el origen, con puertas por las dos caras largas
export function muebleMadera(w, d, h) {
  const g = new THREE.Group(), largo = Math.max(w, d), fondo = Math.min(w, d), bajo = h <= 130;
  const roble = madera('#86603d'), sombra = madera('#5e4027'), negro = mat(0x161618, { roughness: 0.4, metalness: 0.5 });
  const top = bajo ? 4 : 0, alto = h - 8 - top, n = Math.max(1, Math.round(largo / 55)), cw = largo / n, z = -fondo / 2;
  caja(g, largo - 6, 8, fondo - 8, 0, 0, z + 4, negro);
  caja(g, largo, alto, fondo - 4, 0, 8, z + 2, sombra);
  for (const cara of [z, fondo / 2 - 2]) for (let i = 0; i < n; i++) {
    const x = -largo / 2 + cw * (i + 0.5);
    caja(g, cw - 0.8, alto - 0.8, 2, x, 8.4, cara, roble);
    caja(g, 1.4, Math.min(34, alto * 0.4), 1.6, x + (i % 2 ? -1 : 1) * (cw / 2 - 5), 8 + alto * (bajo ? 0.45 : 0.4), cara < 0 ? cara - 1.6 : cara + 2, negro);
  }
  if (bajo) caja(g, largo + 3, top, fondo + 3, 0, h - top, z - 1.5, mat(0xd9cfc0, { roughness: 0.35 }));
  if (d > w) g.rotation.y = Math.PI / 2;
  return g;
}

// qué piezas dejan cambiar el color (la tele y el espejo, no)
export const seTine = am => !!am && am.k !== 'tv' && am.k !== 'faldon' && !(am.k === 'pan' && am.esp) && !(am.k === 'logo' && am.sg && !am.vol);
export const colorBase = am => (am.vol ? '#3a2c22' : COLOR_PIEZA[am.k] || am.c || '#c9a98a');
const COLOR_PIEZA = { logoc: '#ffd98a', logo: '#2f6fe0', lam: '#94653e', cort: '#5f3022', est: '#86603d', jar: '#2b2723', frase: '#2f2014' };
// color liso elegido para la pieza («#rrggbb», o «#rrggbb!» si brilla como un LED); las texturas («tex:…») las pone el visor, que es quien las tiene
function ponColor(malla, col, hechos) {
  const { extra = {} } = malla.userData.pinta, hex = col.slice(0, 7), led = col.endsWith('!');
  if (!hechos.m) {
    hechos.m = mat(hex, { roughness: malla.material.roughness ?? 0.75 });
    if (led || extra?.brillo) { hechos.m.emissive.set(hex); hechos.m.emissiveIntensity = led ? 1.8 : extra.brillo; }
    if (led) hechos.m.userData.ledColor = true;
  }
  malla.material = hechos.m;
}

export function piezaAMedida(am, luz) {
  if (am.o3) return null; // en el 3D esta pieza es un objeto editable de la escena (mueble a medida)
  if (!Array.isArray(am.pts) || am.pts.length < 4) return null;
  const H = am.z1 - am.z0;
  if (!(H > 0)) return null;
  const { g, W, D } = marco(am.pts);
  (PIEZAS[am.k] || PIEZAS.mueble)(g, am, W, D, am.z0, H, luz);
  g.userData = { capa: 'aMedida', aMedidaId: am.id, am, caja: new THREE.Box3(new THREE.Vector3(-W / 2 * CM, am.z0 * CM, -0.01), new THREE.Vector3(W / 2 * CM, am.z1 * CM, D * CM + 0.01)) };
  const hechos = {};
  g.traverse(o => {
    o.raycast = () => {};
    if (o === g || o.userData.espejoDeco) return;
    const { pinta } = o.userData;
    if (pinta && /^#[0-9a-f]{6}!?$/i.test(am.col || '')) ponColor(o, am.col, hechos);
    else if (pinta && am.col) o.material = o.material.clone(); // va a llevar textura: material propio
    o.userData = pinta ? { capa: 'aMedida', pinta } : { capa: 'aMedida' };
  });
  return g;
}

// Exterior para el render: solera de hormigón alrededor del local (está dentro de una nave o carpa, sin césped)
export function exterior(muros) {
  const xs = [], ys = [];
  for (const m of muros || []) for (const p of [m.a, m.b]) { xs.push(p[0]); ys.push(p[1]); }
  if (!xs.length) return null;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), margen = 900;
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const cx = cv.getContext('2d'), az = i => { const v = Math.sin(i * 73.1) * 43758.5453; return v - Math.floor(v); };
  cx.fillStyle = '#a9a7a3'; cx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const r = 8 + az(i) * 70, x = az(i + 1) * 512, y = az(i + 2) * 512, g = cx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, i % 2 ? 'rgba(255,255,255,.035)' : 'rgba(40,38,35,.035)'); g.addColorStop(1, 'rgba(128,128,128,0)');
    cx.fillStyle = g; cx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 3000; i++) { cx.fillStyle = i % 2 ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.1)'; cx.fillRect(az(i + 3) * 512, az(i + 4) * 512, 1.5, 1.5); }
  cx.strokeStyle = 'rgba(60,58,54,.45)'; cx.lineWidth = 2; cx.strokeRect(0, 0, 512, 512); // junta de retracción cada 3 m
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  const w = x1 - x0 + 2 * margen, d = y1 - y0 + 2 * margen;
  t.repeat.set(w / 300, d / 300);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w * CM, d * CM), mat(0xffffff, { map: t, roughness: 0.85 }));
  m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2 * CM, -0.008, (y0 + y1) / 2 * CM); m.receiveShadow = true;
  m.raycast = () => {}; m.userData = { capa: 'aMedida' };
  return m;
}

// Placa de enchufe, datos o cuadro en la cara de la pared (las ocultas dentro de un mueble no se dibujan)
export function tomaElectrica(t) {
  if (t.oculto) return null;
  if (t.k === 'altavoz') { // empotrado en el techo: aro y rejilla redonda a ras
    const g = new THREE.Group(), aro = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.008, 36), mat(0xf2efe9, { roughness: 0.6 })), rej = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 36), mat(0xdcd8d0, { roughness: 0.9 }));
    aro.position.y = -0.004; rej.position.y = -0.006; g.add(aro, rej); g.position.set(t.p[0] * CM, t.z * CM, t.p[1] * CM);
    g.traverse(o => { o.raycast = () => {}; o.userData = { capa: 'aMedida' }; });
    return g;
  }
  const g = new THREE.Group();
  g.position.set(t.p[0] * CM, 0, t.p[1] * CM);
  g.rotation.y = Math.atan2(t.n[0], t.n[1]);
  const cuadro = t.k === 'cuadro', w = cuadro ? 40 : t.z < 5 ? 14 : 9, h = cuadro ? 50 : t.z < 5 ? 2 : 9;
  caja(g, w, h, t.z < 5 ? 14 : 1.4, 0, Math.max(0.2, t.z - h / 2), 0, mat(t.k === 'e220' ? 0x8f1f46 : 0xf4f2ee, { roughness: 0.4 }));
  g.traverse(o => { o.raycast = () => {}; o.userData = { capa: 'aMedida' }; });
  return g;
}
