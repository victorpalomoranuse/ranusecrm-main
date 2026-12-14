// Obra a medida dibujada en Planos (muebles, teles, jardineras, espejos, logos, fachada) y tomas eléctricas, en 3D.
// Cada pieza llega como su huella en planta (pts: trasera A, trasera B, frente B, frente A, en cm) y su altura z0–z1.
import * as THREE from 'three';

const CM = 0.01;
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });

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
function letrero(texto, alto) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 384;
  const cx = cv.getContext('2d');
  cx.font = '800 300px Montserrat, Arial, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.shadowColor = '#ffb347'; cx.shadowBlur = 40; cx.fillStyle = '#ffe2a8'; cx.fillText(texto, 512, 200, 980);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(alto * 2.67 * CM, alto * CM), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
}

const PIEZAS = {
  est(g, am, W, D, z0, H) {
    const madera = mat(0x84603f), fondo = mat(0x6b4c31), cols = Math.max(1, Math.round(W / 60)), cw = W / cols, puerta = Math.min(80, H * 0.36);
    caja(g, W - 4, 8, D - 6, 0, z0, 0, mat(0x55555a));
    caja(g, W, H - 8, 2, 0, z0 + 8, 0, fondo);
    for (let i = 0; i <= cols; i++) caja(g, 2.5, H - 8, D, -W / 2 + i * cw + (i === 0 ? 1.25 : i === cols ? -1.25 : 0), z0 + 8, 0, madera);
    [8, puerta, puerta + (H - puerta) / 3, puerta + (H - puerta) * 2 / 3, H - 2.5].forEach(y => caja(g, W, 2.5, D, 0, z0 + y, 0, madera));
    for (let i = 0; i < cols; i++) {
      const x = -W / 2 + cw * (i + 0.5);
      caja(g, cw - 3, puerta - 10, 2, x, z0 + 10, D - 2, madera);
      caja(g, 1.5, 22, 2, x + cw * 0.36, z0 + puerta / 2 - 6, D, mat(0x1c1c1e));
    }
  },
  tv(g, am, W, D, z0, H) {
    caja(g, W, H, 4, 0, z0, 0, mat(0x111114, { roughness: 0.4 }));
    caja(g, W - 3, H - 3, 0.4, 0, z0 + 1.5, 4, mat(0x23262d, { roughness: 0.15, metalness: 0.4 }));
  },
  jar(g, am, W, D, z0, H) {
    caja(g, W, 22, D, 0, z0, 0, mat(0x2b2723));
    follaje(g, -W / 2 + 5, W / 2 - 5, z0 + 26, H - 30, 4, D + 8, Math.round(W * 0.9), 45);
  },
  jard(g, am, W, D, z0, H) {
    caja(g, W, H, D, 0, z0, 0, mat(am.c || 0xc9a98a, { roughness: 0.95 }));
    caja(g, W - 14, 1, D - 14, 0, z0 + H, 7, mat(0x3a2a1c));
    follaje(g, -W / 2 + 10, W / 2 - 10, z0 + H + 6, am.selva ? 90 : 40, 10, D - 10, Math.round(W * (am.selva ? 0.7 : 0.4)));
  },
  pan(g, am, W, D, z0, H, luz) {
    if (!am.esp) { caja(g, W, H, D, 0, z0, 0, mat(am.c || 0xb9a58c)); return; }
    plano(g, new THREE.PlaneGeometry((W + 14) * CM, (H + 14) * CM), 0, z0 + H / 2, 0.6, luz('#ffd9a0'));
    const m = caja(g, W, H, 2, 0, z0, D - 2, mat(0xdfe6ea, { roughness: 0.04, metalness: 1, envMapIntensity: 1.6 }));
    m.userData.espejoDeco = true;
  },
  // círculo rehundido del logo: aro de luz, fondo y gotas, enrasado con la cara del trasdosado
  logo(g, am, W, D, z0, H, luz) {
    const R = Math.min(W, H) / 2, y = z0 + H / 2;
    plano(g, new THREE.CircleGeometry(R * CM, 64), 0, y, D + 0.3, mat(0x6e5f4e));
    plano(g, new THREE.RingGeometry((R - 8) * CM, (R - 3) * CM, 64), 0, y, D + 0.6, luz('#ffd27a'));
    plano(g, new THREE.CircleGeometry((R - 8) * CM, 64), 0, y, D + 0.6, mat(0xe9dfcd));
    gotas(g, (R - 8) * 0.72, 0, y, D + 1, mat(0x9d8d77));
  },
  logoc(g, am, W, D, z0, H, luz) {
    const R = Math.min(W, H) / 2, y = z0 + H / 2;
    gotas(g, R * 1.04, 0, y, D - 1, luz('#ffb347'));
    gotas(g, R, 0, y, D, mat(0xffd98a, { emissive: 0x8a5a20, roughness: 0.5 }));
  },
  lam(g, am, W, D, z0, H) {
    const madera = mat(0x8a5f3c), paso = 10, n = Math.max(1, Math.floor(W / paso));
    for (let i = 0; i < n; i++) caja(g, 5.5, H, D, -W / 2 + (i + 0.5) * (W / n), z0, 0, madera);
  },
  cort(g, am, W, D, z0, H) {
    caja(g, W, H, D, 0, z0, 0, mat(0x8a4726, { roughness: 0.9, metalness: 0.25 }));
    if (!am.txt) return;
    const t = letrero(am.txt, Math.min(H * 0.34, W * 0.3));
    t.position.set(0, (z0 + H * 0.58) * CM, (D + 0.5) * CM); g.add(t);
  },
};
// banco de obra: base de fábrica retranqueada y asiento de listones de madera
PIEZAS.baj = (g, am, W, D, z0, H) => {
  caja(g, W, H - 6, D - 8, 0, z0, 0, mat(am.c || 0xc9a98a, { roughness: 0.95 }));
  const madera = mat(0x8a5f3c, { roughness: 0.6 }), n = 4, paso = D / n;
  for (let i = 0; i < n; i++) caja(g, W, 6, paso - 1.2, 0, z0 + H - 6, i * paso, madera);
};
PIEZAS.mueble = PIEZAS.faldon = (g, am, W, D, z0, H) => { caja(g, W, H, D, 0, z0, 0, mat(am.c || 0xc9a98a, { roughness: 0.92 })); };

export function piezaAMedida(am, luz) {
  if (!Array.isArray(am.pts) || am.pts.length < 4) return null;
  const H = am.z1 - am.z0;
  if (!(H > 0)) return null;
  const { g, W, D } = marco(am.pts);
  (PIEZAS[am.k] || PIEZAS.mueble)(g, am, W, D, am.z0, H, luz);
  g.userData = { capa: 'aMedida', aMedidaId: am.id };
  g.traverse(o => { o.raycast = () => {}; if (o !== g && !o.userData.espejoDeco) o.userData = { capa: 'aMedida' }; });
  return g;
}

// Exterior para el render: acera de losas alrededor del local y césped más allá
export function exterior(muros) {
  const xs = [], ys = [];
  for (const m of muros || []) for (const p of [m.a, m.b]) { xs.push(p[0]); ys.push(p[1]); }
  if (!xs.length) return null;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const g = new THREE.Group();
  const losas = () => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const cx = cv.getContext('2d');
    cx.fillStyle = '#b9b3aa'; cx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) { cx.fillStyle = i % 2 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.07)'; cx.fillRect((i * 97) % 256, (i * 57 + (i >> 3)) % 256, 2, 2); }
    cx.strokeStyle = '#8f8981'; cx.lineWidth = 3; cx.strokeRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  };
  const piso = (margen, y, material) => {
    const w = x1 - x0 + 2 * margen, d = y1 - y0 + 2 * margen;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w * CM, d * CM), material);
    m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2 * CM, y, (y0 + y1) / 2 * CM); m.receiveShadow = true;
    g.add(m); return [w, d];
  };
  piso(900, -0.016, mat(0x7d9560, { roughness: 1 }));
  const t = losas(), [w, d] = piso(350, -0.008, mat(0xffffff, { map: t, roughness: 0.92 }));
  t.repeat.set(w / 90, d / 90);
  g.traverse(o => { o.raycast = () => {}; o.userData = { capa: 'aMedida' }; });
  return g;
}

// Placa de enchufe, datos o cuadro en la cara de la pared (las ocultas dentro de un mueble no se dibujan)
export function tomaElectrica(t) {
  if (t.oculto) return null;
  const g = new THREE.Group();
  g.position.set(t.p[0] * CM, 0, t.p[1] * CM);
  g.rotation.y = Math.atan2(t.n[0], t.n[1]);
  const cuadro = t.k === 'cuadro', w = cuadro ? 40 : t.z < 5 ? 14 : 9, h = cuadro ? 50 : t.z < 5 ? 2 : 9;
  caja(g, w, h, t.z < 5 ? 14 : 1.4, 0, Math.max(0.2, t.z - h / 2), 0, mat(t.k === 'e220' ? 0x8f1f46 : 0xf4f2ee, { roughness: 0.4 }));
  g.traverse(o => { o.raycast = () => {}; o.userData = { capa: 'aMedida' }; });
  return g;
}
