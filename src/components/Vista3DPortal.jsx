import { useEffect, useState } from 'react';

// La entrega del proyecto en el portal: portada → el 3D (donde se tocan los puntos y salen los renders) → botón con los planos.
// Se activa por proyecto desde el editor 3D («Enseñar el 3D al cliente»). Con &vista3d=1 en el enlace se puede ver antes de activarlo.
const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
const ORO = '#c9a46c';
const boton = { background: ORO, color: '#1e1b18', fontWeight: 700, borderRadius: 999, padding: '13px 30px', fontSize: '.9rem', border: 0, cursor: 'pointer', textDecoration: 'none', boxShadow: '0 8px 30px rgba(0,0,0,.45)' };
const enlace = { background: 'none', border: 0, color: 'rgba(255,255,255,.82)', fontSize: '.72rem', letterSpacing: '.22em', textTransform: 'uppercase', cursor: 'pointer', padding: '8px 4px', textDecoration: 'none' };

// El documento de planos que se haya subido al proyecto (el más reciente primero)
function planosDe(project) {
  const docs = [
    ...(project?.documents || []).filter(d => d.doc_type === 'plano' || /plano/i.test(d.name || '')),
    ...(project?.categories || []).flatMap(c => c.items || []).filter(i => i.type === 'documento' && /plano/i.test(i.title || i.name || '')).map(i => ({ url: i.file_url, name: i.title || i.name, created_at: i.created_at })),
    ...(project?.historia?.entregables || []).map(d => ({ url: d.archivo_url, name: d.nombre, created_at: d.created_at })),
  ].filter(d => d.url);
  return [...new Map(docs.map(d => [d.url, d])).values()].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}
function portadaDe(project) {
  const caps = project?.historia?.capitulos || [];
  return project?.cover_image_url || caps.find(c => c.render_url)?.render_url || caps.flatMap(c => c.bloques || []).find(b => b.tipo === 'render' && b.imagen_url)?.imagen_url || project?.renders?.[0]?.url || '';
}

export default function Vista3DPortal({ code, project }) {
  const [ruta, setRuta] = useState(''), [hayPlanos, setHayPlanos] = useState(false), [activa, setActiva] = useState(false), [lista, setLista] = useState(false);
  useEffect(() => {
    if (!code) return;
    const prueba = new URLSearchParams(window.location.search).has('vista3d') ? '?prueba=1' : '';
    fetch(API + '/tour-publico/portal/' + encodeURIComponent(code) + '/vista3d' + prueba).then(r => (r.ok ? r.json() : null)).then(j => { setRuta(j?.ruta || ''); setHayPlanos(!!j?.hayPlanos); }).catch(() => {});
  }, [code]);
  if (!ruta) return null;
  const planos = planosDe(project), portada = portadaDe(project);
  const ir = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  return (
    <div style={{ background: '#1b1815', color: '#fff', position: 'relative', zIndex: 1000 }}>
      <section style={{ height: '100svh', position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center', textAlign: 'center', padding: '28px 20px 34px', boxSizing: 'border-box', overflow: 'hidden' }}>
        {portada && <img src={portada} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
        <div style={{ position: 'absolute', inset: 0, background: portada ? 'linear-gradient(rgba(20,17,14,.6), rgba(20,17,14,.2) 40%, rgba(20,17,14,.92))' : 'radial-gradient(120% 90% at 50% 0%, #38322c, #1b1815 70%)' }} />
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/iconoNegro.svg" alt="" style={{ height: 26, filter: 'brightness(0) invert(1)' }} />
          <span style={{ fontSize: '.72rem', letterSpacing: '.3em', textTransform: 'uppercase', fontWeight: 700 }}>Ranuse Design</span>
        </div>
        <div style={{ position: 'relative', maxWidth: 820 }}>
          <p style={{ fontSize: '.72rem', letterSpacing: '.3em', textTransform: 'uppercase', color: ORO, margin: '0 0 14px' }}>Tu proyecto</p>
          <h1 style={{ margin: 0, fontWeight: 300, fontSize: 'clamp(2.2rem, 8vw, 4.6rem)', lineHeight: 1.05 }}>{project?.project_name}</h1>
          {project?.client_name && <p style={{ margin: '14px 0 30px', opacity: .75, fontSize: '.95rem' }}>Diseñado para {project.client_name}</p>}
          <button type="button" style={boton} onClick={() => ir('sp-3d')}>Entrar en tu espacio ↓</button>
        </div>
      </section>
      <section id="sp-3d" style={{ height: '100svh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <iframe src={ruta} title="Tu proyecto en 3D" style={{ width: '100%', height: '100%', border: 0, display: 'block' }} />
          {/* hasta que se pulsa, deslizar la página no queda atrapado en el 3D */}
          {!activa && (
            <button type="button" onClick={() => setActiva(true)} style={{ position: 'absolute', inset: 0, width: '100%', border: 0, cursor: 'pointer', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={boton}>Explorar en 3D</span>
            </button>
          )}
        </div>
        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 22, padding: '10px 12px', borderTop: '1px solid rgba(255,255,255,.1)' }}>
          {planos.length === 1 && <a href={planos[0].url} target="_blank" rel="noopener noreferrer" style={{ ...boton, padding: '10px 22px', fontSize: '.8rem', boxShadow: 'none' }}>⬇ Descargar planos</a>}
          {planos.length > 1 && <button type="button" onClick={() => setLista(v => !v)} style={{ ...boton, padding: '10px 22px', fontSize: '.8rem', boxShadow: 'none' }}>⬇ Descargar planos</button>}
          {!planos.length && hayPlanos && <a href="/cliente" style={{ ...boton, padding: '10px 22px', fontSize: '.8rem', boxShadow: 'none' }}>⬇ Descargar planos</a>}
          <button type="button" onClick={() => ir('sp-mas')} style={enlace}>Ver más ↓</button>
          {lista && (
            <div style={{ position: 'absolute', bottom: '100%', left: 12, right: 12, margin: '0 auto', maxWidth: 420, background: '#1b1815', border: '1px solid rgba(255,255,255,.18)', borderRadius: 14, padding: 6 }}>
              {planos.map(p => <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', padding: '11px 12px', color: '#fff', textDecoration: 'none', fontSize: '.85rem' }}>{p.name || 'Planos'} <span style={{ color: ORO }}>↗</span></a>)}
            </div>
          )}
        </div>
      </section>
      <div id="sp-mas" />
    </div>
  );
}
