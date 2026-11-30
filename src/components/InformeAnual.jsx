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

export function InformeAnual({ anio: anioFijo } = {}) {
  const [anioPropio, setAnio] = useState(String(new Date().getFullYear()));
  const anio = anioFijo || anioPropio;
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setD(null); setError('');
    api.get('/setting/informe', { params: { anio } }).then(r => setD(r.data)).catch(() => setError('No se ha podido calcular el informe.'));
  }, [anio]);

  if (error) return <p style={{ color: '#f87171' }}>{error}</p>;
  if (!d) return <div className="ap-loading">Calculando…</div>;
  const maxCanal = Math.max(...d.porCanal.map(c => c.euros), 1);
  const maxMesE = Math.max(...d.meses.map(m => m.euros), 1);
  const maxMesL = Math.max(...d.meses.map(m => m.llamadas), 1);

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
        {[['Vendido', eur(d.resumen.total)], ['Ventas', d.resumen.ventas], ['Llamadas de venta', d.resumen.llamadas], ['Clientes que repitieron', d.recompras.length]].map(([l, v]) => (
          <div key={l} style={card}><div style={label}>{l}</div><div style={{ fontSize: '1.3rem', fontWeight: 700, color: '#fff' }}>{v}</div></div>
        ))}
      </div>

      {d.porCategoria && (
        <div style={card}>
          <p style={h3}>Qué vendemos: cada línea de negocio</p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', fontVariantNumeric: 'tabular-nums' }}>
              <thead><tr style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'left' }}><th>Línea</th><th>Ventas</th><th>Vendido</th><th>% del total</th><th>Ticket medio</th><th>Rango</th></tr></thead>
              <tbody>
                {d.porCategoria.map(c => (
                  <tr key={c.categoria} style={{ borderTop: '1px solid rgba(255,255,255,0.05)', opacity: c.ventas ? 1 : 0.4 }}>
                    <td style={{ padding: '5px 6px 5px 0', color: '#fff' }}>{NOMBRE_LINEA[c.categoria]}</td>
                    <td>{c.ventas}</td><td>{eur(c.euros)}</td><td>{pct(c.euros, d.resumen.total)}</td><td>{c.ventas ? eur(c.ticket) : '—'}</td>
                    <td style={{ color: 'rgba(255,255,255,0.5)' }}>{c.ventas ? `${eur(c.min)} – ${eur(c.max)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div style={card}>
        <p style={h3}>Qué canal trae el dinero</p>
        {d.porCanal.map(c => (
          <div key={c.canal} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', padding: '4px 0' }}>
            <span style={{ width: 90, color: '#fff' }}>{c.canal}</span>
            <Barra valor={c.euros} max={maxCanal} />
            <span style={{ width: 210, textAlign: 'right', color: 'rgba(255,255,255,0.7)', fontVariantNumeric: 'tabular-nums' }}>{eur(c.euros)} · {c.ventas} venta{c.ventas === 1 ? '' : 's'} · {c.leads} leads</span>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.75rem' }}>
        <Embudo titulo="Prospección en frío" e={d.embudos.prospeccion} primero="Mensajes enviados" />
        <Embudo titulo="Ads" e={d.embudos.ads} primero="Leads" />
        <Embudo titulo="Nos escriben (orgánico)" e={d.embudos.organico} primero="Leads" />
      </div>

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
