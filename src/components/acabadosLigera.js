import * as THREE from 'three';
import { regionTriangulos } from './caras3d';

// Acabados reales en la distribución del cliente. Cada acabado llega ya resuelto del servidor: { c } color, { t, tam, tamH } foto de la textura,
// { led } cara que da luz, { esp } espejo. La textura se proyecta a su tamaño real según hacia dónde mira cada cara (los modelos no traen buenas coordenadas).
const CM = 0.01;
export function proyectaUV(geo, M) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone(), p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 2 < p.count; i += 3) {
    [a, b, c].forEach((q, k) => q.fromBufferAttribute(p, i + k).applyMatrix4(M));
    n.subVectors(b, a).cross(e.subVectors(c, a)); const x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z);
    [a, b, c].forEach((q, k) => { const u = y >= x && y >= z ? [q.x, q.z] : x >= z ? [q.z, q.y] : [q.x, q.y]; uv[(i + k) * 2] = u[0]; uv[(i + k) * 2 + 1] = u[1]; });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (!g.attributes.normal) g.computeVertexNormals(); return g;
}
export function creaAcabados(copiaTex) {
  const cache = new Map();
  const material = f => {
    const k = JSON.stringify(f); if (cache.has(k)) return cache.get(k);
    let m;
    if (f.led) m = new THREE.MeshBasicMaterial({ color: new THREE.Color(f.c).lerp(new THREE.Color('#fff'), 0.35), toneMapped: false, side: THREE.DoubleSide });
    else if (f.esp) m = new THREE.MeshStandardMaterial({ color: f.c, roughness: 0.06, metalness: 1, side: THREE.DoubleSide });
    else if (f.t) { const t = copiaTex(f.t); t.repeat.set(1 / ((f.tam || 100) * CM), 1 / ((f.tamH || f.tam || 100) * CM)); m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.72, side: THREE.DoubleSide }); }
    else m = new THREE.MeshStandardMaterial({ color: f.c, roughness: 0.72, side: THREE.DoubleSide });
    cache.set(k, m); return m;
  };
  const pinta = (x, f) => { x.material = material(f); if (f.t) x.geometry = proyectaUV(x.geometry, x.matrixWorld); };
  // pieza construida como en el editor: se cambian sus texturas de prueba por las reales y se pinta cada cara elegida a mano
  const viste = (raiz, regs) => {
    raiz.updateMatrixWorld(true); const mallas = []; let n = 0;
    raiz.traverse(x => { if (x.isMesh) mallas.push([x, regs?.['i' + (n++)]]); });
    for (const [x, lista] of mallas) {
      const geo = x.geometry, f = Array.isArray(x.material) ? null : x.material.map?.userData?.f;
      (lista || []).forEach((r, i) => {
        const tris = regionTriangulos(geo, r.tri, r.ang || 25), p = geo.attributes.position, ix = geo.index, P = []; if (!tris.size || !r.f) return;
        tris.forEach(t => { for (let k = 0; k < 3; k++) { const j = ix ? ix.getX(t * 3 + k) : t * 3 + k; P.push(p.getX(j), p.getY(j), p.getZ(j)); } });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
        const m = material(r.f).clone(); m.polygonOffset = true; m.polygonOffsetFactor = -3 - Math.min(i, 20) * 0.5; m.polygonOffsetUnits = -3 - Math.min(i, 20) * 2;
        if (r.f.t) m.map = material(r.f).map; // la misma textura: cuando termina de bajar se ve en todas
        const o = new THREE.Mesh(r.f.t ? proyectaUV(g, x.matrixWorld) : g, m); o.receiveShadow = true; x.add(o);
      });
      if (f) pinta(x, f);
    }
    return raiz;
  };
  // modelo descargado: cada parte con lo que se le puso en el editor (cara o parte pintada, y si no, el color de la pieza entera); lo demás, como viene
  const visteModelo = (raiz, f, partes) => {
    raiz.updateMatrixWorld(true);
    raiz.traverse(x => { if (!x.isMesh) return; const mt = Array.isArray(x.material) ? x.material[0] : x.material, q = partes?.[x.name] || partes?.[mt?.name], v = q && !(q.parcial && mt?.map && !f) ? q : f; /* una cara suelta pintada sobre una pieza con dibujo (la arcade) no borra el dibujo */ if (v) pinta(x, v); else if (mt && mt.metalness > 0.6 && !mt.metalnessMap) { x.material = mt.clone(); x.material.metalness = 0.6; } });
    return raiz;
  };
  const texturas = texs => Object.entries(texs || {}).map(([k, f]) => ({ id: k.slice(4), tam: 100, f }));
  const aux = { texturaDe: t => { const x = new THREE.Texture(); x.userData = { f: t.f }; return x; } };
  return { material, viste, visteModelo, texturas, aux };
}
