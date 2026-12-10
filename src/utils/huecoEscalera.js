import * as THREE from 'three';

// Hueco de escalera en un suelo o techo: a la geometría plana (en XY, antes de tumbarla) se le restan los rectángulos [x0, y0, x1, y1].
// Se recorta triángulo a triángulo, así el hueco puede tocar o salirse del borde de la sala sin romper el dibujo.
const corta = (pol, eje, v, mayor) => {
  const out = [], dentro = p => (mayor ? p[eje] >= v : p[eje] <= v);
  pol.forEach((a, i) => {
    const b = pol[(i + 1) % pol.length], da = dentro(a), db = dentro(b);
    if (da) out.push(a);
    if (da !== db) { const t = (v - a[eje]) / (b[eje] - a[eje]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  });
  return out;
};

export function recortaHuecos(geo, rects) {
  if (!rects?.length) return geo;
  const pos = geo.attributes.position, idx = geo.index;
  let pols = [];
  for (let i = 0; i < (idx ? idx.count : pos.count); i += 3) pols.push([0, 1, 2].map(k => { const n = idx ? idx.getX(i + k) : i + k; return [pos.getX(n), pos.getY(n)]; }));
  for (const [x0, y0, x1, y1] of rects) {
    pols = pols.flatMap(p => {
      const medio = corta(corta(p, 0, x0, true), 0, x1, false);
      return [corta(p, 0, x0, false), corta(p, 0, x1, true), corta(medio, 1, y0, false), corta(medio, 1, y1, true)].filter(q => q.length >= 3);
    });
  }
  const v = [], uv = [], nor = [], nz = geo.attributes.normal ? geo.attributes.normal.getZ(0) : 1;
  const orig = idx ? [0, 1, 2].map(k => [pos.getX(idx.getX(k)), pos.getY(idx.getX(k))]) : [0, 1, 2].map(k => [pos.getX(k), pos.getY(k)]);
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]), sentido = Math.sign(area(...orig)) || 1;
  for (const p of pols) for (let i = 1; i + 1 < p.length; i++) {
    let t = [p[0], p[i], p[i + 1]]; const a = area(...t); if (Math.abs(a) < 1e-9) continue; if (Math.sign(a) !== sentido) t = [t[0], t[2], t[1]];
    t.forEach(q => { v.push(q[0], q[1], 0); uv.push(q[0], q[1]); nor.push(0, 0, nz); });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.dispose(); return g;
}

// rectángulo que ocupa un hueco guardado en el plano (4 puntos), desplazado dx, dy
export const rectHueco = (pts, dx = 0, dy = 0) => {
  const xs = pts.map(q => q[0] + dx), ys = pts.map(q => q[1] + dy);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
export const huecosDe = pl => (pl?.equipos || []).filter(e => e.hueco?.length >= 3 && e.estado !== 'dem');
