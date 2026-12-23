// Piezas a medida dibujadas en Planos (logo, lamas, jardineras, espejos, teles…): cambiar su sitio y medidas desde el visor 3D.
// La huella en planta se calcula igual que mmPoly() de public/medicion/index.html.
const r2 = v => Math.round(v * 100) / 100;

// separación del muro de un recrecido que va por delante de otros (rcSep de Planos)
function separa(rcs, me, visto = new Set()) {
  if (visto.has(me.id)) return 0;
  const v2 = new Set(visto).add(me.id), i = rcs.indexOf(me), largo = me.s1 - me.s0; let sep = 0;
  rcs.forEach((o, j) => {
    if (j === i || o.wall !== me.wall || (o.sd || 'p') !== (me.sd || 'p') || o.s === 'dem' || Math.min(o.s1, me.s1) - Math.max(o.s0, me.s0) <= 0.5) return;
    const lo = o.s1 - o.s0, detras = !!o.sol !== !!me.sol ? !!o.sol : (Math.abs(lo - largo) > 0.5 ? lo > largo : j < i);
    if (detras) sep = Math.max(sep, separa(rcs, o, v2) + (o.t || 10));
  });
  return sep;
}

export function muroDePieza(c, m, nodosRaiz) {
  const w = (c.walls || []).find(x => x.id === m.wall), nodos = c.nodes || nodosRaiz || [];
  const a = w && nodos.find(n => n.id === w.a), b = w && nodos.find(n => n.id === w.b);
  if (!a || !b) return null;
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 0.001;
  return { w, a, l, ux: (b.x - a.x) / l, uy: (b.y - a.y) / l };
}

export function huellaPieza(c, m, nodosRaiz) {
  const g = muroDePieza(c, m, nodosRaiz); if (!g) return null;
  const sg = m.sd === 'm' ? -1 : 1, nx = -g.uy * sg, ny = g.ux * sg, d = m.d || 10, dentro = m.k === 'hor' || m.k === 'logo';
  const s0 = Math.max(0, Math.min(g.l, m.s0)), s1 = Math.max(0, Math.min(g.l, m.s1)), rcs = c.rc || [];
  let capa = 0;
  for (const rc of rcs) if (rc.wall === g.w.id && (rc.sd || 'p') === (m.sd || 'p') && rc.s !== 'dem' && rc.s0 < s1 && rc.s1 > s0) capa = Math.max(capa, separa(rcs, rc) + (rc.t || 0));
  const o = g.w.t / 2 + capa, d0 = dentro ? o - d : o, d1 = dentro ? o : o + d;
  const P = (s, dd) => [r2(g.a.x + g.ux * s + nx * dd), r2(g.a.y + g.uy * s + ny * dd)];
  return [P(s0, d0), P(s1, d0), P(s1, d1), P(s0, d1)];
}

// Aplica { s0, y0, w, h, d } a la pieza en el plano y en el modelo 3D guardado. Devuelve la pieza (o null si no existe)
export function cambiaPieza(data, contenedores, piezaId, cambios) {
  const n = k => { const v = parseFloat(cambios?.[k]); return Number.isFinite(v) ? Math.round(v * 10) / 10 : null; };
  let hecha = null, pts = null;
  for (const c of contenedores) for (const m of c.mm || []) {
    if (m.id !== piezaId) continue;
    const g = muroDePieza(c, m, data.nodes); if (!g) continue;
    const ancho = Math.max(2, Math.min(g.l, n('w') ?? (m.s1 - m.s0))), s0 = Math.max(0, Math.min(g.l - ancho, n('s0') ?? m.s0));
    m.s0 = r2(s0); m.s1 = r2(s0 + ancho);
    if (n('y0') != null) m.y0 = Math.max(0, Math.min(1500, n('y0')));
    if (n('h') != null) m.h = Math.max(2, Math.min(1500, n('h')));
    if (n('d') != null) m.d = Math.max(0.5, Math.min(500, n('d')));
    hecha = m; pts = huellaPieza(c, m, data.nodes);
  }
  if (!hecha) return null;
  const m3 = data.modelo3d;
  if (m3 && pts) for (const p of m3.plantas || [m3]) for (const am of p?.a_medida || []) if (am.id === piezaId) { am.pts = pts; am.z0 = r2(hecha.y0 || 0); am.z1 = r2((hecha.y0 || 0) + hecha.h); }
  return hecha;
}
