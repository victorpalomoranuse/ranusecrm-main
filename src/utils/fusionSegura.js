import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Deja una geometría en un formato común (position/normal/uv/color en Float32 normales, sin interleaved, con índice)
// para que mergeGeometries no falle por mezclar tipos distintos (gpuType, normalized, InterleavedBufferAttribute, indexada/no indexada).
export function normalizaGeo(g, { color = false } = {}) {
  const out = new THREE.BufferGeometry();
  const pos = g.attributes.position; if (!pos) return null;
  const n = pos.count;
  const aF32 = (a, size) => {
    const arr = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) arr[i * size + c] = c < a.itemSize ? (c === 0 ? a.getX(i) : c === 1 ? a.getY(i) : c === 2 ? a.getZ(i) : a.getW(i)) : (c === 3 ? 1 : 0);
    return new THREE.BufferAttribute(arr, size);
  };
  out.setAttribute('position', aF32(pos, 3));
  if (g.attributes.normal) out.setAttribute('normal', aF32(g.attributes.normal, 3));
  if (g.attributes.uv) out.setAttribute('uv', aF32(g.attributes.uv, 2));
  if (color && g.attributes.color) out.setAttribute('color', aF32(g.attributes.color, g.attributes.color.itemSize === 4 ? 4 : 3));
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  const ix = new Uint32Array(g.index ? g.index.count : n);
  if (g.index) for (let i = 0; i < ix.length; i++) ix[i] = g.index.getX(i); else for (let i = 0; i < n; i++) ix[i] = i;
  out.setIndex(new THREE.BufferAttribute(ix, 1));
  return out;
}

// Fusiona geometrías de forma segura. Devuelve la geometría unida, o null si no se pudo (el llamador usa las piezas sueltas).
export function fusionaSegura(geos, opts = {}) {
  if (!geos.length) return null;
  const lista = geos.map(g => normalizaGeo(g, opts)).filter(Boolean);
  if (!lista.length) return null;
  if (lista.length === 1) return lista[0];
  const conColor = lista.every(g => g.attributes.color), sinColor = lista.every(g => !g.attributes.color);
  if (!conColor && !sinColor) lista.forEach(g => g.deleteAttribute('color'));
  let mg = null; try { mg = mergeGeometries(lista, false); } catch { mg = null; }
  return mg;
}
