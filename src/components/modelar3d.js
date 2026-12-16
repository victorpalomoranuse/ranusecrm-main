// Modelado tipo SketchUp para el visor 3D: dibujar formas sobre CUALQUIER cara (o sobre un plano bloqueado con las flechas)
// y empujar / tirar de ellas en la dirección de su cara. Cada forma es un objeto «extr»: un contorno en un plano + una distancia.
import * as THREE from 'three';
import { crearInferencia } from './inferencia3d';
import { geometriaRebajes, buscaAnfitrion, fondoEn, reubica, dirMundo, dentroDe } from './huecos';

const CM = 0.01;
const AZUL = 0x1b6dd6, ROJO = 0xe03131, VERDE = 0x2f9e44;

// Base (u, v, n) de un plano a partir de su normal: u horizontal si se puede, v hacia arriba, u × v = n
export function baseDePlano(n0) {
  const n = n0.clone().normalize();
  const u = Math.abs(n.y) > 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize();
  const v = n.clone().cross(u).normalize();
  return { u, v, n };
}

// Encuentra la arista del contorno más cercana a un punto del plano.
function puntoBorde(pl, q) {
  let mejor = null;
  pl.forEach((A, i) => {
    const B = pl[(i + 1) % pl.length], x = B[0] - A[0], y = B[1] - A[1];
    const t = THREE.MathUtils.clamp(((q[0] - A[0]) * x + (q[1] - A[1]) * y) / (x * x + y * y || 1), 0, 1);
    const p = [A[0] + x * t, A[1] + y * t], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!mejor || d < mejor.d) mejor = { i, t, q: p, d };
  });
  return mejor;
}

function omitirCaras(geo, contorno, profundidad, omitidas) {
  const pos = geo.attributes.position, indices = [];
  const original = geo.index;
  const n = original?.count ?? pos.count;
  for (let i = 0; i < n; i += 3) {
    const a = original ? original.getX(i) : i;
    const b = original ? original.getX(i + 1) : i + 1;
    const c = original ? original.getX(i + 2) : i + 2;
    const za = pos.getZ(a), zb = pos.getZ(b), zc = pos.getZ(c);
    const tapa = Math.max(za, zb, zc) - Math.min(za, zb, zc) < 1e-5;
    const lado = tapa ? (Math.abs(za - profundidad) < 1e-5 ? -1 : -2)
      : puntoBorde(contorno, [(pos.getX(a) + pos.getX(b) + pos.getX(c)) / (3 * CM), (pos.getY(a) + pos.getY(b) + pos.getY(c)) / (3 * CM)]).i;
    if (!omitidas.includes(lado)) indices.push(a, b, c);
  }
  geo.setIndex(indices);
  geo.clearGroups();
}

// Geometría de un objeto «extr» (en metros, ya colocada: el grupo del objeto solo pone el centro y el giro)
export function geometriaExtr(o) {
  const pl = o.pl || [];
  if (o.rebajes?.length && pl.length >= 3) { // con huecos: se construye cara a cara
    const g = geometriaRebajes(o), mb = new THREE.Matrix4().makeBasis(new THREE.Vector3(...o.o3.u), new THREE.Vector3(...o.o3.v), new THREE.Vector3(...o.o3.n));
    mb.setPosition(0, ((o.o3.y || 0) + (o.z0 || 0)) * CM, 0); g.applyMatrix4(mb); return g;
  }
  const sh = new THREE.Shape(pl.map(p => new THREE.Vector2(p[0] * CM, p[1] * CM)));
  if (Array.isArray(o.hueco) && o.hueco.length >= 3) sh.holes.push(new THREE.Path(o.hueco.map(p => new THREE.Vector2(p[0] * CM, p[1] * CM)))); // marco: la cara tiene un hueco dentro
  const d = (o.dist || 0) * CM;
  let geo;
  if (Math.abs(d) < 0.0005) geo = new THREE.ShapeGeometry(sh);
  else { geo = new THREE.ExtrudeGeometry(sh, { depth: Math.abs(d), bevelEnabled: false }); if (d < 0) geo.translate(0, 0, -Math.abs(d)); }
  if (o.carasOmitidas?.length) omitirCaras(geo, pl, d, o.carasOmitidas);
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...o.o3.u), new THREE.Vector3(...o.o3.v), new THREE.Vector3(...o.o3.n));
  m.setPosition(0, ((o.o3.y || 0) + (o.z0 || 0)) * CM, 0);
  geo.applyMatrix4(m);
  return geo;
}

// La cara de una forma «extr» que se ha tocado (tapa, base o lateral), descrita como una forma plana propia: así se puede trabajar sobre esa cara y no sobre otra.
// mw = matriz del objeto en la escena, punto = dónde se ha tocado, normal = normal de la cara tocada, mira = dirección desde la cámara (todo en el mundo)
export function caraExtr(ob, mw, punto, normal, mira) {
  const V = a => new THREE.Vector3(...a), dist = ob.dist || 0, pl = ob.pl || [];
  const u = V(ob.o3.u).transformDirection(mw), v = V(ob.o3.v).transformDirection(mw), n = V(ob.o3.n).transformDirection(mw);
  const O = new THREE.Vector3(0, ((ob.o3.y || 0) + (ob.z0 || 0)) * CM, 0).applyMatrix4(mw);
  const rel = punto.clone().sub(O), loc = [rel.dot(u) / CM, rel.dot(v) / CM], alto = rel.dot(n) / CM;
  const cara = (origen, cu, cv, cn, puntos) => ({ ...ob, o3: { ...ob.o3, u: cu.toArray(), v: cv.toArray(), n: cn.toArray(), y: origen.y / CM }, cx: origen.x / CM, cy: origen.z / CM, z0: 0, dist: 0, rot: 0, hueco: undefined, marco: undefined, rebajes: undefined, carasOmitidas: undefined, corte: undefined, pl: puntos });
  const plana = Math.abs(dist) < 0.05;
  if (plana || Math.abs(normal.dot(n)) > 0.7) { // tapa o base
    const ht = plana || Math.abs(alto - dist) < Math.abs(alto) ? dist : 0;
    const fuera = plana ? (mira.dot(n) < 0 ? 1 : -1) : Math.sign(dist) * (ht === dist ? 1 : -1);
    return cara(O.clone().addScaledVector(n, ht * CM), u, v.clone().multiplyScalar(fuera), n.clone().multiplyScalar(fuera), pl.map(q => [q[0], q[1] * fuera]));
  }
  // lateral: la arista del contorno más cercana al punto tocado
  let area = 0; for (let k = 0; k < pl.length; k++) { const q = pl[k], r = pl[(k + 1) % pl.length]; area += q[0] * r[1] - r[0] * q[1]; }
  const sg = area >= 0 ? 1 : -1; let mejor = 1e9, idx = -1;
  for (let k = 0; k < pl.length; k++) {
    const A = pl[k], B = pl[(k + 1) % pl.length], tg = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...tg) || 1;
    const t = Math.max(0, Math.min(1, ((loc[0] - A[0]) * tg[0] + (loc[1] - A[1]) * tg[1]) / (l * l))), d = Math.hypot(loc[0] - A[0] - tg[0] * t, loc[1] - A[1] - tg[1] * t);
    if (d < mejor) { mejor = d; idx = k; }
  }
  if (idx < 0 || mejor > 3) return null;
  const A = pl[idx], B = pl[(idx + 1) % pl.length], l = Math.hypot(B[0] - A[0], B[1] - A[1]); if (l < 0.5) return null;
  const tg = [(B[0] - A[0]) / l, (B[1] - A[1]) / l];
  const cu = u.clone().multiplyScalar(tg[0]).addScaledVector(v, tg[1]), cn = u.clone().multiplyScalar(tg[1] * sg).addScaledVector(v, -tg[0] * sg), cv = new THREE.Vector3().crossVectors(cn, cu);
  const alt = dist * Math.sign(n.dot(cv) || 1);
  return cara(O.clone().addScaledVector(u, A[0] * CM).addScaledVector(v, A[1] * CM), cu, cv, cn, [[0, 0], [l, 0], [l, alt], [0, alt]]);
}

// Medidas reales de una forma «extr» en el mundo (X, Z y altura) y su caja: sirve para las cotas y el Inspector aunque esté dibujada en una pared o inclinada
export function dimsExtr(o) {
  const geo = geometriaExtr(o); geo.computeBoundingBox(); const bx = geo.boundingBox.clone(); geo.dispose();
  const ang = -(o.rot || 0) * Math.PI / 180, co = Math.cos(ang), si = Math.sin(ang), xs = [], zs = [];
  for (const x of [bx.min.x, bx.max.x]) for (const z of [bx.min.z, bx.max.z]) { xs.push(x * co + z * si); zs.push(-x * si + z * co); }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), r1 = v => Math.round(v * 10) / 10;
  return { w: r1((x1 - x0) / CM), d: r1((z1 - z0) / CM), alto: r1((bx.max.y - bx.min.y) / CM), cx: o.cx + (x0 + x1) / 2 / CM, cy: o.cy + (z0 + z1) / 2 / CM, z0: bx.min.y / CM };
}

export function crearModelador(c) {
  const V3 = THREE.Vector3, sueloP = new THREE.Plane(new V3(0, 1, 0), 0), pt = new V3(), p2 = new THREE.Vector2();
  let lock = null;          // plano bloqueado: 'h' horizontal · 'x' vertical (eje rojo) · 'z' vertical (eje verde)
  let plano = null;         // { o, u, v, n } cuando ya hay primer punto
  let pts = [];             // puntos [u, v] en cm respecto al origen del plano
  let segundoPulso = false;
  let abajo = null, iniDown = false, escrito = '', cur = null, lockDir = null, pull = null;
  let marca = null, linea = null, relleno = null; // relleno: la cara que se va formando (translúcida), como en SketchUp

  const colorDe = n => (Math.abs(n.y) > 0.9 ? AZUL : Math.abs(n.x) > 0.9 ? ROJO : Math.abs(n.z) > 0.9 ? VERDE : AZUL);
  const quita = o => { if (o) { c.scene.remove(o); o.geometry.dispose(); o.material.dispose(); } return null; };
  const rayoDe = e => {
    const r = c.dom.getBoundingClientRect();
    p2.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    c.rayo.setFromCamera(p2, c.cam);
  };
  const golpe = e => {
    rayoDe(e);
    return c.rayo.intersectObjects([...c.raiz.children, ...c.esc.children], true).find(h => h.object.isMesh && h.face && !h.object.userData.hit && c.impactoVisible(h));
  };
  const inf = crearInferencia({ cam: c.cam, dom: c.dom, rayo: c.rayo, raices: () => [...c.raiz.children, ...c.esc.children], visible: c.impactoVisible });
  const ejes = { x: new V3(1, 0, 0), y: new V3(0, 1, 0), z: new V3(0, 0, 1) };
  const f1 = v => Math.round(v * 10) / 10;
  const IMAN = k => k === 'punto' || k === 'medio' || k === 'arista';
  const deOids = oids => o => { for (let g = o; g; g = g.parent) if (g.userData && oids.has(g.userData.oid)) return true; return false; };
  const textoPlano = () => (lock === 'h' ? 'Plano horizontal (azul)' : lock === 'x' ? 'Plano vertical · eje rojo' : lock === 'z' ? 'Plano vertical · eje verde' : 'Plano libre: el de la cara que toques');
  const ayuda = () => c.setMedida(textoPlano() + '  ·  ↑ horizontal · → vertical rojo · ← vertical verde · ↓ libre');
  // punto con rejilla: solo se ajustan los ejes que están dentro del plano
  const ajusta = (P, n) => {
    const q = P.clone(), g = a => c.snap(a / CM) * CM;
    if (Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)) > 0.999) { if (Math.abs(n.x) < 0.5) q.x = g(q.x); if (Math.abs(n.y) < 0.5) q.y = g(q.y); if (Math.abs(n.z) < 0.5) q.z = g(q.z); }
    return q;
  };
  const plantaDeHit = h => {
    let g = h.object, oid = null; while (g) { if (g.userData && g.userData.oid && !oid) oid = g.userData.oid; if (g.parent === c.raiz) { const i = c.raiz.children.indexOf(g); if (i >= 0) return i; } g = g.parent; }
    const ob = oid && c.getObjs().find(x => x.id === oid); return ob && Number.isInteger(ob.ip) ? ob.ip : null;
  };
  const candidato = e => {
    const h = golpe(e); let P, n, im = null, ipH = null;
    const k = inf.buscar(e); inf.mostrar(k); rayoDe(e);
    if (h) { ipH = plantaDeHit(h); P = h.point.clone(); n = h.face.normal.clone().transformDirection(h.object.matrixWorld); if (IMAN(k.tipo)) { im = k.P; P = k.P.clone(); } }
    else if (IMAN(k.tipo)) { im = k.P; P = k.P.clone(); n = new V3(0, 1, 0); }
    else { rayoDe(e); if (!c.rayo.ray.intersectPlane(sueloP, pt)) return null; P = pt.clone(); n = new V3(0, 1, 0); }
    if (lock) n = lock === 'h' ? new V3(0, 1, 0) : lock === 'x' ? new V3(1, 0, 0) : new V3(0, 0, 1);
    rayoDe(e); if (n.dot(c.rayo.ray.direction) > 0) n.negate();
    return { P: im && !lock ? P : ajusta(P, n), n, ip: ipH };
  };
  const circulo = (r, n = 48) => Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)]);
  const formaDe = (forma, q) => (forma === 'oval' ? circulo(Math.hypot(q[0], q[1])) : c.puntosForma(forma, 0, 0, q[0], q[1]));
  const aMundo = (p) => plano.o.clone().addScaledVector(plano.u, p[0] * CM).addScaledVector(plano.v, p[1] * CM);
  const puntoPlano = (e) => {
    rayoDe(e);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(plano.n, plano.o);
    if (!c.rayo.ray.intersectPlane(pl, pt)) return null;
    const k = inf.buscar(e, { extra: pts.length > 2 ? [aMundo(pts[0])] : [] });
    if (IMAN(k.tipo)) { // si el punto está fuera del plano en el que dibujas, se toma su proyección (como al bloquear un plano)
      const d2 = k.P.clone().sub(plano.o); inf.mostrar(k);
      return [Math.round(d2.dot(plano.u) / CM * 10) / 10, Math.round(d2.dot(plano.v) / CM * 10) / 10];
    }
    inf.mostrar(k);
    rayoDe(e); c.rayo.ray.intersectPlane(pl, pt);
    const d = pt.clone().sub(plano.o);
    return [c.snap(d.dot(plano.u) / CM), c.snap(d.dot(plano.v) / CM)];
  };
  const arcoFlecha = (p) => { const A = pts[0], B = pts[1], l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; return ((p[0] - A[0]) * (-(B[1] - A[1])) + (p[1] - A[1]) * (B[0] - A[0])) / l; };
  // Arco como en SketchUp: se pega al semicírculo y a «tangente» (magenta), p. ej. para redondear una esquina o seguir una línea
  const tangentes = () => {
    const A = pts[0], out = [], PA = aMundo(A);
    const ob = plano.obId && c.getObjs().find(x => x.id === plano.obId);
    if (ob?.tipo === 'extr') ob.pl.forEach((q, i) => { // aristas de la cara en las que empieza el arco
      const r = ob.pl[(i + 1) % ob.pl.length], a = aMundoObj(ob, q).addScaledVector(new V3(...ob.o3.n), (ob.dist || 0) * CM), b = aMundoObj(ob, r).addScaledVector(new V3(...ob.o3.n), (ob.dist || 0) * CM);
      if (new THREE.Line3(a, b).closestPointToPoint(PA, true, new V3()).distanceTo(PA) < 0.02) { const d = b.sub(a); out.push({ t: [d.dot(plano.u), d.dot(plano.v)], borde: true }); }
    });
    c.getObjs().filter(x => x.tipo === 'linea3d').forEach(x => { // líneas o curvas que terminan donde empieza este arco
      const P = x.p3.map(p => new V3(...p).multiplyScalar(CM));
      [[P[0], P[1]], [P[P.length - 1], P[P.length - 2]]].forEach(([fin, antes]) => { if (fin.distanceTo(PA) < 0.02) { const d = fin.clone().sub(antes); out.push({ t: [d.dot(plano.u), d.dot(plano.v)] }); } });
    });
    return out;
  };
  const ajustaArco = p => {
    const A = pts[0], B = pts[1], ch = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...ch); if (l < 1) return { p, tipo: null, sg: 0 };
    let sg = arcoFlecha(p), tipo = null; const tol = Math.max(3, l * 0.05);
    for (const k of tangentes()) {
      let [x, y] = k.t; if (Math.hypot(x, y) < 1e-6) continue; if (k.borde && x * ch[0] + y * ch[1] < 0) { x = -x; y = -y; }
      const ang = Math.atan2(ch[0] * y - ch[1] * x, ch[0] * x + ch[1] * y), flecha = (l / 2) * Math.tan(ang / 2);
      if (Math.abs(ang) > 0.03 && Math.abs(ang) < 2.8 && Math.abs(sg - flecha) < tol) { sg = flecha; tipo = 'tan'; break; }
    }
    if (!tipo && Math.abs(Math.abs(sg) - l / 2) < tol) { sg = Math.sign(sg) * l / 2; tipo = 'semi'; }
    return { p: [(A[0] + B[0]) / 2 - ch[1] / l * sg, (A[1] + B[1]) / 2 + ch[0] / l * sg], tipo, sg };
  };
  const dibuja = (cursor) => {
    linea = quita(linea); relleno = quita(relleno);
    let L = pts.slice();
    const forma = fm();
    if (plano && cursor && forma === 'arco') { if (pts.length === 1) L = [pts[0], cursor]; else if (pts.length === 2) { const sg = arcoFlecha(cursor); const ar = Math.abs(sg) >= 1 ? cutPuntos(pts[0], pts[1], sg) : [pts[0], pts[1]]; L = [...ar, ar[0]]; } }
    else if (plano && cursor && forma !== 'poli' && pts.length === 1) { L = formaDe(forma, cursor); L = [...L, L[0]]; }
    else if (plano && cursor) L = [...L, cursor];
    if (!plano || L.length < 2) return;
    // inferencia de eje (como SketchUp): el último tramo se pinta rojo / verde / azul si va paralelo a un eje del mundo
    let colLinea = colorDe(plano.n);
    if (cursor && L.length >= 2 && forma === 'poli') { const d = aMundo(L[L.length - 1]).sub(aMundo(L[L.length - 2])), l = d.length(); if (l > 1e-4) { d.divideScalar(l); if (Math.abs(d.x) > 0.9995) colLinea = 0xe53935; else if (Math.abs(d.z) > 0.9995) colLinea = 0x43a047; else if (Math.abs(d.y) > 0.9995) colLinea = 0x1e63e9; } }
    if (forma === 'arco' && pts.length === 2 && cursor && ajustaArco(cursor).tipo === 'tan') colLinea = 0xd81bb0;
    linea = new THREE.Line(new THREE.BufferGeometry().setFromPoints(L.map(aMundo)), new THREE.LineBasicMaterial({ color: colLinea, depthTest: false }));
    linea.renderOrder = 999; c.scene.add(linea);
    // cara translúcida: en rectángulos y círculos desde el primer movimiento; en polígonos cuando ya hay 3 puntos
    try {
      const P = L.length > 2 && Math.hypot(L[0][0] - L[L.length - 1][0], L[0][1] - L[L.length - 1][1]) < 1e-6 ? L.slice(0, -1) : L;
      if (P.length >= 3) {
        const g2 = new THREE.ShapeGeometry(new THREE.Shape(P.map(q => new THREE.Vector2(q[0], q[1])))), a = g2.attributes.position, w = [];
        for (let i = 0; i < a.count; i++) { const m = aMundo([a.getX(i), a.getY(i)]); w.push(m.x, m.y, m.z); }
        const g3 = new THREE.BufferGeometry(); g3.setAttribute('position', new THREE.Float32BufferAttribute(w, 3)); g3.setIndex(g2.index); g2.dispose();
        relleno = new THREE.Mesh(g3, new THREE.MeshBasicMaterial({ color: colorDe(plano.n), transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
        relleno.renderOrder = 998; relleno.raycast = () => {}; c.scene.add(relleno);
      }
    } catch { /* sin relleno */ }
  };
  const dibujaMarca = (cand) => {
    marca = quita(marca);
    if (!cand) return;
    const b = baseDePlano(cand.n), s = 0.12, o = cand.P.clone().addScaledVector(cand.n, 0.001);
    const q = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => o.clone().addScaledVector(b.u, x).addScaledVector(b.v, y));
    marca = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(q), new THREE.LineBasicMaterial({ color: colorDe(cand.n), depthTest: false }));
    marca.renderOrder = 999; c.scene.add(marca);
  };
  const reinicia = () => { plano = null; pts = []; abajo = null; iniDown = false; escrito = ''; cur = null; lockDir = null; linea = quita(linea); relleno = quita(relleno); marca = quita(marca); c.setMedida(''); c.ctrl.enabled = true; };

  // Arco dibujado sobre una forma modelada (cara lateral o de arriba) con los dos extremos en sus bordes: la parte en dos, como en SketchUp
  const partirArco = (recto) => {
    const ob0 = c.getObjs().find(x => x.id === plano.obId); if (!ob0 || ob0.tipo !== 'extr' || !ob0.modelado || pts.length < (recto ? 2 : 3)) return false;
    const giro = THREE.MathUtils.degToRad(-(ob0.rot || 0));
    const aMundoDir = v => new V3(...v).applyAxisAngle(ejes.y, giro);
    let ob = ob0;
    const nF = plano.n.clone(), nO = aMundoDir(ob0.o3.n), par = Math.abs(nF.dot(nO));
    if (par < 0.999) {
      if (par > 0.01 || ob0.pl.length !== 4 || Math.abs(ob0.dist || 0) < 0.5) return false;
      const org = new V3(ob0.cx * CM, ((ob0.o3.y || 0) + (ob0.z0 || 0)) * CM, ob0.cy * CM), U = aMundoDir(ob0.o3.u), W = aMundoDir(ob0.o3.v), cs = [];
      ob0.pl.forEach(q => [0, ob0.dist || 0].forEach(al => cs.push(org.clone().addScaledVector(U, q[0] * CM).addScaledVector(W, q[1] * CM).addScaledVector(nO, al * CM))));
      const pr = cs.map(q => q.dot(nF)), dmin = Math.min(...pr), dmax = Math.max(...pr);
      if (Math.abs(plano.o.dot(nF) - dmax) > 0.03) return false;
      const O2 = plano.o.clone().addScaledVector(nF, -(plano.o.dot(nF) - dmin)), xs = [], ys = [];
      cs.forEach(q => { const d = q.clone().sub(O2); xs.push(d.dot(plano.u) / CM); ys.push(d.dot(plano.v) / CM); });
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const esRectangulo = xs.every((x, i) => (Math.abs(x - x0) < 0.1 || Math.abs(x - x1) < 0.1)
        && (Math.abs(ys[i] - y0) < 0.1 || Math.abs(ys[i] - y1) < 0.1));
      if (!esRectangulo) return false;
      ob = { ...ob0, cx: O2.x / CM, cy: O2.z / CM, z0: 0, rot: 0, o3: { y: O2.y / CM, u: plano.u.toArray(), v: plano.v.toArray(), n: nF.toArray() }, pl: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], dist: (dmax - dmin) / CM, hueco: undefined, marco: undefined, plBase: undefined, radio: undefined, radioArriba: undefined };
    }
    const loc = q => locDePunto(ob, aMundo(q)), A0 = loc(pts[0]), B0 = loc(pts[pts.length - 1]), M0 = loc(pts[Math.floor(pts.length / 2)]);
    const A = puntoBorde(ob.pl, A0), B = puntoBorde(ob.pl, B0); if (A.d > 25 || B.d > 25 || A.i === B.i) return false;
    const l = Math.hypot(B.q[0] - A.q[0], B.q[1] - A.q[1]) || 1, sg = ((M0[0] - A.q[0]) * (-(B.q[1] - A.q[1])) + (M0[1] - A.q[1]) * (B.q[0] - A.q[0])) / l;
    if (recto) { cutAplica(ob, A, B, 0, [A.q, ...pts.slice(1, -1).map(loc), B.q], ob0); return true; }
    cutAplica(ob, A, B, Math.abs(sg) < 1 ? 0 : sg, null, ob0); return true;
  };
  const fm = () => (c.getForma() === 'linea' ? 'poli' : c.getForma()); // la Línea se maneja como el polígono: clic a clic
  const caraDeLazo = (P, ip) => { // P = puntos del mundo (cm) de un contorno cerrado
    const n = new V3(); P.forEach((a, i) => { const b = P[(i + 1) % P.length]; n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y); });
    if (n.length() < 10) return null; n.normalize();
    if (P.some(p => Math.abs(p.clone().sub(P[0]).dot(n)) > 1)) return null; // no están en el mismo plano
    const mira = new V3(); c.cam.getWorldDirection(mira); if (n.dot(mira) > 0) n.negate();
    const b = baseDePlano(n), o = P[0];
    const nuevo = { id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), tipo: 'extr', modelado: true, nombre: 'Forma', ip, cx: o.x + b.n.x * 0.05, cy: o.z + b.n.z * 0.05, rot: 0, z0: 0, alto: 0, color: '#9aa3ad', dist: 0,
      o3: { y: o.y + b.n.y * 0.05, u: b.u.toArray(), v: b.v.toArray(), n: b.n.toArray() }, pl: P.map(p => { const d = p.clone().sub(o); return [Math.round(d.dot(b.u) * 10) / 10, Math.round(d.dot(b.v) * 10) / 10]; }) };
    const dm = dimsExtr(nuevo); return { ...nuevo, w: dm.w, d: dm.d, alto: dm.alto };
  };
  const creaTrazo = (p3, ip, nombre) => { // un trazo abierto; si cierra un contorno con otros, nace la cara
    let cadena = p3.map(p => new V3(...p)); const usadas = new Set(), junta = (a, b) => a.distanceTo(b) < 1.5;
    const cerrada = () => cadena.length > 3 && junta(cadena[0], cadena[cadena.length - 1]);
    for (let sigue = true; sigue && !cerrada();) {
      sigue = false;
      for (const x of c.getObjs()) {
        if (x.tipo !== 'linea3d' || usadas.has(x.id)) continue;
        let q = x.p3.map(p => new V3(...p)); const fin = cadena[cadena.length - 1];
        if (junta(q[q.length - 1], fin)) q = q.reverse();
        if (!junta(q[0], fin)) continue;
        cadena = [...cadena, ...q.slice(1)]; usadas.add(x.id); sigue = true; break;
      }
    }
    const cara = cerrada() ? caraDeLazo(cadena.slice(0, -1), ip) : null;
    const nuevo = cara || { id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), tipo: 'linea3d', modelado: true, nombre, p3, ip, cx: p3[0][0], cy: p3[0][2], z0: 0, rot: 0, o3: { y: 0, u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0] }, color: '#111111' };
    c.setObjs(prev => [...(cara ? prev.filter(x => !usadas.has(x.id)) : prev), nuevo]); c.setSelObj(nuevo.id);
    c.setAviso(cara ? 'Contorno cerrado: ya es una cara. Empújala con P.' : nombre + ' creada. Al cerrar el contorno con otras líneas o arcos nace la cara.');
  };
  const guardaTrazo = () => { if (plano && plano.forma === 'linea' && pts.length >= 2) creaTrazo(pts.map(q => aMundo(q).toArray().map(v => Math.round(v / CM * 10) / 10)), Number.isInteger(plano.ip) ? plano.ip : 0, 'Línea'); };
  const cerrar = (conCara) => {
    if (conCara !== true && c.getForma() === 'linea' && plano && pts.length >= 2) { // línea abierta, sin cara
      guardaTrazo(); reinicia(); return;
    }
    if (fm() === 'arco' && plano && plano.obId && partirArco()) { reinicia(); return; }
    if (conCara !== true && c.getForma() === 'arco' && plano && pts.length >= 3) { // un arco puede quedar abierto o cerrar la cara con su cuerda
      creaTrazo(pts.map(q => aMundo(q).toArray().map(v => Math.round(v / CM * 10) / 10)), Number.isInteger(plano.ip) ? plano.ip : 0, 'Curva'); reinicia(); return;
    }
    if (!plano || pts.length < 3) { reinicia(); return; }
    const us = pts.map(p => p[0]), vs = pts.map(p => p[1]);
    const o = plano.o.clone().addScaledVector(plano.n, 0.0005); // medio milímetro por delante de la cara para que no parpadee
    const nuevo = {
      id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), tipo: 'extr', modelado: true, nombre: 'Forma', ip: Number.isInteger(plano.ip) ? plano.ip : (c.plantaEn ? c.plantaEn(o.x, o.z, o.y) : 0), cx: o.x / CM, cy: o.z / CM, rot: 0, z0: 0,
      w: Math.max(...us) - Math.min(...us), d: Math.max(...vs) - Math.min(...vs), alto: 0, color: '#9aa3ad',
      o3: { y: o.y / CM, u: plano.u.toArray(), v: plano.v.toArray(), n: plano.n.toArray() }, pl: pts.map(p => [p[0], p[1]]), dist: 0,
    };
    { const dm = dimsExtr(nuevo); nuevo.w = dm.w; nuevo.d = dm.d; nuevo.alto = dm.alto; }
    c.setObjs(prev => [...prev, nuevo]); c.setSelObj(nuevo.id);
    reinicia(); c.setAviso('Forma creada. Púlsale con Empujar/Tirar (P) para darle volumen, o dale color en el Inspector (y márcala como emisiva para una tira LED).');
  };

  const iniciar = (e) => {
    const cand = candidato(e); if (!cand) return false;
    const b = baseDePlano(cand.n);
    const h0 = golpe(e); let g0 = h0 && h0.object; while (g0 && !g0.userData.oid) g0 = g0.parent;
    plano = { o: cand.P, u: b.u, v: b.v, n: b.n, ip: cand.ip, obId: g0 ? g0.userData.oid : null, forma: c.getForma() }; pts = [[0, 0]]; marca = quita(marca); lockDir = null; escrito = ''; dibuja(null);
    return true;
  };

  // ── Empujar / Tirar de una forma «extr» ──
  const pullDown = e => {
    const h = golpe(e); if (!h) return false;
    let g = h.object; while (g && !g.userData.oid) g = g.parent; if (!g) return false;
    const ob = c.getObjs().find(x => x.id === g.userData.oid); if (!ob || ob.tipo !== 'extr' || ob.bloqueado) return false;
    const nW = new V3(...ob.o3.n).transformDirection(g.matrixWorld), hn = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    const plana = Math.abs(ob.dist || 0) < 0.05;
    let modo = 'top', nPull = nW, d0 = ob.dist || 0, idx = -1;
    const fondo = !plana && ob.rebajes?.length ? fondoEn(ob, h.point) : null;
    if (fondo) { modo = 'rebaje'; idx = fondo.i; nPull = dirMundo(ob, fondo.n); d0 = -ob.rebajes[fondo.i].prof; } // el fondo de un hueco: más o menos profundo
    else if (!plana) {
      const a = hn.dot(nW);
      if (Math.abs(a) > 0.9) { if (Math.sign(a) !== Math.sign(ob.dist)) { modo = 'base'; nPull = new V3(...ob.o3.n).multiplyScalar(-Math.sign(ob.dist)).transformDirection(g.matrixWorld); d0 = 0; } }
      else if (Math.abs(a) < 0.25) { // un lateral: se mueve esa arista del contorno
        const u = new V3(...ob.o3.u), v = new V3(...ob.o3.v), hnL = hn.clone().transformDirection(g.matrixWorld.clone().invert()), pl = ob.pl, n = pl.length;
        const puntoLocal = g.worldToLocal(h.point.clone()).divideScalar(CM);
        puntoLocal.y -= (ob.o3.y || 0) + (ob.z0 || 0);
        const loc = [puntoLocal.dot(u), puntoLocal.dot(v)];
        const nl = [hnL.dot(u), hnL.dot(v)], nlL = Math.hypot(...nl) || 1; nl[0] /= nlL; nl[1] /= nlL;
        let area = 0; for (let k = 0; k < n; k++) { const q = pl[k], r = pl[(k + 1) % n]; area += q[0] * r[1] - r[0] * q[1]; } const sg = area >= 0 ? 1 : -1;
        let mejor = 1e9;
        for (let k = 0; k < n; k++) {
          const A = pl[k], B = pl[(k + 1) % n], tg = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...tg) || 1, no = [tg[1] / l * sg, -tg[0] / l * sg];
          if (no[0] * nl[0] + no[1] * nl[1] < 0.6) continue;
          let t = ((loc[0] - A[0]) * tg[0] + (loc[1] - A[1]) * tg[1]) / (l * l); t = Math.max(0, Math.min(1, t));
          const dd = Math.hypot(loc[0] - A[0] - tg[0] * t, loc[1] - A[1] - tg[1] * t); if (dd < mejor) { mejor = dd; idx = k; }
        }
        if (idx < 0 || (ob.hueco && mejor > 3)) { c.setAviso(ob.hueco && idx >= 0 ? 'Esa es una cara del hueco: su medida se cambia con el grosor del marco en el Inspector.' : 'No he podido saber qué lado es: prueba a tocar más cerca de la cara.'); return true; }
        const A = pl[idx], B = pl[(idx + 1) % n], tg = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...tg) || 1, no = [tg[1] / l * sg, -tg[0] / l * sg];
        modo = 'lado'; d0 = 0; nPull = new V3().addScaledVector(u, no[0]).addScaledVector(v, no[1]).transformDirection(g.matrixWorld);
      } else { c.setAviso('Toca una cara paralela o perpendicular a la que dibujaste.'); return true; }
    }
    c.setMedida('0 cm');
    pull = { id: ob.id, ob, modo, idx, dist0: d0, nW: nPull, p0: h.point.clone(), x0: e.clientX, y0: e.clientY, malla: h.object, nuevo: null, escrito: '', alinea: false, aristas: h.object.children.filter(o => o.userData.arista || o.userData.estiloSk).map(o => ({ o, original: o.geometry })), anf: plana ? buscaAnfitrion(c.getObjs(), ob) : null, mallaAnf: null };
    if (pull.anf) pull.mallaAnf = c.esc.children.find(q => q.userData.oid === pull.anf.host.id)?.children.find(q => q.isMesh) || null;
    return true;
  };
  let cara = null;
  const caraPon = (e) => { // la cara que se va a empujar se ilumina, como en SketchUp
    cara = quita(cara); if (!e) return;
    const h = golpe(e); if (!h) return; let g = h.object; while (g && !g.userData.oid) g = g.parent; if (!g) return;
    const ob = c.getObjs().find(x => x.id === g.userData.oid); if (!ob || ob.tipo !== 'extr' || !ob.o3) return;
    g.updateMatrixWorld();
    const f = caraExtr(ob, g.matrixWorld, h.point, h.face.normal.clone().transformDirection(h.object.matrixWorld), c.rayo.ray.direction); if (!f) return;
    const geo = geometriaExtr(f); geo.translate(f.cx * CM, 0, f.cy * CM);
    cara = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x1e63e9, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    cara.renderOrder = 998; cara.userData.overlay = true; cara.raycast = () => {}; c.scene.add(cara);
  };
  const conHueco = (anf, prof) => ({ ...anf.host, rebajes: [...(anf.host.rebajes || []), { c: anf.c, prof }] });
  const vistaHueco = d => { // mientras empujas hacia dentro ya se ve el hueco
    if (!pull.mallaAnf) return;
    const entra = d < -0.05;
    if (!entra && !pull.hundido) return;
    pull.mallaAnf.geometry.dispose(); pull.mallaAnf.geometry = geometriaExtr(entra ? conHueco(pull.anf, -d) : pull.anf.host);
    pull.malla.visible = !entra; pull.hundido = entra;
  };
  const geoPull = (ob, modo, idx, d) => {
    if (modo === 'rebaje') return geometriaExtr({ ...ob, rebajes: ob.rebajes.map((r, i) => (i === idx ? { ...r, prof: Math.max(0.1, -d) } : r)) });
    if (modo === 'lado') return geometriaExtr({ ...ob, pl: moverArista(ob.pl, idx, d) });
    if (modo === 'base') { const sg = Math.sign(ob.dist), geo = geometriaExtr({ ...ob, dist: ob.dist + sg * d }); geo.translate(-sg * d * CM * ob.o3.n[0], -sg * d * CM * ob.o3.n[1], -sg * d * CM * ob.o3.n[2]); return geo; }
    return geometriaExtr({ ...ob, dist: d });
  };
  const pullPon = d => {
    if (pull.nuevo !== d) {
      pull.nuevo = d;
      pull.malla.geometry.dispose(); pull.malla.geometry = geoPull(pull.ob, pull.modo, pull.idx, d);
      for (const { o, original } of pull.aristas) {
        if (o.geometry !== original) o.geometry.dispose();
        o.geometry = new THREE.EdgesGeometry(pull.malla.geometry, 25);
      }
      vistaHueco(d);
    }
    const recorrido = pull.modo === 'rebaje' ? pull.dist0 - d : d - pull.dist0;
    c.setMedida((pull.hundido ? 'Hueco ' : '') + f1(recorrido) + ' cm' + (pull.alinea ? ' · Referencia bajo el cursor' : ''));
  };
  const pullMueve = e => {
    if (pull.escrito) return;
    const r = c.dom.getBoundingClientRect();
    const pr = P => { const q = P.clone().project(c.cam); return [(q.x * 0.5 + 0.5) * r.width, (-q.y * 0.5 + 0.5) * r.height]; };
    const a = pr(pull.p0), b = pr(pull.p0.clone().addScaledVector(pull.nW, 0.1)), s = [(b[0] - a[0]) * 10, (b[1] - a[1]) * 10];
    const m = [e.clientX - r.left - a[0], e.clientY - r.top - a[1]], ss = s[0] * s[0] + s[1] * s[1];
    let dn;
    if (ss < 36) {
      const dist = c.cam.position.distanceTo(pull.p0);
      dn = (pull.y0 - e.clientY) * (2 * dist * Math.tan(c.cam.fov * Math.PI / 360) / r.height) / CM;
    } else dn = ((m[0] * s[0] + m[1] * s[1]) / ss) / CM;
    const k = inf.buscar(e, { excluir: deOids(new Set([pull.id])) });
    const paso = k.P ? k.P.clone().sub(pull.p0).dot(pull.nW) / CM : 0;
    pull.alinea = IMAN(k.tipo) || (k.tipo === 'cara' && (Math.abs(paso) > 0.1 || e.shiftKey));
    inf.mostrar(pull.alinea ? k : null);
    pullPon(f1(pull.dist0 + (pull.alinea ? paso : dn)));
  };
  const restauraAristas = p => {
    for (const { o, original } of p.aristas) {
      if (o.geometry !== original) o.geometry.dispose();
      o.geometry = original;
    }
  };
  const pulsoMover = (e, x, y) => Math.hypot(e.clientX - x, e.clientY - y);
  const pullFin = () => {
    const p = pull; pull = null; c.ctrl.enabled = true; c.setMedida(''); inf.ocultar(); restauraAristas(p);
    if (p.anf && p.nuevo != null && p.nuevo < -0.05) { // la cara dibujada se hunde en el sólido: queda un hueco
      const nuevoHost = conHueco(p.anf, Math.round(-p.nuevo * 10) / 10);
      c.setObjs(prev => prev.filter(x => x.id !== p.id).map(x => (x.id === nuevoHost.id ? { ...x, rebajes: nuevoHost.rebajes } : x)));
      c.setSelObj(nuevoHost.id); c.setAviso('Hueco hecho. Con Empujar/Tirar sobre el fondo cambias la profundidad.'); return;
    }
    if (p.modo === 'rebaje') {
      if (p.nuevo == null) { p.malla.geometry.dispose(); p.malla.geometry = geometriaExtr(p.ob); return; }
      const prof = Math.round(-p.nuevo * 10) / 10;
      c.setObjs(prev => prev.map(x => (x.id !== p.id ? x : { ...x, rebajes: prof > 0.05 ? x.rebajes.map((r, i) => (i === p.idx ? { ...r, prof } : r)) : x.rebajes.filter((_, i) => i !== p.idx) })));
      return;
    }
    if (p.nuevo != null && Math.abs(p.nuevo - p.dist0) > 0.01) c.setObjs(prev => prev.map(x => (x.id !== p.id ? x : aplicaPull(x, p))));
    else { p.malla.geometry.dispose(); p.malla.geometry = geometriaExtr(p.ob); }
  };
  const cancelaEmpuje = () => {
    if (!pull) return;
    pullPon(pull.dist0);
    pull.nuevo = null;
    segundoPulso = false;
    pullFin();
  };
  const aplicaPull = (x, p) => {
    const t = p.nuevo; let n2;
    const rebajes = reubica(x, p);
    if (p.modo === 'lado') { const pl2 = moverArista(x.pl, p.idx, t); n2 = { ...x, pl: pl2, hueco: x.marco > 0 ? contornoInterior(pl2, x.marco) || undefined : x.hueco, plBase: undefined, radio: undefined }; }
    else if (p.modo === 'base') {
      const delta = p.nW.clone().multiplyScalar(t);
      n2 = { ...x, dist: x.dist + Math.sign(x.dist) * t, cx: x.cx + delta.x, cy: x.cy + delta.z, o3: { ...x.o3, y: (x.o3.y || 0) + delta.y } };
    }
    else n2 = { ...x, dist: t };
    if (rebajes) n2 = { ...n2, rebajes };
    const dm = dimsExtr(n2); return { ...n2, w: dm.w, d: dm.d, alto: dm.alto };
  };

  // ── Cortar una cara (línea o arco, como dibujar dentro de una cara en SketchUp): 3 clics → la cara queda en dos y se borra lo que sobre ──
  let cut = null, cutLinea = null;
  const cutReset = () => { cutLinea = quita(cutLinea); if (cut && cut.stage > 0) c.ctrl.enabled = true; cut = null; c.setMedida(''); };

  const locDePunto = (ob, P) => {
    const d = P.clone().sub(new V3(ob.cx * CM, ((ob.o3.y || 0) + (ob.z0 || 0)) * CM, ob.cy * CM));
    d.applyAxisAngle(ejes.y, THREE.MathUtils.degToRad(ob.rot || 0));
    return [d.dot(new V3(...ob.o3.u)) / CM, d.dot(new V3(...ob.o3.v)) / CM];
  };
  const puntoEnObj = (ob, e) => { // sobre la propia forma si el puntero la toca; si no, sobre el plano de su cara de arriba (o de apoyo si es plana)
    const h = golpe(e); if (h) { let g = h.object; while (g && !g.userData.oid) g = g.parent; if (g && g.userData.oid === ob.id) return locDePunto(ob, h.point.clone()); }
    rayoDe(e); const n = new V3(...ob.o3.n), org = new V3(ob.cx * CM, ((ob.o3.y || 0) + (ob.z0 || 0)) * CM, ob.cy * CM).addScaledVector(n, Math.max(0, ob.dist || 0) * CM), pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, org); return c.rayo.ray.intersectPlane(pl, pt) ? locDePunto(ob, pt.clone()) : null; };
  const aMundoObj = (ob, q) => new V3(ob.cx * CM, ((ob.o3.y || 0) + (ob.z0 || 0)) * CM, ob.cy * CM).addScaledVector(new V3(...ob.o3.u), q[0] * CM).addScaledVector(new V3(...ob.o3.v), q[1] * CM);
  const cutPuntos = (A, B, s) => { // puntos de la línea (o arco con flecha s cm) de A a B, ambos incluidos
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]); if (Math.abs(s) < 0.5 || l < 1e-6) return [A, B];
    const tg = [(B[0] - A[0]) / l, (B[1] - A[1]) / l], nr = [-tg[1], tg[0]], M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], R = (l * l / 4 + s * s) / (2 * Math.abs(s)), sg = Math.sign(s);
    const C = [M[0] + nr[0] * (s - sg * R), M[1] + nr[1] * (s - sg * R)], th = 4 * Math.atan(2 * Math.abs(s) / l), a0 = Math.atan2(sg * nr[1], sg * nr[0]), out = [];
    for (let k = 0; k <= 24; k++) { const a = a0 - th / 2 + th * k / 24; out.push([C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]); }
    if (Math.hypot(out[0][0] - A[0], out[0][1] - A[1]) > Math.hypot(out[0][0] - B[0], out[0][1] - B[1])) out.reverse();
    out[0] = A; out[out.length - 1] = B; return out;
  };
  const cutDibuja = (pts) => {
    cutLinea = quita(cutLinea); if (!cut || pts.length < 2) return;
    cutLinea = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(q => aMundoObj(cut.ob, q).addScaledVector(new V3(...cut.ob.o3.n), 0.003))), new THREE.LineBasicMaterial({ color: 0xff8a00, depthTest: false }));
    cutLinea.renderOrder = 999; c.scene.add(cutLinea);
  };
  const cutDown = e => {
    if (!cut) {
      const h = golpe(e); if (!h) return false;
      let g = h.object; while (g && !g.userData.oid) g = g.parent; if (!g) return false;
      const ob = c.getObjs().find(x => x.id === g.userData.oid); if (!ob || ob.tipo !== 'extr' || !ob.modelado) { c.setAviso('Cortar funciona sobre las formas que has dibujado.'); return true; }
      const loc = locDePunto(ob, h.point.clone()), A = puntoBorde(ob.pl, loc);
      if (A.d > 25) { c.setAviso('Empieza el corte en el borde de la cara (acércate a un lado).'); return true; }
      cut = { ob, A, B: null, stage: 1, s: 0 }; c.ctrl.enabled = false; c.setSelObj(ob.id); c.setMedida('Clic en otro borde para terminar el corte · Esc cancela'); return true;
    }
    const q = puntoEnObj(cut.ob, e); if (!q) return true;
    if (cut.stage === 1) {
      const B = puntoBorde(cut.ob.pl, q);
      if (B.d > 25 || B.i === cut.A.i) { c.setAviso(B.i === cut.A.i ? 'El corte tiene que acabar en otro lado distinto del que empezó.' : 'Acaba el corte en el borde de la cara.'); return true; }
      cut.B = B; cut.stage = 2; c.setMedida('Mueve para curvarlo (o no muevas para línea recta) y haz clic · Esc cancela'); return true;
    }
    return cutAplica(cut.ob, cut.A, cut.B, cut.s);
  };
  const cutAplica = (ob, A, B, sflecha, camino, antes) => {
    let pts = camino || cutPuntos(A.q, B.q, sflecha);
    // se guarda por dónde pasa la línea y cómo era la forma: si luego borras la línea, la cara vuelve a ser una
    const corte = { id: 'k' + Date.now().toString(36), p: pts.map(q => [q[0], q[1]]), antes: antes || ob, dist: ob.dist || 0 };
    if (A.i > B.i || (A.i === B.i && A.t > B.t)) { const x = A; A = B; B = x; pts = pts.slice().reverse(); }
    const pl = ob.pl, n = pl.length, inte = pts.slice(1, -1), lim = (x) => { const o = []; for (const q2 of x) { const u = o[o.length - 1]; if (!u || Math.hypot(u[0] - q2[0], u[1] - q2[1]) > 0.05) o.push([q2[0], q2[1]]); } if (o.length > 1 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 0.05) o.pop(); return o; };
    const p1 = [A.q]; for (let k = A.i + 1; k <= B.i; k++) p1.push(pl[k]); p1.push(B.q); for (let k = inte.length - 1; k >= 0; k--) p1.push(inte[k]);
    const p2 = [B.q]; for (let k = B.i + 1; k < n; k++) p2.push(pl[k]); for (let k = 0; k <= A.i; k++) p2.push(pl[k]); p2.push(A.q); inte.forEach(q2 => p2.push(q2));
    const mk = (poli, k) => { const o2 = { ...ob, corte, rebajes: ob.rebajes?.filter(r => dentroDe([r.c.reduce((a, q) => a + q[0], 0) / r.c.length, r.c.reduce((a, q) => a + q[1], 0) / r.c.length], poli)), id: k === 0 ? ob.id : 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), pl: lim(poli), hueco: undefined, marco: undefined, plBase: undefined, radio: undefined }, dm = dimsExtr(o2); return { ...o2, w: dm.w, d: dm.d, alto: dm.alto }; };
    const nuevos = [mk(p1, 0), mk(p2, 1)];
    c.setObjs(prev => { const i = prev.findIndex(x => x.id === ob.id); if (i < 0) return prev; return [...prev.slice(0, i), ...nuevos, ...prev.slice(i + 1)]; });
    const area = pl => Math.abs(pl.reduce((a, q, i) => { const r = pl[(i + 1) % pl.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
    const chica = area(nuevos[0].pl) <= area(nuevos[1].pl) ? nuevos[0] : nuevos[1];
    c.setSelObj(chica.id); cutReset();
    c.setHerr('sel');
    return true;
  };
  let aristaRoja = null;
  const limpiarArista = () => { aristaRoja = quita(aristaRoja); };
  const idObjeto = objeto => {
    for (let g = objeto; g; g = g.parent) if (g.userData.oid) return g.userData.oid;
    return null;
  };
  const tocada = e => {
    const h = golpe(e);
    const k = inf.buscar(e);
    const id = (IMAN(k.tipo) && idObjeto(k.objeto)) || (h && idObjeto(h.object));
    const ob = c.getObjs().find(o => o.id === id);
    if (!ob?.modelado || ob.bloqueado) return null;
    const r = c.dom.getBoundingClientRect();
    const cursor = new THREE.Vector2(e.clientX - r.left, e.clientY - r.top);
    const p2 = p => { const q = p.clone().project(c.cam); return new THREE.Vector2((q.x + 1) * r.width / 2, (1 - q.y) * r.height / 2); };
    const medir = (A, B) => {
      const a = p2(A), b = p2(B), d = b.clone().sub(a);
      const t = THREE.MathUtils.clamp(cursor.clone().sub(a).dot(d) / (d.lengthSq() || 1), 0, 1);
      return { distancia: a.addScaledVector(d, t).distanceTo(cursor), p: A.clone().lerp(B, t) };
    };
    if (ob.tipo === 'linea3d') {
      const segmentos = ob.p3.slice(1).map((b, i) => {
        const A = new V3(...ob.p3[i]).multiplyScalar(CM), B = new V3(...b).multiplyScalar(CM);
        return { A, B, i, distancia: medir(A, B).distancia };
      });
      const segmento = segmentos.sort((a, b) => a.distancia - b.distancia)[0];
      return segmento?.distancia <= 9 ? { ob, segmentos: [segmento], ...segmento } : null;
    }
    if (ob.tipo !== 'extr') return null;
    const aMundo = (p, alt) => {
      const pos = new V3(...ob.o3.u).multiplyScalar(p[0] * CM).addScaledVector(new V3(...ob.o3.v), p[1] * CM).addScaledVector(new V3(...ob.o3.n), alt * CM);
      pos.applyAxisAngle(ejes.y, THREE.MathUtils.degToRad(-(ob.rot || 0)));
      return pos.add(new V3(ob.cx * CM, ((ob.o3.y || 0) + (ob.z0 || 0)) * CM, ob.cy * CM));
    };
    const d = ob.dist || 0;
    if (ob.corte?.p?.length && c.getObjs().some(x => x.id !== ob.id && x.corte?.id === ob.corte.id)) {
      const puntos = ob.corte.p.map(p => aMundo(p, d)), segmentos = puntos.slice(1).map((B, i) => ({ A: puntos[i], B }));
      if (segmentos.some(({ A, B }) => medir(A, B).distancia <= 9)) return { ob, segmentos, union: true };
    }
    if (ob.hueco?.length || ob.rebajes?.length) return null;
    const carasOmitidas = ob.carasOmitidas || [], n = ob.pl.length;
    const aristas = [];
    const toma = (A, B, caras) => { if (!caras.every(cara => carasOmitidas.includes(cara))) aristas.push({ A, B, caras }); };
    ob.pl.forEach((p, i) => {
      const j = (i + 1) % n, q = ob.pl[j], A = aMundo(p, 0), B = aMundo(q, 0);
      if (Math.abs(d) < 0.05) { toma(A, B, [-1]); return; }
      const C = aMundo(p, d), D = aMundo(q, d);
      toma(A, B, [-2, i]); toma(C, D, [-1, i]); toma(A, C, [i, (i + n - 1) % n]);
    });
    let arista = null, distancia = 9;
    for (const ar of aristas) {
      const cercania = medir(ar.A, ar.B);
      if (cercania.distancia > distancia) continue;
      const desde = c.cam.position, direccion = cercania.p.clone().sub(desde), longitud = direccion.length();
      c.rayo.set(desde, direccion.normalize());
      const delante = c.rayo.intersectObjects([...c.raiz.children, ...c.esc.children], true)
        .find(h => h.object.isMesh && h.face && !h.object.userData.hit && c.impactoVisible(h));
      if (delante && delante.distance < longitud - 0.02) continue;
      distancia = cercania.distancia; arista = ar;
    }
    return arista ? { ob, segmentos: [arista], caras: arista.caras, aristas } : null;
  };
  const borraMueve = e => {
    limpiarArista();
    const t = tocada(e);
    if (!t) return;
    aristaRoja = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(t.segmentos.flatMap(({ A, B }) => [A, B])),
      new THREE.LineBasicMaterial({ color: ROJO, depthTest: false, toneMapped: false }));
    aristaRoja.renderOrder = 999;
    c.scene.add(aristaRoja);
  };
  const borraDown = e => {
    const t = tocada(e);
    limpiarArista();
    if (!t) return true;
    const { ob } = t;
    if (t.union) {
      const partes = c.getObjs().filter(x => x.corte?.id === ob.corte.id);
      if (partes.length !== 2 || !partes.every(x => !x.bloqueado && !x.carasOmitidas?.length && Math.abs((x.dist || 0) - ob.corte.dist) < 0.05)) {
        c.setAviso('Iguala las dos caras y desbloquéalas antes de borrar su arista común.');
        return true;
      }
      const ids = new Set(partes.map(x => x.id));
      c.setObjs(prev => [...prev.filter(x => !ids.has(x.id)), ob.corte.antes]);
    } else if (ob.tipo === 'linea3d') {
      const restos = [ob.p3.slice(0, t.i + 1), ob.p3.slice(t.i + 1)].filter(p => p.length > 1)
        .map((p3, i) => ({ ...ob, id: ob.id + (i ? '-b' + Date.now().toString(36) : ''), p3, cx: p3[0][0], cy: p3[0][2], z0: 0 }));
      c.setObjs(prev => prev.flatMap(x => x.id === ob.id ? restos : [x]));
    } else {
      const omitidas = [...new Set([...(ob.carasOmitidas || []), ...t.caras])];
      const quedaCara = omitidas.length < (Math.abs(ob.dist || 0) < 0.05 ? 1 : ob.pl.length + 2);
      const restos = t.aristas.filter(ar => ar !== t.segmentos[0] && ar.caras.every(f => omitidas.includes(f))).map(({ A, B }, i) => {
        const p3 = [A, B].map(P => P.toArray().map(v => f1(v / CM)));
        return { id: 'a' + Date.now().toString(36) + '-' + i, tipo: 'linea3d', nombre: 'Arista', modelado: true,
          p3, cx: p3[0][0], cy: p3[0][2], z0: 0, ip: ob.ip, color: '#111111' };
      });
      c.setObjs(prev => prev.flatMap(x => x.id === ob.id ? [...(quedaCara ? [{ ...x, carasOmitidas: omitidas }] : []), ...restos] : [x]));
    }
    c.setSelObj(null);
    return true;
  };


  // ── Equidistancia (Offset): clic en una forma, mueve hacia dentro y clic: nace una cara paralela a esa distancia ──
  let off = null, offLinea = null;
  const offReset = () => { offLinea = quita(offLinea); off = null; c.setMedida(''); };
  const offDibuja = (ob, t) => { offLinea = quita(offLinea); const q = contornoInterior(ob.pl, t); if (!q) return; const alt = (ob.z0 || 0) + (ob.dist || 0); const pts = [...q, q[0]].map(p => locAMundo(ob, p, alt)); offLinea = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x00b4d8, depthTest: false })); offLinea.renderOrder = 999; c.scene.add(offLinea); };
  const locAMundo = (ob, p, alt) => { const u = new V3(...ob.o3.u), v = new V3(...ob.o3.v), n = new V3(...ob.o3.n); return new V3(ob.cx * CM, ((ob.o3.y || 0)) * CM, ob.cy * CM).addScaledVector(u, p[0] * CM).addScaledVector(v, p[1] * CM).addScaledVector(n, alt * CM); };
  const offDown = e => {
    if (!off) {
      const h = golpe(e); if (!h) return false;
      let g = h.object; while (g && !g.userData.oid) g = g.parent; if (!g) return false;
      const ob = c.getObjs().find(x => x.id === g.userData.oid); if (!ob || ob.tipo !== 'extr' || !ob.modelado) { c.setAviso('Equidistancia funciona sobre las formas que has dibujado.'); return true; }
      const cara = caraExtr(ob, g.matrixWorld, h.point, h.face.normal.clone().transformDirection(h.object.matrixWorld), c.rayo.ray.direction);
      if (!cara) { c.setAviso('Toca más al centro de la cara.'); return true; }
      off = { ob: cara, t: 0, escrito: '' }; c.setMedida('Marca la distancia del contorno'); return true;
    }
    return offAplica();
  };
  const offAplica = () => {
    const { ob, t } = off, pl = contornoInterior(ob.pl, t); if (!pl) { c.setAviso('Elige una distancia que conserve el contorno.'); return true; }
    const delta = new V3(...ob.o3.n).multiplyScalar(0.08);
    const o2 = { ...ob, id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      nombre: 'Equidistancia', pl, cx: ob.cx + delta.x, cy: ob.cy + delta.z,
      o3: { ...ob.o3, y: ob.o3.y + delta.y }, z0: 0, dist: 0, plBase: undefined, radio: undefined, radioArriba: undefined };
    const dm = dimsExtr(o2);
    const nuevo = { ...o2, w: dm.w, d: dm.d, alto: dm.alto };
    c.setObjs(prev => [...prev, nuevo]); c.setSelObj(nuevo.id); offReset(); c.setAviso('Cara creada. Empújala hacia dentro o hacia fuera para hacer un marco o un relieve.'); return true;
  };
  const offMove = e => {
    if (!off || off.escrito) return;
    // el ratón se proyecta sobre el plano de la cara elegida, aunque pase por encima de otras
    rayoDe(e); const o3 = off.ob.o3, org = new V3(off.ob.cx * CM, o3.y * CM, off.ob.cy * CM), p3 = c.rayo.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(new V3(...o3.n), org), new V3()); if (!p3) return;
    p3.sub(org); const q = [p3.dot(new V3(...o3.u)) / CM, p3.dot(new V3(...o3.v)) / CM];
    const B = puntoBorde(off.ob.pl, q); off.t = f1(B.d * (dentroDe(q, off.ob.pl) ? 1 : -1)); offDibuja(off.ob, off.t); c.setMedida('Distancia ' + off.t + ' cm · clic para crear la cara');
  };
  // ── Rotar y Escala (como en SketchUp): clic en la forma, mueve el ratón alrededor / más lejos y clic ──
  let rot = null, rotLinea = null;
  const rotReset = () => { rotLinea = quita(rotLinea); rot = null; c.setMedida(''); };
  const centroLoc = ob => { const xs = ob.pl.map(q => q[0]), ys = ob.pl.map(q => q[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
  const rotDibuja = (ob, pl) => { rotLinea = quita(rotLinea); const alt = (ob.z0 || 0) + (ob.dist || 0); const pts = [...pl, pl[0]].map(p => locAMundo(ob, p, alt)); rotLinea = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x00b4d8, depthTest: false })); rotLinea.renderOrder = 999; c.scene.add(rotLinea); };
  const rotDown = (e, modo) => {
    if (!rot) {
      const h = golpe(e); if (!h) return false;
      let g = h.object; while (g && !g.userData.oid) g = g.parent; if (!g) return false;
      const ob = c.getObjs().find(x => x.id === g.userData.oid); if (!ob || ob.tipo !== 'extr' || !ob.modelado) { c.setAviso((modo === 'rota' ? 'Rotar' : 'Escala') + ' funciona sobre las formas que has dibujado.'); return true; }
      const C0 = centroLoc(ob), q0 = puntoEnObj(ob, e) || C0;
      rot = { ob, modo, C: C0, a0: Math.atan2(q0[1] - C0[1], q0[0] - C0[0]), r0: Math.max(5, Math.hypot(q0[0] - C0[0], q0[1] - C0[1])), ang: 0, k: 1 };
      c.setSelObj(ob.id); c.setMedida(modo === 'rota' ? 'Mueve alrededor de la forma para girarla y haz clic · Esc cancela' : 'Aleja o acerca el ratón del centro para cambiar el tamaño y haz clic · Esc cancela'); return true;
    }
    const { ob, C, ang, k } = rot;
    let nuevo;
    if (rot.modo === 'rota') {
      if (Math.abs(ang) < 1e-3) { rotReset(); return true; }
      const u = new V3(...ob.o3.u), v = new V3(...ob.o3.v), co = Math.cos(ang), si = Math.sin(ang);
      const u2 = u.clone().multiplyScalar(co).addScaledVector(v, si), v2 = v.clone().multiplyScalar(co).addScaledVector(u, -si);
      const org = new V3(ob.cx * CM, ((ob.o3.y || 0) + (ob.z0 || 0)) * CM, ob.cy * CM);
      const org2 = org.clone().addScaledVector(u, C[0] * CM).addScaledVector(v, C[1] * CM).addScaledVector(u2, -C[0] * CM).addScaledVector(v2, -C[1] * CM);
      nuevo = { ...ob, cx: org2.x / CM, cy: org2.z / CM, o3: { ...ob.o3, y: org2.y / CM - (ob.z0 || 0), u: u2.toArray(), v: v2.toArray() } };
    } else {
      if (Math.abs(k - 1) < 0.005) { rotReset(); return true; }
      const esc = q => [C[0] + (q[0] - C[0]) * k, C[1] + (q[1] - C[1]) * k];
      nuevo = { ...ob, pl: ob.pl.map(esc), dist: (ob.dist || 0) * k, hueco: ob.hueco ? ob.hueco.map(esc) : ob.hueco, plBase: undefined };
    }
    const dm = dimsExtr(nuevo); nuevo = { ...nuevo, w: dm.w, d: dm.d, alto: dm.alto };
    c.setObjs(prev => prev.map(x => (x.id === ob.id ? nuevo : x))); rotReset(); return true;
  };
  const rotMove = e => {
    if (!rot) return; const { ob, C } = rot, q = puntoEnObj(ob, e); if (!q) return;
    if (rot.modo === 'rota') {
      let a = Math.atan2(q[1] - C[1], q[0] - C[0]) - rot.a0; a = Math.round(a / (Math.PI / 24)) * (Math.PI / 24); rot.ang = a;
      const co = Math.cos(a), si = Math.sin(a); rotDibuja(ob, ob.pl.map(p => [C[0] + (p[0] - C[0]) * co - (p[1] - C[1]) * si, C[1] + (p[0] - C[0]) * si + (p[1] - C[1]) * co]));
      c.setMedida('Giro ' + Math.round(a * 180 / Math.PI) + '° · clic para aplicar');
    } else {
      const k = Math.max(0.05, Math.round(Math.hypot(q[0] - C[0], q[1] - C[1]) / rot.r0 * 100) / 100); rot.k = k;
      rotDibuja(ob, ob.pl.map(p => [C[0] + (p[0] - C[0]) * k, C[1] + (p[1] - C[1]) * k]));
      c.setMedida('Escala ×' + k + ' · clic para aplicar');
    }
  };
  const cutMove = e => {
    if (!cut) return;
    const q = puntoEnObj(cut.ob, e); if (!q) return;
    if (cut.stage === 1) { const B = puntoBorde(cut.ob.pl, q), fin = B.d < 25 ? B.q : q; cutDibuja([cut.A.q, fin]); return; }
    const A = cut.A.q, B = cut.B.q, l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, s = ((q[0] - A[0]) * (-(B[1] - A[1])) + (q[1] - A[1]) * (B[0] - A[0])) / l;
    cut.s = Math.abs(s) < 3 ? 0 : Math.round(s * 10) / 10; cutDibuja(cutPuntos(A, B, cut.s)); c.setMedida(cut.s ? 'Flecha ' + Math.abs(cut.s) + ' cm · clic para cortar' : 'Línea recta · clic para cortar');
  };

  // ── Mover (como en SketchUp): clic en un punto del objeto, mover y clic; flechas bloquean el eje; se pega a muros y objetos ──
  let mov = null, lockM = null;

  const textoMov = () => {
    const D = mov.D, f = v => Math.round(v / CM * 10) / 10;
    return (lockM === 'x' ? 'Eje rojo · ' : lockM === 'z' ? 'Eje verde · ' : lockM === 'y' ? 'Eje azul (vertical) · ' : '') + 'X ' + f(D.x) + ' · Y ' + f(-D.z) + ' · Alt ' + f(D.y) + ' cm' + (mov.pegado ? '  · pegado' : '');
  };
  const movCalcula = e => {
    if (mov.escrito) return;
    mov.puntero = e;
    const k = inf.buscar(e, { excluir: deOids(new Set(mov.ids)) });
    const a = lockM && ejes[lockM];
    let P = k.P;
    if (!P && a) {
      const ray = c.rayo.ray, b = ray.direction.dot(a), delta = ray.origin.clone().sub(mov.base), divisor = 1 - b * b;
      if (divisor > 1e-5) P = mov.base.clone().addScaledVector(a, (delta.dot(a) - b * delta.dot(ray.direction)) / divisor);
    } else if (!P) {
      P = c.rayo.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), -mov.base.y), pt);
    }
    if (!P) return;
    const D = P.clone().sub(mov.base);
    if (a) D.projectOnVector(a);
    mov.D = D;
    mov.pegado = IMAN(k.tipo);
    inf.mostrar(mov.pegado ? k : null);
    mov.grupos.forEach(({ g, p0 }) => g.position.copy(p0).add(D));
    c.setMedida(textoMov());
  };
  const movCancela = () => { if (!mov) return; mov.grupos.forEach(({ g, p0 }) => g.position.copy(p0)); mov = null; c.ctrl.enabled = true; c.setMedida(''); inf.ocultar(); };
  const movFin = () => {
    const m = mov; mov = null; c.ctrl.enabled = true; c.setMedida(''); inf.ocultar();
    const dx = m.D.x / CM, dz = m.D.z / CM, dy = m.D.y / CM;
    if (Math.abs(dx) + Math.abs(dz) + Math.abs(dy) < 0.05) { m.grupos.forEach(({ g, p0 }) => g.position.copy(p0)); return; }
    const r1 = v => Math.round(v * 10) / 10;
    c.setObjs(prev => prev.map(x => {
      if (!m.ids.includes(x.id) || x.bloqueado) return x;
      const movido = { ...x, cx: r1(x.cx + dx), cy: r1(x.cy + dz), z0: r1((x.z0 || 0) + dy) };
      if (x.tipo === 'linea3d') movido.p3 = x.p3.map(([px, py, pz]) => [r1(px + dx), r1(py + dy), r1(pz + dz)]);
      return movido;
    }));
  };
  const movDown = (e) => {
    if (mov) { movCalcula(e); movFin(); return true; } // segundo clic: suelta
    const objs = c.getObjs(), movible = i => { const q = objs.find(x => x.id === i); return !!q && q.modelado === true && !q.bloqueado; };
    // como en SketchUp: si ya hay algo seleccionado, se mueve eso y el punto de agarre es donde hagas clic (no hace falta acertar encima de una pieza fina)
    let ids = c.getSel().filter(movible);
    const h = golpe(e);
    if (!ids.length) {
      if (!h) return true;
      let g = h.object; while (g && !g.userData.oid) g = g.parent;
      if (!g) { c.setAviso('Mover solo mueve lo que has modelado.'); return true; }
      const ob = objs.find(x => x.id === g.userData.oid); if (!ob) return true;
      ids = [ob.id, ...objs.filter(y => ob.grupo && y.grupo === ob.grupo && y.id !== ob.id).map(y => y.id)];
      ids = ids.filter(movible);
      if (!ids.length) { c.setAviso(c.puedeModelar() ? 'Solo se mueve lo que has modelado aquí.' : 'Para mover lo modelado entra en el espacio «Modelar».'); return true; }
    }
    const grupos = c.esc.children.filter(q => ids.includes(q.userData.oid)).map(q => ({ g: q, p0: q.position.clone() }));
    if (!grupos.length) { c.setAviso('No encuentro esa pieza en la escena.'); return true; }
    // punto de agarre: el vértice más cercano de lo tocado (si hay uno a menos de 8 cm); si no se toca nada, el punto del suelo bajo el cursor
    let base = null;
    if (h) {
      base = h.point.clone();
      const k = inf.buscar(e); if (IMAN(k.tipo)) base = k.P.clone();
      rayoDe(e);
    } else { rayoDe(e); if (c.rayo.ray.intersectPlane(sueloP, pt)) base = pt.clone(); }
    if (!base) { const bb = new THREE.Box3(); grupos.forEach(({ g: q }) => bb.union(new THREE.Box3().setFromObject(q))); base = bb.getCenter(new V3()); }
    mov = { ids, grupos, base, D: new V3(), pegado: false, escrito: '', puntero: null };
    c.setMedida('Marca el destino');
    return true;
  };

  return {
    inferir: (e, excluirOid) => { const k = inf.buscar(e, { excluir: deOids(new Set([excluirOid])) }); inf.mostrar(IMAN(k.tipo) ? k : null); return IMAN(k.tipo) ? { v: k.P } : null; },
    activo: () => c.getHerr() === 'dibCara' || c.getHerr() === 'mover',
    movActivo: () => !!mov,
    cancelarMover: () => movCancela(),
    herramientaElegida() { guardaTrazo(); caraPon(null); lock = null; reinicia(); ayuda(); },
    salir() { inf.ocultar(); limpiarArista(); caraPon(null); reinicia(); movCancela(); cutReset(); offReset(); rotReset(); cancelaEmpuje(); },
    fuera() { inf.ocultar(); caraPon(null); limpiarArista(); },
    soltarFuera() { abajo = null; iniDown = false; segundoPulso = false; c.ctrl.enabled = true; },
    destruir() { this.salir(); inf.destruir(); },
    down(e) {
      const h = c.getHerr();
      if (h === 'mover' && c.puedeModelar()) return movDown(e);
      if (h === 'mover' && !c.puedeModelar()) { c.setAviso('Para mover lo modelado entra en el espacio «Modelar».'); return true; }
      if ((h === 'dibCara' || h === 'empujar' || h === 'mover' || h === 'corta' || h === 'borra' || h === 'offset' || h === 'rota' || h === 'escala') && !c.puedeModelar()) { if (h === 'dibCara') { c.setAviso('Para dibujar y modelar entra en el espacio «Modelar» (arriba).'); c.setHerr('sel'); return true; } if (h === 'empujar') { const hh = golpe(e); let gg = hh && hh.object; while (gg && !gg.userData.oid) gg = gg.parent; const oo = gg && c.getObjs().find(x => x.id === gg.userData.oid); if (oo && oo.tipo === 'extr') { c.setAviso('Lo modelado está bloqueado aquí. Para cambiarlo entra en el espacio «Modelar».'); return true; } return false; } }
      if (h === 'dibCara') {
        abajo = [e.clientX, e.clientY]; iniDown = false; c.ctrl.enabled = false;
        if (!pts.length && fm() !== 'poli' && iniciar(e)) iniDown = true;
        return true;
      }
      if (h === 'empujar') { if (pull) { segundoPulso = true; return true; } caraPon(null); return pullDown(e); }
      if (h === 'corta') return cutDown(e);
      if (h === 'borra') return borraDown(e);
      if (h === 'offset') return offDown(e);
      if (h === 'rota' || h === 'escala') return rotDown(e, h);
      return false;
    },
    move(e) {
      if (c.getHerr() === 'borra' && c.puedeModelar()) { borraMueve(e); return true; }
      if (c.getHerr() === 'mover' && !mov && c.puedeModelar()) { const k = inf.buscar(e); inf.mostrar(IMAN(k.tipo) ? k : null); return true; } // antes de coger nada ya se ve a qué te vas a pegar
      if (pull) { pullMueve(e); return true; }
      if (c.getHerr() === 'empujar') { caraPon(e); return true; }
      if (cut) { cutMove(e); return true; }
      if (off) { offMove(e); return true; }
      if (rot) { rotMove(e); return true; }
      if (c.getHerr() === 'mover') { if (mov) movCalcula(e); return true; }
      if (c.getHerr() !== 'dibCara') return false;
      if (!plano) { dibujaMarca(candidato(e)); return true; }
      let p = puntoPlano(e); if (!p) return true;
      const a = pts[pts.length - 1], forma = fm();
      if (forma === 'poli') {
        if (lockDir === 'u') p = [p[0], a[1]]; else if (lockDir === 'v') p = [a[0], p[1]];
        else if (e.shiftKey) p = Math.abs(p[0] - a[0]) >= Math.abs(p[1] - a[1]) ? [p[0], a[1]] : [a[0], p[1]];
      }
      let tipoArco = null; if (forma === 'arco' && pts.length === 2) ({ p, tipo: tipoArco } = ajustaArco(p));
      cur = p; dibuja(p);
      if (forma === 'arco') { c.setMedida(pts.length === 1 ? 'Clic en el punto final del arco · ' + Math.round(Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1])) + ' cm' : (tipoArco === 'tan' ? 'Tangente · ' : tipoArco === 'semi' ? 'Semicircunferencia · ' : '') + (escrito ? escrito + ' cm  ↵' : 'Curvatura ' + Math.round(Math.abs(arcoFlecha(p))) + ' cm · clic o escribe la medida')); return true; }
      if (!escrito) c.setMedida(forma === 'oval' && pts.length === 1 ? 'Radio ' + Math.round(Math.hypot(p[0], p[1])) + ' cm' : forma !== 'poli' && pts.length === 1 ? Math.abs(Math.round(p[0])) + ' × ' + Math.abs(Math.round(p[1])) + ' cm' : Math.round(Math.hypot(p[0] - a[0], p[1] - a[1])) + ' cm' + (lockDir ? (lockDir === 'u' ? '  · eje rojo' : '  · eje verde') : ''));
      return true;
    },
    up(e) {
      inf.ocultar();
      if (pull) {
        if (!segundoPulso && pulsoMover(e, pull.x0, pull.y0) < 6) return true;
        segundoPulso = false;
        pullMueve(e);
        pullFin(); return true;
      }
      if (c.getHerr() === 'mover' && c.puedeModelar()) return true;
      if (c.getHerr() !== 'dibCara') return false;
      if (!abajo) return true;
      const d0 = Math.hypot(e.clientX - abajo[0], e.clientY - abajo[1]); abajo = null; c.ctrl.enabled = true;
      const forma = fm();
      // este clic acaba de poner el primer punto: la marca se borra SIEMPRE (antes, si el ratón se movía 4 px en ese clic, la marca quedaba puesta y el segundo clic se gastaba y no dibujaba nada)
      const eraPrimero = iniDown; iniDown = false;
      if (d0 >= 4) { // arrastrar dibuja el rectángulo o el óvalo de una vez
        if (forma === 'arco' && pts.length === 1 && plano) { const p = puntoPlano(e); if (p && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > 3) { pts.push(p); dibuja(null); } return true; }
        if (forma !== 'poli' && pts.length === 1 && plano) { const p = puntoPlano(e); if (p && Math.hypot(p[0], p[1]) > 3) { pts = formaDe(forma, p); cerrar(); } }
        return true;
      }
      if (eraPrimero) return true;
      if (!plano) { iniciar(e); return true; }
      let p = puntoPlano(e) || cur; if (!p) return true;
      if (forma === 'arco') {
        if (pts.length === 1) { if (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > 3) { pts.push(p); dibuja(null); } return true; }
        const sg = ajustaArco(p).sg; if (Math.abs(sg) < 1) { c.setAviso('Mueve el ratón hacia un lado para curvar el arco y haz clic.'); return true; }
        pts = cutPuntos(pts[0], pts[1], sg); cerrar(e.shiftKey); return true;
      }
      if (forma !== 'poli') { if (pts.length === 1 && Math.hypot(p[0], p[1]) > 3) { pts = formaDe(forma, p); cerrar(); } return true; }
      const a = pts[pts.length - 1];
      if (lockDir === 'u') p = [p[0], a[1]]; else if (lockDir === 'v') p = [a[0], p[1]]; else if (e.shiftKey) p = Math.abs(p[0] - a[0]) >= Math.abs(p[1] - a[1]) ? [p[0], a[1]] : [a[0], p[1]];
      if (pts.length >= 3 && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < 15) cerrar(true); // el contorno se cierra: nace una cara
      else {
        pts.push(p); lockDir = null;
        if (c.getForma() === 'linea' && plano.obId && partirArco(true)) { reinicia(); return true; } // de borde a borde de una cara: la parte en dos
        dibuja(null);
      }
      return true;
    },
    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || !c.puedeModelar()) return false;
      const k = e.key;
      if (cut) { if (k === 'Escape') { e.preventDefault(); cutReset(); return true; } return false; }
      if (off) {
        if (k === 'Escape') { e.preventDefault(); offReset(); return true; }
        if (/^[0-9.,+-]$/.test(k)) { e.preventDefault(); off.escrito += k; c.setMedida(off.escrito + ' ↵'); return true; }
        if (k === 'Backspace') { e.preventDefault(); off.escrito = off.escrito.slice(0, -1); c.setMedida(off.escrito || f1(off.t) + ' cm'); return true; }
        if (k === 'Enter') {
          e.preventDefault();
          if (off.escrito) {
            const v = Number(off.escrito.replace(',', '.'));
            if (!Number.isFinite(v) || !v) { c.setAviso('Escribe una distancia válida en centímetros.'); return true; }
            off.t = /^[+-]/.test(off.escrito) ? v : v * (Math.sign(off.t) || 1);
          }
          return offAplica();
        }
        return false;
      }
      if (rot) { if (k === 'Escape') { e.preventDefault(); rotReset(); return true; } return false; }
      if (pull) {
        if (/^[0-9.,]$/.test(k)) { e.preventDefault(); pull.escrito += k === ',' ? '.' : k; c.setMedida(pull.escrito + ' cm  ↵'); return true; }
        if (k === 'Backspace') { e.preventDefault(); pull.escrito = pull.escrito.slice(0, -1); c.setMedida(pull.escrito ? pull.escrito + ' cm  ↵' : ''); return true; }
        if (k === 'Enter') { e.preventDefault(); const v = parseFloat(pull.escrito); if (v > 0) { const sg = Math.sign((pull.nuevo ?? pull.dist0) - pull.dist0) || 1; pullPon(pull.dist0 + sg * v); } pullFin(); return true; }
        if (k === 'Escape') { e.preventDefault(); cancelaEmpuje(); return true; }
        return false;
      }
      if (c.getHerr() === 'mover') {
        if (k === 'ArrowUp' || k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowDown') { e.preventDefault(); const nuevo = k === 'ArrowUp' ? 'y' : k === 'ArrowRight' ? 'x' : k === 'ArrowLeft' ? 'z' : null; lockM = nuevo && nuevo === lockM ? null : nuevo; if (mov?.puntero) { movCalcula(mov.puntero); return true; } c.setMedida(lockM ? (lockM === 'x' ? 'Bloqueado al eje rojo' : lockM === 'z' ? 'Bloqueado al eje verde' : 'Bloqueado al eje azul (vertical)') : 'Movimiento libre'); return true; }
        if (!mov) { if (k === 'Escape') { e.preventDefault(); c.setHerr('sel'); return true; } return false; }
        if (k === 'Escape') { e.preventDefault(); movCancela(); return true; }
        if (/^[0-9.,-]$/.test(k)) { e.preventDefault(); mov.escrito += k === ',' ? '.' : k; c.setMedida(mov.escrito + ' cm  ↵'); return true; }
        if (k === 'Backspace') { e.preventDefault(); mov.escrito = mov.escrito.slice(0, -1); c.setMedida(mov.escrito ? mov.escrito + ' cm  ↵' : ''); return true; }
        if (k === 'Enter') {
          e.preventDefault(); const v = parseFloat(mov.escrito); mov.escrito = '';
          if (v) {
            const D = mov.D.clone(); let dir;
            if (lockM === 'x') dir = new V3(Math.sign(D.x) || 1, 0, 0); else if (lockM === 'z') dir = new V3(0, 0, Math.sign(D.z) || 1); else if (lockM === 'y') dir = new V3(0, Math.sign(D.y) || 1, 0); else { dir = D.clone(); if (dir.lengthSq() < 1e-9) dir.set(1, 0, 0); dir.normalize(); }
            mov.D = dir.multiplyScalar(v * CM); mov.grupos.forEach(({ g, p0 }) => g.position.copy(p0).add(mov.D));
          }
          movFin(); return true;
        }
        return false;
      }
      if (c.getHerr() !== 'dibCara') return false;
      const forma = fm();
      if (!pts.length) {
        if (k === 'ArrowUp' || k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowDown') {
          e.preventDefault(); const nuevo = k === 'ArrowUp' ? 'h' : k === 'ArrowRight' ? 'x' : k === 'ArrowLeft' ? 'z' : null;
          lock = nuevo && nuevo === lock ? null : nuevo; ayuda(); return true;
        }
        if (k === 'Escape') { e.preventDefault(); lock = null; reinicia(); c.setHerr('sel'); return true; }
        return false;
      }
      if (k === 'Escape') { e.preventDefault(); guardaTrazo(); reinicia(); return true; }
      if (forma === 'poli' && (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowDown')) {
        e.preventDefault(); const nuevo = k === 'ArrowRight' ? 'u' : k === 'ArrowLeft' ? 'v' : null; lockDir = nuevo && nuevo === lockDir ? null : nuevo;
        c.setMedida(lockDir ? (lockDir === 'u' ? 'Bloqueado al eje rojo' : 'Bloqueado al eje verde') : 'Dirección libre'); return true;
      }
      if (/^[0-9.,;x]$/i.test(k)) { e.preventDefault(); escrito += k === ',' ? '.' : k.toLowerCase(); c.setMedida(escrito + (forma === 'arco' ? ' cm  ↵' : forma === 'oval' && pts.length === 1 ? ' cm (radio)  ↵' : forma !== 'poli' && pts.length === 1 ? ' cm (ancho;alto)  ↵' : ' cm  ↵')); return true; }
      if (k === 'Backspace') {
        e.preventDefault();
        if (escrito) { escrito = escrito.slice(0, -1); c.setMedida(escrito ? escrito + ' cm  ↵' : ''); }
        else if (pts.length > 1) { pts.pop(); dibuja(cur); } else reinicia();
        return true;
      }
      if (k === 'Enter') {
        e.preventDefault();
        const nums = escrito.split(/[;x]/).map(parseFloat).filter(v => v > 0), cu = cur || [1, 1];
        if (forma === 'arco') {
          const v = nums[0]; escrito = ''; if (!v) return true;
          if (pts.length === 1) { const a = pts[0], dx = cu[0] - a[0], dy = cu[1] - a[1], n = Math.hypot(dx, dy) || 1; pts.push([a[0] + dx / n * v, a[1] + dy / n * v]); dibuja(null); return true; }
          pts = cutPuntos(pts[0], pts[1], (arcoFlecha(cu) < 0 ? -1 : 1) * v); cerrar(e.shiftKey); return true;
        }
        if (nums.length && pts.length === 1 && forma !== 'poli') { const w = nums[0], h = nums[1] ?? nums[0]; pts = forma === 'oval' ? circulo(w) : c.puntosForma(forma, 0, 0, (cu[0] < 0 ? -1 : 1) * w, (cu[1] < 0 ? -1 : 1) * h); escrito = ''; cerrar(); return true; }
        if (nums.length && forma === 'poli') { const a = pts[pts.length - 1], dx = cu[0] - a[0], dy = cu[1] - a[1], n = Math.hypot(dx, dy) || 1; pts.push([a[0] + dx / n * nums[0], a[1] + dy / n * nums[0]]); escrito = ''; c.setMedida(''); lockDir = null; dibuja(null); return true; }
        escrito = ''; if (forma === 'poli') cerrar(); return true;
      }
      return false;
    },
  };
}

// Redondea las esquinas de un contorno (cm, en el plano de la cara): cada esquina pasa a ser un arco de radio r (limitado por lo que cabe).
// soloArriba: solo las esquinas de arriba (mayor v), para hacer arcos y arcos de puerta.
export function redondeaPl(pl, r, soloArriba = false, seg = 10) {
  const n = pl.length; if (n < 3 || !(r > 0)) return pl;
  const vMax = Math.max(...pl.map(p => p[1])), out = [];
  for (let i = 0; i < n; i++) {
    const P = pl[i], A = pl[(i + n - 1) % n], B = pl[(i + 1) % n];
    if (soloArriba && P[1] < vMax - 0.01) { out.push([P[0], P[1]]); continue; }
    const a = [A[0] - P[0], A[1] - P[1]], b = [B[0] - P[0], B[1] - P[1]], la = Math.hypot(...a), lb = Math.hypot(...b);
    if (la < 1e-6 || lb < 1e-6) { out.push([P[0], P[1]]); continue; }
    const d1 = [a[0] / la, a[1] / la], d2 = [b[0] / lb, b[1] / lb], cos = Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])), th = Math.acos(cos);
    if (th > Math.PI - 0.02 || th < 0.02) { out.push([P[0], P[1]]); continue; }
    const tan = Math.tan(th / 2); let t = r / tan; const tmax = Math.min(la, lb) * (soloArriba ? 0.999 : 0.5); if (t > tmax) t = tmax;
    const rr = t * tan, T1 = [P[0] + d1[0] * t, P[1] + d1[1] * t], T2 = [P[0] + d2[0] * t, P[1] + d2[1] * t];
    let bx = d1[0] + d2[0], by = d1[1] + d2[1]; const bl = Math.hypot(bx, by) || 1; bx /= bl; by /= bl;
    const dc = rr / Math.sin(th / 2), C = [P[0] + bx * dc, P[1] + by * dc];
    let a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]), a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]), da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= seg; k++) { const ang = a1 + da * k / seg; out.push([C[0] + rr * Math.cos(ang), C[1] + rr * Math.sin(ang)]); }
  }
  return out;
}

// Mueve la arista i del contorno t cm hacia fuera (o hacia dentro si t < 0): las aristas vecinas se alargan o acortan siguiendo su propia dirección
export function moverArista(pl, i, t) {
  const n = pl.length, A = pl[i], B = pl[(i + 1) % n], P = pl[(i + n - 1) % n], Q = pl[(i + 2) % n];
  const tg = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...tg) || 1; tg[0] /= l; tg[1] /= l;
  let area = 0; for (let k = 0; k < n; k++) { const a = pl[k], b = pl[(k + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area >= 0 ? 1 : -1, nr = [tg[1] * sg, -tg[0] * sg], Ap = [A[0] + nr[0] * t, A[1] + nr[1] * t];
  const cr = (a, b) => a[0] * b[1] - a[1] * b[0];
  const corta = (R0, R1) => { const d = [R1[0] - R0[0], R1[1] - R0[1]], den = cr(d, tg); if (Math.abs(den) < 1e-6) return null; const k = cr([Ap[0] - R0[0], Ap[1] - R0[1]], tg) / den; return [R0[0] + d[0] * k, R0[1] + d[1] * k]; };
  const A2 = corta(P, A) || [A[0] + nr[0] * t, A[1] + nr[1] * t], B2 = corta(Q, B) || [B[0] + nr[0] * t, B[1] + nr[1] * t];
  const out = pl.map(q => [q[0], q[1]]); out[i] = A2; out[(i + 1) % n] = B2; return out;
}

// Caras (formas «extr» modeladas) unidas por un borde o un vértice a la tocada: lo que SketchUp selecciona con doble clic
export function conectadasExtr(objs, id) {
  const lista = objs.filter(o => o.tipo === 'extr' && o.modelado && Array.isArray(o.pl) && o.o3);
  const mundo = o => { const u = o.o3.u, v = o.o3.v, n = o.o3.n, d = o.dist || 0, base = [o.cx, (o.o3.y || 0) + (o.z0 || 0), o.cy]; return o.pl.map(p => [0, 1, 2].map(k => base[k] + u[k] * p[0] + v[k] * p[1] + n[k] * (d > 0 ? 0 : 0))); };
  const W = new Map(lista.map(o => [o.id, mundo(o)]));
  const dPS = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2]; let t = l2 ? (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t, p[2] - a[2] - ab[2] * t); };
  const toca = (A, B) => { const tocaUno = (X, Y) => X.some(p => Y.some((q, j) => dPS(p, q, Y[(j + 1) % Y.length]) < 0.6)); return tocaUno(A, B) || tocaUno(B, A); };
  const visto = new Set([id]), cola = [id];
  while (cola.length) { const a = cola.shift(); for (const o of lista) { if (visto.has(o.id)) continue; if (toca(W.get(a), W.get(o.id))) { visto.add(o.id); cola.push(o.id); } } }
  return [...visto];
}

// Contorno desplazado hacia dentro t cm (cada lado paralelo al original): sirve para hacer marcos y arcos con hueco
export function contornoInterior(pl, t) {
  const n = pl.length; if (n < 3 || !Number.isFinite(t) || Math.abs(t) < 0.05) return null;
  let area = 0; for (let k = 0; k < n; k++) { const a = pl[k], b = pl[(k + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area >= 0 ? 1 : -1, cr = (a, b) => a[0] * b[1] - a[1] * b[0];
  const lin = k => { const A = pl[k], B = pl[(k + 1) % n], tg = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...tg) || 1, u = [tg[0] / l, tg[1] / l], nr = [u[1] * sg, -u[0] * sg]; return { p: [A[0] - nr[0] * t, A[1] - nr[1] * t], d: u }; };
  const out = [];
  for (let i = 0; i < n; i++) {
    const L1 = lin((i + n - 1) % n), L2 = lin(i), den = cr(L1.d, L2.d);
    if (Math.abs(den) < 1e-6) { out.push([L2.p[0], L2.p[1]]); continue; }
    const k = cr([L2.p[0] - L1.p[0], L2.p[1] - L1.p[1]], L2.d) / den; out.push([L1.p[0] + L1.d[0] * k, L1.p[1] + L1.d[1] * k]);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if ((pl[j][0] - pl[i][0]) * (out[j][0] - out[i][0]) + (pl[j][1] - pl[i][1]) * (out[j][1] - out[i][1]) <= 0.001) return null;
  }
  return out;
}
