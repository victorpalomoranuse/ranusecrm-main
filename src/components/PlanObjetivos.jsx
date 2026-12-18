import { useEffect, useState } from 'react';
import api from '../services/api';
import { Target, Trophy, Gift } from 'lucide-react';
import { CuentaResultados } from './PlanCuentaResultados';

// Plan anual de objetivos del equipo: el editor (Finanzas) y el panel que ve cada persona (Ventas).
const NIVELES = ['pesimista', 'realista', 'optimista'];
const NOMBRE = { pesimista: 'Mínimo', realista: 'Objetivo', optimista: 'Excelente' };
const COLOR = { pesimista: '#f59e0b', realista: '#baafa5', optimista: '#22c55e' };
// debe coincidir con el servidor: solo estos niveles dan premio en cada capa
const PREMIA = { mes: ['optimista'], trimestre: ['realista', 'optimista'], 'año': ['realista', 'optimista'] };
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const pct = (b, v) => (v > 0 ? (Math.round((b / v) * 1000) / 10).toLocaleString('es-ES') + ' %' : '—');
const eur = n => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' €';
const dep = n => { const x = Number(n || 0); return x.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + (x === 1 ? ' deportista' : ' deportistas'); };
// Bloque de deportistas de élite: cuántos clientes élite lleváis frente a las 3 metas
function BloqueElite({ titulo, d }) {
  if (!d || !(d.objetivos.realista > 0 || d.objetivos.pesimista > 0 || d.objetivos.optimista > 0)) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        <strong style={{ fontSize: 13 }}>{titulo}</strong>
        <span style={tenue}>{dep(d.valor)} conseguidos · {d.siguiente ? `faltan ${dep(d.siguiente.falta)} para «${NOMBRE[d.siguiente.nivel]}»` : '¡Excelente conseguido!'}</span>
      </div>
      <Barra valor={d.valor} objetivos={d.objetivos} />
      <div style={{ ...tenue, marginTop: 6 }}>{NIVELES.map(n => <span key={n} style={{ marginRight: 12 }}><span style={{ color: COLOR[n] }}>{NOMBRE[n]}</span> {dep(d.objetivos[n])}</span>)}</div>
    </div>
  );
}
const caja = { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: 14 };
const tenue = { fontSize: 11, color: 'rgba(255,255,255,0.45)' };

function Barra({ valor, objetivos }) {
  const tope = objetivos.optimista || objetivos.realista || objetivos.pesimista || 1;
  return (
    <div style={{ position: 'relative', height: 8, background: 'rgba(255,255,255,0.08)', borderRadius: 6 }}>
      <div style={{ width: `${Math.min(100, (valor / tope) * 100)}%`, height: '100%', borderRadius: 6, background: COLOR[nivelDe(valor, objetivos)] || '#6b7280' }} />
      {NIVELES.map(n => objetivos[n] > 0 && n !== 'optimista' && <i key={n} style={{ position: 'absolute', left: `${Math.min(100, (objetivos[n] / tope) * 100)}%`, top: -2, width: 2, height: 12, background: 'rgba(255,255,255,0.55)' }} />)}
    </div>
  );
}
const nivelDe = (v, o) => NIVELES.filter(n => o[n] > 0 && v >= o[n]).pop() || null;

// ───────────── Lo que ve el equipo ─────────────
const textoPremio = r => [r.bonus > 0 && `bonus ${eur(r.bonus)}`, r.extra > 0 && `+${r.extra} pts de comisión`, r.premio].filter(Boolean).join(' · ');
const hayPremio = capa => NIVELES.some(n => textoPremio(capa[n]));
// premio que corresponde al nivel más alto conseguido en esa capa
const premioGanado = (capa, nivel) => (nivel ? capa[nivel] : capaVacia0);
const capaVacia0 = { bonus: 0, extra: 0, premio: '' };

// Escalera de premios de una capa (mes, trimestre o año): qué se gana al llegar a cada nivel
function Escalera({ titulo, datos, capa }) {
  if (!hayPremio(capa) && !(datos.objetivos.realista > 0)) return null;
  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 6 }}><span><Trophy size={12} /> {titulo}</span><span style={tenue}>{eur(datos.previsto)} de {eur(datos.objetivos.realista)}</span></div>
      <Barra valor={datos.previsto} objetivos={datos.objetivos} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 8 }}>
        {NIVELES.map(n => datos.objetivos[n] > 0 && (
          <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, opacity: datos.previsto >= datos.objetivos[n] ? 1 : 0.75 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: COLOR[n] }} />
            <span style={{ width: 70, color: COLOR[n], fontWeight: 600 }}>{NOMBRE[n]}</span>
            <span style={{ width: 80 }}>{eur(datos.objetivos[n])}</span>
            <span style={{ flex: 1, color: 'rgba(255,255,255,0.7)' }}>{textoPremio(capa[n]) ? <><Gift size={11} /> {textoPremio(capa[n])}</> : <span style={tenue}>sin premio</span>}</span>
            {datos.previsto >= datos.objetivos[n] && <span style={{ color: '#22c55e' }}>✓</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PlanEquipo() {
  const [año, setAño] = useState(2027), [plan, setPlan] = useState(null), [sel, setSel] = useState(null);
  useEffect(() => { api.get('/objetivos/plan', { params: { año } }).then(r => { setPlan(r.data); setSel(null); }).catch(() => setPlan(null)); }, [año]);
  if (!plan) return null;
  const hayMetas = plan.meses.some(m => m.objetivos.realista > 0);
  const actual = plan.meses.find(m => m.estado === 'actual') || plan.meses.find(m => m.estado === 'futuro') || plan.meses[11];
  const m = sel || actual, idx = plan.meses.indexOf(m), q = plan.trimestres[Math.floor(idx / 3)], R = plan.reglas;
  // lo ganado hasta ahora: cada capa suma su premio si se ha llegado a su meta (aunque las otras no)
  const capas = [
    ...plan.meses.map(x => premioGanado(R.mes, x.nivel)),
    ...plan.trimestres.map(x => premioGanado(R.trimestre, x.nivel)),
    premioGanado(R.año, plan.anual.nivel),
  ];
  const ganado = capas.reduce((a, c) => ({ bonus: a.bonus + c.bonus, extra: a.extra + c.extra }), { bonus: 0, extra: 0 });
  const hayIncentivos = GRUPOS_TODOS.some(g => hayPremio(R[g]));
  return (
    <div className="vt-objetivos-card">
      <div className="vt-objetivos-head">
        <div className="vt-objetivos-title"><Target size={16} /><span>Plan {año}: mes a mes</span></div>
        <input type="number" value={año} onChange={e => setAño(parseInt(e.target.value) || 2027)} className="ap-select" style={{ width: 90 }} />
      </div>
      {!hayMetas ? <div className="ap-empty"><p>Todavía no hay metas puestas para {año}.</p></div> : (
        <>
          {hayIncentivos && (
            <div style={{ ...caja, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Gift size={18} />
              <div style={{ flex: 1 }}>
                <strong style={{ fontSize: 15 }}>Ganado en {año}: {eur(ganado.bonus)}{ganado.extra > 0 && ` + ${ganado.extra} pts de comisión`}</strong>
                <div style={tenue}>Los premios se suman: el del mes, el del trimestre y el del año se ganan cada uno por separado. El «Mínimo» no da premio.</div>
              </div>
            </div>
          )}
          <div style={{ ...caja, marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <strong>Beneficio del año</strong>
              <span style={tenue}>{plan.anual.siguiente ? `faltan ${eur(plan.anual.siguiente.falta)} para «${NOMBRE[plan.anual.siguiente.nivel]}»` : '¡Excelente conseguido!'}</span>
            </div>
            <Escalera titulo="Premio del año" datos={plan.anual} capa={R.año} />
            {plan.anual.ventas.objetivos.realista > 0 && (
              <div style={{ marginTop: 14, ...tenue }}>Margen que hay que sacar (beneficio ÷ ventas): {NIVELES.map(n => <span key={n} style={{ marginRight: 12 }}><span style={{ color: COLOR[n] }}>{NOMBRE[n]}</span> {pct(plan.anual.objetivos[n], plan.anual.ventas.objetivos[n])}</span>)}</div>
            )}
            {plan.anual.ventas.objetivos.realista > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }}>Ventas del año</strong>
                  <span style={tenue}>{eur(plan.anual.ventas.valor)} vendidos · {plan.anual.ventas.siguiente ? `faltan ${eur(plan.anual.ventas.siguiente.falta)} para «${NOMBRE[plan.anual.ventas.siguiente.nivel]}»` : '¡Excelente conseguido!'}</span>
                </div>
                <Barra valor={plan.anual.ventas.valor} objetivos={plan.anual.ventas.objetivos} />
                <div style={{ overflowX: 'auto', marginTop: 12 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                    <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={{ padding: '3px 4px' }}>Qué hay que lograr</th><th style={{ padding: '3px 4px' }}>Ventas / año</th><th style={{ padding: '3px 4px' }}>Ventas / trimestre</th><th style={{ padding: '3px 4px' }}>Ventas / mes</th><th style={{ padding: '3px 4px' }}>Beneficio / año</th><th style={{ padding: '3px 4px' }}>Beneficio / mes</th></tr></thead>
                    <tbody>{NIVELES.map(n => (
                      <tr key={n}><td style={{ padding: '4px', color: COLOR[n], fontWeight: 600 }}>{NOMBRE[n]}</td>
                        <td style={{ padding: '4px' }}>{eur(plan.anual.ventas.objetivos[n])}</td>
                        <td style={{ padding: '4px' }}>{eur(Math.round(plan.anual.ventas.objetivos[n] / 4))}</td>
                        <td style={{ padding: '4px' }}>{eur(Math.round(plan.anual.ventas.objetivos[n] / 12))}</td>
                        <td style={{ padding: '4px' }}>{eur(plan.anual.objetivos[n])}</td>
                        <td style={{ padding: '4px' }}>{eur(Math.round(plan.anual.objetivos[n] / 12))}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            )}
            <BloqueElite titulo="Deportistas de élite del año" d={plan.anual.elite} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8, marginBottom: 14 }}>
            {plan.meses.map((x, i) => (
              <button key={x.periodo} type="button" onClick={() => setSel(x)} style={{ ...caja, padding: '10px 10px 12px', textAlign: 'left', cursor: 'pointer', color: '#fff', outline: m.periodo === x.periodo ? '2px solid #baafa5' : 'none', opacity: x.estado === 'futuro' ? 0.7 : 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, marginBottom: 6 }}><span>{MESES[i]}</span><span style={{ color: COLOR[x.nivel] || '#6b7280' }}>{x.nivel ? '✓' : x.estado === 'pasado' ? '✕' : ''}</span></div>
                <Barra valor={x.previsto} objetivos={x.objetivos} />
                <div style={{ ...tenue, marginTop: 6 }}>{eur(x.previsto)}</div>
              </button>
            ))}
          </div>

          {plan.mezcla.guardada && plan.mezcla.servicios.some(s => NIVELES.some(n => s.unidades[n] > 0)) && (
            <div style={{ ...caja, marginBottom: 14, overflowX: 'auto' }}>
              <strong style={{ fontSize: 14 }}>Qué hay que vender cada mes en {año}</strong>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, marginTop: 8 }}>
                <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={{ padding: '3px 4px' }}>Servicio</th>{NIVELES.map(n => <th key={n} style={{ padding: '3px 4px', color: COLOR[n] }}>{NOMBRE[n]}</th>)}</tr></thead>
                <tbody>{plan.mezcla.servicios.filter(s => NIVELES.some(n => s.unidades[n] > 0)).map(s => (
                  <tr key={s.id}><td style={{ padding: '4px' }}>{s.nombre}{s.precio > 0 && <span style={tenue}> · {eur(s.precio)}</span>}</td>
                    {NIVELES.map(n => <td key={n} style={{ padding: '4px' }}><strong>{Math.round((s.unidades[n] / 12) * 10) / 10}</strong> <span style={tenue}>al mes · {s.unidades[n]} al año</span></td>)}</tr>
                ))}</tbody>
              </table>
            </div>
          )}

          <div style={caja}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 }}>
              <strong style={{ fontSize: 15 }}>{MESES[idx]} {año}{m.estado === 'actual' ? ' · este mes' : ''}</strong>
              <span style={tenue}>Lleváis {eur(m.previsto)}{m.cobrado ? ` · cobrado ${eur(m.cobrado)}` : ''}</span>
            </div>
            {m.ventas.objetivos.realista > 0 && (
              <div style={{ margin: '10px 0 4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 6 }}><span>Ventas del mes</span><span style={tenue}>{eur(m.ventas.valor)} de {eur(m.ventas.objetivos.realista)}{m.ventas.siguiente ? ` · faltan ${eur(m.ventas.siguiente.falta)} para «${NOMBRE[m.ventas.siguiente.nivel]}»` : ' · ¡Excelente!'}</span></div>
                <Barra valor={m.ventas.valor} objetivos={m.ventas.objetivos} />
                <div style={{ ...tenue, marginTop: 6 }}>Ventas del mes: {NIVELES.map(n => <span key={n} style={{ marginRight: 12 }}><span style={{ color: COLOR[n] }}>{NOMBRE[n]}</span> {eur(m.ventas.objetivos[n])}</span>)}</div>
                <div style={{ ...tenue, marginTop: 2 }}>Ventas del trimestre T{Math.floor(idx / 3) + 1} ({eur(q.ventas.valor)} vendidos): {NIVELES.map(n => <span key={n} style={{ marginRight: 12 }}><span style={{ color: COLOR[n] }}>{NOMBRE[n]}</span> {eur(q.ventas.objetivos[n])}</span>)}</div>
              </div>
            )}
            <BloqueElite titulo={`Deportistas de élite · ${MESES[idx]}`} d={m.elite} />
            <BloqueElite titulo={`Deportistas de élite · T${Math.floor(idx / 3) + 1}`} d={q.elite} />
            <p style={{ margin: '8px 0 0', fontSize: 13 }}>
              {m.siguiente ? <>Beneficio: para «{NOMBRE[m.siguiente.nivel]}» os faltan <strong>{eur(m.siguiente.falta)}</strong>.</> : <>¡Nivel «Excelente» conseguido este mes! 🎉</>}
            </p>
            <Escalera titulo={`Premio de ${MESES[idx]}`} datos={m} capa={R.mes} />
            <Escalera titulo={`Premio del trimestre · T${Math.floor(idx / 3) + 1}`} datos={q} capa={R.trimestre} />
          </div>
        </>
      )}
    </div>
  );
}
const GRUPOS_TODOS = ['mes', 'trimestre', 'año'];

// ───────────── Editor (Finanzas) ─────────────
// Reparte lo que hay que vender para llegar a una meta de ventas S y de beneficio B con los precios y márgenes dados.
// Dos grupos: servicios de margen alto (diseño, formación) y de margen bajo (reforma, máquinas). Dentro de cada grupo se mantiene el reparto actual.
function proponeUnidades(servicios, S, B, nivelRef) {
  const util = servicios.filter(s => Number(s.precio) > 0);
  const peso = s => { const v = Number(s.precio) * (Number(s.unidades?.[nivelRef]) || 0); return v > 0 ? v : 1; };
  const grupo = (alto) => { const l = util.filter(s => (Number(s.margen) >= 50) === alto), tot = l.reduce((a, s) => a + peso(s), 0); return { l, w: l.map(s => peso(s) / (tot || 1)), m: l.reduce((a, s) => a + (peso(s) / (tot || 1)) * (Number(s.margen) / 100), 0) }; };
  const H = grupo(true), L = grupo(false), res = Object.fromEntries(servicios.map(s => [s.id, 0]));
  if (!H.l.length && !L.l.length) return res;
  let d = H.l.length && L.l.length && H.m > L.m ? (B - L.m * S) / (H.m - L.m) : (H.l.length ? S : 0);
  d = Math.max(0, Math.min(S, d)); if (!H.l.length) d = 0; if (!L.l.length) d = S;
  const e = S - d;
  H.l.forEach((s, i) => { res[s.id] = Math.round((d * H.w[i]) / Number(s.precio)); });
  L.l.forEach((s, i) => { res[s.id] = Math.round((e * L.w[i]) / Number(s.precio)); });
  return cuadraExacto(util, res, S, B);
}
// Busca las unidades enteras que dejan más cerca las ventas S y el beneficio B (el beneficio pesa más). Lo que sobre o falte lo absorbe la fila «Ajuste».
function cuadraExacto(util, aprox, S, B) {
  if (util.length < 2) return aprox;
  const orden = [...util].sort((x, y) => Number(x.precio) - Number(y.precio));
  const libre = orden[0], resto = orden.slice(1);
  if (resto.length > 4) return aprox;
  const pr = s => Number(s.precio), bn = s => Number(s.precio) * (Number(s.margen) / 100);
  let mejor = null, mejorE = Infinity;
  const u = new Array(resto.length).fill(0);
  const rec = (k, ventas, ben, dist) => {
    if (k === resto.length) {
      const q0 = Math.round((S - ventas) / pr(libre));
      for (const q of [q0 - 1, q0, q0 + 1]) {
        if (q < 0) continue;
        const err = Math.abs(S - ventas - q * pr(libre)) + 3 * Math.abs(B - ben - q * bn(libre)) + 50 * (dist + Math.abs(q - aprox[libre.id]));
        if (err < mejorE) { mejorE = err; mejor = { ...Object.fromEntries(resto.map((r, i) => [r.id, u[i]])), [libre.id]: q }; }
      }
      return;
    }
    const c = aprox[resto[k].id], m = Math.floor(S / pr(resto[k])) + 1;
    for (let x = Math.max(0, c - 8); x <= Math.min(m, c + 8); x++) { u[k] = x; rec(k + 1, ventas + x * pr(resto[k]), ben + x * bn(resto[k]), dist + Math.abs(x - c)); }
  };
  rec(0, 0, 0, 0);
  return mejor ? { ...aprox, ...mejor } : aprox;
}
// Cada servicio crece por igual de un escenario al siguiente: se calcula el realista y el resto lo escala con la proporción de las ventas.
const proponeTodo = (servicios, a) => {
  const S = n => Number(a.ventas[n]) || 0, base = proponeUnidades(servicios, S('realista'), Number(a.beneficio.realista) || 0, 'realista');
  const por = Object.fromEntries(NIVELES.map(n => [n, Object.fromEntries(servicios.map(s => [s.id, n === 'realista' ? (base[s.id] || 0) : Math.round((base[s.id] || 0) * (S('realista') > 0 ? S(n) / S('realista') : 1))]))]));
  return servicios.map(s => ({ ...s, unidades: Object.fromEntries(NIVELES.map(n => [n, por[n][s.id] || 0])) }));
};
const METRICAS = { beneficio: 'Beneficio (venta − costes)', ventas: 'Ventas (lo vendido)', elite: 'Deportistas de élite (nº)' };
const vacio = () => Object.fromEntries(Object.keys(METRICAS).map(k => [k, {}]));
export function PlanEditor() {
  const [año, setAño] = useState(2027), [metrica, setMetrica] = useState('beneficio'), [datos, setDatos] = useState(vacio()), [anual, setAnual] = useState(vacio());
  const [reglas, setReglas] = useState(null), [mezcla, setMezcla] = useState([]), [msg, setMsg] = useState(''), [guardando, setGuardando] = useState(false);
  const claves = Array.from({ length: 12 }, (_, i) => `${año}-${String(i + 1).padStart(2, '0')}`);
  useEffect(() => {
    api.get('/objetivos/plan', { params: { año } }).then(r => {
      const d = vacio(), a = vacio();
      r.data.meses.forEach(m => { d.beneficio[m.periodo] = Object.fromEntries(NIVELES.map(n => [n, m.objetivos[n] || ''])); d.ventas[m.periodo] = Object.fromEntries(NIVELES.map(n => [n, m.ventas.objetivos[n] || ''])); d.elite[m.periodo] = Object.fromEntries(NIVELES.map(n => [n, m.elite?.objetivos[n] || ''])); });
      NIVELES.forEach(n => { a.beneficio[n] = r.data.anual.objetivos[n] || ''; a.ventas[n] = r.data.anual.ventas.objetivos[n] || ''; a.elite[n] = r.data.anual.elite?.objetivos[n] || ''; });
      setDatos(d); setAnual(a); setReglas(r.data.reglas); setMezcla(r.data.mezcla.guardada ? r.data.mezcla.servicios : proponeTodo(r.data.mezcla.servicios, a));
    }).catch(() => setMsg('No se pudo cargar el plan.'));
  }, [año]);
  if (!reglas) return null;
  const meses = datos[metrica], val = (p, n) => Number(meses[p]?.[n]) || 0;
  const esElite = metrica === 'elite', fmt = esElite ? dep : eur, unidad = esElite ? 'nº' : '€';
  const total = (ps, n) => ps.reduce((a, p) => a + val(p, n), 0);
  const pon = (p, n, v) => setDatos(s => ({ ...s, [metrica]: { ...s[metrica], [p]: { ...s[metrica][p], [n]: v } } }));
  const ponAnual = (n, v) => setAnual(s => ({ ...s, [metrica]: { ...s[metrica], [n]: v } }));
  // reparte la meta anual entre los 12 meses a partes iguales (el último mes absorbe el redondeo, así la suma es exacta)
  const reparte = () => setDatos(s => {
    const nuevo = Object.fromEntries(claves.map(p => [p, {}]));
    NIVELES.forEach(n => { const tot = Number(anual[metrica][n]) || 0, base = Math.floor(tot / 12); claves.forEach((p, i) => { nuevo[p][n] = i === 11 ? tot - base * 11 : base; }); });
    return { ...s, [metrica]: nuevo };
  });
  const ponRegla = (grupo, n, campo, v) => setReglas(r => ({ ...r, [grupo]: { ...r[grupo], [n]: { ...r[grupo][n], [campo]: v } } }));
  const guarda = async () => {
    setGuardando(true); setMsg('');
    try { await api.put('/objetivos/plan', { año: String(año), meses: datos.beneficio, ventas: datos.ventas, elite: datos.elite, reglas, mezcla }); setMsg('Plan guardado. El equipo ya lo ve en Ventas.'); } catch { setMsg('No se pudo guardar.'); }
    setGuardando(false);
  };
  const celda = { padding: '3px 4px' }, entrada = { width: '100%', minWidth: 80 };
  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.5rem' }}>
      <p className="fz-chart-title"><Target size={15} /> Plan de objetivos del equipo</p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <input type="number" className="ap-select" style={{ width: 90 }} value={año} onChange={e => setAño(parseInt(e.target.value) || 2027)} />
        {Object.entries(METRICAS).map(([k, n]) => <button key={k} type="button" className={`ap-btn ap-btn-sm ${metrica === k ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => setMetrica(k)}>{n}</button>)}
      </div>
      <p style={{ ...tenue, margin: '0 0 8px' }}>1) Pon la meta de todo el año. 2) «Repartir» la divide entre los 12 meses. 3) Ajusta los meses que quieras a mano.</p>
      <div style={{ ...caja, marginBottom: 12, display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        {NIVELES.map(n => <div key={n} className="ap-field" style={{ minWidth: 120, flex: 1 }}><label style={{ color: COLOR[n] }}>Año · {NOMBRE[n]} ({unidad})</label><input type="number" min="0" className="ap-select" value={anual[metrica][n] ?? ''} onChange={e => ponAnual(n, e.target.value)} /></div>)}
        <button type="button" className="ap-btn ap-btn-ghost" onClick={reparte}>Repartir entre los 12 meses</button>
      </div>
      <p style={{ margin: '0 0 12px', fontSize: 13 }}><strong>Margen que hay que sacar</strong> (beneficio ÷ ventas del año): {NIVELES.map(n => <span key={n} style={{ marginRight: 14 }}><span style={{ color: COLOR[n] }}>{NOMBRE[n]}</span> <strong>{pct(Number(anual.beneficio[n]) || 0, Number(anual.ventas[n]) || 0)}</strong></span>)}</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Mes</th>{NIVELES.map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>{NOMBRE[n]}</th>)}</tr></thead>
          <tbody>
            {claves.map((p, i) => <tr key={p}><td style={celda}>{MESES[i]}</td>{NIVELES.map(n => <td key={n} style={celda}><input type="number" min="0" className="ap-select" style={entrada} value={meses[p]?.[n] ?? ''} onChange={e => pon(p, n, e.target.value)} placeholder={unidad} /></td>)}</tr>)}
            {[0, 1, 2, 3].map(q => <tr key={q} style={tenue}><td style={celda}>T{q + 1}</td>{NIVELES.map(n => <td key={n} style={celda}>{fmt(total(claves.slice(q * 3, q * 3 + 3), n))}</td>)}</tr>)}
            <tr style={{ fontWeight: 700 }}><td style={celda}>Suma de meses</td>{NIVELES.map(n => <td key={n} style={{ ...celda, color: COLOR[n] }}>{fmt(total(claves, n))}{(Number(anual[metrica][n]) || 0) !== total(claves, n) && <span style={{ ...tenue, fontWeight: 400 }}> (meta {fmt(anual[metrica][n])})</span>}</td>)}</tr>
          </tbody>
        </table>
      </div>

      <p className="fz-chart-title" style={{ marginTop: 18 }}><Target size={15} /> Qué hay que vender en cada escenario</p>
      <p style={{ ...tenue, margin: '0 0 8px' }}>Cuántos servicios de cada tipo hacen falta al año para llegar a la meta de ventas y a la de beneficio de cada nivel. Cambia precios y márgenes y pulsa «Recalcular», o escribe tú las unidades.</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Servicio</th><th style={celda}>Precio (€)</th><th style={celda}>Margen %</th>{NIVELES.map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>{NOMBRE[n]} · al año</th>)}<th /></tr></thead>
          <tbody>
            {mezcla.map((s, i) => { const ponS = (c, v) => setMezcla(l => l.map((x, j) => (j === i ? { ...x, [c]: v } : x))); const ponU = (n, v) => setMezcla(l => l.map((x, j) => (j === i ? { ...x, unidades: { ...x.unidades, [n]: v } } : x))); return (
              <tr key={s.id}>
                <td style={celda}><input type="text" className="ap-select" style={{ ...entrada, minWidth: 130 }} value={s.nombre} onChange={e => ponS('nombre', e.target.value)} /></td>
                <td style={celda}><input type="number" min="0" className="ap-select" style={entrada} value={s.precio || ''} onChange={e => ponS('precio', e.target.value)} placeholder="€" /></td>
                <td style={celda}><input type="number" min="0" max="100" className="ap-select" style={{ ...entrada, minWidth: 60 }} value={s.margen || ''} onChange={e => ponS('margen', e.target.value)} /></td>
                {NIVELES.map(n => <td key={n} style={celda}><input type="number" min="0" className="ap-select" style={{ ...entrada, minWidth: 60 }} value={s.unidades?.[n] || ''} onChange={e => ponU(n, e.target.value)} /><div style={tenue}>≈ {Math.round(((Number(s.unidades?.[n]) || 0) / 12) * 10) / 10} al mes</div></td>)}
                <td style={celda}><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setMezcla(l => l.filter((_, j) => j !== i))} title="Quitar">✕</button></td>
              </tr>); })}
            {(() => {
              const tot = n => ({ v: mezcla.reduce((a, s) => a + Number(s.precio) * (Number(s.unidades?.[n]) || 0), 0), b: mezcla.reduce((a, s) => a + Number(s.precio) * (Number(s.unidades?.[n]) || 0) * (Number(s.margen) / 100), 0) });
              const meta = (valor, objetivo) => { const ob = Number(objetivo) || 0, ok = valor >= ob; return <div style={{ ...tenue, color: ok ? '#22c55e' : '#f59e0b' }}>meta {eur(ob)}{ok ? ' ✓' : ' · faltan ' + eur(ob - valor)}</div>; };
              const fila = (etq, pinta) => <tr style={{ fontSize: 12 }}><td style={{ ...celda, fontWeight: 600 }} colSpan={3}>{etq}</td>{NIVELES.map(n => <td key={n} style={celda}>{pinta(n, tot(n))}</td>)}<td /></tr>;
              return (<>
                {fila('Ajuste para cuadrar (extras, descuentos, redondeo)', (n, t) => { const dv = (Number(anual.ventas[n]) || 0) - t.v, db = (Number(anual.beneficio[n]) || 0) - t.b; return <span style={tenue}>{dv >= 0 ? '+' : '−'}{eur(Math.abs(dv))} ventas · {db >= 0 ? '+' : '−'}{eur(Math.abs(db))} beneficio</span>; })}
                {fila('Ventas totales (mezcla + ajuste)', (n) => <><strong>{eur(Number(anual.ventas[n]) || 0)}</strong><div style={{ ...tenue, color: '#22c55e' }}>meta {eur(anual.ventas[n])} ✓</div></>)}
                {fila('Beneficio total (mezcla + ajuste)', (n) => <><strong>{eur(Number(anual.beneficio[n]) || 0)}</strong><div style={{ ...tenue, color: '#22c55e' }}>meta {eur(anual.beneficio[n])} ✓</div></>)}
                {fila('Margen medio', (n) => <strong>{pct(Number(anual.beneficio[n]) || 0, Number(anual.ventas[n]) || 0)}</strong>)}
              </>);
            })()}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" onClick={() => setMezcla(l => proponeTodo(l, anual))}>Recalcular las 3 columnas con estas metas</button>
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setMezcla(l => [...l, { id: 's' + Date.now().toString(36), nombre: 'Nuevo servicio', precio: 0, margen: 50, unidades: { pesimista: 0, realista: 0, optimista: 0 } }])}>+ Añadir servicio</button>
      </div>

      {(() => {
        const act = mezcla.filter(s => Number(s.precio) > 0);
        const ben = n => act.reduce((a, s) => a + Number(s.precio) * (Number(s.unidades?.[n]) || 0) * (Number(s.margen) / 100), 0);
        const ven = n => act.reduce((a, s) => a + Number(s.precio) * (Number(s.unidades?.[n]) || 0), 0);
        const meta = n => Number(anual.beneficio[n]) || 0;
        const factor = n => (ben(n) > 0 ? meta(n) / ben(n) : 0);
        return (<>
          <p className="fz-chart-title" style={{ marginTop: 18 }}><Target size={15} /> Margen que debe dejar cada servicio</p>
          <p style={{ ...tenue, margin: '0 0 8px' }}>Para que la mezcla de arriba dé el beneficio de cada escenario. Si todos los servicios dejan este margen, se cumple la meta; si dejan más, la superas.</p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Servicio</th><th style={celda}>Margen que pones hoy</th>{NIVELES.map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>{NOMBRE[n]}: debe dejar</th>)}</tr></thead>
              <tbody>
                {act.map(s => (
                  <tr key={s.id}><td style={celda}>{s.nombre}</td><td style={celda}>{Number(s.margen) || 0} %</td>
                    {NIVELES.map(n => <td key={n} style={celda}><strong>{(Math.round((Number(s.margen) || 0) * factor(n) * 10) / 10).toLocaleString('es-ES')} %</strong></td>)}</tr>
                ))}
                <tr style={{ fontWeight: 700 }}><td style={celda}>Margen medio de todo</td><td style={celda}>{pct(ben('realista'), ven('realista'))}</td>{NIVELES.map(n => <td key={n} style={{ ...celda, color: COLOR[n] }}>{pct(meta(n), ven(n))}</td>)}</tr>
                <tr style={tenue}><td style={celda}>Beneficio con tus márgenes de hoy</td><td style={celda} />{NIVELES.map(n => <td key={n} style={celda}>{eur(ben(n))} <span>(meta {eur(meta(n))})</span></td>)}</tr>
              </tbody>
            </table>
          </div>
          {NIVELES.some(n => ben(n) > meta(n) * 1.15) && <p style={{ ...tenue, margin: '8px 0 0', color: '#f59e0b' }}>Con los márgenes que has puesto, esta mezcla dejaría más beneficio que la meta. O la meta de beneficio se queda corta, o esos márgenes no cuentan costes que sí vas a tener (por ejemplo tiempo del equipo o software).</p>}
        </>);
      })()}

      <CuentaResultados año={año} datos={datos} mezcla={mezcla} reglas={reglas} />

      <p className="fz-chart-title" style={{ marginTop: 18 }}><Gift size={15} /> Incentivos (se suman)</p>
      <p style={{ ...tenue, margin: '0 0 8px' }}>Cada capa se gana por separado: si se cumple el mes, el premio del mes; si se cumple el trimestre, además el del trimestre; si se cumple el año, además el del año. Mes y trimestre solo dan premio con «Excelente»; el año, con «Objetivo» o «Excelente». El «Mínimo» no da nada. Son informativos: el bonus y la comisión extra los aplicas tú al pagar.</p>
      {[['mes', 'Cada mes'], ['trimestre', 'Cada trimestre'], ['año', 'Todo el año']].map(([g, titulo]) => (
        <div key={g} style={{ marginBottom: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 13, margin: '10px 0 4px' }}>{titulo}</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Al llegar a…</th><th style={celda}>Bonus por persona (€)</th><th style={celda}>Comisión extra (pts)</th><th style={celda}>Premio (texto)</th></tr></thead>
              <tbody>{NIVELES.filter(n => PREMIA[g].includes(n)).map(n => (
                <tr key={n}><td style={{ ...celda, color: COLOR[n], fontWeight: 600 }}>{NOMBRE[n]}</td>
                  <td style={celda}><input type="number" min="0" className="ap-select" style={entrada} value={reglas[g][n].bonus || ''} onChange={e => ponRegla(g, n, 'bonus', e.target.value)} /></td>
                  <td style={celda}><input type="number" min="0" step="0.5" className="ap-select" style={entrada} value={reglas[g][n].extra || ''} onChange={e => ponRegla(g, n, 'extra', e.target.value)} /></td>
                  <td style={celda}><input type="text" className="ap-select" style={{ ...entrada, minWidth: 160 }} value={reglas[g][n].premio} onChange={e => ponRegla(g, n, 'premio', e.target.value)} placeholder={g === 'mes' ? 'Opcional' : 'Ej.: cena de equipo'} /></td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
        <button type="button" className="ap-btn ap-btn-primary" onClick={guarda} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar plan'}</button>
        {msg && <span style={tenue}>{msg}</span>}
      </div>
    </div>
  );
}

// ───────────── Resumen para el dashboard de cada persona ─────────────
// El equipo ve su objetivo de facturación (ventas); el beneficio solo lo ve quien tiene `verBeneficio` (dirección).
export function PlanResumen({ ir, verBeneficio = false }) {
  const [plan, setPlan] = useState(null);
  useEffect(() => {
    const a = new Date().getFullYear();
    const pide = año => api.get('/objetivos/plan', { params: { año } }).then(r => r.data);
    pide(a).then(p => (p.meses.some(m => m.objetivos.realista > 0) ? p : pide(a + 1))).then(p => setPlan(p.meses.some(m => m.objetivos.realista > 0) ? p : null)).catch(() => setPlan(null));
  }, []);
  if (!plan) return null;
  const m = plan.meses.find(x => x.estado === 'actual') || plan.meses.find(x => x.estado === 'futuro') || plan.meses[11];
  const idx = plan.meses.indexOf(m), q = plan.trimestres[Math.floor(idx / 3)], R = plan.reglas;
  const gan = [...plan.meses.map(x => (x.nivel ? R.mes[x.nivel] : null)), ...plan.trimestres.map(x => (x.nivel ? R.trimestre[x.nivel] : null)), plan.anual.nivel ? R.año[plan.anual.nivel] : null].filter(Boolean)
    .reduce((a, c) => ({ bonus: a.bonus + c.bonus, extra: a.extra + c.extra }), { bonus: 0, extra: 0 });
  const hayPremios = ['mes', 'trimestre', 'año'].some(g => NIVELES.some(n => R[g][n].bonus > 0 || R[g][n].extra > 0 || R[g][n].premio));
  const fila = (titulo, d) => (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, marginBottom: 5, flexWrap: 'wrap' }}>
        <span>{titulo}</span>
        <span style={tenue}>{eur(d.previsto ?? d.valor)} de {eur(d.objetivos.realista)}{d.siguiente ? ` · faltan ${eur(d.siguiente.falta)} para «${NOMBRE[d.siguiente.nivel]}»` : ' · ¡Excelente!'}</span>
      </div>
      <Barra valor={d.previsto ?? d.valor} objetivos={d.objetivos} />
    </div>
  );
  return (
    <div style={{ ...caja, marginBottom: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
        <strong style={{ fontSize: 15 }}><Target size={15} style={{ verticalAlign: -2, marginRight: 6 }} />Tu {plan.año} · {MESES[idx]}</strong>
        {hayPremios && <span style={{ fontSize: 13 }}><Gift size={13} style={{ verticalAlign: -2 }} /> Ganado: <strong>{eur(gan.bonus)}{gan.extra > 0 && ` + ${gan.extra} pts`}</strong></span>}
      </div>
      {m.ventas.objetivos.realista > 0 && fila('Facturación del mes', m.ventas)}
      {q.ventas?.objetivos.realista > 0 && fila(`Facturación del trimestre T${Math.floor(idx / 3) + 1}`, q.ventas)}
      {plan.anual.ventas?.objetivos.realista > 0 && fila('Facturación del año', plan.anual.ventas)}
      {verBeneficio && <>
        {fila('Beneficio del mes', m)}
        {fila(`Beneficio del trimestre T${Math.floor(idx / 3) + 1}`, q)}
        {fila('Beneficio del año', plan.anual)}
      </>}
      <BloqueElite titulo="Deportistas de élite del año" d={plan.anual.elite} />
      {ir && <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{ marginTop: 12 }} onClick={() => ir('ventas')}>Ver el plan completo →</button>}
    </div>
  );
}
