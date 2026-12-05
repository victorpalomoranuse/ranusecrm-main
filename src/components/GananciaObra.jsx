import { useCallback, useEffect, useState } from 'react';
import { Trash2, Plus } from 'lucide-react';
import api from '../services/api';
import '../pages/SectionRelacionObra.css';

const eur = n => Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const VERDE = '#8bae8f', ROJO = '#d08080', GRIS = 'rgba(255,255,255,0.4)';
// «1.234,50», «1234,5» o «1234.5» → número; vacío → null; otra cosa → undefined
const leeImporte = t => {
  let s = String(t).replace(/[€\s]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const aTexto = n => (n === null || n === undefined ? '' : String(Math.round(n * 100) / 100).replace('.', ','));

function CosteReal({ partida, onGuardar }) {
  const [texto, setTexto] = useState(aTexto(partida.real));
  const [estado, setEstado] = useState('');
  const guardar = async () => {
    const n = leeImporte(texto);
    if (n === undefined) { setEstado('mal'); return; }
    if (n === partida.real) { setEstado(''); return; }
    setEstado('guardando');
    try { await onGuardar(partida.id, n); setEstado(''); } catch { setEstado('mal'); }
  };
  return (
    <input className="ap-field-input" inputMode="decimal" value={texto} placeholder="—" aria-label={'Coste real de ' + partida.nombre}
      onChange={e => setTexto(e.target.value)} onBlur={guardar} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      title={estado === 'mal' ? 'No se ha guardado: revisa el número' : 'Escribe lo que te cuesta de verdad y pulsa Enter'}
      style={{ width: '100%', maxWidth: 120, fontSize: 13, padding: '5px 8px', textAlign: 'right', opacity: estado === 'guardando' ? 0.5 : 1, borderColor: estado === 'mal' ? ROJO : undefined }} />
  );
}

export function GananciaObra({ presupuestoId }) {
  const [ganancia, setGanancia] = useState(null);
  const [verPartidas, setVerPartidas] = useState(false);
  const [concepto, setConcepto] = useState('');
  const [coste, setCoste] = useState('');
  const [venta, setVenta] = useState('');
  const [error, setError] = useState('');
  const base = '/obra/presupuesto/' + presupuestoId;
  // sin permiso de finanzas el servidor contesta 403: no se enseña nada
  const onCambio = useCallback(() => api.get(base).then(r => setGanancia(r.data)), [base]);
  useEffect(() => { setGanancia(null); onCambio().catch(() => {}); }, [onCambio]);
  if (!ganancia) return null;
  if (ganancia.faltaMigracion) return <div className="ap-empty" style={{ marginBottom: 24 }}><p>Para apuntar el coste real por partida falta un paso en la base de datos: ejecutar <strong>supabase_migration_v102.sql</strong> en Supabase.</p></div>;

  const g = ganancia, dif = g.gananciaReal - g.gananciaPrevista;
  const pct = (parte, total) => (total > 0 ? ' · ' + Math.round(parte / total * 100) + ' %' : '');
  const guardaPartida = async (itemId, n) => { await api.put(`${base}/partida/${itemId}`, { coste_real: n }); await onCambio(); };
  const anadeExtra = async e => {
    e.preventDefault(); setError('');
    const c = leeImporte(coste), v = leeImporte(venta);
    if (!concepto.trim() || c === undefined || v === undefined) { setError('Pon un concepto y revisa los importes.'); return; }
    try { await api.post(`${base}/extra`, { concepto: concepto.trim(), coste: c || 0, venta: v || 0 }); setConcepto(''); setCoste(''); setVenta(''); await onCambio(); }
    catch { setError('No se ha podido guardar el extra.'); }
  };
  const borraExtra = async x => {
    if (!window.confirm('¿Borrar el extra «' + x.concepto + '»?')) return;
    try { await api.delete(`${base}/extra/${x.id}`); await onCambio(); } catch { setError('No se ha podido borrar.'); }
  };
  const tarjeta = (titulo, valor, sub, color) => (
    <div style={{ flex: '1 1 160px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: '12px 16px' }}>
      <div style={{ fontSize: 10, color: GRIS, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{titulo}</div>
      <strong style={{ fontSize: 22, color }}>{eur(valor)}</strong>
      <div style={{ fontSize: 11.5, color: GRIS }}>{sub}</div>
    </div>
  );
  const cabecera = { fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'rgba(255,255,255,0.35)', marginBottom: 8 };

  return (
    <div style={{ width: '100%', margin: '10px 0' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        {tarjeta('Venta al cliente', g.ventaTotal, 'sin IVA')}
        {tarjeta('Iba a ganar', g.gananciaPrevista, 'coste previsto ' + eur(g.costePrevisto) + pct(g.gananciaPrevista, g.ventaPresupuesto), '#a78bfa')}
        {tarjeta('Voy a ganar', g.gananciaReal, 'coste ' + eur(g.costeReal) + pct(g.gananciaReal, g.ventaTotal), g.gananciaReal >= g.gananciaPrevista - 0.5 ? VERDE : ROJO)}
      </div>
      <p style={{ fontSize: 12, color: GRIS, marginBottom: 10 }}>
        {Math.abs(dif) < 0.5 ? 'Vas como estaba previsto.' : <>Ganas <strong style={{ color: dif > 0 ? VERDE : ROJO }}>{eur(Math.abs(dif))} {dif > 0 ? 'más' : 'menos'}</strong> de lo previsto.</>}
        {' '}Coste real apuntado en {g.conCosteReal} de {g.partidas.length} partidas; el resto cuenta con el previsto.
      </p>

      <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setVerPartidas(v => !v)} aria-expanded={verPartidas} style={{ marginBottom: 8 }}>{verPartidas ? '▾ Ocultar partidas' : '▸ Poner lo que me cuesta cada partida'}</button>
      {verPartidas && <>
      <div style={cabecera}>Partidas del presupuesto aprobado</div>
      <div className="ro-tabla">
        <div className="ro-row ro-row--partida ro-row--head"><span>Partida</span><span>Vendido</span><span>Coste previsto</span><span>Coste real</span><span>Gano</span></div>
        {g.partidas.map((p, i) => {
          const gano = p.venta - (p.real ?? p.previsto);
          return (
            <div key={p.id}>
              {p.capitulo && p.capitulo !== g.partidas[i - 1]?.capitulo && <div style={{ fontSize: 12, fontWeight: 600, color: '#c9a46c', padding: '10px 12px 2px' }}>{p.capitulo}</div>}
              <div className="ro-row ro-row--partida">
                <span>{p.nombre}<span style={{ display: 'block', fontSize: 11, color: GRIS }}>{[p.cantidad !== 1 ? p.cantidad + ' uds' : '', p.proveedor].filter(Boolean).join(' · ')}</span></span>
                <span>{eur(p.venta)}</span>
                <span style={{ color: GRIS }}>{eur(p.previsto)}</span>
                <span><CosteReal partida={p} onGuardar={guardaPartida} /></span>
                <span style={{ color: p.real === null ? GRIS : p.real <= p.previsto + 0.5 ? VERDE : ROJO }}>{eur(gano)}</span>
              </div>
            </div>
          );
        })}
        {g.honorarios > 0 && <div className="ro-row ro-row--partida"><span>Honorarios de diseño</span><span>{eur(g.honorarios)}</span><span style={{ color: GRIS }}>—</span><span>—</span><span>{eur(g.honorarios)}</span></div>}
        {g.extras.map(x => (
          <div key={x.id} className="ro-row ro-row--partida">
            <span>{x.concepto}<span style={{ display: 'block', fontSize: 11, color: '#c9a46c' }}>extra</span></span>
            <span>{eur(x.venta)}</span>
            <span style={{ color: GRIS }}>—</span>
            <span>{eur(x.coste)} <button type="button" className="ap-btn-icon" onClick={() => borraExtra(x)} title="Borrar extra"><Trash2 size={12} /></button></span>
            <span style={{ color: x.venta - x.coste >= 0 ? VERDE : ROJO }}>{eur(x.venta - x.coste)}</span>
          </div>
        ))}
      </div>

      <form onSubmit={anadeExtra} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <input className="ap-field-input" value={concepto} onChange={e => setConcepto(e.target.value)} placeholder="Extra que no estaba en el presupuesto" style={{ flex: 2, minWidth: 200 }} />
        <input className="ap-field-input" inputMode="decimal" value={coste} onChange={e => setCoste(e.target.value)} placeholder="Me cuesta" style={{ maxWidth: 110 }} />
        <input className="ap-field-input" inputMode="decimal" value={venta} onChange={e => setVenta(e.target.value)} placeholder="Cobro (si cobro)" style={{ maxWidth: 140 }} />
        <button type="submit" className="ap-btn ap-btn-ghost ap-btn-sm"><Plus size={13} /> Añadir extra</button>
      </form>
      {error && <p style={{ color: ROJO, fontSize: 12, marginTop: 6 }}>{error}</p>}
      </>}
    </div>
  );
}
