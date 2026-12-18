import { useEffect, useState } from 'react';
import { Calculator, AlertTriangle } from 'lucide-react';
import api from '../services/api';

// Cuenta de resultados prevista de cada escenario del plan: de lo que se vende a lo que le queda limpio a la empresa,
// restando gastos fijos, marketing, sueldos, comisiones del equipo e incentivos. Solo la ve dirección (Finanzas).
const NIVELES = ['pesimista', 'realista', 'optimista'];
const NOMBRE = { pesimista: 'Mínimo', realista: 'Objetivo', optimista: 'Excelente' };
const COLOR = { pesimista: '#f59e0b', realista: '#baafa5', optimista: '#22c55e' };
// debe coincidir con PlanObjetivos y el servidor: qué niveles dan premio en cada capa
const PREMIA = { mes: ['optimista'], trimestre: ['realista', 'optimista'], 'año': ['realista', 'optimista'] };
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const eur = n => Math.round(Number(n) || 0).toLocaleString('es-ES') + ' €';
const pct = (a, b) => (b > 0 ? (Math.round((a / b) * 1000) / 10).toLocaleString('es-ES') + ' %' : '—');
const caja = { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: 14 };
const tenue = { fontSize: 11, color: 'rgba(255,255,255,0.45)' };
const celda = { padding: '4px 6px', borderTop: '1px solid rgba(255,255,255,0.06)' };
const entrada = { width: '100%', minWidth: 70 };
const rojo = '#ef4444';

// Condiciones del equipo para 2027 (comisión sobre el beneficio directo de los proyectos)
const equipoPorDefecto = () => [
  { nombre: 'Hernán', pct: 10, pctFase1: 15, sueldo: 0, desde: '01', pendiente: false },
  { nombre: 'Lucas', pct: 10, pctFase1: '', sueldo: 0, desde: '01', pendiente: false },
  { nombre: 'José', pct: 20, pctFase1: '', sueldo: 0, desde: '01', pendiente: false },
  { nombre: 'Víctor', pct: 10, pctFase1: '', sueldo: 0, desde: '01', pendiente: false },
  { nombre: 'Ale', pct: 0, pctFase1: '', sueldo: 0, desde: '01', pendiente: true },
];

// Todo el cálculo de un escenario, mes a mes
export function calculaEscenario({ n, claves, datos, mezcla, reglas, pyg }) {
  const N = v => Number(v) || 0;
  const act = (mezcla || []).filter(s => N(s.precio) > 0);
  const mbMezcla = act.reduce((a, s) => a + N(s.precio) * N(s.unidades?.[n]) * (N(s.margen) / 100), 0);
  const f1 = act.find(s => s.id === 'fase1');
  const parteFase1 = mbMezcla > 0 && f1 ? (N(f1.precio) * N(f1.unidades?.[n]) * (N(f1.margen) / 100)) / mbMezcla : 0;
  const fijosMes = pyg.fijos.reduce((a, f) => a + N(f.mes), 0), mkt = N(pyg.marketing[n]);
  const activos = i => pyg.equipo.filter(p => Number(p.desde || '01') <= i + 1);
  const conPremio = i => activos(i).filter(p => !p.pendiente).length;
  const porPersona = Object.fromEntries(pyg.equipo.map(p => [p.nombre, 0]));
  let cajaAc = N(pyg.cajaInicial);
  const meses = claves.map((p, i) => {
    const ventas = N(datos.ventas[p]?.[n]), mb = N(datos.beneficio[p]?.[n]);
    const sueldos = activos(i).reduce((a, x) => a + N(x.sueldo), 0);
    // la comisión sale del beneficio directo de los proyectos (venta − sus costes), antes de fijos, marketing y sueldos
    const base = Math.max(0, mb);
    let comisiones = 0;
    activos(i).forEach(x => {
      const c = x.pctFase1 !== '' && x.pctFase1 != null ? base * parteFase1 * (N(x.pctFase1) / 100) + base * (1 - parteFase1) * (N(x.pct) / 100) : base * (N(x.pct) / 100);
      comisiones += c; porPersona[x.nombre] += c + N(x.sueldo);
    });
    // incentivos: si se cumple justo la meta de este escenario, se gana su nivel en cada capa que lo premie
    const bonusMes = PREMIA.mes.includes(n) ? N(reglas?.mes?.[n]?.bonus) : 0;
    const bonusTri = (i % 3 === 2) && PREMIA.trimestre.includes(n) ? N(reglas?.trimestre?.[n]?.bonus) : 0;
    const bonusAño = i === 11 && PREMIA['año'].includes(n) ? N(reglas?.['año']?.[n]?.bonus) : 0;
    // bolsa de bonus del equipo (un total que dirección reparte a mano): al cerrar cada trimestre y el año
    const bolsa = ((i % 3 === 2) ? N(pyg.bolsa?.trimestre?.[n]) : 0) + (i === 11 ? N(pyg.bolsa?.['año']?.[n]) : 0);
    const bonus = (bonusMes + bonusTri + bonusAño) * conPremio(i) + bolsa;
    activos(i).filter(x => !x.pendiente).forEach(x => { porPersona[x.nombre] += bonusMes + bonusTri + bonusAño; });
    const trasEquipo = mb - comisiones - bonus;
    const resultado = trasEquipo - sueldos - fijosMes - mkt;
    cajaAc += resultado;
    return { periodo: p, ventas, mb, costes: ventas - mb, sueldos, fijos: fijosMes, mkt, trasEquipo, comisiones, bonus, resultado, caja: cajaAc };
  });
  const s = k => meses.reduce((a, m) => a + m[k], 0);
  const t = { ventas: s('ventas'), mb: s('mb'), costes: s('costes'), sueldos: s('sueldos'), fijos: s('fijos'), mkt: s('mkt'), trasEquipo: s('trasEquipo'), comisiones: s('comisiones'), bonus: s('bonus'), resultado: s('resultado') };
  t.impuesto = Math.max(0, t.resultado) * (N(pyg.impuesto) / 100);
  t.neto = t.resultado - t.impuesto;
  // ventas al mes para cubrir fijos, marketing y sueldos con lo que le queda a la empresa de cada euro tras pagar comisiones
  const margenMedio = t.ventas > 0 ? (t.mb - t.comisiones) / t.ventas : 0;
  t.equilibrioMes = margenMedio > 0 ? (fijosMes + mkt + t.sueldos / 12) / margenMedio : null;
  t.mesesNegativos = meses.filter(m => m.resultado < 0).map(m => MESES[Number(m.periodo.slice(5, 7)) - 1]);
  t.cajaMinima = Math.min(...meses.map(m => m.caja));
  t.parteFase1 = parteFase1;
  return { meses, t, porPersona };
}

// Cuánto se puede pagar en ads por cada venta: lo que esa venta le deja a la empresa tras las comisiones del equipo.
// Recomendado: la mitad, para que la otra mitad pague los gastos fijos y deje beneficio.
function Captacion({ pyg, mezcla }) {
  const N = v => Number(v) || 0;
  const equipo = pyg.equipo.filter(p => !p.pendiente);
  const servicios = (mezcla || []).filter(s => N(s.precio) > 0).map(s => {
    const bd = N(s.precio) * N(s.margen) / 100;
    const parte = equipo.reduce((a, p) => a + (s.id === 'fase1' && p.pctFase1 !== '' && p.pctFase1 != null ? N(p.pctFase1) : N(p.pct)), 0) / 100;
    const queda = bd * Math.max(0, 1 - parte);
    return { ...s, bd, queda, recomendado: queda / 2 };
  });
  if (!servicios.length) return null;
  return (
    <div style={{ ...caja, marginTop: 14 }}>
      <strong style={{ fontSize: 13 }}>Captación: cuánto pagar en ads por cada venta</strong>
      <p style={{ ...tenue, margin: '4px 0 6px' }}>«Máximo» es lo que la venta le deja a la empresa tras las comisiones: si los ads cuestan más, se pierde dinero. «Recomendado» es la mitad, para que la otra mitad pague los gastos fijos y deje beneficio. Coste máximo por contacto (lead) = recomendado × cuántos de cada 10 leads compran ÷ 10.</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Venta</th><th style={celda}>Beneficio directo</th><th style={celda}>Le queda a la empresa</th><th style={celda}>Máximo en ads</th><th style={celda}>Recomendado</th>{NIVELES.map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>Ventas que pagan los ads · {NOMBRE[n]}</th>)}</tr></thead>
          <tbody>{servicios.map(s => (
            <tr key={s.id}>
              <td style={celda}>{s.nombre}</td><td style={celda}>{eur(s.bd)}</td><td style={celda}>{eur(s.queda)}</td><td style={celda}>{eur(s.queda)}</td>
              <td style={{ ...celda, fontWeight: 700 }}>≤ {eur(s.recomendado)}</td>
              {NIVELES.map(n => <td key={n} style={celda}>{s.recomendado > 0 ? Math.ceil((N(pyg.marketing[n]) * 12) / s.recomendado) : '—'} <span style={tenue}>al año</span></td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p style={{ ...tenue, margin: '6px 0 0' }}>«Ventas que pagan los ads»: cuántas ventas de ese tipo tienen que traer los ads del año (marketing × 12) para que salgan al coste recomendado. Si muchas Fases 1 acaban en proyecto completo, cada Fase 1 vale más y se puede pagar más por ella.</p>
    </div>
  );
}

// Bolsa de bonus: un total para todo el equipo si se cumple el trimestre o el año, y el reparto que decide dirección a mano.
// Regla sana: alrededor del 20 % de lo que se gana por encima del Mínimo, así el bonus nunca se come la caja.
function BolsaBonus({ pyg, setPyg, res }) {
  const N = v => Number(v) || 0;
  const bolsa = pyg.bolsa || { trimestre: {}, 'año': {} }, reparto = pyg.reparto || {};
  const ponB = (c, n, v) => setPyg(g => ({ ...g, bolsa: { ...(g.bolsa || {}), [c]: { ...(g.bolsa?.[c] || {}), [n]: v } } }));
  const ponR = (k, quien, v) => setPyg(g => ({ ...g, reparto: { ...(g.reparto || {}), [k]: { ...(g.reparto?.[k] || {}), [quien]: v } } }));
  const anual = n => N(bolsa.trimestre?.[n]) * 4 + N(bolsa['año']?.[n]);
  // beneficio antes de la bolsa, para ver qué parte de lo ganado por encima del Mínimo se reparte
  const antes = n => res[n].t.resultado + anual(n);
  const sobreMin = n => Math.max(0, antes(n) - antes('pesimista'));
  const PERIODOS = [['T1', 'trimestre'], ['T2', 'trimestre'], ['T3', 'trimestre'], ['T4', 'trimestre'], ['año', 'año']];
  const personas = pyg.equipo.map(p => p.nombre);
  return (
    <>
      <p style={{ fontWeight: 600, fontSize: 13, margin: '16px 0 4px' }}>Bolsa de bonus del equipo</p>
      <p style={{ ...tenue, margin: '0 0 8px' }}>Un total para todo el equipo cuando se cumple el trimestre o el año; tú decides cuánto le toca a cada uno. Para que no dañe la caja, que no pase del 20 % de lo que se gana por encima del Mínimo. El año se paga en enero, con el año ya cerrado.</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Bolsa total</th>{['realista', 'optimista'].map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>{NOMBRE[n]}</th>)}</tr></thead>
          <tbody>
            {[['trimestre', 'Cada trimestre'], ['año', 'El año']].map(([c, etq]) => (
              <tr key={c}><td style={celda}>{etq}</td>{['realista', 'optimista'].map(n => <td key={n} style={celda}><input type="number" min="0" className="ap-select" style={{ width: 110 }} value={bolsa[c]?.[n] || ''} onChange={e => ponB(c, n, e.target.value)} /> €</td>)}</tr>
            ))}
            <tr style={{ fontWeight: 600 }}><td style={celda}>En el año</td>{['realista', 'optimista'].map(n => { const p = sobreMin(n) > 0 ? Math.round(anual(n) / sobreMin(n) * 100) : null; return <td key={n} style={{ ...celda, color: p > 25 ? rojo : undefined }}>{eur(anual(n))} <span style={tenue}>{p != null ? `(${p} % de lo ganado sobre el Mínimo)` : ''}</span></td>; })}</tr>
          </tbody>
        </table>
      </div>
      <p style={{ fontWeight: 600, fontSize: 12.5, margin: '12px 0 4px' }}>Reparto (lo pones tú cuando se cumpla)</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Periodo</th>{personas.map(q => <th key={q} style={celda}>{q}</th>)}<th style={celda}>Repartido</th></tr></thead>
          <tbody>
            {PERIODOS.map(([k, c]) => {
              const total = personas.reduce((a, q) => a + N(reparto[k]?.[q]), 0), tope = N(bolsa[c]?.optimista);
              return (
                <tr key={k}>
                  <td style={celda}>{k === 'año' ? 'Año' : k}</td>
                  {personas.map(q => <td key={q} style={celda}><input type="number" min="0" className="ap-select" style={{ width: 80 }} value={reparto[k]?.[q] || ''} onChange={e => ponR(k, q, e.target.value)} /></td>)}
                  <td style={{ ...celda, fontWeight: 600, color: tope && total > tope ? rojo : undefined }}>{eur(total)}<span style={tenue}> de {eur(N(bolsa[c]?.realista))} / {eur(tope)}</span></td>
                </tr>
              );
            })}
            <tr style={{ fontWeight: 700 }}><td style={celda}>Total</td>{personas.map(q => <td key={q} style={celda}>{eur(PERIODOS.reduce((a, [k]) => a + N(reparto[k]?.[q]), 0))}</td>)}<td style={celda}>{eur(PERIODOS.reduce((a, [k]) => a + personas.reduce((b, q) => b + N(reparto[k]?.[q]), 0), 0))}</td></tr>
          </tbody>
        </table>
      </div>
      <p style={{ ...tenue, marginTop: 6 }}>Solo lo ves tú (dirección). Pulsa «Guardar cuenta de resultados» para guardar el reparto.</p>
    </>
  );
}

export function CuentaResultados({ año, datos, mezcla, reglas }) {
  const [pyg, setPyg] = useState(null), [msg, setMsg] = useState(''), [ver, setVer] = useState('realista'), [guardando, setGuardando] = useState(false);
  const claves = Array.from({ length: 12 }, (_, i) => `${año}-${String(i + 1).padStart(2, '0')}`);

  // gastos fijos y marketing del año anterior, de media al mes, con la clasificación de Finanzas
  const desdeAñoAnterior = async () => {
    const r = await api.get('/finanzas/clasificacion', { params: { año: año - 1 } });
    const m = Math.max(1, r.data.mesesTranscurridos || 12);
    const fijos = r.data.porCategoria.filter(c => c.fijo > 0).map(c => ({ concepto: c.categoria, mes: Math.round(c.fijo / m) }));
    const mk = r.data.porCategoria.find(c => c.categoria === 'Marketing');
    const mkt = mk ? Math.round((mk.fijo + mk.variable) / m) : 0;
    return { fijos, marketing: { pesimista: mkt, realista: mkt, optimista: mkt } };
  };

  useEffect(() => {
    setPyg(null);
    api.get('/objetivos/plan/pyg', { params: { año } }).then(async r => {
      if (r.data.pyg) { setPyg(r.data.pyg); return; }
      let base = { fijos: [], marketing: { pesimista: 0, realista: 0, optimista: 0 } };
      try { base = await desdeAñoAnterior(); } catch { /* sin datos del año anterior */ }
      setPyg({ equipo: equipoPorDefecto(), ...base, impuesto: 25, cajaInicial: 0, nuevo: true });
    }).catch(() => setMsg('No se pudo cargar la cuenta de resultados.'));
  }, [año]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pyg) return msg ? <p style={tenue}>{msg}</p> : null;
  const res = Object.fromEntries(NIVELES.map(n => [n, calculaEscenario({ n, claves, datos, mezcla, reglas, pyg })]));
  const ponP = (i, c, v) => setPyg(g => ({ ...g, equipo: g.equipo.map((x, j) => (j === i ? { ...x, [c]: v } : x)) }));
  const ponF = (i, c, v) => setPyg(g => ({ ...g, fijos: g.fijos.map((x, j) => (j === i ? { ...x, [c]: v } : x)) }));
  const sumaPct = pyg.equipo.reduce((a, p) => a + (Number(p.pct) || 0), 0);
  const guarda = async () => {
    setGuardando(true); setMsg('');
    try { await api.put('/objetivos/plan/pyg', { año: String(año), pyg }); setPyg(g => ({ ...g, nuevo: false })); setMsg('Guardado.'); } catch { setMsg('No se pudo guardar.'); }
    setGuardando(false);
  };
  const rellenar = async () => { try { const b = await desdeAñoAnterior(); setPyg(g => ({ ...g, ...b })); setMsg(`Gastos fijos y marketing puestos con la media de ${año - 1}.`); } catch { setMsg(`No hay datos de ${año - 1}.`); } };

  const filas = [
    ['Ventas', t => t.ventas, 'fuerte'],
    ['− Costes de lo vendido (materiales, máquinas…)', t => -t.costes],
    ['= Beneficio directo de los proyectos', t => t.mb, 'fuerte'],
    ['− Comisiones del equipo (sobre el beneficio directo)', t => -t.comisiones],
    ['− Bonus de incentivos', t => -t.bonus, null, t => t.bonus === 0],
    ['= Le queda a la empresa tras pagar al equipo', t => t.trasEquipo, 'fuerte'],
    ['− Gastos fijos', t => -t.fijos],
    ['− Ads (captación)', t => -t.mkt],
    ['− Sueldos fijos', t => -t.sueldos, null, t => t.sueldos === 0],
    ['= Beneficio antes de impuestos', t => t.resultado, 'total'],
  ];
  const sel = res[ver];

  return (
    <>
      <p className="fz-chart-title" style={{ marginTop: 22 }}><Calculator size={15} /> Cuenta de resultados prevista</p>
      <p style={{ ...tenue, margin: '0 0 10px' }}>De lo que vendéis al beneficio antes de impuestos de la empresa en cada escenario. Usa las metas de ventas y de beneficio (margen bruto) de cada mes de arriba. La comisión de cada persona es un % del beneficio directo de los proyectos (venta menos sus costes); los gastos fijos, el marketing y los sueldos los paga la empresa de lo que le queda. Solo lo ve dirección.</p>

      {/* Equipo */}
      <div style={{ ...caja, marginBottom: 10 }}>
        <strong style={{ fontSize: 13 }}>Equipo</strong>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, marginTop: 6 }}>
            <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Persona</th><th style={celda}>Comisión %</th><th style={celda}>% en Fase 1 (si es distinto)</th><th style={celda}>Sueldo fijo / mes</th><th style={celda}>Desde</th><th style={celda}>Por decidir</th><th style={celda} /></tr></thead>
            <tbody>{pyg.equipo.map((p, i) => (
              <tr key={i}>
                <td style={celda}><input className="ap-select" style={{ ...entrada, minWidth: 110 }} value={p.nombre} onChange={e => ponP(i, 'nombre', e.target.value)} /></td>
                <td style={celda}><input type="number" min="0" max="100" className="ap-select" style={entrada} value={p.pct} onChange={e => ponP(i, 'pct', e.target.value)} /></td>
                <td style={celda}><input type="number" min="0" max="100" className="ap-select" style={entrada} value={p.pctFase1} placeholder="igual" onChange={e => ponP(i, 'pctFase1', e.target.value)} /></td>
                <td style={celda}><input type="number" min="0" className="ap-select" style={entrada} value={p.sueldo || ''} placeholder="0 €" onChange={e => ponP(i, 'sueldo', e.target.value)} /></td>
                <td style={celda}><select className="ap-select" style={{ width: 80 }} value={p.desde} onChange={e => ponP(i, 'desde', e.target.value)}>{MESES.map((m, k) => <option key={m} value={String(k + 1).padStart(2, '0')}>{m}</option>)}</select></td>
                <td style={celda}><input type="checkbox" checked={!!p.pendiente} onChange={e => ponP(i, 'pendiente', e.target.checked)} title="Aún sin condiciones: no cobra bonus de incentivos" /></td>
                <td style={celda}><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setPyg(g => ({ ...g, equipo: g.equipo.filter((_, j) => j !== i) }))} title="Quitar">✕</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
          <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setPyg(g => ({ ...g, equipo: [...g.equipo, { nombre: 'Nueva persona', pct: 0, pctFase1: '', sueldo: 0, desde: '01', pendiente: true }] }))}>+ Añadir persona</button>
          <span style={tenue}>Entre todos os repartís el {sumaPct} % del beneficio directo{res.realista.t.parteFase1 > 0 ? ` · la Fase 1 es el ${Math.round(res.realista.t.parteFase1 * 100)} % del margen en el escenario Objetivo` : ''}.</span>
        </div>
      </div>

      {/* Gastos */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 10, marginBottom: 12 }}>
        <div style={caja}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><strong style={{ fontSize: 13 }}>Gastos fijos al mes</strong><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={rellenar}>Rellenar con la media de {año - 1}</button></div>
          {pyg.nuevo && <p style={{ ...tenue, margin: '4px 0' }}>Rellenado con lo que salió fijo en {año - 1} según la clasificación de Gastos. Revísalo.</p>}
          {pyg.fijos.map((f, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <input className="ap-select" style={{ flex: 2 }} value={f.concepto} onChange={e => ponF(i, 'concepto', e.target.value)} />
              <input type="number" min="0" className="ap-select" style={{ flex: 1 }} value={f.mes} onChange={e => ponF(i, 'mes', e.target.value)} />
              <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setPyg(g => ({ ...g, fijos: g.fijos.filter((_, j) => j !== i) }))}>✕</button>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
            <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setPyg(g => ({ ...g, fijos: [...g.fijos, { concepto: 'Nuevo gasto', mes: 0 }] }))}>+ Añadir gasto</button>
            <strong style={{ fontSize: 13 }}>{eur(pyg.fijos.reduce((a, f) => a + (Number(f.mes) || 0), 0))} / mes</strong>
          </div>
        </div>
        <div style={caja}>
          <strong style={{ fontSize: 13 }}>Ads (captación) al mes y caja</strong>
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            {NIVELES.map(n => <div key={n} className="ap-field" style={{ flex: 1 }}><label style={{ color: COLOR[n] }}>{NOMBRE[n]}</label><input type="number" min="0" className="ap-select" value={pyg.marketing[n]} onChange={e => setPyg(g => ({ ...g, marketing: { ...g.marketing, [n]: e.target.value } }))} /></div>)}
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <div className="ap-field" style={{ flex: 1 }}><label>Caja al empezar el año (€)</label><input type="number" className="ap-select" value={pyg.cajaInicial} onChange={e => setPyg(g => ({ ...g, cajaInicial: e.target.value }))} /></div>
          </div>
        </div>
      </div>

      {/* Cuenta por escenario */}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Todo el año</th>{NIVELES.map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>{NOMBRE[n]}</th>)}</tr></thead>
          <tbody>
            {filas.filter(([, , , oculta]) => !oculta || NIVELES.some(n => !oculta(res[n].t))).map(([etq, f, estilo]) => (
              <tr key={etq} style={{ fontWeight: estilo ? 700 : 400, fontSize: estilo === 'total' ? 14 : 12.5 }}>
                <td style={celda}>{etq}</td>
                {NIVELES.map(n => { const v = f(res[n].t); return <td key={n} style={{ ...celda, color: estilo && v < 0 ? rojo : estilo === 'total' ? COLOR[n] : undefined }}>{eur(v)}{estilo && <span style={{ ...tenue, fontWeight: 400 }}> · {pct(v, res[n].t.ventas)}</span>}</td>; })}
              </tr>
            ))}
            <tr style={tenue}><td style={celda}>Beneficio antes de impuestos sobre el beneficio directo</td>{NIVELES.map(n => <td key={n} style={celda}>{pct(res[n].t.resultado, res[n].t.mb)}</td>)}</tr>
            <tr style={tenue}><td style={celda}>Hay que vender al mes para no perder</td>{NIVELES.map(n => <td key={n} style={celda}>{res[n].t.equilibrioMes != null ? eur(res[n].t.equilibrioMes) : '—'} <span>(meta {eur(res[n].t.ventas / 12)})</span></td>)}</tr>
          </tbody>
        </table>
      </div>

      {/* Avisos */}
      {NIVELES.map(n => { const t = res[n].t, avisos = [];
        if (t.resultado < 0) avisos.push(`la empresa pierde ${eur(-t.resultado)} en el año`);
        if (t.mesesNegativos.length) avisos.push(`meses en negativo: ${t.mesesNegativos.join(', ')}`);
        if (t.cajaMinima < 0) avisos.push(`la caja llega a ${eur(t.cajaMinima)}: hace falta colchón o financiación`);
        if (t.mb > 0 && t.trasEquipo < t.fijos + t.mkt + t.sueldos) avisos.push(`tras pagar al equipo no llega para los gastos fijos`);
        return avisos.length ? <p key={n} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 12.5, margin: '8px 0 0', color: COLOR[n] }}><AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} /><span><strong>{NOMBRE[n]}:</strong> {avisos.join(' · ')}.</span></p> : null; })}

      <Captacion pyg={pyg} mezcla={mezcla} />

      <BolsaBonus pyg={pyg} setPyg={setPyg} res={res} />

      {/* Cuánto se lleva cada persona */}
      <p style={{ fontWeight: 600, fontSize: 13, margin: '16px 0 4px' }}>Cuánto se lleva cada persona en el año (comisión + sueldo; la bolsa de bonus va aparte, según la repartas)</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Persona</th>{NIVELES.map(n => <th key={n} style={{ ...celda, color: COLOR[n] }}>{NOMBRE[n]}</th>)}</tr></thead>
          <tbody>{pyg.equipo.map((p, i) => <tr key={i}><td style={celda}>{p.nombre}{p.pendiente && <span style={tenue}> · por decidir</span>}</td>{NIVELES.map(n => <td key={n} style={celda}>{eur(res[n].porPersona[p.nombre])} <span style={tenue}>({eur(res[n].porPersona[p.nombre] / 12)}/mes)</span></td>)}</tr>)}</tbody>
        </table>
      </div>

      {/* Mes a mes */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '16px 0 6px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13 }}>Mes a mes:</strong>
        {NIVELES.map(n => <button key={n} type="button" className={`ap-btn ap-btn-sm ${ver === n ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => setVer(n)}>{NOMBRE[n]}</button>)}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
          <thead><tr style={{ ...tenue, textAlign: 'right', fontSize: 10.5 }}><th style={{ ...celda, textAlign: 'left' }} />{MESES.map(m => <th key={m} style={celda}>{m}</th>)}</tr></thead>
          <tbody>{[['Ventas', 'ventas'], ['Margen bruto', 'mb'], ['Gastos (fijos + mk + sueldos)', m => m.fijos + m.mkt + m.sueldos], ['Comisiones y bonus', m => m.comisiones + m.bonus], ['Queda', 'resultado'], ['Caja', 'caja']].map(([etq, k]) => (
            <tr key={etq} style={{ textAlign: 'right', fontWeight: k === 'resultado' || k === 'caja' ? 700 : 400 }}>
              <td style={{ ...celda, textAlign: 'left', whiteSpace: 'nowrap' }}>{etq}</td>
              {sel.meses.map(m => { const v = typeof k === 'function' ? k(m) : m[k]; return <td key={m.periodo} style={{ ...celda, color: (k === 'resultado' || k === 'caja') && v < 0 ? rojo : undefined }}>{Math.round(v).toLocaleString('es-ES')}</td>; })}
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
        <button type="button" className="ap-btn ap-btn-primary" onClick={guarda} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar cuenta de resultados'}</button>
        {msg && <span style={tenue}>{msg}</span>}
      </div>
    </>
  );
}
