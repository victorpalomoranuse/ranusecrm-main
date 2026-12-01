import { useEffect, useState } from 'react';
import api from '../services/api';

// Informe del año dentro del CRM: sale solo de los datos del embudo (Métricas),
// las ventas enlazadas a su lead y las llamadas de Fathom.
const eur = (v) => Math.round(Number(v) || 0).toLocaleString('es-ES') + ' €';
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0).toLocaleString('es-ES') + '%';
const NOMBRE_LINEA = { fase_1: 'Fase 1 · diseño low ticket', proyecto_completo: 'Proyecto completo (sin obra)', reforma_montaje: 'Reforma y montaje', maquinaria: 'Venta de máquinas', extra: 'Extras' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const card = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: '0.85rem 1rem', minWidth: 0 };
const label = { fontSize: '0.65rem', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.06em' };
const h3 = { fontSize: '0.85rem', fontWeight: 700, color: '#fff', margin: '0 0 0.6rem' };

function Barra({ valor, max, color = '#baafa5' }) {
  return (
    <div style={{ flex: 1, height: 10, background: 'rgba(255,255,255,0.05)', borderRadius: 3, minWidth: 40 }}>
      <div style={{ width: `${max > 0 ? Math.max(2, (valor / max) * 100) : 0}%`, height: '100%', background: color, borderRadius: 3 }} />
    </div>
  );
}

function Embudo({ titulo, e, primero }) {
  const pasos = [[primero, e.leads], ['Respondieron', e.respondieron], ['Llegaron a llamada', e.llamada], ['Compraron', e.compraron]];
  return (
    <div style={card}>
      <p style={h3}>{titulo}</p>
      {pasos.map(([n, v], i) => (
        <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.75rem', padding: '3px 0' }}>
          <span style={{ width: 120, color: 'rgba(255,255,255,0.6)' }}>{n}</span>
          <Barra valor={v} max={e.leads} color={i === 3 ? '#22c55e' : '#baafa5'} />
          <span style={{ width: 80, textAlign: 'right', color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{v}{i > 0 ? ` · ${pct(v, e.leads)}` : ''}</span>
        </div>
      ))}
    </div>
  );
}

// Beneficio neto de una venta: lo previsto (valor − costes) menos las comisiones del equipo.
const netoDe = (v, comisionPct) => (Number(v.beneficioPrevisto) || 0) * (1 - (comisionPct[v.id] || 0) / 100);
const CATEGORIAS = ['fase_1', 'proyecto_completo', 'reforma_montaje', 'maquinaria', 'extra'];

function LineasNegocio({ d, ventas, onCambio }) {
  const [abierta, setAbierta] = useState(null);
  const cp = d.comisionPct || {};
  const netoTotal = ventas.reduce((a, v) => a + netoDe(v, cp), 0);
  const cambiar = async (v, categoria) => { try { await api.put(`/ventas/${v.id}`, { categoria }); onCambio(); } catch { /* sin permiso: se queda igual */ } };
  const td = { padding: '5px 8px 5px 0' };
  return (
    <div style={card}>
      <p style={h3}>Qué vendemos y cuánto nos deja cada línea</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', fontVariantNumeric: 'tabular-nums' }}>
          <thead>
            <tr style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              <th colSpan={3}></th>
              <th colSpan={2} style={{ color: '#a78bfa', textAlign: 'left', borderBottom: '1px solid rgba(167,139,250,0.3)' }}>Antes de pagar al equipo</th>
              <th style={{ color: 'rgba(255,255,255,0.5)', textAlign: 'left', borderBottom: '1px solid rgba(255,255,255,0.15)' }}>Equipo</th>
              <th colSpan={4} style={{ color: '#22c55e', textAlign: 'left', borderBottom: '1px solid rgba(34,197,94,0.3)' }}>Después de pagar al equipo</th>
              <th></th>
            </tr>
            <tr style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'left' }}><th>Línea</th><th>Ventas</th><th>Vendido</th><th>Beneficio</th><th>Margen</th><th>Se lleva</th><th>Beneficio</th><th>Margen</th><th>% del total</th><th>Por venta</th><th>Pdte. cobrar</th></tr>
          </thead>
          <tbody>
            {d.porCategoria.map(c => {
              const vs = ventas.filter(v => v.categoria === c.categoria);
              const bruto = vs.reduce((a, v) => a + (Number(v.beneficioPrevisto) || 0), 0);
              const neto = vs.reduce((a, v) => a + netoDe(v, cp), 0);
              const pdte = Math.max(bruto - vs.reduce((a, v) => a + (Number(v.beneficioPagado) || 0), 0), 0);
              const abierto = abierta === c.categoria;
              return [
                <tr key={c.categoria} onClick={() => c.ventas && setAbierta(abierto ? null : c.categoria)} style={{ borderTop: '1px solid rgba(255,255,255,0.05)', opacity: c.ventas ? 1 : 0.4, cursor: c.ventas ? 'pointer' : 'default' }}>
                  <td style={{ ...td, color: '#fff' }}>{c.ventas ? (abierto ? '▾ ' : '▸ ') : ''}{NOMBRE_LINEA[c.categoria]}</td>
                  <td>{c.ventas}</td><td>{eur(c.euros)}</td>
                  <td style={{ color: '#a78bfa', fontWeight: 700 }}>{eur(bruto)}</td><td>{c.euros ? pct(bruto, c.euros) : '—'}</td>
                  <td style={{ color: 'rgba(255,255,255,0.5)' }}>{bruto ? `−${eur(bruto - neto)} (${pct(bruto - neto, bruto)})` : '—'}</td>
                  <td style={{ color: '#22c55e', fontWeight: 700 }}>{eur(neto)}</td>
                  <td>{c.euros ? pct(neto, c.euros) : '—'}</td>
                  <td style={{ fontWeight: 700 }}>{netoTotal ? pct(neto, netoTotal) : '—'}</td>
                  <td>{c.ventas ? eur(neto / c.ventas) : '—'}</td>
                  <td style={{ color: pdte ? '#eab308' : 'rgba(255,255,255,0.4)' }}>{c.ventas ? eur(pdte) : '—'}</td>
                </tr>,
                abierto && (
                  <tr key={c.categoria + '-ventas'}><td colSpan={11} style={{ padding: '0.4rem 0 0.8rem 1rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', background: 'rgba(255,255,255,0.02)' }}>
                      <thead><tr style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'left' }}><th style={td}>Fecha</th><th>Cliente · proyecto</th><th>Vendido</th><th style={{ color: '#a78bfa' }}>Antes del equipo</th><th>Equipo se lleva</th><th style={{ color: '#22c55e' }}>Después del equipo</th><th>Línea</th></tr></thead>
                      <tbody>
                        {vs.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).map(v => (
                          <tr key={v.id} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                            <td style={td}>{new Date(v.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</td>
                            <td><strong style={{ color: '#fff' }}>{v.clienteNombre || v.nombre}</strong> <span style={{ color: 'rgba(255,255,255,0.45)' }}>· {v.nombre}</span></td>
                            <td>{eur(v.valor)}</td>
                            <td style={{ color: '#a78bfa' }}>{eur(v.beneficioPrevisto)} <span style={{ color: 'rgba(255,255,255,0.4)' }}>({v.valor ? pct(v.beneficioPrevisto, v.valor) : '—'})</span></td>
                            <td style={{ color: 'rgba(255,255,255,0.5)' }}>{cp[v.id] ? `−${eur((Number(v.beneficioPrevisto) || 0) - netoDe(v, cp))} (${cp[v.id]}%)` : '—'}</td>
                            <td style={{ color: '#22c55e' }}>{eur(netoDe(v, cp))} <span style={{ color: 'rgba(255,255,255,0.4)' }}>({v.valor ? pct(netoDe(v, cp), v.valor) : '—'})</span></td>
                            <td onClick={e => e.stopPropagation()}>
                              <select className="ap-select" style={{ fontSize: '0.72rem', padding: '0.2rem 0.4rem' }} value={v.categoria} onChange={e => cambiar(v, e.target.value)}>
                                {CATEGORIAS.map(k => <option key={k} value={k}>{NOMBRE_LINEA[k]}</option>)}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </td></tr>
                ),
              ];
            })}
            {(() => { const vend = ventas.reduce((a, v) => a + (Number(v.valor) || 0), 0); const br = ventas.reduce((a, v) => a + (Number(v.beneficioPrevisto) || 0), 0); return (
              <tr style={{ borderTop: '2px solid rgba(255,255,255,0.15)', fontWeight: 700 }}>
                <td style={{ ...td, color: '#fff' }}>Total</td><td>{ventas.length}</td><td>{eur(vend)}</td>
                <td style={{ color: '#a78bfa' }}>{eur(br)}</td><td>{pct(br, vend)}</td>
                <td style={{ color: 'rgba(255,255,255,0.5)' }}>−{eur(br - netoTotal)} ({pct(br - netoTotal, br)})</td>
                <td style={{ color: '#22c55e' }}>{eur(netoTotal)}</td><td>{pct(netoTotal, vend)}</td><td>100%</td><td>{ventas.length ? eur(netoTotal / ventas.length) : '—'}</td><td></td>
              </tr>
            ); })()}
          </tbody>
        </table>
      </div>
      <p style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.4)', margin: '0.5rem 0 0' }}>Pulsa una línea para ver sus ventas y cambiar de línea la que esté mal. Antes de pagar al equipo = vendido − gastos (materiales, proveedores…). El equipo se lleva su comisión, un % de ese beneficio (también la tuya). Después = lo que le queda a Ranuse. Si una venta no tiene costes apuntados, su margen sale más alto de lo real.</p>
    </div>
  );
}

export function InformeAnual({ anio: anioFijo } = {}) {
  const [anioPropio, setAnio] = useState(String(new Date().getFullYear()));
  const anio = anioFijo || anioPropio;
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [ventas, setVentas] = useState([]);
  const [recarga, setRecarga] = useState(0);
  useEffect(() => {
    if (!recarga) setD(null);
    setError('');
    api.get('/setting/informe', { params: { anio } }).then(r => setD(r.data)).catch(() => setError('No se ha podido calcular el informe.'));
    // Beneficio de cada venta (previsto y ya cobrado) sale del panel de Ventas.
    api.get('/ventas').then(r => setVentas((r.data.ventas || []).filter(v => String(v.fecha || '').startsWith(anio)))).catch(() => setVentas([]));
  }, [anio, recarga]);

  if (error) return <p style={{ color: '#f87171' }}>{error}</p>;
  if (!d) return <div className="ap-loading">Calculando…</div>;
  const maxCanal = Math.max(...d.porCanal.map(c => c.euros), 1);
  const maxMesE = Math.max(...d.meses.map(m => m.euros), 1);
  const maxMesL = Math.max(...d.meses.map(m => m.llamadas), 1);
  const benef = (lista) => {
    const previsto = lista.reduce((a, v) => a + (Number(v.beneficioPrevisto) || 0), 0);
    const cobrado = lista.reduce((a, v) => a + (Number(v.beneficioPagado) || 0), 0);
    return { previsto, cobrado, pendiente: Math.max(previsto - cobrado, 0) };
  };
  const r = d.resumen;
  // Tendencia: cada trimestre comparado con el anterior.
  const trimestres = [0, 1, 2, 3].map(t => {
    const ms = d.meses.slice(t * 3, t * 3 + 3);
    const b = benef(ventas.filter(v => ms.some(m => String(v.fecha).startsWith(m.mes))));
    return { t: `T${t + 1}`, leads: ms.reduce((a, m) => a + m.leads, 0), llamadas: ms.reduce((a, m) => a + m.llamadas, 0), ventas: ms.reduce((a, m) => a + m.ventas, 0), euros: ms.reduce((a, m) => a + m.euros, 0), beneficio: b.previsto, cobrado: b.cobrado,
      neto: ventas.filter(v => ms.some(m => String(v.fecha).startsWith(m.mes))).reduce((a, v) => a + (Number(v.beneficioPrevisto) || 0) * (1 - ((d.comisionPct || {})[v.id] || 0) / 100), 0) };
  });
  const cambio = (act, ant) => {
    if (!ant) return null;
    const v = Math.round(((act - ant) / ant) * 100);
    return <span style={{ color: v >= 0 ? '#22c55e' : '#f87171', fontSize: '0.7rem', marginLeft: 4 }}>{v >= 0 ? '▲' : '▼'}{Math.abs(v)}%</span>;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {!anioFijo && (
          <select className="ap-select" style={{ width: 110 }} value={anio} onChange={e => setAnio(e.target.value)}>
            {[0, 1, 2].map(i => String(new Date().getFullYear() - i)).map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
        {d.resumen.sinLeadEnlazado > 0 && (
          <span style={{ fontSize: '0.72rem', color: '#eab308' }}>{d.resumen.sinLeadEnlazado} venta{d.resumen.sinLeadEnlazado === 1 ? '' : 's'} sin lead enlazado: su canal sale de lo que se puso en la venta.</span>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
        {[
          ['Vendido', eur(r.total), `beneficio previsto ${eur(benef(ventas).previsto)} (${pct(benef(ventas).previsto, r.total)})`],
          ['Ventas', r.ventas, `${r.clientes} clientes · ${pct(r.clientes, r.leads)} de los ${r.leads} leads`],
          ['Llamadas de venta', r.llamadas, r.clientes ? `${(r.llamadas / r.clientes).toLocaleString('es-ES', { maximumFractionDigits: 1 })} llamadas por cliente` : ''],
          ['Clientes que repitieron', d.recompras.length, `${pct(d.recompras.length, r.clientes)} de los clientes`],
        ].map(([l, v, nota]) => (
          <div key={l} style={card}><div style={label}>{l}</div><div style={{ fontSize: '1.3rem', fontWeight: 700, color: '#fff' }}>{v}</div>{nota && <div style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>{nota}</div>}</div>
        ))}
      </div>

      {d.porCategoria && <LineasNegocio d={d} ventas={ventas} onCambio={() => setRecarga(n => n + 1)} />}

      <div style={card}>
        <p style={h3}>Tendencia por trimestre</p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', fontVariantNumeric: 'tabular-nums' }}>
            <thead><tr style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'left' }}><th>Trimestre</th><th>Leads</th><th>Llamadas de venta</th><th>Ventas</th><th>Vendido</th><th>Beneficio antes del equipo</th><th>Después del equipo</th><th>Ya cobrado</th></tr></thead>
            <tbody>
              {trimestres.map((q, i) => { const a = trimestres[i - 1]; return (
                <tr key={q.t} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '5px 6px 5px 0', color: '#fff' }}>{q.t}</td>
                  <td>{q.leads}{a && cambio(q.leads, a.leads)}</td><td>{q.llamadas}{a && cambio(q.llamadas, a.llamadas)}</td>
                  <td>{q.ventas}{a && cambio(q.ventas, a.ventas)}</td><td>{eur(q.euros)}{a && cambio(q.euros, a.euros)}</td><td style={{ color: '#a78bfa' }}>{eur(q.beneficio)}{a && cambio(q.beneficio, a.beneficio)}</td><td style={{ color: '#22c55e' }}>{eur(q.neto)}{a && cambio(q.neto, a.neto)}</td><td>{eur(q.cobrado)} <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.7rem' }}>({pct(q.cobrado, q.beneficio)})</span></td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.4)', margin: '0.5rem 0 0' }}>▲▼ = cambio frente al trimestre anterior. Beneficio = previsto (vendido − gastos), no lo cobrado; "Ya cobrado" es la parte de ese beneficio que ya ha entrado.</p>
      </div>

      <div style={card}>
        <p style={h3}>Qué canal trae el dinero</p>
        {d.porCanal.map(c => (
          <div key={c.canal} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', padding: '4px 0' }}>
            <span style={{ width: 90, color: '#fff' }}>{c.canal}</span>
            <Barra valor={c.euros} max={maxCanal} />
            <span style={{ width: 330, textAlign: 'right', color: 'rgba(255,255,255,0.7)', fontVariantNumeric: 'tabular-nums' }}>{eur(c.euros)} ({pct(c.euros, r.total)}) · {c.clientes} de {c.leads} leads compran ({pct(c.clientes, c.leads)})</span>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.75rem' }}>
        <Embudo titulo="Prospección en frío" e={d.embudos.prospeccion} primero="Mensajes enviados" />
        <Embudo titulo="Ads" e={d.embudos.ads} primero="Leads" />
        <Embudo titulo="Nos escriben (orgánico)" e={d.embudos.organico} primero="Leads" />
      </div>

      {(d.mensajes || []).some(m => m.enviados || m.recibidos) && (
        <div style={card}>
          <p style={h3}>Mensajes (DealMakerIA)</p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', fontVariantNumeric: 'tabular-nums' }}>
              <thead><tr style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'left' }}><th>Mes</th><th>Enviados (IA y equipo)</th><th>Recibidos (leads)</th><th>Respuestas por cada 100 enviados</th></tr></thead>
              <tbody>
                {d.mensajes.filter(m => m.enviados || m.recibidos).map(m => (
                  <tr key={m.mes} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                    <td style={{ padding: '4px 6px 4px 0' }}>{MESES[+m.mes.slice(5) - 1]}</td><td>{m.enviados}</td><td>{m.recibidos}</td>
                    <td>{m.enviados ? Math.round((m.recibidos / m.enviados) * 100) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div style={card}>
        <p style={h3}>Mes a mes</p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem', fontVariantNumeric: 'tabular-nums' }}>
            <thead><tr style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'left' }}><th>Mes</th><th>Leads</th><th>Llamadas</th><th style={{ width: '30%' }}></th><th>Ventas</th><th>Vendido</th><th style={{ width: '30%' }}></th></tr></thead>
            <tbody>
              {d.meses.map(m => (
                <tr key={m.mes} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '4px 6px 4px 0' }}>{MESES[+m.mes.slice(5) - 1]}</td>
                  <td>{m.leads}</td><td>{m.llamadas}</td>
                  <td><Barra valor={m.llamadas} max={maxMesL} color="#93c5fd" /></td>
                  <td>{m.ventas}</td><td>{eur(m.euros)}</td>
                  <td><Barra valor={m.euros} max={maxMesE} color="#22c55e" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.75rem' }}>
        <div style={card}>
          <p style={h3}>Precio de la Fase 1, mes a mes</p>
          {(d.precioFase1 || []).filter(m => m.ventas).map(m => (
            <div key={m.mes} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', padding: '4px 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <span>{MESES[+m.mes.slice(5) - 1]} · {m.ventas} venta{m.ventas === 1 ? '' : 's'}</span>
              <span>ticket medio {eur(m.ticket)}</span>
            </div>
          ))}
          {d.cruzado && <p style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.55)', margin: '0.6rem 0 0' }}>De {d.cruzado.fase1} clientes de Fase 1, {d.cruzado.pasaronAMas} compraron después algo más ({pct(d.cruzado.pasaronAMas, d.cruzado.fase1)}).</p>}
        </div>
        <div style={card}>
          <p style={h3}>Clientes que volvieron a comprar</p>
          {d.recompras.length === 0 && <p style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)', margin: 0 }}>Nadie ha repetido todavía este año.</p>}
          {d.recompras.map(r => (
            <div key={r.cliente} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.78rem', padding: '4px 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <span>{r.cliente} <span style={{ color: 'rgba(255,255,255,0.4)' }}>· {r.canal}</span></span>
              <span>{r.primera == null ? `antes de ${anio}` : eur(r.primera)} → {eur(r.segunda)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
