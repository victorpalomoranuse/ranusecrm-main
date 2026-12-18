import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import api from '../services/api';

// El embudo comercial en pocas cifras: leads → llamadas agendadas → hechas → cierres → facturado, por año y mes a mes.
const eur = n => (Math.round(Number(n) || 0)).toLocaleString('es-ES') + ' €';
const num = n => (Number(n) || 0).toLocaleString('es-ES');
const caja = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: '12px 14px' };
const tenue = { fontSize: 11.5, color: 'rgba(255,255,255,0.5)' };
const celda = { padding: '5px 6px', borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: 12.5, textAlign: 'right' };
const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) + ' %' : '—');

export function EmbudoClaro() {
  const [año, setAño] = useState(new Date().getFullYear());
  const [d, setD] = useState(null);
  useEffect(() => { api.get('/setting/embudo', { params: { año } }).then(r => setD(r.data)).catch(() => setD(null)); }, [año]);
  if (!d) return null;
  const t = d.total;
  const tiles = [
    ['Leads nuevos', num(t.leads), `${num(t.entran)} nos escriben · ${num(t.prospeccion)} prospección`],
    ['Llamadas agendadas', num(t.agendadas), `${num(t.pendientes)} por hacer`],
    ['Llamadas hechas', num(t.hechas), `${num(t.noShow)} no-show (${pct(t.noShow, t.hechas + t.noShow)} no vienen)`],
    ['Cierres', num(t.cierres), `${pct(t.cierres, t.leads)} de los leads`],
    ['Facturado', eur(t.facturado), t.cierres > 0 ? `${eur(t.facturado / t.cierres)} de media por venta` : ''],
  ];
  const filas = d.meses.map((m, i) => ({ ...m, etq: MES[i] })).filter(m => m.leads || m.agendadas || m.hechas || m.noShow || m.pendientes || m.cierres);
  return (<>
    <div className="fz-chart-card" style={{ marginBottom: '1.2rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <p className="fz-chart-title" style={{ margin: 0 }}><Activity size={15} /> Métricas {d.año}</p>
        <input type="number" className="ap-select" style={{ width: 90 }} value={año} onChange={e => setAño(parseInt(e.target.value) || new Date().getFullYear())} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, margin: '12px 0' }}>
        {tiles.map(([titulo, valor, sub]) => (
          <div key={titulo} style={caja}><div style={tenue}>{titulo}</div><strong style={{ fontSize: 22 }}>{valor}</strong><div style={tenue}>{sub}</div></div>
        ))}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ ...tenue, textTransform: 'uppercase', fontSize: 10.5 }}>{['Mes', 'Leads', 'Agendadas', 'Hechas', 'No-show', 'Cierres', 'Facturado'].map((h, i) => <th key={h} style={{ padding: '3px 6px', textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody>
            {filas.map(m => (
              <tr key={m.mes}><td style={{ ...celda, textAlign: 'left', fontWeight: 600 }}>{m.etq}</td><td style={celda}>{num(m.leads)}</td><td style={celda}>{m.agendadas || '—'}</td><td style={celda}>{m.hechas || '—'}</td><td style={celda}>{m.noShow || '—'}</td><td style={{ ...celda, fontWeight: 600 }}>{m.cierres || '—'}</td><td style={{ ...celda, fontWeight: 600 }}>{m.facturado ? eur(m.facturado) : '—'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ ...tenue, marginTop: 8 }}>Leads: el embudo de Métricas. Cierres y facturado: lo registrado en Ventas. Llamadas: citas de DealMakerIA{d.citasDesde ? `, desde el ${d.citasDesde.slice(0, 10).split('-').reverse().join('/')}` : ''}; antes de esa fecha no hay datos de llamadas agendadas.</p>
    </div>
    <CitasDealMaker />
  </>);
}

// Las llamadas que agenda DealMakerIA (las de Hernán): quién es, cuándo y cómo acabó.
const ESTADO_CITA = {
  pendiente: ['Por hacer', '#C9B79C'], sin_resultado: ['Sin resultado', '#f0a04b'], cerrada: ['Cerrada', '#4caf7d'],
  perdida: ['No compra', '#9aa0a6'], no_show: ['No se presentó', '#e05d5d'], cancelada: ['Cancelada', '#7d7d7d'],
};
const FILTROS = [['proximas', 'Próximas'], ['sin_resultado', 'Sin resultado'], ['no_show', 'No se presentan'], ['todas', 'Todas']];
function CitasDealMaker() {
  const [citas, setCitas] = useState(null);
  const [filtro, setFiltro] = useState('proximas');
  useEffect(() => { api.get('/setting/citas-dealmaker').then(r => setCitas(r.data.citas || [])).catch(() => setCitas(null)); }, []);
  if (!citas) return null;
  const ahora = Date.now();
  const lista = citas.map(c => ({ ...c, est: c.estado === 'pendiente' && c.cita && new Date(c.cita).getTime() < ahora - 2 * 3600 * 1000 ? 'sin_resultado' : c.estado }));
  const cuenta = { proximas: lista.filter(c => c.est === 'pendiente').length, sin_resultado: lista.filter(c => c.est === 'sin_resultado').length, no_show: lista.filter(c => c.est === 'no_show').length, todas: lista.length };
  const vista = filtro === 'proximas' ? lista.filter(c => c.est === 'pendiente').reverse() : filtro === 'todas' ? lista : lista.filter(c => c.est === filtro);
  const fecha = iso => iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'sin hora';
  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.2rem' }}>
      <p className="fz-chart-title" style={{ margin: 0 }}><Activity size={15} /> Llamadas de DealMakerIA</p>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
        {FILTROS.map(([k, t]) => (
          <button key={k} type="button" className={'ap-btn ap-btn-sm ' + (filtro === k ? 'ap-btn-primary' : 'ap-btn-ghost')} onClick={() => setFiltro(k)}>{t} ({cuenta[k]})</button>
        ))}
      </div>
      {vista.length === 0 ? <p style={tenue}>No hay llamadas aquí.</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr style={{ ...tenue, textTransform: 'uppercase', fontSize: 10.5 }}>{['Cuándo', 'Quién', 'Contacto', 'Canal', 'Closer', 'Estado'].map(h => <th key={h} style={{ padding: '3px 6px', textAlign: 'left' }}>{h}</th>)}</tr></thead>
            <tbody>
              {vista.map(c => { const [txt, color] = ESTADO_CITA[c.est] || [c.est, '#999']; return (
                <tr key={c.id}>
                  <td style={{ ...celda, textAlign: 'left', whiteSpace: 'nowrap' }}>{fecha(c.cita)}</td>
                  <td style={{ ...celda, textAlign: 'left', fontWeight: 600 }}>{c.nombre || 'Sin nombre'}</td>
                  <td style={{ ...celda, textAlign: 'left' }}>{[c.instagram && '@' + c.instagram, c.telefono].filter(Boolean).join(' · ') || '—'}</td>
                  <td style={{ ...celda, textAlign: 'left' }}>{c.canal || '—'}</td>
                  <td style={{ ...celda, textAlign: 'left' }}>{c.closer || '—'}</td>
                  <td style={{ ...celda, textAlign: 'left' }}><span style={{ color, fontWeight: 600 }}>{txt}</span></td>
                </tr>); })}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ ...tenue, marginTop: 8 }}>«Sin resultado»: la llamada pasó hace más de 2 horas y en DealMakerIA no pone cómo acabó. De cada cambio te avisa el asistente por WhatsApp.</p>
    </div>
  );
}
