import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { LazyImage } from '../components/LazyImage';
import { categoriaDe } from '../utils/categoriaProyecto';
import './ProjectGallery.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

function isEmbeddableVideo(url) {
  return /youtube\.com|youtu\.be|vimeo\.com/i.test(url || '');
}
function embedUrl(url) {
  const yt = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([\w-]+)/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
  const vm = url.match(/vimeo\.com\/(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return url;
}

function Reveal({ children, className = '' }) {
  const ref = useRef(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { threshold: 0.08 });
    io.observe(el); return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`pg-reveal${on ? ' is-in' : ''} ${className}`}>{children}</div>;
}

function ImageSection({ num, label, title, text, palette, images, offset, onOpen, wide }) {
  if (!images?.length && !text) return null;
  return (
    <Reveal className="pg-section">
      <div className="pg-section-head">
        <span className="pg-section-num">{num}</span>
        <p className="pg-section-label">{label}</p>
      </div>
      <h2 className="pg-section-title">{title}</h2>
      {text && <p className="pg-section-text">{text}</p>}
      {palette?.length > 0 && (
        <div className="pg-palette">
          {palette.map((hex, i) => <span key={i} className="pg-palette-dot" style={{ background: hex }} title={hex} />)}
        </div>
      )}
      {images?.length > 0 && (
        <div className={`pg-grid pg-ed${images.length % 2 === 0 ? ' pg-ed--even' : ''}`}>
          {images.map((src, i) => (
            <button
              key={i}
              className={`pg-thumb${i === 0 ? ' pg-thumb--big' : ''}`}
              onClick={() => onOpen(offset + i)}
              aria-label={`Ver imagen ${i + 1}`}
            >
              <LazyImage src={src} alt={`${label} · ${i + 1}`} />
            </button>
          ))}
        </div>
      )}
    </Reveal>
  );
}

const WA_ICON = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21h.004c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.85 9.85 0 0 0 12.04 2m0 1.67a8.2 8.2 0 0 1 5.83 2.42 8.2 8.2 0 0 1 2.42 5.82c0 4.55-3.7 8.25-8.25 8.25a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.4c0-4.55 3.7-8.24 8.24-8.24m-4.53 4.7c-.16 0-.42.06-.64.3-.22.24-.85.83-.85 2.03s.87 2.36.99 2.52c.12.17 1.7 2.6 4.13 3.64.58.25 1.03.4 1.38.5.58.19 1.11.16 1.53.1.47-.07 1.44-.59 1.64-1.15s.2-1.05.14-1.15c-.06-.1-.22-.16-.46-.28s-1.44-.71-1.66-.79-.39-.12-.55.12-.63.79-.78.96c-.14.16-.29.18-.53.06-.25-.12-1.03-.38-1.97-1.21-.73-.65-1.22-1.45-1.36-1.7-.14-.24-.01-.37.11-.5.11-.11.25-.28.37-.42.12-.14.16-.24.24-.4.08-.17.04-.31-.02-.43-.06-.12-.55-1.35-.76-1.84-.2-.48-.4-.42-.55-.42h-.14" /></svg>
);

const TESTIMONIOS = [
  { name: 'Antonio Raíllo', tag: 'Cómo se cuida a alguien de élite', src: '/testimonios/raillo.mp4', poster: '/testimonios/raillo.jpg' },
  { name: 'Ángel Juan', tag: 'Rehab by Ángel Juan', src: '/testimonios/angel-juan-resumen.mp4', poster: '/testimonios/angel-juan-resumen.jpg' },
  { name: 'Dani', tag: 'Medido al milímetro', src: '/testimonios/dani.mp4', poster: '/testimonios/dani.jpg' },
  { name: 'Andrea', tag: 'La excelencia', src: '/testimonios/andrea.mp4', poster: '/testimonios/andrea.jpg' },
  { name: 'David Esquivel', tag: 'Recomendado al 100%', src: '/testimonios/david.mp4', poster: '/testimonios/david.jpg' },
];

function TestimoniosStrip() {
  const [playing, setPlaying] = useState(null);
  return (
    <section className="pg-tst">
      <p className="pg-eyebrow">Lo que dicen nuestros clientes</p>
      <div className="pg-tst-grid">
        {TESTIMONIOS.map((t, i) => (
          <div key={t.name} className="pg-tst-card">
            {playing === i ? (
              <video src={t.src} poster={t.poster} controls autoPlay playsInline />
            ) : (
              <button type="button" onClick={() => setPlaying(i)} aria-label={`Reproducir testimonio de ${t.name}`}>
                <img src={t.poster} alt={t.name} loading="lazy" />
                <span className="pg-tst-play" aria-hidden="true">▶</span>
              </button>
            )}
            <p className="pg-tst-name">{t.name}</p>
            <p className="pg-tst-tag">{t.tag}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ProjectGallery() {
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [others, setOthers] = useState([]);

  useEffect(() => {
    setLoading(true);
    fetch(`${API_URL}/client-projects/public/portfolio/${projectId}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(d => setProject(d.project || null))
      .catch(() => setProject(null))
      .finally(() => setLoading(false));
  }, [projectId]);

  useEffect(() => {
    fetch(`${API_URL}/client-projects/public/portfolio`).then(r => (r.ok ? r.json() : Promise.reject())).then(d => setOthers(d.projects || [])).catch(() => setOthers([]));
  }, []);

  const allImages = useMemo(() => {
    if (!project) return [];
    return [...(project.before_photos || []), ...(project.moodboard_images || []), ...(project.result_images || [])];
  }, [project]);

  if (loading) return (
    <div className="pg-not-found">
      
      <Navbar />
      <div className="pg-not-found-body"><p style={{color:'rgba(255,255,255,0.35)'}}>Cargando...</p></div>
    </div>
  );

  if (!project) {
    return (
      <div className="pg-not-found">
        
        <Navbar />
        <div className="pg-not-found-body">
          <h2>Proyecto no encontrado</h2>
          <Link to="/proyectos" className="pg-back-btn">Ver todos los proyectos</Link>
        </div>
      </div>
    );
  }

  const openLightbox = (index) => setLightboxIndex(index);
  const closeLightbox = () => setLightboxIndex(null);
  const prev = () => setLightboxIndex((i) => (i - 1 + allImages.length) % allImages.length);
  const next = () => setLightboxIndex((i) => (i + 1) % allImages.length);

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowLeft') prev();
    if (e.key === 'ArrowRight') next();
    if (e.key === 'Escape') closeLightbox();
  };

  const waLink = `https://wa.me/34673274303?text=${encodeURIComponent(`Hola Víctor, he visto el proyecto "${project.title}" y quiero algo así`)}`;
  const miCat = categoriaDe(others.find(o => o.slug === project.slug) || { slug: project.slug, title: project.title });
  const related = others.filter(o => o.slug !== project.slug && o.cover_url && categoriaDe(o) === miCat).slice(0, 3);
  // Proyecto solo con renders (sin fotos del antes ni texto de resultado): se cuenta como diseño 3D, no como obra terminada.
  const soloRenders = project.kind !== 'legacy' && !(project.before_photos?.length) && !project.result_text;
  let n = 0; const num = (has) => (has ? String(++n).padStart(2, '0') : '');
    const beforeCount = project.before_photos?.length || 0;
  const moodboardCount = project.moodboard_images?.length || 0;

  return (
    <div className="pg-page">
      
      <Navbar />

      {project.cover_url ? (
        <div className="pg-hero">
          <LazyImage src={project.cover_url} alt={project.title} className="pg-hero-img" />
          <div className="pg-hero-scrim" />
          <Link to="/proyectos" className="pg-back pg-hero-back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Todos los proyectos
          </Link>
          <div className="pg-hero-content">
            <h1>{project.title}</h1>
            {project.m2 && <p className="pg-m2">{project.m2} m²</p>}
          </div>
        </div>
      ) : (
        <div className="pg-header pg-header--plain">
          <Link to="/proyectos" className="pg-back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Todos los proyectos
          </Link>
          <h1>{project.title}</h1>
        </div>
      )}

      {(project.concept || project.materials?.length > 0 || project.equipment?.length > 0) && (
        <Reveal className="pg-intro">
          <div className="pg-intro-left">
            <p className="pg-eyebrow">Sobre el proyecto</p>
            {project.concept && <p className="pg-intro-text">{(() => { const t = (project.concept || '').trim(); if (t.length <= 260) return t; const fr = t.match(/[^.!?]+[.!?]+/g) || [t]; let o = ''; for (const f of fr) { if ((o + f).length > 260) break; o += f; } return (o || t.slice(0, 257) + '…').trim(); })()}</p>}
          </div>
          <div className="pg-intro-right">
            {project.materials?.length > 0 && (
              <div><p className="pg-eyebrow">Materiales</p><p className="pg-facts-list">{project.materials.map(m => [m.brand, m.name].filter(Boolean).join(' ')).join(' · ')}</p></div>
            )}
            {project.equipment?.length > 0 && (
              <div><p className="pg-eyebrow">Equipamiento</p><p className="pg-facts-list">{project.equipment.map(m => [m.brand, m.name].filter(Boolean).join(' ')).join(' · ')}</p></div>
            )}
          </div>
        </Reveal>
      )}

      <main className="pg-main">
        {allImages.length > 0 && (
          <Reveal className="pg-gallery">
            <div className={`pg-grid pg-ed${allImages.length % 2 === 0 ? ' pg-ed--even' : ''}`}>
              {allImages.map((src, i) => (
                <button key={i} className="pg-thumb" onClick={() => openLightbox(i)} aria-label={`Ver imagen ${i + 1}`}>
                  <LazyImage src={src} alt={`${project.title} · ${i + 1}`} />
                </button>
              ))}
            </div>
          </Reveal>
        )}

        {project.plano_url && (
          <section className="pg-plano">
            <div className="pg-plano-head">
              <div>
                <p className="pg-eyebrow">Plano y medidas</p>
                <h2>Así se distribuye</h2>
              </div>
              <a href={project.plano_url} target="_blank" rel="noopener noreferrer" className="pg-plano-btn">Abrir plano en PDF ↗</a>
            </div>
            <iframe src={`${project.plano_url}#view=FitH&toolbar=0`} title={`Plano de ${project.title}`} loading="lazy" />
          </section>
        )}

        {related.length >= 2 && (
          <section className="pg-more">
            <p className="pg-eyebrow">Otros proyectos</p>
            <div className="pg-related">
              {related.map(o => (
                <Link key={o.slug} to={`/proyecto/${o.slug}`} className="pg-rel-card">
                  <span className="pg-rel-img"><LazyImage src={o.cover_url} alt={o.title} /></span>
                  <span className="pg-rel-cap"><b>{o.title}</b><i>{{ home: 'Home gym', comercial: 'Gimnasio comercial', otros: 'Proyecto' }[miCat]}</i><em aria-hidden="true">↗</em></span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {project.testimonial_video_url && (
          <section className="pg-section">
            <div className="pg-video">
              {isEmbeddableVideo(project.testimonial_video_url) ? (
                <iframe src={embedUrl(project.testimonial_video_url)} title="Testimonio del cliente" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
              ) : (
                <video src={project.testimonial_video_url} controls playsInline />
              )}
            </div>
          </section>
        )}

        <TestimoniosStrip />

        <section className="pg-cta">
          <p className="pg-cta-title">¿Te imaginas el tuyo?</p>
          <a href={waLink} target="_blank" rel="noopener noreferrer" className="pg-cta-btn">{WA_ICON}Hablemos por WhatsApp</a>
        </section>
      </main>

      <Footer />

      {lightboxIndex !== null && (
        <div
          className="pg-lightbox"
          onClick={closeLightbox}
          onKeyDown={handleKeyDown}
          tabIndex={0}
          role="dialog"
          aria-modal="true"
        >
          <button className="pg-lb-close" onClick={closeLightbox} aria-label="Cerrar">✕</button>

          <button
            className="pg-lb-arrow pg-lb-arrow--prev"
            onClick={(e) => { e.stopPropagation(); prev(); }}
            aria-label="Anterior"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          <div className="pg-lb-img-wrap" onClick={(e) => e.stopPropagation()}>
            <img
              src={allImages[lightboxIndex]}
              alt={`${project.title} · ${lightboxIndex + 1}`}
              className="pg-lb-img"
            />
          </div>

          <button
            className="pg-lb-arrow pg-lb-arrow--next"
            onClick={(e) => { e.stopPropagation(); next(); }}
            aria-label="Siguiente"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          <span className="pg-lb-counter">
            {lightboxIndex + 1} / {allImages.length}
          </span>
        </div>
      )}
    </div>
  );
}
