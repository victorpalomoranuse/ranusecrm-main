import { useEffect, useState } from 'react';
import { BarChart2 } from 'lucide-react';
import api from '../services/api';
import { InformeAnual } from '../components/InformeAnual';
import { ListaLlamadas } from '../components/ListaLlamadas';

// Resumen del año: una sola pantalla con todo lo comercial medido (dinero, canales,
// embudos, llamadas, recompras) para revisarlo o enseñarlo sin ir sección por sección.
const eur = (v) => Math.round(Number(v) || 0).toLocaleString('es-ES') + ' €';
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0) + '%';
const card = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: '0.85rem 1rem', minWidth: 0 };
const label = { fontSize: '0.65rem', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.06em' };

function conclusiones(inf) {
  if (!inf) return [];
  const out = [];
  const total = inf.resumen.total;
  const top = inf.porCanal[0];
  if (top && total) out.push(`El canal que más dinero ha traído es ${top.canal}: ${eur(top.euros)}, el ${pct(top.euros, total)} de lo vendido.`);
  const ejec = inf.porTipo.find(t => t.tipo === 'con_ejecucion');
  const dis = inf.porTipo.find(t => t.tipo === 'solo_diseno');
  if (ejec && total) out.push(`La ejecución es el ${pct(ejec.euros, total)} del dinero: ticket medio de ${eur(ejec.ticket)}, frente a ${eur(dis?.ticket)} de un diseño.`);
  if (inf.recompras.length) {
    const extra = inf.recompras.reduce((s, r) => s + r.segunda, 0);
    out.push(`${inf.recompras.length} clientes volvieron a comprar y su segunda compra sumó ${eur(extra)}. Pasar diseños a ejecución es lo que más mueve el número.`);
  }
  const pro = inf.porCanal.find(c => c.canal === 'Prospección');
  const ep = inf.embudos.prospeccion;
  if (pro && ep.leads) out.push(`Prospección: ${ep.leads} personas contactadas, ${ep.compraron} compraron. Cada persona contactada ha dejado de media ${eur(pro.euros / ep.leads)}.`);
  const ea = inf.embudos.ads;
  if (ea.leads && ea.compraron) out.push(`Ads: ${ea.leads} leads y ${ea.compraron} compraron, 1 de cada ${Math.round(ea.leads / ea.compraron)}. Falta apuntar el gasto en anuncios para saber el coste por cliente.`);
  return out;
}

export function SectionResumenAnual() {
  const anioActual = new Date().getFullYear();
  const [anio, setAnio] = useState(String(anioActual));
  const [dinero, setDinero] = useState(null);
  const [inf, setInf] = useState(null);
  const [refresco, setRefresco] = useState(0);

  useEffect(() => {
    setDinero(null); setInf(null);
    api.get('/ventas').then(r => {
      const vs = (r.data.ventas || []).filter(v => String(v.fecha || '').startsWith(anio));
      const suma = (k) => vs.reduce((s, v) => s + (Number(v[k]) || 0), 0);
      setDinero({ vendido: suma('valor'), cobrado: suma('cobrado'), pendiente: suma('pendiente'), beneficioPrevisto: suma('beneficioPrevisto'), beneficioCobrado: suma('beneficioPagado'), lista: vs });
    }).catch(() => setDinero(false));
    api.get('/setting/informe', { params: { anio } }).then(r => setInf(r.data)).catch(() => setInf(false));
  }, [anio, refresco]);

  const ideas = conclusiones(inf);

  return (
    <div className="ap-section">
      <div className="ap-section-head">
        <div>
          <h1><BarChart2 size={20} style={{ verticalAlign: -3, marginRight: 6 }} />Resumen del año</h1>
          <p>Todo lo comercial en una pantalla: dinero, canales, embudos, llamadas y recompras. Se actualiza solo.</p>
        </div>
        <select className="ap-select" style={{ width: 110 }} value={anio} onChange={e => setAnio(e.target.value)}>
          {[0, 1, 2].map(i => String(anioActual - i)).map(a => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>

      <p style={{ ...label, margin: '0 0 0.5rem' }}>Dinero</p>
      {dinero === false ? <p style={{ color: '#f87171' }}>No se han podido leer las ventas.</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem', marginBottom: '1.5rem' }}>
          {[
            ['Vendido', dinero?.vendido, '#fff'],
            ['Cobrado', dinero?.cobrado, '#fff'],
            ['Pendiente de cobrar', dinero?.pendiente, '#eab308'],
            ['Beneficio antes de pagar al equipo', dinero?.beneficioPrevisto, '#a78bfa'],
            // Después de las comisiones del equipo (% sobre el beneficio de cada venta).
            ['Beneficio después de pagar al equipo', dinero && inf ? dinero.lista.reduce((a, v) => a + (Number(v.beneficioPrevisto) || 0) * (1 - ((inf.comisionPct || {})[v.id] || 0) / 100), 0) : 0, '#22c55e'],
            ['Beneficio pendiente de cobrar (antes del equipo)', dinero ? Math.max((dinero.beneficioPrevisto || 0) - (dinero.beneficioCobrado || 0), 0) : 0, '#eab308'],
          ].map(([l, v, c]) => (
            <div key={l} style={card}><div style={label}>{l}</div><div style={{ fontSize: '1.3rem', fontWeight: 700, color: c }}>{dinero ? eur(v) : '…'}</div></div>
          ))}
        </div>
      )}

      {ideas.length > 0 && (
        <div style={{ ...card, marginBottom: '1.5rem' }}>
          <p style={{ fontSize: '0.85rem', fontWeight: 700, color: '#fff', margin: '0 0 0.5rem' }}>Lo que dicen los números</p>
          <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.82rem', color: 'rgba(255,255,255,0.75)', lineHeight: 1.5 }}>
            {ideas.map(t => <li key={t}>{t}</li>)}
          </ul>
        </div>
      )}

      {inf?.sinVentaRegistrada?.length > 0 && (
        <details style={{ background: 'rgba(234,179,8,0.06)', border: '1px solid rgba(234,179,8,0.25)', borderRadius: 10, padding: '0.7rem 1rem', marginBottom: '1.5rem' }}>
          <summary style={{ cursor: 'pointer', fontSize: '0.8rem', color: '#eab308' }}>
            {inf.sinVentaRegistrada.length} lead{inf.sinVentaRegistrada.length === 1 ? '' : 's'} marcado{inf.sinVentaRegistrada.length === 1 ? '' : 's'} como venta en Métricas sin la venta registrada en Ventas
          </summary>
          <p style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.45)', margin: '0.5rem 0' }}>Su dinero no cuenta en este resumen. Regístralas en Ventas eligiendo el lead, o corrige el estado en Métricas si no llegaron a comprar.</p>
          {inf.sinVentaRegistrada.map(l => (
            <div key={l.id} style={{ fontSize: '0.78rem', padding: '4px 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <strong>{l.nombre}</strong> <span style={{ color: 'rgba(255,255,255,0.45)' }}>· {l.canal || 'sin canal'} · {new Date(l.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span>
            </div>
          ))}
        </details>
      )}

      <p style={{ ...label, margin: '0 0 0.5rem' }}>Embudo comercial</p>
      <InformeAnual key={`${anio}-${refresco}`} anio={anio} />

      <details style={{ ...card, marginTop: '1.25rem' }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.85rem', fontWeight: 700, color: '#fff' }}>Ver las llamadas de venta</summary>
        <p style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.45)', margin: '0.5rem 0 0.75rem' }}>Solo las de venta grabadas en Fathom: las reuniones de proyecto, internas y con proveedores no cuentan. Enlaza a su lead las que no se reconocieron solas; si alguna no es de venta, cámbiale el tipo y desaparece.</p>
        <ListaLlamadas anio={anio} onCambio={() => setRefresco(n => n + 1)} />
      </details>
    </div>
  );
}
