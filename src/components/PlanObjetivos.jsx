import { useEffect, useState } from 'react';
import api from '../services/api';
import { Target, Trophy, Gift } from 'lucide-react';

// Plan anual de objetivos del equipo: el editor (Finanzas) y el panel que ve cada persona (Ventas).
const NIVELES = ['pesimista', 'realista', 'optimista'];
const NOMBRE = { pesimista: 'Mínimo', realista: 'Objetivo', optimista: 'Excelente' };
const COLOR = { pesimista: '#f59e0b', realista: '#baafa5', optimista: '#22c55e' };
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const eur = n => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' €';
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
export function PlanEquipo() {
  const [año, setAño] = useState(2027), [plan, setPlan] = useState(null), [sel, setSel] = useState(null);
  useEffect(() => { api.get('/objetivos/plan', { params: { año } }).then(r => { setPlan(r.data); setSel(null); }).catch(() => setPlan(null)); }, [año]);
  if (!plan) return null;
  const hayMetas = plan.meses.some(m => m.objetivos.realista > 0);
  const actual = plan.meses.find(m => m.estado === 'actual') || plan.meses.find(m => m.estado === 'futuro') || plan.meses[11];
  const m = sel || actual, regla = plan.reglas.mes, q = plan.trimestres[Math.floor(plan.meses.indexOf(m) / 3)];
  const gana = (n) => regla[n].bonus > 0 || regla[n].extra > 0;
  return (
    <div className="vt-objetivos-card">
      <div className="vt-objetivos-head">
        <div className="vt-objetivos-title"><Target size={16} /><span>Plan {año}: mes a mes</span></div>
        <input type="number" value={año} onChange={e => setAño(parseInt(e.target.value) || 2027)} className="ap-select" style={{ width: 90 }} />
      </div>
      {!hayMetas ? <div className="ap-empty"><p>Todavía no hay metas puestas para {año}.</p></div> : (
        <>
          <div style={{ ...caja, marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <strong>Todo el año</strong>
              <span style={tenue}>{eur(plan.anual.previsto)} de {eur(plan.anual.objetivos.realista)} · {plan.anual.siguiente ? `faltan ${eur(plan.anual.siguiente.falta)} para «${NOMBRE[plan.anual.siguiente.nivel]}»` : '¡Excelente conseguido!'}</span>
            </div>
            <Barra valor={plan.anual.previsto} objetivos={plan.anual.objetivos} />
            {plan.reglas.año.realista.premio && <p style={{ ...tenue, margin: '8px 0 0' }}><Trophy size={11} /> Si cerráis el año en «Objetivo»: {plan.reglas.año.realista.premio}</p>}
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

          <div style={caja}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 }}>
              <strong style={{ fontSize: 15 }}>{MESES[plan.meses.indexOf(m)]} {año}{m.estado === 'actual' ? ' · este mes' : ''}</strong>
              <span style={tenue}>Lleváis {eur(m.previsto)}{m.cobrado ? ` · cobrado ${eur(m.cobrado)}` : ''}</span>
            </div>
            <p style={{ margin: '8px 0 12px', fontSize: 13 }}>
              {m.siguiente ? <>Para «{NOMBRE[m.siguiente.nivel]}» os faltan <strong>{eur(m.siguiente.falta)}</strong>.</> : <>¡Nivel «Excelente» conseguido este mes! 🎉</>}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {NIVELES.map(n => m.objetivos[n] > 0 && (
                <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, opacity: m.previsto >= m.objetivos[n] ? 1 : 0.75 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: COLOR[n] }} />
                  <span style={{ width: 70, color: COLOR[n], fontWeight: 600 }}>{NOMBRE[n]}</span>
                  <span style={{ width: 80 }}>{eur(m.objetivos[n])}</span>
                  <span style={{ flex: 1, color: 'rgba(255,255,255,0.7)' }}>
                    {gana(n) ? <><Gift size={11} /> {regla[n].bonus > 0 && `bonus ${eur(regla[n].bonus)}`}{regla[n].bonus > 0 && regla[n].extra > 0 && ' + '}{regla[n].extra > 0 && `+${regla[n].extra} pts de comisión`}</> : '—'}
                  </span>
                  {m.previsto >= m.objetivos[n] && <span style={{ color: '#22c55e' }}>✓</span>}
                </div>
              ))}
            </div>
            {NIVELES.some(n => plan.reglas.trimestre[n].premio) && (
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 6 }}><span><Trophy size={12} /> Premio de equipo · {q.periodo.slice(5)}</span><span style={tenue}>{eur(q.previsto)} de {eur(q.objetivos.realista)}</span></div>
                <Barra valor={q.previsto} objetivos={q.objetivos} />
                {NIVELES.map(n => plan.reglas.trimestre[n].premio && <p key={n} style={{ ...tenue, margin: '6px 0 0' }}><span style={{ color: COLOR[n] }}>{NOMBRE[n]}:</span> {plan.reglas.trimestre[n].premio}{q.previsto >= q.objetivos[n] && q.objetivos[n] > 0 ? ' ✓' : ''}</p>)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ───────────── Editor (Finanzas) ─────────────
export function PlanEditor() {
  const [año, setAño] = useState(2027), [meses, setMeses] = useState({}), [reglas, setReglas] = useState(null), [msg, setMsg] = useState(''), [guardando, setGuardando] = useState(false);
  useEffect(() => {
    api.get('/objetivos/plan', { params: { año } }).then(r => {
      setMeses(Object.fromEntries(r.data.meses.map(m => [m.periodo, Object.fromEntries(NIVELES.map(n => [n, m.objetivos[n] || '']))])));
      setReglas(r.data.reglas);
    }).catch(() => setMsg('No se pudo cargar el plan.'));
  }, [año]);
  if (!reglas) return null;
  const claves = Array.from({ length: 12 }, (_, i) => `${año}-${String(i + 1).padStart(2, '0')}`);
  const val = (p, n) => Number(meses[p]?.[n]) || 0;
  const total = (ps, n) => ps.reduce((a, p) => a + val(p, n), 0);
  const pon = (p, n, v) => setMeses(s => ({ ...s, [p]: { ...s[p], [n]: v } }));
  const rellena = n => { const v = meses[claves[0]]?.[n]; if (v === '' || v == null) return; setMeses(s => Object.fromEntries(claves.map(p => [p, { ...s[p], [n]: v }]))); };
  const ponRegla = (grupo, n, campo, v) => setReglas(r => ({ ...r, [grupo]: { ...r[grupo], [n]: { ...r[grupo][n], [campo]: v } } }));
  const guarda = async () => {
    setGuardando(true); setMsg('');
    try { await api.put('/objetivos/plan', { año: String(año), meses, reglas }); setMsg('Plan guardado. El equipo ya lo ve en Ventas.'); } catch { setMsg('No se pudo guardar.'); }
    setGuardando(false);
  };
  const celda = { padding: '3px 4px' }, entrada = { width: '100%', minWidth: 80 };
  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.5rem' }}>
      <p className="fz-chart-title"><Target size={15} /> Plan de objetivos del equipo</p>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 10 }}>
        <input type="number" className="ap-select" style={{ width: 90 }} value={año} onChange={e => setAño(parseInt(e.target.value) || 2027)} />
        <span style={tenue}>Beneficio previsto de cada mes (venta − costes), el mismo que ve el equipo. Mínimo → Objetivo → Excelente.</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}>
            <th style={celda}>Mes</th>
            {NIVELES.map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>{NOMBRE[n]} <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{ padding: '0 6px', fontSize: 10 }} title="Copia el valor de enero a todos los meses" onClick={() => rellena(n)}>= todos</button></th>)}
          </tr></thead>
          <tbody>
            {claves.map((p, i) => (
              <tr key={p}><td style={celda}>{MESES[i]}</td>{NIVELES.map(n => <td key={n} style={celda}><input type="number" min="0" className="ap-select" style={entrada} value={meses[p]?.[n] ?? ''} onChange={e => pon(p, n, e.target.value)} placeholder="€" /></td>)}</tr>
            ))}
            {[0, 1, 2, 3].map(q => <tr key={q} style={tenue}><td style={celda}>T{q + 1}</td>{NIVELES.map(n => <td key={n} style={celda}>{eur(total(claves.slice(q * 3, q * 3 + 3), n))}</td>)}</tr>)}
            <tr style={{ fontWeight: 700 }}><td style={celda}>Año</td>{NIVELES.map(n => <td key={n} style={{ ...celda, color: COLOR[n] }}>{eur(total(claves, n))}</td>)}</tr>
          </tbody>
        </table>
      </div>

      <p className="fz-chart-title" style={{ marginTop: 18 }}><Gift size={15} /> Incentivos</p>
      <p style={{ ...tenue, margin: '0 0 8px' }}>Se enseñan al equipo junto a cada meta. Son informativos: el bonus y la comisión extra los aplicas tú al pagar.</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Al llegar a…</th><th style={celda}>Bonus por persona (€)</th><th style={celda}>Comisión extra (puntos)</th><th style={celda}>Premio de equipo (trimestre)</th></tr></thead>
          <tbody>{NIVELES.map(n => (
            <tr key={n}><td style={{ ...celda, color: COLOR[n], fontWeight: 600 }}>{NOMBRE[n]}</td>
              <td style={celda}><input type="number" min="0" className="ap-select" style={entrada} value={reglas.mes[n].bonus || ''} onChange={e => ponRegla('mes', n, 'bonus', e.target.value)} /></td>
              <td style={celda}><input type="number" min="0" step="0.5" className="ap-select" style={entrada} value={reglas.mes[n].extra || ''} onChange={e => ponRegla('mes', n, 'extra', e.target.value)} /></td>
              <td style={celda}><input type="text" className="ap-select" style={{ ...entrada, minWidth: 180 }} value={reglas.trimestre[n].premio} onChange={e => ponRegla('trimestre', n, 'premio', e.target.value)} placeholder="Ej.: cena de equipo" /></td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="ap-field" style={{ marginTop: 10 }}><label>Premio si se cumple el año (Objetivo)</label>
        <input type="text" className="ap-select" value={reglas.año.realista.premio} onChange={e => ponRegla('año', 'realista', 'premio', e.target.value)} placeholder="Ej.: viaje de equipo" /></div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
        <button type="button" className="ap-btn ap-btn-primary" onClick={guarda} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar plan'}</button>
        {msg && <span style={tenue}>{msg}</span>}
      </div>
    </div>
  );
}
