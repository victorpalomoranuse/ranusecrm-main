import { useEffect, useState } from 'react';
import api from '../services/api';

// Todas las llamadas del año que cuenta el resumen (las grabadas en Fathom), con su lead.
// Las que no se reconocieron solas se enlazan aquí; las que no son de venta se apartan
// y dejan de contar.
const TIPO = { venta: 'De venta', interna: 'No es de venta', proveedor: 'Proveedor' };

export function ListaLlamadas({ anio, onCambio }) {
  const [llamadas, setLlamadas] = useState(null);
  const [leads, setLeads] = useState([]);
  const [filtro, setFiltro] = useState('todas');

  useEffect(() => {
    setLlamadas(null);
    api.get('/llamadas', { params: { anio } }).then(r => setLlamadas(r.data.llamadas || [])).catch(() => setLlamadas(false));
  }, [anio]);
  useEffect(() => {
    api.get('/setting').then(r => setLeads((r.data.registros || []).slice().sort((a, b) => a.nombre.localeCompare(b.nombre)))).catch(() => {});
  }, []);

  const guardar = async (l, cambios) => {
    try {
      const { data } = await api.put(`/llamadas/${l.id}`, cambios);
      setLlamadas(prev => prev.map(x => (x.id === l.id ? data.llamada : x)));
      onCambio?.();
    } catch { /* se queda como estaba */ }
  };

  if (llamadas === false) return <p style={{ color: '#f87171', fontSize: '0.8rem' }}>No se han podido leer las llamadas.</p>;
  if (!llamadas) return <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.8rem' }}>Cargando llamadas…</p>;

  const deVenta = llamadas.filter(l => l.tipo === 'venta');
  const visibles = llamadas.filter(l => filtro === 'todas' ? true : filtro === 'sin' ? l.tipo === 'venta' && !l.setting_lead_id : filtro === 'apartadas' ? l.tipo !== 'venta' : l.tipo === 'venta' && l.setting_lead_id);
  const boton = (id, txt) => (
    <button type="button" onClick={() => setFiltro(id)}
      style={{ padding: '0.3rem 0.6rem', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: '0.72rem', background: filtro === id ? 'rgba(255,255,255,0.1)' : 'transparent', color: filtro === id ? '#fff' : 'rgba(255,255,255,0.45)' }}>{txt}</button>
  );

  return (
    <div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: '0.6rem', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, padding: 2, width: 'fit-content' }}>
        {boton('todas', `Todas (${llamadas.length})`)}
        {boton('con', `Con su lead (${deVenta.filter(l => l.setting_lead_id).length})`)}
        {boton('sin', `Sin enlazar (${deVenta.filter(l => !l.setting_lead_id).length})`)}
        {boton('apartadas', `No son de venta (${llamadas.length - deVenta.length})`)}
      </div>
      <div style={{ overflowX: 'auto', maxHeight: 460, overflowY: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
          <thead>
            <tr style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'left', position: 'sticky', top: 0, background: '#111' }}>
              <th style={{ padding: '6px 6px 6px 0' }}>Fecha</th><th>Lead</th><th>Título</th><th>Grabó</th><th>Tipo</th><th></th>
            </tr>
          </thead>
          <tbody>
            {visibles.map(l => (
              <tr key={l.id} style={{ borderTop: '1px solid rgba(255,255,255,0.05)', opacity: l.tipo === 'venta' ? 1 : 0.5 }}>
                <td style={{ padding: '5px 6px 5px 0', whiteSpace: 'nowrap' }}>{new Date(l.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</td>
                <td style={{ minWidth: 170 }}>
                  {l.lead ? <strong style={{ color: '#fff' }}>{l.lead.nombre}</strong> : l.tipo === 'venta' ? (
                    <select className="ap-select" style={{ fontSize: '0.72rem', padding: '0.2rem 0.4rem', maxWidth: 200 }} defaultValue="" onChange={e => e.target.value && guardar(l, { setting_lead_id: e.target.value })}>
                      <option value="">Enlazar a…</option>
                      {leads.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                    </select>
                  ) : '—'}
                </td>
                <td style={{ color: 'rgba(255,255,255,0.6)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.titulo || 'Reunión'}</td>
                <td style={{ color: 'rgba(255,255,255,0.6)', whiteSpace: 'nowrap' }}>{(l.grabado_por || '').split(' ')[0] || '—'}</td>
                <td>
                  <select className="ap-select" style={{ fontSize: '0.72rem', padding: '0.2rem 0.4rem' }} value={l.tipo} onChange={e => guardar(l, { tipo: e.target.value })}>
                    {Object.entries(TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </td>
                <td>{l.url && <a href={l.url} target="_blank" rel="noreferrer" style={{ color: '#93c5fd' }}>ver</a>}</td>
              </tr>
            ))}
            {visibles.length === 0 && <tr><td colSpan={6} style={{ padding: 8, color: 'rgba(255,255,255,0.4)' }}>No hay llamadas aquí.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
