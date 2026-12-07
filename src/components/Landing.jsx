import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import './Landing.css';
import './LandingRn.css';

const Model3D = lazy(() => import('./Model3D').then(m => ({ default: m.Model3D })));

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
const WA_LINK = 'https://api.whatsapp.com/message/XSSED6I72WM3P1?autoload=1&app_absent=0';

// ── Animaciones ─────────────────────────────────────────────────────
const ease = [0.22, 1, 0.36, 1];
const fadeUp = { hidden: { opacity: 0, y: 40 }, visible: { opacity: 1, y: 0, transition: { duration: 0.8, ease } } };
const stagger = { hidden: {}, visible: { transition: { staggerChildren: 0.1 } } };
const vp = { once: true, amount: 0.15 };

// ── Datos (edita aquí) ──────────────────────────────────────────────
const heroSlides = [
  '/web/homegyms-contGym2.jpg',
  '/web/xthor-xthorPrincipal.jpg',
  '/web/homegyms-contGym1.jpg',
  '/web/xthor-thor1.jpg',
];

const logos = ['actex.png', 'afutbal2.png', 'f11.svg', 'golf.png', 'nextera1.png', 'rayo.png', 'xthor1.png'];

const marqueeWords = ['Home gyms', 'Gimnasios', 'Clubes deportivos', 'Complejos', 'Oficinas', 'Llave en mano'];

const services = [
  { title: 'Home gyms privados', text: 'Tu gimnasio en casa, a tu medida: cada metro pensado para entrenar y para impresionar.', img: '/web/homegyms-contGym2.jpg' },
  { title: 'Gimnasios y centros', text: 'Distribución, flujo de usuarios e imagen de marca para que el espacio venda por sí solo.', img: '/web/xthor-xthorPrincipal.jpg' },
  { title: 'Clubes y complejos deportivos', text: 'Zonas comunes, recepción, vestuarios y áreas de juego con un solo lenguaje de diseño.', img: '/web/golfpark-golfPark.jpg' },
  { title: 'Zonas de recuperación', text: 'Espacios de descanso y regeneración integrados con el entrenamiento.', img: '/web/homegyms-contGym3.jpg' },
  { title: 'Oficinas y espacios de empresa', text: 'Interiores que comunican la marca y mejoran cómo se trabaja cada día.', img: '/web/actex-actex1.jpg' },
  { title: 'Renders y planos técnicos', text: 'Imágenes realistas y planos de obra para decidir con seguridad antes de gastar.', img: '/web/xthor-thor2.jpg' },
  { title: 'Tour 3D del espacio', text: 'Recorres tu proyecto como si ya estuviera construido y lo ajustamos contigo.', img: '/web/homegyms-contGym4.jpg' },
  { title: 'Obra llave en mano', text: 'Diseño, obra y coordinación completa hasta entregártelo listo para abrir.', img: '/web/actex-actex7.jpg' },
];

// Se usa solo si la API de proyectos no responde
const fallbackProjects = [
  { id: 'f1', title: 'Xthor Powerhouse', description: 'Gimnasio de fuerza', img: '/web/xthor-xthorPrincipal.jpg' },
  { id: 'f2', title: 'Home gym privado', description: 'Diseño residencial', img: '/web/homegyms-contGym2.jpg' },
  { id: 'f3', title: 'Actex', description: 'Oficinas corporativas', img: '/web/actex-actex1.jpg' },
  { id: 'f4', title: 'Golf Park', description: 'Complejo deportivo', img: '/web/golfpark-golfPark.jpg' },
  { id: 'f5', title: 'Nextera', description: 'Espacios de empresa', img: '/web/nextera-next1.jpg' },
  { id: 'f6', title: 'Fútbol 11', description: 'Club deportivo', img: '/web/f11-gymf11.jpg' },
];

// Testimonios en vídeo: añade aquí los nuevos (src + poster)
const videoTestimonials = [
  { name: 'Ángel Juan', tag: 'La historia completa', src: '/testimonios/angel-juan-resumen.mp4', poster: '/testimonios/angel-juan-resumen.jpg' },
  { name: 'Ángel Juan', tag: 'Quién es', src: '/testimonios/angel-quien-es.mp4', poster: '/testimonios/angel-quien-es.jpg' },
  { name: 'Ángel Juan', tag: 'Cómo era antes', src: '/testimonios/angel-antes.mp4', poster: '/testimonios/angel-antes.jpg' },
  { name: 'Ángel Juan', tag: 'Por qué Ranuse', src: '/testimonios/angel-por-que.mp4', poster: '/testimonios/angel-por-que.jpg' },
  { name: 'Ángel Juan', tag: 'La sensación', src: '/testimonios/angel-sensacion.mp4', poster: '/testimonios/angel-sensacion.jpg' },
  { name: 'Ángel Juan', tag: '¿Lo recomendarías?', src: '/testimonios/angel-recomiendas.mp4', poster: '/testimonios/angel-recomiendas.jpg' },
];

const steps = [
  { n: '01', title: 'Hablamos', text: 'Entendemos qué necesitas, cuánto espacio hay y qué quieres lograr.' },
  { n: '02', title: 'Lo diseñamos', text: 'Planos, distribución y renders realistas para ver el resultado antes de gastar.' },
  { n: '03', title: 'Lo recorres en 3D', text: 'Caminas tu espacio en un tour 3D y lo ajustamos hasta que sea exactamente lo que quieres.' },
  { n: '04', title: 'Lo hacemos realidad', text: 'Presupuesto cerrado y, si quieres, nos encargamos de la obra hasta la entrega.' },
];

const plans = [
  {
    title: 'Diseño Online',
    subtitle: '100% online, desde cualquier ciudad',
    description: 'Definimos la identidad, la distribución, el estilo y la atmósfera del espacio con un proceso visual y estratégico que ejecutas donde estés.',
    features: ['Diseño estratégico completo', 'Renders y planos técnicos', 'Asesoramiento continuo', 'Sin desplazamientos'],
    link: 'https://api.whatsapp.com/send?phone=+673274303&text=Hola%20me%20llamo%20_%20vengo%20de%20la%20web%20y%20me%20interesa%20contratar%20un%20Dise%C3%B1o%20Online%20para%20_',
  },
  {
    title: 'Llave en mano',
    subtitle: 'Madrid y ciudades seleccionadas',
    description: 'Diseño, obra y coordinación completa hasta entregártelo listo para abrir. Para quien quiere olvidarse de gestiones.',
    features: ['Gestión integral del proyecto', 'Coordinación de profesionales', 'Control de presupuesto', 'Entrega lista para abrir'],
    link: 'https://api.whatsapp.com/send?phone=+673274303&text=Hola%20me%20llamo%20_%20vengo%20de%20la%20web%20y%20me%20interesa%20contratar%20un%20Proyecto%20Llave%20en%20Mano%20para%20_',
  },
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
export function Landing() {
  const location = useLocation();
  const [slide, setSlide] = useState(0);
  const [projects, setProjects] = useState([]);
  const [playing, setPlaying] = useState(null);
  const [svc, setSvc] = useState(0);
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
      .then(d => setProjects(d.projects || []))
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
        return { id: p.id, title: p.title, description: p.description, img: cover, to: `/proyecto/${p.slug}` };
      })
    : fallbackProjects;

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
            Ranuse Design · Diseño de espacios deportivos
          </motion.span>
          <motion.h1 initial="hidden" animate="visible" variants={stagger}>
            <span className="rn-line"><motion.span variants={fadeUp}>Diseñamos</motion.span></span>
            <span className="rn-line"><motion.span variants={fadeUp}>donde se <i>rinde.</i></motion.span></span>
          </motion.h1>
          <motion.p className="rn-hero-sub" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7, duration: 0.8, ease }}>
            Home gyms, gimnasios y complejos deportivos con un diseño que se nota desde el primer segundo. Del boceto a la obra terminada.
          </motion.p>
          <motion.div className="rn-hero-cta" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9, duration: 0.8, ease }}>
            <a href={WA_LINK} target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-light">Empezar mi proyecto <Arrow /></a>
            <a href="#proyectos" className="rn-btn rn-btn-ghost" onClick={(e) => { e.preventDefault(); document.getElementById('proyectos')?.scrollIntoView({ behavior: 'smooth' }); }}>Ver proyectos</a>
          </motion.div>
        </div>

        <div className="rn-hero-dots" aria-hidden="true">
          {heroSlides.map((_, i) => <span key={i} className={i === slide ? 'on' : ''} />)}
        </div>

        <div className="rn-logos">
          <div className="rn-logos-track">
            {[...logos, ...logos].map((l, i) => <img key={i} src={`/logos/${l}`} alt="" />)}
          </div>
        </div>
      </section>

      {/* ── MARQUEE ──────────────────────────────── */}
      <div className="rn-marquee" aria-hidden="true">
        <div className="rn-marquee-track">
          {[...marqueeWords, ...marqueeWords, ...marqueeWords].map((w, i) => <span key={i}>{w}<b>✦</b></span>)}
        </div>
      </div>

      {/* ── 3D ───────────────────────────────────── */}
      <section className="rn-sec rn-3d">
        <div className="rn-wrap rn-3d-grid">
          <div>
            <SectionHead eyebrow="Antes de construir">
              Entra en tu espacio <i>antes</i> de que exista.
            </SectionHead>
            <motion.p className="rn-lead" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
              Cada proyecto lo diseñamos en 3D para que lo veas, lo recorras y lo ajustes contigo. Sin imaginar, sin sorpresas, sin gastar de más.
            </motion.p>
            <motion.a href={WA_LINK} target="_blank" rel="noopener noreferrer" className="rn-link" initial="hidden" whileInView="visible" viewport={vp} variants={fadeUp}>
              Quiero ver mi espacio en 3D <Arrow />
            </motion.a>
          </div>
          <div className="rn-3d-stage">
            <Suspense fallback={<div className="rn-3d-ph">Cargando modelo…</div>}>
              <Model3D />
            </Suspense>
            <span className="rn-3d-hint">Arrástralo y míralo desde todos los lados</span>
          </div>
        </div>
      </section>

      {/* ── QUÉ PODEMOS HACER ────────────────────── */}
      <section className="rn-sec rn-svc" id="servicios">
        <div className="rn-wrap">
          <SectionHead eyebrow="Lo que hacemos">Todo lo que tu espacio <i>necesita</i>.</SectionHead>
          <div className="rn-svc-grid">
            <ul className="rn-svc-list">
              {services.map((s, i) => (
                <li key={s.title} className={i === svc ? 'on' : ''} onMouseEnter={() => setSvc(i)} onClick={() => setSvc(i)}>
                  <span className="rn-svc-n">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3>{s.title}</h3>
                    <p>{s.text}</p>
                  </div>
                  <Arrow />
                </li>
              ))}
            </ul>
            <div className="rn-svc-view">
              {services.map((s, i) => (
                <img key={s.img + i} src={s.img} alt={s.title} loading="lazy" className={i === svc ? 'on' : ''} />
              ))}
              <span className="rn-svc-cap">{services[svc].title}</span>
            </div>
          </div>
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
          {railProjects.map((p) => {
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
          })}
        </div>
        <div className="rn-wrap rn-center">
          <Link to="/proyectos" className="rn-btn rn-btn-ghost">Ver todos los proyectos <Arrow /></Link>
        </div>
      </section>

      {/* ── TESTIMONIOS EN VÍDEO ─────────────────── */}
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

      {/* ── PROCESO ──────────────────────────────── */}
      <section className="rn-sec rn-proc" id="proceso">
        <div className="rn-wrap">
          <SectionHead eyebrow="Cómo funciona">De la idea al espacio terminado, <i>sin sorpresas.</i></SectionHead>
          <motion.div className="rn-proc-grid" initial="hidden" whileInView="visible" viewport={vp} variants={stagger}>
            {steps.map((s) => (
              <motion.div key={s.n} className="rn-step" variants={fadeUp}>
                <span>{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ── SERVICIOS / PLANES ───────────────────── */}
      <section className="rn-sec rn-plans" id="planes">
        <div className="rn-wrap">
          <SectionHead eyebrow="Cómo trabajamos contigo">Dos formas de <i>empezar.</i></SectionHead>
          <motion.div className="rn-plans-grid" initial="hidden" whileInView="visible" viewport={vp} variants={stagger}>
            {plans.map((p) => (
              <motion.div key={p.title} className="rn-plan" variants={fadeUp}>
                <span className="rn-plan-sub">{p.subtitle}</span>
                <h3>{p.title}</h3>
                <p>{p.description}</p>
                <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                <a href={p.link} target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-light">Consultar <Arrow /></a>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ── CTA ──────────────────────────────────── */}
      <section className="rn-cta">
        <div className="rn-cta-bg" style={{ backgroundImage: 'url(/web/homegyms-contGym2.jpg)' }} aria-hidden="true" />
        <motion.div className="rn-wrap rn-cta-in" initial="hidden" whileInView="visible" viewport={vp} variants={stagger}>
          <motion.h2 variants={fadeUp}>El rendimiento no es casual.<br /><i>Es diseño.</i></motion.h2>
          <motion.p variants={fadeUp}>Cuéntanos qué espacio tienes en mente y te respondemos por WhatsApp.</motion.p>
          <motion.a variants={fadeUp} href={WA_LINK} target="_blank" rel="noopener noreferrer" className="rn-btn rn-btn-light rn-btn-xl">Hablemos <Arrow /></motion.a>
        </motion.div>
      </section>

    </main>
  );
}
