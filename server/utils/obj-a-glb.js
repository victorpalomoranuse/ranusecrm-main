// Pasa un modelo .obj a .glb (mallas por objeto y material, con el color liso de su .mtl si lo tiene), para poder aligerarlo y enseñarlo en la distribución.
import { Document, NodeIO } from '@gltf-transform/core';

export async function objAGlb(texto, mtl = '') {
  const kd = {}; let mt = null;
  for (const l of mtl.split('\n')) { const q = l.trim().split(/\s+/); if (q[0] === 'newmtl') mt = q.slice(1).join(' '); else if (q[0] === 'Kd' && mt) kd[mt] = q.slice(1, 4).map(Number); }
  const V = [], N = [], T = [], partes = new Map(); let obj = 'objeto', mat = 'material', act = null;
  const parte = () => { const k = obj + '|' + mat; if (!partes.has(k)) partes.set(k, { obj, mat, p: [], n: [], t: [], ix: [], ya: new Map() }); return partes.get(k); };
  for (const linea of texto.split('\n')) {
    const q = linea.trim().split(/\s+/), c = q[0];
    if (c === 'v') V.push([+q[1], +q[2], +q[3]]); else if (c === 'vn') N.push([+q[1], +q[2], +q[3]]); else if (c === 'vt') T.push([+q[1], 1 - (+q[2] || 0)]);
    else if (c === 'o' || c === 'g') { obj = q.slice(1).join('_') || 'objeto'; act = null; } else if (c === 'usemtl') { mat = q.slice(1).join(' '); act = null; }
    else if (c === 'f') {
      act = act || parte(); const P = act;
      const vert = s => { let i = P.ya.get(s); if (i !== undefined) return i; const [a, b, d] = s.split('/'), g = (l, x) => (x ? l[+x < 0 ? l.length + +x : +x - 1] : null), v = g(V, a); if (!v) return null; i = P.p.length / 3; P.ya.set(s, i); P.p.push(...v); P.t.push(...(g(T, b) || [0, 0])); P.n.push(...(g(N, d) || [0, 0, 0])); return i; };
      const is = q.slice(1).map(vert); if (is.includes(null)) continue;
      for (let i = 1; i + 1 < is.length; i++) P.ix.push(is[0], is[i], is[i + 1]);
    }
  }
  const doc = new Document(), buf = doc.createBuffer(), esc = doc.createScene(), mats = {}; let hay = false;
  for (const P of partes.values()) {
    if (!P.ix.length) continue; hay = true;
    const m = mats[P.mat] = mats[P.mat] || doc.createMaterial(P.mat).setBaseColorFactor([...(kd[P.mat] || [0.7, 0.68, 0.65]), 1]).setRoughnessFactor(0.8).setMetallicFactor(0).setDoubleSided(true);
    const ac = (tipo, arr) => doc.createAccessor().setType(tipo).setArray(arr).setBuffer(buf);
    const pr = doc.createPrimitive().setIndices(ac('SCALAR', new Uint32Array(P.ix))).setAttribute('POSITION', ac('VEC3', new Float32Array(P.p))).setAttribute('TEXCOORD_0', ac('VEC2', new Float32Array(P.t))).setMaterial(m);
    if (P.n.some(x => x)) pr.setAttribute('NORMAL', ac('VEC3', new Float32Array(P.n)));
    esc.addChild(doc.createNode(P.obj).setMesh(doc.createMesh(P.obj).addPrimitive(pr)));
  }
  return hay ? Buffer.from(await new NodeIO().writeBinary(doc)) : null;
}
