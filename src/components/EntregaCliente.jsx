import { useEffect, useState } from 'react';
import api from '../services/api';

// «Entrega al cliente»: todo lo que hace falta para presentar el proyecto en su portal, en una sola ventana (renders → planos → activar)
// y, al lado, la distribución que recibe el cliente en modo edición (fichas, fotos, renders, zonas y ocultar).
const ORO = '#c9a46c';
const b = { background: '#2c2824', color: '#fff', border: '1px solid #4a443f', borderRadius: 8, padding: '8px 14px', cursor: 'pointer', fontSize: 13 };
const paso = { borderTop: '1px solid #3a352f', paddingTop: 16, marginTop: 16 };
const titulo = (n, t, hecho) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, fontWeight: 600, fontSize: 15 }}>
    <span style={{ width: 24, height: 24, borderRadius: '50%', background: hecho ? '#2f7d4f' : '#3a352f', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>{hecho ? '✓' : n}</span>{t}
  </div>
);

export default function EntregaCliente({ id, onCerrar }) {
  const [d, setD] = useState(null), [ocupado, setOcupado] = useState(''), [error, setError] = useState(''), [copiado, setCopiado] = useState(false);
  const carga = () => api.get('/medicion/' + id + '/entrega').then(r => setD(r.data)).catch(() => setError('No se pudo cargar. Cierra y vuelve a abrir.'));
  useEffect(() => { carga(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // la distribución va incrustada en modo edición y guarda sola; el resumen se vuelve a pedir cada poco para reflejar lo que se cambie en ella
  const [firma, setFirma] = useState(''), [sinDist, setSinDist] = useState(false);
  const [ancha, setAncha] = useState(() => window.matchMedia('(min-width: 1000px)').matches);
  useEffect(() => { const q = window.matchMedia('(min-width: 1000px)'), h = () => setAncha(q.matches); q.addEventListener('change', h); return () => q.removeEventListener('change', h); }, []);
  useEffect(() => {
    let vivo = true;
    api.get('/medicion/' + id + '/tour-firma').then(r => vivo && setFirma(r.data.firma)).catch(() => vivo && setSinDist(true));
    const t = setInterval(() => { if (!document.hidden) api.get('/medicion/' + id + '/entrega').then(r => vivo && setD(r.data)).catch(() => {}); }, 8000);
    return () => { vivo = false; clearInterval(t); };
  }, [id]);
  const urlDist = firma ? '/maqueta-ligera/' + encodeURIComponent(id) + '/' + firma + '?editar=1' : '';
  const haz = async (que, fn, fallo) => { setOcupado(que); setError(''); try { await fn(); await carga(); } catch (e) { setError(e?.response?.data?.error || fallo); } setOcupado(''); };
  const marca = ids => haz('renders', () => api.put('/medicion/' + id + '/entrega-renders', { ids }), 'No se pudo cambiar el render.');
  const sube = (f) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setError('El PDF pasa de 20 MB. Comprímelo y vuelve a subirlo.'); return; }
    haz('planos', () => { const fd = new FormData(); fd.append('file', f); fd.append('name', 'Planos · ' + f.name.replace(/\.[a-z0-9]+$/i, '')); fd.append('doc_type', 'plano'); return api.post('/client-projects/' + d.proyecto.id + '/documents', fd); }, 'No se pudo subir el PDF.');
  };
  const quitaPlano = p => window.confirm('¿Quitar «' + p.name + '» del proyecto?') && haz('planos', () => api.delete('/client-projects/' + d.proyecto.id + '/documents/' + p.id), 'No se pudo quitar.');
  const enlace = d?.proyecto ? window.location.origin + '/mi-proyecto?code=' + d.proyecto.code : '';
  const copia = async () => { try { await navigator.clipboard.writeText(enlace); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { window.prompt('Copia el enlace:', enlace); } };
  const puntos = d ? d.renders.filter(r => r.on).length + d.aMano : 0;

  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.65)', zIndex: 4000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(1700px, 100%)', height: '94vh', display: 'flex', flexDirection: ancha ? 'row' : 'column', overflowY: ancha ? 'hidden' : 'auto', background: '#211e1b', color: '#fff', borderRadius: 14, border: '1px solid #3a352f' }}>
        <div style={{ width: ancha ? 380 : '100%', flexShrink: 0, boxSizing: 'border-box', padding: 22, overflowY: ancha ? 'auto' : 'visible' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 18 }}>Entrega al cliente</strong>
          <button type="button" style={b} onClick={onCerrar}>Cerrar</button>
        </div>
        {error && <p style={{ color: '#ff9d8a', fontSize: 13, margin: '10px 0 0' }}>{error}</p>}
        {!d && !error && <p style={{ opacity: .6 }}>Cargando…</p>}
        {d && !d.proyecto && <p style={{ fontSize: 14, color: ORO }}>Este plano no está vinculado a ningún proyecto de cliente. Vincúlalo primero y vuelve aquí.</p>}
        {d?.proyecto && (
          <>
            <div style={paso}>
              {titulo(1, 'Renders en el 3D (' + puntos + ')', puntos > 0)}
              {d.renders.length > 0 ? (
                <>
                  <p style={{ fontSize: 13, opacity: .65, margin: '0 0 10px' }}>Toca los que quieras enseñar. Cada uno sale en el 3D desde donde lo hiciste.</p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 8, opacity: ocupado === 'renders' ? .5 : 1 }}>
                    {d.renders.map(r => (
                      <button key={r.id} type="button" disabled={!!ocupado} title={r.nombre} onClick={() => marca(d.renders.filter(x => (x.id === r.id ? !x.on : x.on)).map(x => x.id))} style={{ position: 'relative', padding: 0, border: '2px solid ' + (r.on ? ORO : 'transparent'), borderRadius: 8, overflow: 'hidden', cursor: 'pointer', background: '#111', aspectRatio: '4 / 3' }}>
                        <img src={r.url} alt={r.nombre} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: r.on ? 1 : .4 }} />
                        {r.on && <span style={{ position: 'absolute', top: 4, right: 4, background: ORO, color: '#1e1b18', borderRadius: '50%', width: 20, height: 20, fontSize: 12, fontWeight: 700, lineHeight: '20px' }}>✓</span>}
                      </button>
                    ))}
                  </div>
                </>
              ) : <p style={{ fontSize: 13, opacity: .65, margin: 0 }}>Los renders que hagas desde este 3D aparecerán aquí.</p>}
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                {d.renders.some(r => !r.on) && <button type="button" style={b} disabled={!!ocupado} onClick={() => marca(d.renders.map(r => r.id))}>Marcar todos</button>}
              </div>
              <p style={{ fontSize: 12, opacity: .6, margin: '8px 0 0' }}>¿Una imagen hecha fuera? Usa «+ Render» en la distribución y toca el suelo donde va.</p>
            </div>
            <div style={paso}>
              {titulo(2, 'Planos (PDF)', d.planos.length > 0)}
              {d.planos.map(p => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 6 }}>
                  <a href={p.url} target="_blank" rel="noopener noreferrer" style={{ color: '#fff', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</a>
                  <button type="button" style={{ ...b, padding: '4px 10px' }} disabled={!!ocupado} onClick={() => quitaPlano(p)}>Quitar</button>
                </div>
              ))}
              <label style={{ ...b, display: 'inline-block' }}>{ocupado === 'planos' ? 'Subiendo…' : '⬆ Subir el PDF de planos'}
                <input type="file" accept="application/pdf" disabled={!!ocupado} style={{ display: 'none' }} onChange={e => { sube(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </div>
            <div style={paso}>
              {titulo(3, 'Enseñárselo al cliente', d.activo)}
              <button type="button" disabled={!!ocupado} onClick={() => haz('activar', () => api.put('/medicion/' + id + '/ligera-portal', { activo: !d.activo }), 'No se pudo cambiar.')} style={{ ...b, width: '100%', padding: '12px 14px', fontSize: 14, fontWeight: 700, background: d.activo ? '#2f7d4f' : ORO, color: d.activo ? '#fff' : '#1e1b18', border: 0 }}>
                {d.activo ? '✓ Activado · pulsa para ocultarlo' : 'Activar en su portal'}
              </button>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button type="button" style={{ ...b, flex: 1 }} onClick={() => window.open(enlace + '&vista3d=1', '_blank')}>👁 Ver cómo queda</button>
                <button type="button" style={{ ...b, flex: 1 }} onClick={copia}>{copiado ? '✓ Copiado' : '🔗 Copiar enlace'}</button>
              </div>
            </div>
          </>
        )}
        </div>
        <div style={{ flex: ancha ? 1 : 'none', minWidth: 0, height: ancha ? 'auto' : '80vh', display: 'flex', flexDirection: 'column', borderLeft: ancha ? '1px solid #3a352f' : 0, borderTop: ancha ? 0 : '1px solid #3a352f' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>Distribución que ve el cliente</strong>
            <span style={{ fontSize: 12.5, opacity: .65, flex: 1, minWidth: 180 }}>Toca una máquina para cambiar su ficha o su foto, u ocultarla. Se guarda solo.</span>
            {urlDist && <button type="button" style={{ ...b, padding: '6px 12px' }} onClick={() => window.open(urlDist, '_blank')}>Abrir en grande ↗</button>}
          </div>
          {urlDist ? <iframe src={urlDist} title="Editar la distribución" style={{ flex: 1, minHeight: 0, width: '100%', border: 0, display: 'block', background: '#1b1815' }} />
            : <p style={{ padding: 16, margin: 0, fontSize: 13, opacity: .65 }}>{sinDist ? 'No se pudo abrir la distribución. Cierra y vuelve a abrir.' : 'Cargando la distribución…'}</p>}
        </div>
      </div>
    </div>
  );
}

// Resumen que se ve siempre en el panel «Presentar»: qué lleva la entrega, si está activada y un botón claro para editarla.
export function ResumenEntrega({ id, abierta, onAbrir }) {
  const [d, setD] = useState(null);
  useEffect(() => { if (!abierta) api.get('/medicion/' + id + '/entrega').then(r => setD(r.data)).catch(() => setD(null)); }, [id, abierta]);
  const puntos = d ? d.renders.filter(r => r.on).length + d.aMano : 0;
  const fila = (ok, txt, sub) => (
    <div onClick={onAbrir} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', cursor: 'pointer', borderTop: '1px solid #3a352f' }}>
      <span style={{ width: 18, height: 18, borderRadius: '50%', background: ok ? '#2f7d4f' : '#4a443f', fontSize: 11, lineHeight: '18px', textAlign: 'center', flexShrink: 0 }}>{ok ? '✓' : '–'}</span>
      <span style={{ flex: 1, fontSize: 12.5 }}>{txt}</span><span style={{ fontSize: 11.5, opacity: .6 }}>{sub}</span>
    </div>
  );
  return (
    <div style={{ border: '1px solid ' + ORO, borderRadius: 10, padding: 10, marginBottom: 10, background: 'rgba(201,164,108,0.08)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <strong style={{ fontSize: 14 }}>📦 Entrega al cliente</strong>
        {d?.proyecto && <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: d.activo ? '#2f7d4f' : '#5a4630', color: '#fff' }}>{d.activo ? 'Activada' : 'Sin activar'}</span>}
      </div>
      {d?.proyecto && (
        <>
          {fila(puntos > 0, 'Renders en el 3D', puntos + ' elegidos')}
          {fila(true, 'Distribución', 'fichas, fotos y ocultar')}
          {fila(d.planos.length > 0, 'Planos (PDF)', d.planos.length > 0 ? d.planos.length + ' subido' + (d.planos.length > 1 ? 's' : '') : 'falta subirlo')}
          {fila(d.activo, 'Visible en su portal', d.activo ? 'el cliente lo ve' : 'el cliente aún no lo ve')}
        </>
      )}
      {d && !d.proyecto && <p style={{ fontSize: 12, color: ORO, margin: '0 0 6px' }}>Este plano no está vinculado a un proyecto de cliente.</p>}
      <button type="button" onClick={onAbrir} style={{ ...b, width: '100%', marginTop: 8, background: ORO, color: '#1e1b18', fontWeight: 700, fontSize: 13.5, padding: '10px 14px' }}>✏️ Editar la entrega al cliente</button>
    </div>
  );
}
