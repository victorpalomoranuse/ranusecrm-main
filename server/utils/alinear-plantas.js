// Coloca cada planta encima de la de abajo (en Planos cada una se dibuja en un sitio distinto del lienzo).
// Gana el desplazamiento con el que más trozos de pared coinciden; las escaleras que suben tienen que caer dentro de la planta de arriba.
// Copia de src/utils/alinearPlantas.js (el servidor se despliega solo): cambiar las dos a la vez
const CELDA = 30; // cm

const muestras = muros => {
  const out = [];
  for (const w of muros) {
    const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], n = Math.max(1, Math.round(Math.hypot(dx, dy) / 25));
    for (let i = 0; i <= n; i++) out.push([w.a[0] + (dx * i) / n, w.a[1] + (dy * i) / n]);
  }
  return out;
};
const caja = pts => { const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };

// Una planta puede estar dibujada del revés (girada 180°) respecto a la de abajo: entonces no se puede saber dónde cae su hueco de escalera
const girados = muros => muros.map(w => ({ ...w, a: [-w.a[0], -w.a[1]], b: [-w.b[0], -w.b[1]] }));
const coincide = (abajo, arriba) => {
  const [x, y] = alinearPlantas([abajo, arriba], true)[1], r = new Set(muestras(abajo.muros).map(q => Math.round(q[0] / CELDA) + ',' + Math.round(q[1] / CELDA))), m = muestras(arriba.muros);
  return m.filter(q => { const i = Math.round((q[0] + x) / CELDA), j = Math.round((q[1] + y) / CELDA); return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => r.has((i + a) + ',' + (j + b))); }).length / (m.length || 1);
};
export function dibujadaDelReves(abajo, arriba) {
  if (!abajo?.muros?.length || !arriba?.muros?.length) return false;
  const sinEsc = { muros: abajo.muros };
  return coincide({ muros: girados(abajo.muros) }, arriba) > coincide(sinEsc, arriba) + 0.1;
}

const hechos = new Map();
export function alinearPlantas(plantas) {
  const firma = JSON.stringify(plantas.map(p => [(p.muros || []).map(w => [w.a, w.b]), (p.equipos || []).filter(e => e.hueco && e.estado !== 'dem').map(e => e.hueco)]));
  const antes = hechos.get(firma); if (antes) return antes;
  const offs = [[0, 0]];
  for (let k = 1; k < plantas.length; k++) {
    const abajo = plantas[k - 1], [ax, ay] = offs[k - 1], mia = plantas[k].muros || [], suya = abajo.muros || [];
    if (!mia.length || !suya.length) { offs.push([ax, ay]); continue; }
    const pts = muestras(suya).map(([x, y]) => [Math.round((x + ax) / CELDA), Math.round((y + ay) / CELDA)]), c0 = caja(pts), W = c0[2] - c0[0] + 3, H = c0[3] - c0[1] + 3;
    const rejilla = new Float32Array(W * H);
    for (const [px, py] of pts) for (const [a, b, v] of [[0, 0, 1], [1, 0, 0.4], [-1, 0, 0.4], [0, 1, 0.4], [0, -1, 0.4]]) { const n = (py - c0[1] + 1 + b) * W + (px - c0[0] + 1 + a); if (rejilla[n] < v) rejilla[n] = v; }
    const toca = (x, y) => { const i = Math.round(x / CELDA) - c0[0] + 1, j = Math.round(y / CELDA) - c0[1] + 1; return i < 0 || j < 0 || i >= W || j >= H ? 0 : rejilla[j * W + i]; };
    const mm = muestras(mia), nodos = pl => pl.flatMap(w => [w.a, w.b]), cm = caja(nodos(mia)), cs = caja(nodos(suya)).map((v, i) => v + (i % 2 ? ay : ax));
    const escaleras = (abajo.equipos || []).filter(e => e.hueco?.length >= 3 && e.estado !== 'dem').map(e => { const c = caja(e.hueco); return [(c[0] + c[2]) / 2 + ax, (c[1] + c[3]) / 2 + ay]; });
    const candidatos = [];
    for (const i of [0, 2]) for (const j of [1, 3]) candidatos.push([cs[i] - cm[i], cs[j] - cm[j]]);
    candidatos.push([(cs[0] + cs[2] - cm[0] - cm[2]) / 2, (cs[1] + cs[3] - cm[1] - cm[3]) / 2]);
    for (const q of nodos(mia)) for (const r of nodos(suya)) candidatos.push([r[0] + ax - q[0], r[1] + ay - q[1]]);
    let mejor = candidatos[4], nota = -1e9;
    for (const [dx, dy] of candidatos) {
      let n = 0; for (const [x, y] of mm) n += toca(x + dx, y + dy);
      n /= mm.length;
      // cada escalera de abajo que queda fuera de la planta de arriba penaliza mucho
      for (const [ex, ey] of escaleras) if (ex < cm[0] + dx || ex > cm[2] + dx || ey < cm[1] + dy || ey > cm[3] + dy) n -= 0.5;
      // a igualdad, la que deja las dos plantas más centradas
      n -= Math.hypot((cm[0] + cm[2]) / 2 + dx - (cs[0] + cs[2]) / 2, (cm[1] + cm[3]) / 2 + dy - (cs[1] + cs[3]) / 2) / 20000;
      if (n > nota) { nota = n; mejor = [dx, dy]; }
    }
    offs.push(mejor);
  }
  if (hechos.size > 40) hechos.clear();
  hechos.set(firma, offs);
  return offs;
}
