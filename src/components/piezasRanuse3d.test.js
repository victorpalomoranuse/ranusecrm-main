import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three';
import { PIEZAS_RANUSE, construirPiezaRanuse, decoInicial } from './piezasRanuse3d.js';
for (const [k, P] of Object.entries(PIEZAS_RANUSE)) test(k, () => {
  for (const [f, luz] of [[1, true], [0.6, false], [1.7, true]]) {
    const o = { id: 'x' + k, w: P.m[0] * f, d: P.m[1] * f, alto: P.m[2] * f, color: P.c, deco: decoInicial(k) }, g = construirPiezaRanuse(o, luz); g.updateMatrixWorld(true);
    let malla = 0; const caja = new THREE.Box3();
    g.traverse(m => { if (!m.isMesh) return; malla++; const a = m.geometry.attributes.position.array; assert.ok(a.length && a.every(Number.isFinite), 'geometría con números válidos'); if (!m.userData.ledPerim && !m.material.isMeshBasicMaterial) { if (m.isInstancedMesh) { m.computeBoundingBox(); caja.union(m.boundingBox); } else caja.expandByObject(m); } });
    assert.ok(malla > 0); const s = caja.getSize(new THREE.Vector3()), W = o.w / 100, D = o.d / 100, H = o.alto / 100, hol = 0.12 + 0.3 * (P.g === 'Plantas y jardín' ? Math.max(W, D, H) : 0);
    assert.ok(s.x <= W + hol && s.y <= H + hol && s.z <= D + hol, k + ' se sale: ' + s.toArray().map(v => v.toFixed(2)) + ' frente a ' + [W, H, D].map(v => v.toFixed(2)));
    assert.ok(s.x > W * 0.6 && s.y > H * 0.55, k + ' se queda corta: ' + s.toArray().map(v => v.toFixed(2)) + ' frente a ' + [W, H, D].map(v => v.toFixed(2)));
    if (!luz) g.traverse(m => assert.ok(!m.userData.luzPieza));
  }
  assert.ok(P.como.length > 40 && P.n);
});
