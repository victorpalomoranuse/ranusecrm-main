// Huecos y rebajes como en SketchUp: se dibuja dentro de una cara, se empuja hacia dentro y queda el hueco (o atraviesa).
// Cada rebaje se guarda en coordenadas del propio objeto (u, v, h en cm), así se mueve y gira con él:
//   o.rebajes = [{ c: [[u,v,h]…] contorno sobre una cara, prof: cuánto entra }]
import * as THREE from 'three';

const CM = 0.01, V3 = THREE.Vector3, V2 = THREE.Vector2;
const V = a => new V3(a[0], a[1], a[2] || 0);
const area = q => q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const dentro = (p, q, tol = 0) => {
  let in_ = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    const A = q[i], B = q[j], dx = B[0] - A[0], dy = B[1] - A[1];
    const k = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / (dx * dx + dy * dy || 1)));
    if (tol && Math.hypot(p[0] - A[0] - k * dx, p[1] - A[1] - k * dy) <= tol) return true;
    if ((A[1] > p[1]) !== (B[1] > p[1]) && p[0] < (dx * (p[1] - A[1])) / dy + A[0]) in_ = !in_;
  }
  return in_;
};
// encoge un contorno una pizca para que un hueco que toca el borde de la cara no rompa la triangulación
const encoge = (q, t = 0.05) => {
  const s = area(q) >= 0 ? 1 : -1, n = q.length;
  return q.map((P, i) => {
    const A = q[(i + n - 1) % n], B = q[(i + 1) % n];
    const nor = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(-(b[1] - a[1]) / l) * s, ((b[0] - a[0]) / l) * s]; };
    const n1 = nor(A, P), n2 = nor(P, B), den = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return den < 0.2 ? [P[0], P[1]] : [P[0] + ((n1[0] + n2[0]) / den) * t, P[1] + ((n1[1] + n2[1]) / den) * t];
  });
};

// Las caras del sólido: origen, ejes a/b, normal hacia fuera y contorno 2D
export function carasDe(o) {
  const d = o.dist || 0, h0 = Math.min(0, d), h1 = Math.max(0, d), H = h1 - h0, caras = [];
  const hueco = Array.isArray(o.hueco) && o.hueco.length >= 3 ? o.hueco : null;
  const tapa = (h, n) => caras.push({ o: new V3(0, 0, h), a: new V3(1, 0, 0), b: new V3(0, 1, 0), n: new V3(0, 0, n), q: o.pl, agujeros: hueco ? [hueco] : [] });
  tapa(h1, 1); tapa(h0, -1);
  const lados = (pl, sg) => pl.forEach((A, i) => {
    const B = pl[(i + 1) % pl.length], l = Math.hypot(B[0] - A[0], B[1] - A[1]); if (l < 0.05) return;
    const t = [(B[0] - A[0]) / l, (B[1] - A[1]) / l];
    caras.push({ o: new V3(A[0], A[1], h0), a: new V3(t[0], t[1], 0), b: new V3(0, 0, 1), n: new V3(t[1] * sg, -t[0] * sg, 0), q: [[0, 0], [l, 0], [l, H], [0, H]], agujeros: [], arista: i });
  });
  lados(o.pl, area(o.pl) >= 0 ? 1 : -1);
  if (hueco) lados(hueco, area(hueco) >= 0 ? -1 : 1);
  return caras;
}
const en2D = (cara, P) => { const r = P.clone().sub(cara.o); return [r.dot(cara.a), r.dot(cara.b)]; };
const en3D = (cara, q) => cara.o.clone().addScaledVector(cara.a, q[0]).addScaledVector(cara.b, q[1]);
export function caraDelContorno(o, c, caras = carasDe(o)) {
  const pts = c.map(V);
  return caras.find(f => pts.every(P => Math.abs(P.clone().sub(f.o).dot(f.n)) < 0.6 && dentro(en2D(f, P), f.q, 0.8))) || null;
}
// profundidad máxima: hasta la cara de enfrente (si la hay, al llegar ahí el hueco atraviesa)
function enfrente(caras, cara, pts) {
  const d = cara.n.clone().negate(); let mejor = null;
  for (const f of caras) {
    if (f.n.dot(d) < 0.999) continue;
    const g = f.o.clone().sub(pts[0]).dot(d);
    if (g > 0.4 && (!mejor || g < mejor.g) && pts.every(P => dentro(en2D(f, P.clone().addScaledVector(d, g)), f.q, 0.8))) mejor = { f, g };
  }
  return mejor;
}

export function geometriaRebajes(o) {
  const caras = carasDe(o), pos = [], uv = [], extra = new Map(caras.map(f => [f, []]));
  const tri = (P, uvs, quiere) => {
    const n = P[1].clone().sub(P[0]).cross(P[2].clone().sub(P[0]));
    const orden = n.dot(quiere) >= 0 ? [0, 1, 2] : [0, 2, 1];
    orden.forEach(i => { pos.push(P[i].x * CM, P[i].y * CM, P[i].z * CM); uv.push(uvs[i][0] * CM, uvs[i][1] * CM); });
  };
  const plana = (cara, q, agujeros, mueve, quiere) => {
    const cont = q.map(p => new V2(p[0], p[1])), hs = agujeros.map(h => h.map(p => new V2(p[0], p[1])));
    const idx = THREE.ShapeUtils.triangulateShape(cont, hs), todos = [...cont, ...hs.flat()];
    idx.forEach(t => tri(t.map(i => { const P = en3D(cara, [todos[i].x, todos[i].y]); return mueve ? P.add(mueve) : P; }), t.map(i => [todos[i].x, todos[i].y]), quiere));
  };
  for (const r of o.rebajes || []) {
    const cara = caraDelContorno(o, r.c, caras); if (!cara) continue; // la cara ya no existe: se ignora
    const q = encoge(r.c.map(p => en2D(cara, V(p)))), pts = q.map(p => en3D(cara, p)), d = cara.n.clone().negate();
    const op = enfrente(caras, cara, pts), pasa = op && r.prof >= op.g - 0.5, prof = pasa ? op.g : Math.min(r.prof, op ? op.g : r.prof);
    extra.get(cara).push(q);
    const baja = d.clone().multiplyScalar(prof), s = area(q) >= 0 ? 1 : -1;
    if (pasa) extra.get(op.f).push(pts.map(P => en2D(op.f, P.clone().add(baja))));
    else plana(cara, q, [], baja, cara.n);
    q.forEach((A, i) => { // paredes del hueco, mirando hacia el vacío
      const B = q[(i + 1) % q.length], l = Math.hypot(B[0] - A[0], B[1] - A[1]); if (l < 1e-4) return;
      const dentroN = cara.a.clone().multiplyScalar((-(B[1] - A[1]) / l) * s).addScaledVector(cara.b, ((B[0] - A[0]) / l) * s);
      const P0 = pts[i], P1 = pts[(i + 1) % q.length], P2 = P1.clone().add(baja), P3 = P0.clone().add(baja);
      tri([P0, P1, P2], [[0, 0], [l, 0], [l, prof]], dentroN); tri([P0, P2, P3], [[0, 0], [l, prof], [0, prof]], dentroN);
    });
  }
  const d = o.dist || 0;
  for (const f of caras) plana(f, f.q, [...f.agujeros, ...extra.get(f)], null, Math.abs(d) < 0.05 ? new V3(0, 0, 1) : f.n);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

// punto del mundo (m) → coordenadas (u, v, h) en cm del objeto, y al revés
export function aLocal(o, P) {
  const r = P.clone().sub(new V3(o.cx * CM, 0, o.cy * CM)).applyAxisAngle(new V3(0, 1, 0), (o.rot || 0) * Math.PI / 180);
  r.y -= ((o.o3.y || 0) + (o.z0 || 0)) * CM;
  return [r.dot(V(o.o3.u)) / CM, r.dot(V(o.o3.v)) / CM, r.dot(V(o.o3.n)) / CM];
}
export function aMundo(o, p) {
  const r = V(o.o3.u).multiplyScalar(p[0] * CM).addScaledVector(V(o.o3.v), p[1] * CM).addScaledVector(V(o.o3.n), p[2] * CM);
  r.y += ((o.o3.y || 0) + (o.z0 || 0)) * CM;
  return r.applyAxisAngle(new V3(0, 1, 0), -(o.rot || 0) * Math.PI / 180).add(new V3(o.cx * CM, 0, o.cy * CM));
}
export const dirMundo = (o, d) => aMundo(o, d).sub(aMundo(o, [0, 0, 0])).normalize();

// ¿Sobre qué sólido está dibujada esta cara plana?
export function buscaAnfitrion(objs, f) {
  if (!f?.pl || Math.abs(f.dist || 0) >= 0.05) return null;
  const mundo = f.pl.map(p => aMundo(f, [p[0], p[1], 0]));
  for (const host of objs) {
    if (host.id === f.id || host.tipo !== 'extr' || !host.modelado || !host.o3 || Math.abs(host.dist || 0) < 0.5) continue;
    const c = mundo.map(P => aLocal(host, P)), cara = caraDelContorno(host, c);
    if (!cara) continue;
    const q = c.map(p => en2D(cara, V(p)));
    const pisa = (host.rebajes || []).some(r => { if (caraDelContorno(host, r.c)?.n.dot(cara.n) < 0.999) return false; const q2 = r.c.map(p => en2D(cara, V(p))); return q.some(p => dentro(p, q2)) || q2.some(p => dentro(p, q)); });
    if (!pisa) return { host, c: c.map(p => p.map(v => Math.round(v * 100) / 100)) };
  }
  return null;
}

// ¿El punto tocado es el fondo de un hueco? Devuelve su índice y hacia dónde mira
export function fondoEn(o, P) {
  const p = V(aLocal(o, P)), caras = carasDe(o);
  const lista = o.rebajes || [];
  for (let i = 0; i < lista.length; i++) {
    const cara = caraDelContorno(o, lista[i].c, caras); if (!cara) continue;
    const prof = -p.clone().sub(V(lista[i].c[0])).dot(cara.n);
    if (Math.abs(prof - lista[i].prof) > 0.8) continue;
    if (!dentro(en2D(cara, p), lista[i].c.map(q => en2D(cara, V(q))), 0.5)) continue;
    return { i, n: [cara.n.x, cara.n.y, cara.n.z] };
  }
  return null;
}

// Al estirar el sólido, los huecos se quedan pegados a su cara
export function reubica(o, p) {
  if (!o.rebajes?.length) return o.rebajes;
  const t = p.nuevo, d = o.dist || 0;
  const caras = carasDe(o);
  return o.rebajes.map(r => {
    const cara = caraDelContorno(o, r.c, caras); if (!cara) return r;
    if (p.modo === 'top') return { ...r, c: r.c.map(q => (Math.abs(q[2] - d) < 0.6 ? [q[0], q[1], t] : q)) };
    if (p.modo === 'base') { const k = Math.sign(d) * t; return { ...r, c: r.c.map(q => (Math.abs(q[2]) < 0.6 ? q : [q[0], q[1], q[2] + k])) }; }
    if (p.modo === 'lado' && cara.arista === p.idx) return { ...r, c: r.c.map(q => [q[0] + cara.n.x * t, q[1] + cara.n.y * t, q[2]]) };
    return r;
  });
}

export const dentroDe = dentro;
