import { useEffect, useState } from 'react';

// Galería de renders a pantalla completa: ver en grande y elegir varios para eliminarlos de una vez.
export default function GaleriaGrande({ renders, enDistribucion, onVer, onBorrar, onCerrar, ampliado }) {
  const [sel, setSel] = useState(() => new Set());
  const [borrando, setBorrando] = useState(false);
  useEffect(() => {
    const k = e => { if (e.key === 'Escape' && !ampliado) onCerrar(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCerrar, ampliado]);
  const elegidos = renders.filter(r => sel.has(r.id));
  const alterna = id => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const borrar = async () => {
    const pub = elegidos.filter(enDistribucion).length;
    const texto = '¿Eliminar ' + elegidos.length + (elegidos.length === 1 ? ' imagen' : ' imágenes') + ' de la galería? No se puede deshacer.'
      + (pub ? '\n\nOjo: ' + pub + (pub === 1 ? ' está' : ' están') + ' publicada(s) en la distribución del cliente y dejarán de verse.' : '');
    if (!window.confirm(texto)) return;
    setBorrando(true);
    if (await onBorrar(elegidos.map(r => r.id))) setSel(new Set());
    setBorrando(false);
  };
  const boton = { border: 0, borderRadius: 6, padding: '8px 14px', background: '#3a3a3a', color: '#fff', cursor: 'pointer', fontSize: 13 };
  const todos = renders.length > 0 && elegidos.length === renders.length;
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 9, background: '#161616', color: '#fff', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid #333' }}>
        <span style={{ flex: 1, fontWeight: 700, fontSize: 15 }}>Galería · {renders.length}{elegidos.length ? ' · ' + elegidos.length + ' elegidas' : ''}</span>
        <button style={boton} disabled={!renders.length} onClick={() => setSel(todos ? new Set() : new Set(renders.map(r => r.id)))}>{todos ? 'Quitar selección' : 'Seleccionar todo'}</button>
        <button style={{ ...boton, background: '#8a2f2f', opacity: elegidos.length ? 1 : 0.4 }} disabled={!elegidos.length || borrando} onClick={borrar}>{borrando ? 'Eliminando…' : 'Eliminar' + (elegidos.length ? ' (' + elegidos.length + ')' : '')}</button>
        <button style={boton} onClick={onCerrar}>✕ Cerrar</button>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 14, alignContent: 'start' }}>
        {renders.map(r => {
          const marcado = sel.has(r.id);
          return (
            <div key={r.id} onClick={() => alterna(r.id)} style={{ position: 'relative', cursor: 'pointer', borderRadius: 8, overflow: 'hidden', background: '#222', outline: marcado ? '3px solid #d9a24a' : '1px solid #333', outlineOffset: marcado ? 0 : -1 }}>
              <img src={r.thumb} alt={r.nombre} loading="lazy" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block', opacity: marcado ? 0.75 : 1 }} />
              <input type="checkbox" checked={marcado} readOnly aria-label={'Seleccionar ' + r.nombre} style={{ position: 'absolute', top: 8, left: 8, width: 20, height: 20, accentColor: '#d9a24a', pointerEvents: 'none' }} />
              <button onClick={e => { e.stopPropagation(); onVer(r); }} title="Ver en grande" style={{ ...boton, position: 'absolute', top: 6, right: 6, padding: '4px 9px', background: 'rgba(0,0,0,0.65)' }}>🔍</button>
              <div style={{ padding: '6px 9px', fontSize: 12, display: 'flex', gap: 6 }}>
                <span style={{ flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{r.nombre}</span>
                {enDistribucion(r) && <span title="En la distribución del cliente">📌</span>}
                <span style={{ opacity: 0.5 }}>{r.tipo === '360' ? '360°' : ''}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
