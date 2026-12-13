import { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { categoriaDe } from '../utils/categoriaProyecto';
import './Landing.css';
import './LandingRn.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
const WA_LINK = 'https://api.whatsapp.com/message/XSSED6I72WM3P1?autoload=1&app_absent=0';

// ── Animaciones ─────────────────────────────────────────────────────
const ease = [0.22, 1, 0.36, 1];
const fadeUp = { hidden: { opacity: 0, y: 40 }, visible: { opacity: 1, y: 0, transition: { duration: 0.8, ease } } };
const stagger = { hidden: {}, visible: { transition: { staggerChildren: 0.1 } } };
const vp = { once: true, amount: 0.15 };

// ── Datos (edita aquí) ──────────────────────────────────────────────
const heroSlides = [
  '/web/raillo-1.jpg',
  '/web/np19-2.jpg',
  '/web/raillo-3.jpg',
  '/web/rl-1.jpg',
];



const services = [
  { title: 'Home gyms para deportistas de élite', text: 'Nuestra especialidad. Un gimnasio privado hecho a la medida de tu deporte, tu cuerpo y tu rutina.', img: '/web/raillo-1.jpg' },
  { title: 'Distribución por disciplina', text: 'Fuerza, funcional, boxeo, ciclismo, preparación específica: cada zona donde tiene que estar y con el espacio que necesita.', img: '/web/np19-1.jpg' },
  { title: 'Zona de recuperación', text: 'Regeneración y descanso integrados en el espacio. El descanso también es entrenamiento.', img: '/web/fam-2.jpg' },
  { title: 'Imagen y contenido', text: 'Un diseño pensado para grabar y comunicar: tu home gym transmite tu nivel y se ve increíble en cámara.', img: '/web/rl-1.jpg' },
  { title: 'Equipamiento y mobiliario', text: 'Te ayudamos a elegir máquinas, suelos, iluminación y acabados que rinden y duran.', img: '/web/raillo-2.jpg' },
  { title: 'Renders y planos técnicos', text: 'Imágenes realistas y planos de obra para decidir con seguridad antes de gastar.', img: '/web/np19-2.jpg' },
  { title: 'Tour 3D de tu espacio', text: 'Recorres tu home gym como si ya estuviera construido y lo ajustamos contigo.', img: '/web/javier-1.jpg' },
  { title: 'Obra llave en mano', text: 'Diseño, obra y coordinación completa hasta entregártelo listo para entrenar.', img: '/web/raillo-3.jpg' },
];


// Se usa solo si la API de proyectos no responde
const fallbackProjects = [
  { id: 'f1', title: 'A. Raillo Home Gym', description: 'Home gym para un jugador de Primera División', img: '/web/raillo-1.jpg' },
  { id: 'f2', title: 'NP 19 Home Gym', description: 'Home gym de alto rendimiento', img: '/web/np19-2.jpg' },
  { id: 'f3', title: 'RL Home Gym', description: 'Home gym privado', img: '/web/rl-1.jpg' },
  { id: 'f4', title: 'Entrenamiento y recuperación', description: 'Espacio de rendimiento y recuperación', img: '/web/javier-1.jpg' },
  { id: 'f5', title: 'Home gym familiar', description: 'Con zona de jacuzzi', img: '/web/fam-1.jpg' },
];

// Testimonios en vídeo: añade aquí los nuevos (src + poster)
const videoTestimonials = [
  { name: 'Antonio Raíllo', tag: 'Cómo se cuida a alguien de élite', src: '/testimonios/raillo.mp4', poster: '/testimonios/raillo.jpg' },
  { name: 'Ángel Juan', tag: 'Rehab by Ángel Juan', src: '/testimonios/angel-juan-resumen.mp4', poster: '/testimonios/angel-juan-resumen.jpg' },
  { name: 'Dani', tag: 'Medido al milímetro', src: '/testimonios/dani.mp4', poster: '/testimonios/dani.jpg' },
  { name: 'Andrea', tag: 'La excelencia', src: '/testimonios/andrea.mp4', poster: '/testimonios/andrea.jpg' },
  { name: 'David Esquivel', tag: 'Recomendado al 100%', src: '/testimonios/david.mp4', poster: '/testimonios/david.jpg' },
];

const detalles = [
  { img: '/web/detalle-disco.jpg', cap: 'Discos con tu firma y tu logo' },
  { img: '/web/detalle-mancuerna.jpg', cap: 'Mancuernas con tu emblema grabado' },
  { img: '/web/detalle-rack.jpg', cap: 'Bancos y racks con tu marca' },
  { img: '/web/detalle-alfombra.jpg', cap: 'Alfombra de trineo con tu inicial' },
];

const journey = [
  { t: 'Hablamos', d: 'Nos cuentas tu deporte y tu espacio.' },
  { t: 'Lo ves en 3D', d: 'Diseño y presupuesto antes de gastar.' },
  { t: 'Lo hacemos', d: 'Equipamiento, obra y montaje contigo.' },
  { t: 'Entrenas', d: 'Te lo entregamos listo, con apoyo posventa.' },
];


// ── Piezas ──────────────────────────────────────────────────────────
function Arrow() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function SectionHead({ eyebrow, children }) {
  return (
    <motion.div className="rn-head" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
      <span className="rn-eyebrow">{eyebrow}</span>
      <h2>{children}</h2>
    </motion.div>
  );
}

function VideoCard({ item, onOpen }) {
  const ref = useRef(null);
  const play = () => { const v = ref.current; if (v) { v.currentTime = 0; v.play().catch(() => {}); } };
  const stop = () => { const v = ref.current; if (v) { v.pause(); } };
  return (
    <button className="rn-vcard" onClick={() => onOpen(item)} onMouseEnter={play} onMouseLeave={stop}>
      <video ref={ref} src={item.src} poster={item.poster} muted loop playsInline preload="none" />
      <span className="rn-vshade" />
      <span className="rn-vplay" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
      </span>
      <span className="rn-vmeta"><em>{item.tag}</em><strong>{item.name}</strong></span>
    </button>
  );
}

function VideoModal({ item, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="rn-modal" onClick={onClose} role="dialog" aria-modal="true">
      <button className="rn-modal-x" onClick={onClose} aria-label="Cerrar">×</button>
      <video src={item.src} poster={item.poster} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
    </div>
  );
}

// ── Página ──────────────────────────────────────────────────────────
// Mosaico de ideas: fotos de los proyectos publicados, repartidas por turnos
function Ideas({ projects }) {
  const [filtro, setFiltro] = useState('todos');
  const lista = projects
    .filter(p => categoriaDe(p) !== 'otros' && (filtro === 'todos' || categoriaDe(p) === filtro))
    .sort((a, b) => (categoriaDe(a) !== 'home') - (categoriaDe(b) !== 'home'));
  const fotos = (p) => [...new Set(p.images || [])].filter(u => u && !u.startsWith('blob:') && u !== p.cover_url);
  const ideas = [];
  for (let i = 0; i < 6 && ideas.length < 9; i++) {
    for (const p of lista) {
      const src = fotos(p)[i] || (i === 0 ? p.cover_url : null);
      if (src && ideas.length < 9) ideas.push({ src, p });
    }
  }
  if (projects.length === 0) return null;
  return (
    <section className="rn-sec rn-ideas" id="ideas">
      <div className="rn-wrap">
        <h2 className="rn-ideas-title">Nuestros proyectos, <em>por dentro.</em></h2>
        <p className="rn-ideas-sub">Gimnasios diseñados por Ranuse. Toca una foto para ver el proyecto.</p>
        <div className="rn-ideas-filtros">
          {[['todos', 'Todos'], ['home', 'Home gym'], ['comercial', 'Comercial']].map(([id, t]) => (
            <button key={id} type="button" className={filtro === id ? 'is-on' : ''} onClick={() => setFiltro(id)}>{t}</button>
          ))}
        </div>
        <div className="rn-ideas-grid">
          {ideas.map(({ src, p }) => (
            <Link key={src} to={`/proyecto/${p.slug}`} className="rn-idea">
              <img src={src} alt={p.title} loading="lazy" />
              <span><b>{p.title}</b>{p.m2 ? <i>{p.m2} m²</i> : null}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Landing() {
  const location = useLocation();
  const [slide, setSlide] = useState(0);
  const [projects, setProjects] = useState([]);
  const [playing, setPlaying] = useState(null);
  const heroRef = useRef(null);
  const railRef = useRef(null);
  const vrailRef = useRef(null);

  useEffect(() => {
    const t = setInterval(() => setSlide((s) => (s + 1) % heroSlides.length), 5500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    fetch(`${API_URL}/client-projects/public/portfolio`)
      .then(r => r.json())
      .then(d => setProjects((d.projects || []).filter(p => !/oficina/i.test(p.title || '') && !['next-era-oficinas', 'golf-park'].includes(p.slug))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!location.hash) return;
    const t = setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 400);
    return () => clearTimeout(t);
  }, [location.hash]);

  const onHeroMove = (e) => {
    const el = heroRef.current; if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };

  const scrollRail = (ref, dir) => ref.current?.scrollBy({ left: dir * Math.min(ref.current.clientWidth * 0.8, 700), behavior: 'smooth' });

  const railProjects = projects.length
    ? projects.map((p) => {
        const cover = p.cover_url && !p.cover_url.startsWith('blob:') ? p.cover_url : p.images?.find(u => u && !u.startsWith('blob:'));
        return { id: p.id, title: p.title, description: p.description, category: p.category, slug: p.slug, img: cover, to: `/proyecto/${p.slug}` };
      })
    : fallbackProjects;
  const isHG = (p) => categoriaDe(p) === 'home';
  const mainProjects = railProjects.filter(isHG);
  const renderCard = (p) => {
    const inner = (
      <>
        {p.img && <img src={p.img} alt={p.title} loading="lazy" />}
        <span className="rn-pshade" />
        <span className="rn-pmeta">
          <strong>{p.title}</strong>
          {p.description && <em>{p.description}</em>}
        </span>
        {p.to && <span className="rn-pgo"><Arrow /></span>}
      </>
    );
    return p.to
      ? <Link key={p.id} to={p.to} className="rn-pcard">{inner}</Link>
      : <div key={p.id} className="rn-pcard">{inner}</div>;
  };

  return (
    <main className="rn">

      {/* ── HERO ─────────────────────────────────── */}
      <section className="rn-hero" id="inicio" ref={heroRef} onMouseMove={onHeroMove}>
        <div className="rn-hero-slides" aria-hidden="true">
          {heroSlides.map((src, i) => (
            <div key={src} className={`rn-hero-slide${i === slide ? ' on' : ''}`} style={{ backgroundImage: `url(${src})` }} />
          ))}
        </div>
        <div className="rn-hero-fade" aria-hidden="true" />
        <div className="rn-hero-spot" aria-hidden="true" />

        <div className="rn-hero-inner">
          <motion.span className="rn-eyebrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3, duration: 0.8 }}>
            Home gyms para deportistas de alto rendimiento
          </motion.span>
          <motion.h1 initial="hidden" animate="visible" variants={stagger}>
            <span className="rn-line"><motion.span variants={fadeUp}>El home gym</motion.span></span>
            <span className="rn-line"><motion.span variants={fadeUp}>de los que <i>compiten.</i></motion.span></span>
          </motion.h1>
          <motion.p className="rn-hero-sub" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7, duration: 0.8, ease }}>
            Diseñamos el espacio de entrenamiento privado de deportistas de alto rendimiento. Cada metro pensado para que rindas, y para que impresione.
          </motion.p>
          <motion.div className="rn-hero-cta" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9, duration: 0.8, ease }}>
            <a href={WA_LINK} target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-light">Empezar mi proyecto <Arrow /></a>
            <a href="#proyectos" className="rn-btn rn-btn-ghost" onClick={(e) => { e.preventDefault(); document.getElementById('proyectos')?.scrollIntoView({ behavior: 'smooth' }); }}>Ver proyectos</a>
          </motion.div>
        </div>

        <div className="rn-hero-dots" aria-hidden="true">
          {heroSlides.map((_, i) => <span key={i} className={i === slide ? 'on' : ''} />)}
        </div>

      </section>

      {/* ── RECORRIDO ────────────────────────────── */}
      <section className="rn-sec rn-proc" id="proceso">
        <div className="rn-wrap">
          <SectionHead eyebrow="Cómo trabajamos">Primero lo ves. <i>Después decides.</i></SectionHead>
          <motion.ol className="rn-journey" initial="hidden" whileInView="visible" viewport={vp} variants={stagger}>
            {journey.map((j, i) => (
              <motion.li key={j.t} variants={fadeUp}>
                <span>{i + 1}</span>
                <h3>{j.t}</h3>
                <p>{j.d}</p>
              </motion.li>
            ))}
          </motion.ol>
        </div>
      </section>

      {/* ── PERSONALIZACIÓN ──────────────────────── */}
      <section className="rn-sec rn-det" id="personalizacion">
        <div className="rn-wrap">
          <SectionHead eyebrow="Personalización">Nada es genérico. <i>Todo lleva tu marca.</i></SectionHead>
          <motion.p className="rn-det-lead" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
            Fabricamos a medida las piezas de tu home gym: tu logo, tu firma, tu emblema. Así se ve, y se siente, que es solo tuyo.
          </motion.p>
          <motion.div className="rn-det-imgs" initial="hidden" whileInView="visible" viewport={vp} variants={stagger}>
            {detalles.map((it) => (
              <motion.figure key={it.img} variants={fadeUp}>
                <img src={it.img} alt={it.cap} loading="lazy" />
                <figcaption>{it.cap}</figcaption>
              </motion.figure>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ── PROYECTOS ────────────────────────────── */}
      <section className="rn-sec rn-proj" id="proyectos">
        <div className="rn-wrap rn-rowhead">
          <SectionHead eyebrow="Proyectos">Trabajos que <i>hablan</i> solos.</SectionHead>
          <div className="rn-arrows">
            <button onClick={() => scrollRail(railRef, -1)} aria-label="Anterior">←</button>
            <button onClick={() => scrollRail(railRef, 1)} aria-label="Siguiente">→</button>
          </div>
        </div>
        <div className="rn-rail" ref={railRef}>
          {(mainProjects.length ? mainProjects : railProjects).map(renderCard)}
        </div>
        <div className="rn-wrap rn-center">
          <Link to="/proyectos" className="rn-btn rn-btn-ghost">Ver todos los proyectos <Arrow /></Link>
        </div>
        <div className="rn-aside rn-aside-in">
          <div className="rn-wrap">
            <p>
              A veces hacemos alguna cosa distinta: otros proyectos deportivos, como una <Link to="/proyecto/golf-park">tienda de golf <Arrow /></Link> o el diseño interior de una <Link to="/proyecto/vivienda-valdetorres">vivienda <Arrow /></Link>
            </p>
          </div>
        </div>
      </section>

      {/* ── TESTIMONIOS EN VÍDEO ─────────────────── */}
      <Ideas projects={projects} />

      <section className="rn-sec rn-vid" id="testimonios">
        <div className="rn-wrap rn-rowhead">
          <SectionHead eyebrow="Clientes reales">Mejor que lo contemos nosotros, <i>que te lo cuenten ellos.</i></SectionHead>
          <div className="rn-arrows">
            <button onClick={() => scrollRail(vrailRef, -1)} aria-label="Anterior">←</button>
            <button onClick={() => scrollRail(vrailRef, 1)} aria-label="Siguiente">→</button>
          </div>
        </div>
        <div className="rn-vrail" ref={vrailRef}>
          {videoTestimonials.map((v) => <VideoCard key={v.src} item={v} onOpen={setPlaying} />)}
        </div>
      </section>
      {playing && <VideoModal item={playing} onClose={() => setPlaying(null)} />}

      {/* ── QUIÉN ESTÁ DETRÁS ────────────────────── */}
      <section className="rn-sec rn-me" id="victor">
        <div className="rn-wrap rn-me-grid">
          <motion.div className="rn-me-photo" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
            <img src="/web/victor-gym.jpg" alt="Víctor Palomo, fundador de Ranuse Design, en uno de sus home gyms" loading="lazy" />
          </motion.div>
          <div>
            <SectionHead eyebrow="Quién está detrás">Víctor Palomo. Diseño el espacio donde <i>se entrena</i> el alto rendimiento.</SectionHead>
            <motion.p className="rn-me-text" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
              Fundador de Ranuse Design. Más de 280.000 personas siguen cómo diseño home gyms para deportistas. Trato yo mismo con cada deportista: lo hablamos, lo diseñamos y cuidamos hasta el último detalle, desde la distribución hasta el logo grabado en cada pieza.
            </motion.p>
            <motion.ul className="rn-me-stats" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
              <li><strong>206 mil</strong><span>Instagram</span></li>
              <li><strong>75 mil</strong><span>TikTok</span></li>
              <li><strong>3,2 mil</strong><span>YouTube</span></li>
            </motion.ul>
            <motion.div className="rn-me-links" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
              <a href="https://www.instagram.com/victoreldisenador/" target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-ghost">Instagram <Arrow /></a>
              <a href="https://www.tiktok.com/@victoreldisenador" target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-ghost">TikTok <Arrow /></a>
              <a href="https://www.youtube.com/@victoreldise%C3%B1ador" target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-ghost">YouTube <Arrow /></a>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ── CTA ──────────────────────────────────── */}
      <section className="rn-cta">
        <div className="rn-cta-bg" style={{ backgroundImage: 'url(/web/np19-2.jpg)' }} aria-hidden="true" />
        <motion.div className="rn-wrap rn-cta-in" initial="hidden" whileInView="visible" viewport={vp} variants={stagger}>
          <motion.h2 variants={fadeUp}>El rendimiento no es casual.<br /><i>Es diseño.</i></motion.h2>
          <motion.p variants={fadeUp}>Cuéntanos tu deporte y el espacio que tienes, y te respondemos por WhatsApp.</motion.p>
          <motion.a variants={fadeUp} href={WA_LINK} target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-light rn-btn-xl">Hablemos <Arrow /></motion.a>
          <motion.div variants={fadeUp} className="rn-cta-social">
            <a href="https://www.instagram.com/ranusedesign/" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2c3.2 0 3.6 0 4.8.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.8.1s-3.6 0-4.8-.1c-3.3-.1-4.8-1.7-4.9-4.9C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.8C2.4 3.9 4 2.4 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2zm0 5.6a4.2 4.2 0 100 8.4 4.2 4.2 0 000-8.4zm0 6.9a2.7 2.7 0 110-5.4 2.7 2.7 0 010 5.4zm5.4-7.9a1 1 0 100 2 1 1 0 000-2z"/></svg>Instagram</a>
            <a href="https://www.tiktok.com/@victoreldisenador" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.6 6.7a4.8 4.8 0 01-3.8-4.3V2h-3.5v13.7a2.9 2.9 0 11-2-2.8V9.4a6.4 6.4 0 105.5 6.3V8.7a8.2 8.2 0 004.8 1.5V6.8a4.9 4.9 0 01-1-.1z"/></svg>TikTok</a>
            <a href="https://www.youtube.com/@victoreldise%C3%B1ador" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.5 6.2a3 3 0 00-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 00.5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 002.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 002.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.2 3.6-6.2 3.6z"/></svg>YouTube</a>
          </motion.div>
        </motion.div>
      </section>

    </main>
  );
}
