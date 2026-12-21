import * as THREE from 'three';

// Cara de una malla a partir de un triángulo: la usan el editor 3D (pintar cara a cara) y la distribución del cliente, para que coincidan.
export function regionTriangulos(geo, seed, angDeg) {
  const pos = geo.attributes.position, idx = geo.index, nTri = idx ? idx.count / 3 : pos.count / 3;
  if (seed == null || seed < 0 || seed >= nTri) return new Set();
  geo.userData = geo.userData || {};
  const cc = geo.userData.regCache || (geo.userData.regCache = {}), ck = seed + '|' + angDeg;
  if (cc[ck]) return cc[ck];
  if (angDeg >= 180) { const todos = new Set(); for (let t = 0; t < nTri; t++) todos.add(t); return (cc[ck] = todos); }
  let ad = geo.userData.adj;
  if (!ad) {
    const normales = new Array(nTri), borde = new Map(), vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
    const hash = i => Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < nTri; t++) {
      a.fromBufferAttribute(pos, vi(t, 0)); b.fromBufferAttribute(pos, vi(t, 1)); c.fromBufferAttribute(pos, vi(t, 2));
      normales[t] = new THREE.Vector3().subVectors(b, a).cross(c.clone().sub(a)).normalize();
      const hs = [hash(vi(t, 0)), hash(vi(t, 1)), hash(vi(t, 2))];
      for (let e = 0; e < 3; e++) { const k = [hs[e], hs[(e + 1) % 3]].sort().join('|'); if (!borde.has(k)) borde.set(k, []); borde.get(k).push(t); }
    }
    const vecinos = Array.from({ length: nTri }, () => []);
    borde.forEach(l => { for (let i = 0; i < l.length; i++) for (let j = 0; j < l.length; j++) if (i !== j) vecinos[l[i]].push(l[j]); });
    ad = geo.userData.adj = { normales, vecinos };
  }
  const lim = Math.cos((angDeg * Math.PI) / 180), visto = new Set([seed]), cola = [seed];
  while (cola.length) {
    const t = cola.pop();
    for (const n of ad.vecinos[t]) if (!visto.has(n) && ad.normales[n].dot(ad.normales[t]) >= lim && ad.normales[n].dot(ad.normales[seed]) > 0) { visto.add(n); cola.push(n); }
  }
  return (cc[ck] = visto);
}
