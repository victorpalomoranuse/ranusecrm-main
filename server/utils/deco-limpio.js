// Ajustes de una pieza «deco» del editor 3D antes de guardarla: deja pasar todo lo que usan las piezas (texto, acabado, forma, luz, contornos de letras…) con tipos y topes.
const RESERVADAS = new Set(['kind', 'luz', 'dens', 'color2', 'radio', 'marco', 'formas', 'lineas', '__proto__', 'constructor', 'prototype']);
const HEX = /^#[0-9a-fA-F]{6}$/;
const num = v => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : null);
const entre = (v, a, b) => Math.max(a, Math.min(b, v));

// contornos de letras o logos: [{ pts, holes }]. `cupo` es el total de puntos que quedan por guardar
export function limpiaFormas(formas, cupo) {
  const lim = a => (Array.isArray(a) ? a : []).slice(0, 700).map(p => [0, 1].map(i => Math.round((num(p?.[i]) || 0) * 100) / 100));
  return (Array.isArray(formas) ? formas : []).slice(0, 160).map(f => ({ pts: lim(f?.pts), holes: (Array.isArray(f?.holes) ? f.holes : []).slice(0, 40).map(lim) }))
    .filter(f => { const n = f.pts.length + f.holes.reduce((s, h) => s + h.length, 0); if (f.pts.length < 3 || n > cupo.q) return false; cupo.q -= n; return true; });
}

export function limpiaDeco(d) {
  const o = d && typeof d === 'object' ? d : {}, r = { kind: /^[a-z0-9_]{2,40}$/.test(String(o.kind || '')) ? o.kind : 'planta' }, dens = num(o.dens), radio = num(o.radio), marco = num(o.marco);
  if (HEX.test(String(o.luz || '')) || o.luz === 'off') r.luz = o.luz;
  if (dens !== null) r.dens = dens > 2 ? entre(dens, 10, 200) : entre(dens, 0.3, 2); // multiplicador en la hiedra, porcentaje en las piezas Estilo Ranuse
  if (HEX.test(String(o.color2 || ''))) r.color2 = o.color2;
  if (radio !== null) r.radio = entre(radio, 0, 200);
  if (marco !== null) r.marco = entre(marco, 0, 12);
  for (const [k, v] of Object.entries(o).slice(0, 40)) {
    if (RESERVADAS.has(k) || !/^[a-zA-Z][a-zA-Z0-9]{0,20}$/.test(k)) continue;
    if (typeof v === 'boolean') r[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) r[k] = entre(v, -5000, 5000);
    else if (typeof v === 'string') r[k] = v.slice(0, 120);
  }
  const cupo = { q: 24000 }, formas = limpiaFormas(o.formas, cupo); if (formas.length) r.formas = formas;
  if (Array.isArray(o.lineas)) { const l = o.lineas.slice(0, 5).map(f => limpiaFormas(f, cupo)); if (l.length && l.every(f => f.length)) r.lineas = l; }
  return r;
}
