// Reflejo plano y perfecto para los espejos rectangulares (en Render con efectos): la sala se vuelve a dibujar vista desde el otro lado del espejo
// y se pega en él, como en D5 o Coohom. Los espejos que no son rectángulos siguen con la reflexión aproximada de siempre.
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

const SHADER_ESPEJO = {
  name: 'EspejoRanuse',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
  vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; void main() { vUv = textureMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  // sin tonemapping ni conversión de color: el resultado sigue en el rango HDR de la escena y lo trata el pase final como al resto
  fragmentShader: 'uniform vec3 color; uniform sampler2D tDiffuse; varying vec4 vUv; void main() { vec4 b = texture2DProj( tDiffuse, vUv ); gl_FragColor = vec4( b.rgb * color, 1.0 ); }',
};

// En la vista de Modelar (sin efectos) no hay pase final: el propio espejo aplica el tono y el color de pantalla
const SHADER_DIRECTO = { ...SHADER_ESPEJO, name: 'EspejoRanuseDirecto', fragmentShader: 'uniform vec3 color; uniform sampler2D tDiffuse; varying vec4 vUv; void main() { vec4 b = texture2DProj( tDiffuse, vUv ); gl_FragColor = vec4( b.rgb * color, 1.0 );\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' };

const esEspejo = o => o.isMesh && o.visible && o.geometry && (o.userData.espejoDeco || (o.material && !Array.isArray(o.material) && o.material.map && o.material.map.userData && o.material.map.userData.espejo));

// La cara plana del espejo: el espesor es la dimensión más pequeña; se elige la cara que mira hacia el interior de la sala
function caraPlana(mesh, centroSala) {
  const g = mesh.geometry; g.computeBoundingBox(); const bb = g.boundingBox, tam = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
  const pos = g.attributes.position; if (!pos) return null;
  const unicos = new Set(); for (let i = 0; i < pos.count; i++) unicos.add(Math.round(pos.getX(i) * 1000) + ',' + Math.round(pos.getY(i) * 1000) + ',' + Math.round(pos.getZ(i) * 1000));
  const compleja = unicos.size > 16; // esquinas redondeadas o forma curva: se refleja igual si es plana (el reflejo toma su contorno)
  const dims = [tam.x, tam.y, tam.z], eje = dims.indexOf(Math.min(...dims)), a1 = (eje + 1) % 3, a2 = (eje + 2) % 3;
  if (dims[a1] < 0.1 || dims[a2] < 0.1) return null;
  if (compleja && dims[eje] * new THREE.Vector3().setFromMatrixScale(mesh.matrixWorld).getComponent(eje) > 0.03) return null; // un volumen, no una luna plana
  mesh.updateWorldMatrix(true, false);
  const nL = new THREE.Vector3(); nL.setComponent(eje, 1);
  const mundo = mesh.matrixWorld, escala = new THREE.Vector3().setFromMatrixScale(mundo);
  const caras = [1, -1].map(s => {
    const pL = c.clone(); pL.setComponent(eje, c.getComponent(eje) + s * dims[eje] / 2);
    const p = pL.clone().applyMatrix4(mundo), n = nL.clone().multiplyScalar(s).transformDirection(mundo);
    return { p, n, d: n.dot(centroSala.clone().sub(p)) };
  });
  const cara = caras[0].d >= caras[1].d ? caras[0] : caras[1];
  // ejes de la cara en el mundo: u horizontal, v hacia arriba
  const ux = new THREE.Vector3(); ux.setComponent(a1, 1); ux.transformDirection(mundo);
  const uy = new THREE.Vector3(); uy.setComponent(a2, 1); uy.transformDirection(mundo);
  let u, v, an, al;
  if (Math.abs(uy.y) > Math.abs(ux.y)) { v = uy; u = ux; an = dims[a1] * escala.getComponent(a1); al = dims[a2] * escala.getComponent(a2); } else { v = ux; u = uy; an = dims[a2] * escala.getComponent(a2); al = dims[a1] * escala.getComponent(a1); }
  // base derecha: u × v = n
  const n = cara.n.clone(); v = v.clone().sub(n.clone().multiplyScalar(v.dot(n))).normalize(); u = new THREE.Vector3().crossVectors(v, n).normalize();
  // contorno real del espejo en el plano de la cara (para esquinas redondeadas): vértices proyectados sobre u y v respecto al centro de la cara
  let geo2d = null;
  if (compleja) {
    const w = new THREE.Vector3(), pp = [], dd = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { w.fromBufferAttribute(pos, i).applyMatrix4(mundo); dd.copy(w).sub(cara.p); pp.push(dd.dot(u), dd.dot(v), 0); }
    geo2d = new THREE.BufferGeometry(); geo2d.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
    if (g.index) geo2d.setIndex(Array.from(g.index.array));
  }
  return { p: cara.p, n, u, v, an, al, geo2d };
}

// Pone (o quita) los reflejos planos. Se llama cuando cambian los materiales o el modo; es idempotente.
export function planosEspejo(a, scene, activo, directo = false) {
  (a.planosEsp || []).forEach(({ reflector, antes }) => {
    scene.remove(reflector); reflector.geometry.dispose(); reflector.material.dispose(); if (reflector.getRenderTarget) reflector.getRenderTarget().dispose();
    if (antes) { antes.mat.colorWrite = antes.cw; antes.mat.depthWrite = antes.dw; antes.mat.needsUpdate = true; }
  });
  a.planosEsp = [];
  if (!activo) return;
  const centro = a.centro ? a.centro.clone() : new THREE.Vector3(0, 1.2, 0);
  const lista = []; scene.traverse(o => { if (esEspejo(o) && !o.userData.esReflejo) lista.push(o); });
  for (const mesh of lista.slice(0, directo ? 2 : 4)) {
    const cara = caraPlana(mesh, centro); if (!cara) continue;
    // si la cara del espejo queda metida detrás de la superficie del muro (p. ej. un recrecido delante), el reflejo se pone en la superficie:
    // si no, se veían los cantos de ese hueco como un rectángulo opaco a un lado del espejo
    try {
      // el espejo queda DENTRO de la caja de otra pieza (muro, recrecido…): se busca por dónde sale esa caja hacia la sala
      scene.updateMatrixWorld(true);
      const q = cara.p.clone().addScaledVector(cara.n, 0.004); let sale = 0;
      scene.traverse(o => {
        if (!o.isMesh || o === mesh || !o.visible || o.userData.esReflejo || o.userData.luzId || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        // caja GIRADA con la pieza (no la caja alineada con los ejes del mundo): con un muro un poco inclinado, la caja recta es más gorda
        // y el reflejo se adelantaba varios cm, quedando por delante de las tiras LED pegadas a la pared
        const bb = o.geometry.boundingBox, inv = o.matrixWorld.clone().invert();
        const qL = q.clone().applyMatrix4(inv); if (!bb.containsPoint(qL)) return;
        const pL = cara.p.clone().applyMatrix4(inv), dL = cara.p.clone().add(cara.n).applyMatrix4(inv).sub(pL);
        let t = Infinity; ['x', 'y', 'z'].forEach(k => { const nk = dL[k]; if (Math.abs(nk) > 1e-6) t = Math.min(t, ((nk > 0 ? bb.max[k] : bb.min[k]) - pL[k]) / nk); });
        if (t > 0.004 && t < 0.15 && t > sale) sale = t;
      });
      if (sale > 0) cara.p = cara.p.clone().addScaledVector(cara.n, sale);
    } catch { /* sin cambio */ }
    const refl = new Reflector(cara.geo2d || new THREE.PlaneGeometry(cara.an, cara.al), { textureWidth: 1024, textureHeight: Math.max(256, Math.round(1024 * cara.al / Math.max(0.01, cara.an))), clipBias: 0.003, color: new THREE.Color(0.92, 0.92, 0.92), multisample: 0, shader: directo ? SHADER_DIRECTO : SHADER_ESPEJO });
    if (cara.geo2d) refl.material.side = THREE.DoubleSide;
    refl.matrixAutoUpdate = false;
    refl.matrix.makeBasis(cara.u, cara.v, cara.n); refl.matrix.setPosition(cara.p.clone().addScaledVector(cara.n, 0.003));
    refl.matrixWorld.copy(refl.matrix); refl.matrixWorldNeedsUpdate = false;
    refl.userData.esReflejo = true; refl.raycast = () => {}; refl.renderOrder = 1; refl.frustumCulled = true;
    refl.material.polygonOffset = true; refl.material.polygonOffsetFactor = -2; refl.material.polygonOffsetUnits = -2;
    // tiras LED pegadas al espejo (en su borde o a pocos cm de su plano): no se reflejan, si no se veían dobles justo al lado
    let pegadas = [], tPeg = 0;
    const buscaPegadas = () => { pegadas = []; scene.traverse(o => {
      if (!o.isMesh || !o.userData.luzId || !o.material?.userData?.ledBloomBase || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld), c = bb.getCenter(new THREE.Vector3()), r = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      const d = c.clone().sub(cara.p), ex = e => Math.abs(r.x * e.x) + Math.abs(r.y * e.y) + Math.abs(r.z * e.z); // medio tamaño de la tira en cada eje del espejo
      if (ex(cara.n) < 0.03 && Math.abs(d.dot(cara.n)) < 0.06 && Math.abs(d.dot(cara.u)) - ex(cara.u) < cara.an / 2 + 0.1 && Math.abs(d.dot(cara.v)) - ex(cara.v) < cara.al / 2 + 0.1) pegadas.push(o);
    }); };
    // no se reflejan a sí mismos ni se pintan en los pases auxiliares (sombras de contacto…)
    const orig = refl.onBeforeRender; refl.onBeforeRender = function (r, s, c, ...resto) {
      if (s.overrideMaterial) return;
      // Reflector restores only the target; cube captures also need the face and mip level.
      const target = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
      const xr = r.xr.enabled, shadows = r.shadowMap.autoUpdate, visible = this.visible;
      const ahora = performance.now(); if (ahora - tPeg > 1500) { tPeg = ahora; buscaPegadas(); } // las luces se rehacen al editarlas
      const visLed = pegadas.map(o => o.visible); pegadas.forEach(o => { o.visible = false; });
      try { orig.call(this, r, s, c, ...resto); }
      finally {
        pegadas.forEach((o, i) => { o.visible = visLed[i]; });
        r.setRenderTarget(target, face, mip);
        r.xr.enabled = xr; r.shadowMap.autoUpdate = shadows; this.visible = visible;
      }
    };
    // el blanco de «Vista de aristas» lo comparten todas las piezas: apagarlo aquí hacía desaparecer paredes, logo, lamas…
    const mat = mesh.material, antes = mat.userData?.compartido ? null : { mat, cw: mat.colorWrite, dw: mat.depthWrite };
    if (antes) { mat.colorWrite = false; mat.depthWrite = false; mat.needsUpdate = true; } // la superficie original ya no se pinta: la sustituye el reflejo
    scene.add(refl); a.planosEsp.push({ reflector: refl, mesh, antes });
  }
}
