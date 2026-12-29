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
test('bloque de color: el borde y el hueco quitan justo su superficie', () => {
  const area = (deco) => { const g = construirPiezaRanuse({ id: 'b', w: 500, d: 2, alto: 300, color: '#4c3021', deco: { ...decoInicial('bloque_color'), ancho: 100, baja: 200, ...deco } }, false); let s = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    g.traverse(m => { if (!m.isMesh) return; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); const n = b.sub(a).cross(c.sub(a)); if (n.z > 0) s += n.z / 2; } }); return s; };
  const ok = (deco, m2) => assert.ok(Math.abs(area(deco) - m2) < 0.02, JSON.stringify(deco) + ' ' + area(deco) + ' frente a ' + m2);
  ok({ borde: 'recto' }, 15); ok({}, 12.5); ok({ lado: 'izq' }, 12.5); ok({ borde: 'curva' }, 12 + Math.PI / 4);
  ok({ hw: 100, hh: 200 }, 10.5); ok({ hw: 100, hh: 150, hy: 50 }, 11); ok({ hw: 100, hh: 150, hx: 50, hy: 50 }, 11); ok({ hw: 100, hh: 200, lado: 'izq' }, 10.5);
});
test('frase: las líneas pequeñas miden lo mismo entre sí y la frase llena su ancho', () => {
  for (const disp of ['lado', 'pila', 'linea']) { const g = construirPiezaRanuse({ id: 'f', w: 400, d: 2, alto: 300, color: '#4c3021', deco: { ...decoInicial('frase_dos'), disp } }, false), s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()); assert.ok(Math.abs(s.x - 4) < 0.02, disp + ' ' + s.x); }
});
