import { useEffect, useState } from 'react';
import { descargarPortal, tokensSesion } from './PortalPermisos';

// La entrega del proyecto en el portal: portada → el 3D (donde se tocan los puntos y salen los renders) → panel de descargas.
// Se activa por proyecto desde el editor 3D («Entrega al cliente»); mientras está activada sustituye al portal de siempre.
// Con &vista3d=1 en el enlace se puede ver antes de activarla.
const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
const ORO = '#c9a46c', FONDO = '#1b1815';
const boton = { background: ORO, color: '#1e1b18', fontWeight: 700, borderRadius: 999, padding: '13px 30px', fontSize: '.9rem', border: 0, cursor: 'pointer', boxShadow: '0 8px 30px rgba(0,0,0,.45)' };
const rotulo = { fontSize: '.72rem', letterSpacing: '.3em', textTransform: 'uppercase', color: ORO };

function portadaDe(project) {
  const caps = project?.historia?.capitulos || [];
  return project?.cover_image_url || caps.find(c => c.render_url)?.render_url || caps.flatMap(c => c.bloques || []).find(b => b.tipo === 'render' && b.imagen_url)?.imagen_url || project?.renders?.[0]?.url || '';
}

function Descargas({ code, project, datos }) {
  const [ocupado, setOcupado] = useState(''), sesion = tokensSesion().length > 0;
  const mood = (project?.moodboard?.images || []).map(i => i.url), portada = portadaDe(project);
  const paleta = (project?.moodboard?.palette || []).map(c => (typeof c === 'string' ? c : c?.hex || c?.color)).filter(Boolean);
  const piezas = [
    ...datos.planos.map(p => ({ id: p.id, titulo: p.nombre, texto: 'Planos para construir y pedir precio', archivo: 'documento/' + p.id, tipo: 'PDF', planos: true })),
    datos.moodboard && { id: 'mood', titulo: 'Moodboard', texto: 'Las referencias que guían el diseño', archivo: 'moodboard.pdf', tipo: 'PDF', img: mood[0] },
    datos.estilo && { id: 'estilo', titulo: 'Guía de estilo', texto: 'Estilo, colores y materiales', archivo: 'guia-estilo.pdf', tipo: 'PDF', img: mood[1] || mood[0] || portada, paleta },
    datos.renders && { id: 'renders', titulo: 'Renders', texto: 'Todas las imágenes en alta', archivo: 'renders.zip', tipo: 'ZIP', img: portada },
  ].filter(Boolean);
  if (!piezas.length) return null;
  const baja = async (p) => {
    if (!sesion) { window.location.href = '/cliente'; return; }
    setOcupado(p.id);
    try { await descargarPortal(code, p.archivo); } catch (e) { window.alert(e.message); }
    setOcupado('');
  };
  return (
    <section id="sp-descargas" style={{ minHeight: '70svh', padding: '80px 20px', boxSizing: 'border-box' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <p style={{ ...rotulo, textAlign: 'center', margin: '0 0 12px' }}>Tus descargas</p>
        <h2 style={{ textAlign: 'center', fontWeight: 300, fontSize: 'clamp(1.7rem, 5vw, 2.6rem)', margin: '0 0 40px', color: '#fff' }}>Llévate tu proyecto</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, justifyContent: 'center' }}>
          {piezas.map(p => (
            <button key={p.id} type="button" onClick={() => baja(p)} disabled={!!ocupado} style={{ flex: '1 1 230px', maxWidth: 260, textAlign: 'left', padding: 0, background: '#26221e', border: '1px solid rgba(255,255,255,.1)', borderRadius: 14, overflow: 'hidden', cursor: 'pointer', color: '#fff', display: 'flex', flexDirection: 'column' }}>
              <div style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', background: '#14120f' }}>
                {p.planos ? (
                  <div style={{ position: 'absolute', inset: '14% 12%', background: '#f4f0ea', borderRadius: 3, boxShadow: '0 14px 30px rgba(0,0,0,.45)' }}>
                    <svg viewBox="0 0 200 140" width="100%" height="100%" fill="none" stroke="#3a352f" aria-hidden="true">
                      <path d="M22 20h156v92H22z" strokeWidth="4" /><path d="M22 70h52M74 70v42M126 20v38h52" strokeWidth="2.5" />
                      <path d="M40 30h24v14H40zM88 30h24v14H88zM92 84h66v14H92z" strokeWidth="1.2" /><path d="M22 126h156M22 122v8M178 122v8" strokeWidth="1" />
                    </svg>
                  </div>
                ) : p.img && <img src={p.img} alt="" loading="lazy" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
                {p.paleta?.length > 0 && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, display: 'flex', height: 14 }}>{p.paleta.slice(0, 6).map(c => <i key={c} style={{ flex: 1, background: c }} />)}</div>}
              </div>
              <div style={{ padding: '16px 18px 18px', flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong style={{ fontSize: '1.02rem', fontWeight: 600 }}>{p.titulo}</strong>
                <span style={{ fontSize: '.8rem', opacity: .65, flex: 1 }}>{p.texto}</span>
                <span style={{ fontSize: '.72rem', letterSpacing: '.18em', textTransform: 'uppercase', color: ORO, marginTop: 8 }}>{ocupado === p.id ? 'Preparando…' : '⬇ Descargar · ' + p.tipo}</span>
              </div>
            </button>
          ))}
        </div>
        {!sesion && <p style={{ textAlign: 'center', color: 'rgba(255,255,255,.55)', fontSize: '.82rem', marginTop: 28 }}>Para descargar, <a href="/cliente" style={{ color: ORO }}>entra con tu usuario</a>.</p>}
      </div>
    </section>
  );
}

function Entrega({ code, project, datos }) {
  const [activa, setActiva] = useState(false);
  const portada = portadaDe(project);
  const ir = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  return (
    <div style={{ background: FONDO, color: '#fff', minHeight: '100svh' }}>
      <section style={{ height: '100svh', position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center', textAlign: 'center', padding: '28px 20px 34px', boxSizing: 'border-box', overflow: 'hidden' }}>
        {portada && <img src={portada} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
        <div style={{ position: 'absolute', inset: 0, background: portada ? 'linear-gradient(rgba(20,17,14,.6), rgba(20,17,14,.2) 40%, rgba(20,17,14,.92))' : 'radial-gradient(120% 90% at 50% 0%, #38322c, #1b1815 70%)' }} />
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/iconoNegro.svg" alt="" style={{ height: 26, filter: 'brightness(0) invert(1)' }} />
          <span style={{ ...rotulo, color: '#fff', fontWeight: 700 }}>Ranuse Design</span>
        </div>
        <div style={{ position: 'relative', maxWidth: 820 }}>
          <p style={{ ...rotulo, margin: '0 0 14px' }}>Tu proyecto</p>
          <h1 style={{ margin: 0, fontWeight: 300, fontSize: 'clamp(2.2rem, 8vw, 4.6rem)', lineHeight: 1.05, color: '#fff' }}>{project?.project_name}</h1>
          {project?.client_name && <p style={{ margin: '14px 0 30px', opacity: .75, fontSize: '.95rem' }}>Diseñado para {project.client_name}</p>}
          <button type="button" style={boton} onClick={() => ir('sp-3d')}>Entrar en tu espacio ↓</button>
        </div>
      </section>
      <section id="sp-3d" style={{ height: '100svh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <iframe src={datos.ruta} title="Tu proyecto en 3D" style={{ width: '100%', height: '100%', border: 0, display: 'block' }} />
          {/* hasta que se pulsa, deslizar la página no queda atrapado en el 3D */}
          {!activa && (
            <button type="button" onClick={() => setActiva(true)} style={{ position: 'absolute', inset: 0, width: '100%', border: 0, cursor: 'pointer', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={boton}>Explorar en 3D</span>
            </button>
          )}
        </div>
        <button type="button" onClick={() => ir('sp-descargas')} style={{ background: 'none', border: 0, borderTop: '1px solid rgba(255,255,255,.1)', color: 'rgba(255,255,255,.82)', fontSize: '.72rem', letterSpacing: '.22em', textTransform: 'uppercase', cursor: 'pointer', padding: '16px 12px' }}>⬇ Descargas</button>
      </section>
      <Descargas code={code} project={project} datos={datos.descargas} />
    </div>
  );
}

// Envuelve el portal de siempre: si el proyecto tiene la entrega 3D activada se enseña esta en su lugar
export default function Vista3DPortal({ code, project, children }) {
  const [datos, setDatos] = useState(null);
  useEffect(() => {
    let vivo = true;
    const prueba = new URLSearchParams(window.location.search).has('vista3d') ? '?prueba=1' : '';
    const corte = new AbortController(), t = setTimeout(() => corte.abort(), 8000);
    fetch(API + '/tour-publico/portal/' + encodeURIComponent(code) + '/vista3d' + prueba, { signal: corte.signal })
      .then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(j => { clearTimeout(t); if (vivo) setDatos(j?.ruta && j.descargas ? j : {}); });
    return () => { vivo = false; clearTimeout(t); };
  }, [code]);
  if (!datos) return <div style={{ position: 'fixed', inset: 0, background: FONDO }} />;
  return datos.ruta ? <Entrega code={code} project={project} datos={datos} /> : children;
}
