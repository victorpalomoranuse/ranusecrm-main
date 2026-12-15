import { useEffect, useState, useCallback } from 'react';
import { PieChart } from 'lucide-react';
import api from '../services/api';

// Gastos clasificados por categoría y por naturaleza (fijos / variables), para ver dónde recortar y cuánto hay que vender para no perder dinero.
const eur = n => (Math.round(Number(n) || 0)).toLocaleString('es-ES') + ' €';
const caja = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: '14px 16px' };
const tenue = { fontSize: 11.5, color: 'rgba(255,255,255,0.5)' };
const celda = { padding: '5px 6px', borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: 12.5 };
const COL = { fijo: '#60a5fa', variable: '#f59e0b' };
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export function GastosClasificados() {
  const [año, setAño] = useState(new Date().getFullYear());
  const [d, setD] = useState(null);
  const [asig, setAsig] = useState({});
  const [msg, setMsg] = useState('');
  const cargar = useCallback(() => api.get('/finanzas/clasificacion', { params: { año } }).then(r => setD(r.data)).catch(() => setD(null)), [año]);
  useEffect(() => { cargar(); }, [cargar]);
  if (!d) return null;

  const guardar = async (reglas) => {
    try { await api.put('/finanzas/clasificacion-reglas', reglas); setMsg('Guardado'); await cargar(); } catch { setMsg('No se pudo guardar'); }
    setTimeout(() => setMsg(''), 2000);
  };
  const cambiaCategoria = (cat, nat) => guardar({ categorias: { ...d.reglas.categorias, [cat]: nat }, palabras: d.reglas.palabras });
  const asignar = (c) => {
    const a = asig[c.concepto] || {};
    if (!a.categoria || !a.naturaleza) return;
    guardar({ categorias: d.reglas.categorias, palabras: [...d.reglas.palabras, { texto: c.concepto, categoria: a.categoria, naturaleza: a.naturaleza }] });
  };
  const quitaRegla = (i) => guardar({ categorias: d.reglas.categorias, palabras: d.reglas.palabras.filter((_, j) => j !== i) });

  const total = d.fijo + d.variable;
  const pctFijo = total > 0 ? Math.round((d.fijo / total) * 100) : 0;
  const maxMes = Math.max(1, ...d.mensual.map(m => m.fijo + m.variable));
  const margenContrib = d.ratioVariable != null ? Math.round((1 - d.ratioVariable) * 100) : null;
  const sobraMes = d.ingresosMes - (d.puntoEquilibrioMes || 0);

  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <p className="fz-chart-title" style={{ margin: 0 }}><PieChart size={15} /> Gastos: fijos y variables</p>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{msg && <span style={tenue}>{msg}</span>}<input type="number" className="ap-select" style={{ width: 90 }} value={año} onChange={e => setAño(parseInt(e.target.value) || new Date().getFullYear())} /></span>
      </div>
      <p style={{ ...tenue, margin: '6px 0 12px' }}>Fijos: los pagas aunque no vendas (software, alquiler, nóminas, fiscal). Variables: suben o bajan con el trabajo (materiales, comisiones, viajes, marketing). Sirve para saber dónde recortar y cuánto hay que vender para no perder dinero. No cambia tus movimientos: solo los agrupa.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 14 }}>
        <div style={caja}><div style={tenue}>Gastos fijos</div><strong style={{ fontSize: 20, color: COL.fijo }}>{eur(d.fijo)}</strong><div style={tenue}>{eur(d.fijoMes)} al mes · {pctFijo} % del gasto</div></div>
        <div style={caja}><div style={tenue}>Gastos variables</div><strong style={{ fontSize: 20, color: COL.variable }}>{eur(d.variable)}</strong><div style={tenue}>{d.ratioVariable != null ? `${Math.round(d.ratioVariable * 100)} % de lo que ingresas` : '—'}</div></div>
        <div style={caja}><div style={tenue}>Punto de equilibrio</div><strong style={{ fontSize: 20 }}>{d.puntoEquilibrioMes != null ? eur(d.puntoEquilibrioMes) + ' / mes' : '—'}</strong><div style={tenue}>lo que tienes que ingresar al mes para cubrir fijos y variables{margenContrib != null ? ` (te queda un ${margenContrib} % de cada euro tras los variables)` : ''}</div></div>
        <div style={caja}><div style={tenue}>Ingresas de media</div><strong style={{ fontSize: 20, color: d.puntoEquilibrioMes != null && sobraMes < 0 ? '#ef4444' : '#22c55e' }}>{eur(d.ingresosMes)} / mes</strong><div style={tenue}>{d.puntoEquilibrioMes != null ? (sobraMes >= 0 ? `${eur(sobraMes)} por encima del equilibrio` : `${eur(-sobraMes)} por debajo del equilibrio`) : ''}</div></div>
      </div>

      <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 70, marginBottom: 4 }}>
        {d.mensual.map((m, i) => (
          <div key={i} title={`${MESES[i]}: fijos ${eur(m.fijo)} · variables ${eur(m.variable)}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
            <div style={{ height: `${(m.variable / maxMes) * 100}%`, background: COL.variable, opacity: 0.85 }} /><div style={{ height: `${(m.fijo / maxMes) * 100}%`, background: COL.fijo, opacity: 0.85 }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 3, marginBottom: 14 }}>{MESES.map(x => <span key={x} style={{ flex: 1, textAlign: 'center', ...tenue, fontSize: 10 }}>{x}</span>)}</div>

      <div style={{ overflowX: 'auto', marginBottom: 14 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ ...tenue, textAlign: 'left', textTransform: 'uppercase', fontSize: 10.5 }}><th style={celda}>Categoría</th><th style={celda}>Naturaleza</th><th style={celda}>Fijo</th><th style={celda}>Variable</th><th style={celda}>Total</th><th style={celda}>% del gasto</th></tr></thead>
          <tbody>{d.porCategoria.map(c => (
            <tr key={c.categoria}>
              <td style={celda}>{c.categoria} <span style={tenue}>({c.n})</span></td>
              <td style={celda}><select className="ap-select" style={{ width: 110 }} value={c.naturaleza} onChange={e => cambiaCategoria(c.categoria, e.target.value)}><option value="fijo">Fijo</option><option value="variable">Variable</option></select></td>
              <td style={{ ...celda, color: COL.fijo }}>{c.fijo > 0 ? eur(c.fijo) : '—'}</td>
              <td style={{ ...celda, color: COL.variable }}>{c.variable > 0 ? eur(c.variable) : '—'}</td>
              <td style={{ ...celda, fontWeight: 600 }}>{eur(c.fijo + c.variable)}</td>
              <td style={{ ...celda, ...tenue }}>{total > 0 ? Math.round(((c.fijo + c.variable) / total) * 100) : 0} %</td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 14 }}>
        {[['Dónde más se va en fijos', d.topFijos, COL.fijo], ['Dónde más se va en variables', d.topVariables, COL.variable]].map(([tit, lista, col]) => (
          <div key={tit} style={caja}>
            <strong style={{ fontSize: 13, color: col }}>{tit}</strong>
            {lista.length === 0 ? <p style={tenue}>Nada todavía.</p> : lista.map(x => (
              <div key={x.concepto} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, padding: '3px 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                <span style={{ textTransform: 'capitalize' }}>{x.concepto} <span style={tenue}>· {x.categoria} · {x.n}×</span></span><strong>{eur(x.total)}</strong>
              </div>
            ))}
          </div>
        ))}
      </div>

      {d.sinClasificar.length > 0 && (
        <div style={{ ...caja, marginBottom: 10 }}>
          <strong style={{ fontSize: 13 }}>Sin clasificar ({d.sinClasificar.length} conceptos en «Otros»)</strong>
          <p style={{ ...tenue, margin: '4px 0 8px' }}>Elige categoría y si es fijo o variable. Se aplica a todos los movimientos que contengan ese concepto, de cualquier fecha.</p>
          {d.sinClasificar.map(c => (
            <div key={c.concepto} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '4px 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <span style={{ flex: 1, minWidth: 160, fontSize: 12.5, textTransform: 'capitalize' }}>{c.concepto} <span style={tenue}>· {c.n}× · {eur(c.total)}</span></span>
              <select className="ap-select" style={{ width: 130 }} value={asig[c.concepto]?.categoria || ''} onChange={e => setAsig(a => ({ ...a, [c.concepto]: { ...a[c.concepto], categoria: e.target.value } }))}><option value="">Categoría…</option>{d.categoriasPosibles.filter(x => x !== 'Otros').map(x => <option key={x} value={x}>{x}</option>)}</select>
              <select className="ap-select" style={{ width: 110 }} value={asig[c.concepto]?.naturaleza || ''} onChange={e => setAsig(a => ({ ...a, [c.concepto]: { ...a[c.concepto], naturaleza: e.target.value } }))}><option value="">Tipo…</option><option value="fijo">Fijo</option><option value="variable">Variable</option></select>
              <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" disabled={!asig[c.concepto]?.categoria || !asig[c.concepto]?.naturaleza} onClick={() => asignar(c)}>Aplicar</button>
            </div>
          ))}
        </div>
      )}

      {d.reglas.palabras.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', ...tenue }}>Reglas que has creado ({d.reglas.palabras.length})</summary>
          {d.reglas.palabras.map((p, i) => <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, padding: '3px 0' }}><span style={{ flex: 1 }}>«{p.texto}» → {p.categoria} · {p.naturaleza}</span><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => quitaRegla(i)}>Quitar</button></div>)}
        </details>
      )}
    </div>
  );
}
