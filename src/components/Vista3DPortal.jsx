import { useEffect, useState } from 'react';

// La entrega del proyecto en el portal: el 3D como primera pantalla y debajo planos y renders.
// En prueba: solo sale si el enlace lleva &vista3d=1.
const API = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
export const PRUEBA_3D = () => new URLSearchParams(window.location.search).has('vista3d');

const ORO = '#c9a46c';
const rotulo = { fontSize: '.72rem', letterSpacing: '.3em', textTransform: 'uppercase', color: ORO, margin: '0 0 18px', textAlign: 'center' };
const boton = { background: ORO, color: '#1e1b18', fontWeight: 700, borderRadius: 999, padding: '13px 30px', fontSize: '.9rem' };
const rejilla = { display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' };

// Lo que ya se le ha subido al proyecto: planos (imágenes y PDF) y renders, sin repetidos
function material(project) {
  const caps = project?.historia?.capitulos || [], vistos = new Set();
  const nuevo = u => u && !vistos.has(u) && vistos.add(u);
  const planos = [];
  const hp = project?.historia?.plano; if (nuevo(hp?.imagen_url)) planos.push({ img: hp.imagen_url, nombre: 'Distribución' });
  caps.forEach(c => (c.bloques || []).filter(b => b.tipo === 'plano').forEach(b => { if (nuevo(b.imagen_url)) planos.push({ img: b.imagen_url, nombre: b.titulo || 'Plano' }); }));
  const archivos = [];
  (project?.documents || []).filter(d => d.doc_type === 'plano').forEach(d => { if (nuevo(d.url)) archivos.push({ url: d.url, nombre: d.name || 'Plano' }); });
  (project?.categories || []).flatMap(c => c.items || []).filter(i => i.type === 'documento').forEach(i => { if (nuevo(i.file_url)) archivos.push({ url: i.file_url, nombre: i.title || i.name || 'Documento' }); });
  (project?.historia?.entregables || []).forEach(d => { if (nuevo(d.archivo_url)) archivos.push({ url: d.archivo_url, nombre: d.nombre || 'Plano' }); });
  const renders = [];
  caps.forEach(c => [c.render_url, ...(c.bloques || []).filter(b => b.tipo === 'render').map(b => b.imagen_url)].forEach(u => { if (nuevo(u)) renders.push({ img: u, nombre: c.titulo || '' }); }));
  [...(project?.renders || []), ...(project?.categories || []).flatMap(c => c.renders || [])].forEach(r => { if (nuevo(r.url)) renders.push({ img: r.url, nombre: r.name || '' }); });
  return { planos, archivos, renders };
}

export default function Vista3DPortal({ code, project }) {
  const [ruta, setRuta] = useState(''), [activa, setActiva] = useState(false), [grande, setGrande] = useState('');
  useEffect(() => {
    if (!code || !PRUEBA_3D()) return;
    fetch(API + '/tour-publico/portal/' + encodeURIComponent(code) + '/vista3d').then(r => (r.ok ? r.json() : null)).then(j => setRuta(j?.ruta || '')).catch(() => {});
  }, [code]);
  if (!ruta) return null;
  const { planos, archivos, renders } = material(project);
  const bajar = () => document.getElementById('sp-entrega')?.scrollIntoView({ behavior: 'smooth' });
  return (
    <div style={{ background: '#1b1815', color: '#fff', position: 'relative', zIndex: 1000 }}>
      <section id="sp-3d" style={{ height: '100svh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <iframe src={ruta} title="Tu proyecto en 3D" style={{ width: '100%', height: '100%', border: 0, display: 'block' }} />
          {/* hasta que se pulsa, deslizar la página no queda atrapado en el 3D */}
          {!activa && (
            <button type="button" onClick={() => setActiva(true)} style={{ position: 'absolute', inset: 0, width: '100%', border: 0, cursor: 'pointer', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ ...boton, boxShadow: '0 8px 30px rgba(0,0,0,.45)' }}>Explorar en 3D</span>
            </button>
          )}
        </div>
        <button type="button" onClick={bajar} style={{ background: 'none', border: 0, borderTop: '1px solid rgba(255,255,255,.1)', color: 'rgba(255,255,255,.8)', padding: '14px 0', fontSize: '.72rem', letterSpacing: '.25em', textTransform: 'uppercase', cursor: 'pointer' }}>
          Planos y renders ↓
        </button>
      </section>
      <div id="sp-entrega" style={{ maxWidth: 1200, margin: '0 auto', padding: '48px 16px 64px' }}>
        {(planos.length > 0 || archivos.length > 0) && (
          <section style={{ marginBottom: 56 }}>
            <p style={rotulo}>Planos</p>
            <div style={rejilla}>
              {planos.map(p => (
                <figure key={p.img} style={{ margin: 0, background: '#fff', borderRadius: 14, overflow: 'hidden', cursor: 'zoom-in' }} onClick={() => setGrande(p.img)}>
                  <img src={p.img} alt={p.nombre} loading="lazy" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'contain', display: 'block' }} />
                  <figcaption style={{ color: '#1e1b18', fontSize: '.8rem', padding: '8px 12px' }}>{p.nombre}</figcaption>
                </figure>
              ))}
            </div>
            {archivos.map(a => <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 12, padding: '14px 16px', border: '1px solid rgba(255,255,255,.16)', borderRadius: 12, color: '#fff', textDecoration: 'none', fontSize: '.88rem' }}><span>{a.nombre}</span><span style={{ color: ORO }}>Abrir ↗</span></a>)}
          </section>
        )}
        {!planos.length && !archivos.length && !renders.length && <p style={{ textAlign: 'center', color: 'rgba(255,255,255,.55)', fontSize: '.9rem', margin: 0 }}>Aquí aparecerán tus planos y renders en cuanto se suban al proyecto.</p>}
        {renders.length > 0 && (
          <section>
            <p style={rotulo}>Renders</p>
            <div style={rejilla}>
              {renders.map(r => <img key={r.img} src={r.img} alt={r.nombre} loading="lazy" onClick={() => setGrande(r.img)} style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', borderRadius: 14, cursor: 'zoom-in', display: 'block' }} />)}
            </div>
          </section>
        )}
      </div>
      {grande && <div onClick={() => setGrande('')} style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,.93)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, cursor: 'zoom-out' }}><img src={grande} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /></div>}
    </div>
  );
}
