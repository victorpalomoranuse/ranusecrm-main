import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import './NavbarRn.css';

const WA_LINK = 'https://api.whatsapp.com/message/XSSED6I72WM3P1?autoload=1&app_absent=0';

const links = [
  { id: 'proceso', label: 'Proceso' },
  { id: 'personalizacion', label: 'Personalización' },
  { id: 'proyectos', label: 'Proyectos' },
  { id: 'testimonios', label: 'Clientes' },
];

export function Navbar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [open]);

  const go = (e, id) => {
    e.preventDefault();
    setOpen(false);
    if (pathname === '/') document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    else navigate(`/#${id}`);
  };

  return (
    <header className={`nv${scrolled ? ' nv-scrolled' : ''}${open ? ' nv-open' : ''}`}>
      <div className="nv-bar">
        <Link to="/" className="nv-logo" onClick={() => setOpen(false)}>
          <img src="/iconoRanuse.ico" alt="" />
          <span>RANUSE</span>
        </Link>

        <nav className="nv-links">
          {links.map((l) => (
            <a key={l.id} href={`/#${l.id}`} onClick={(e) => go(e, l.id)}>{l.label}</a>
          ))}
        </nav>

        <div className="nv-right">
          <Link to="/equipo" className="nv-equipo" title="Acceso para el equipo (CRM)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
            Equipo
          </Link>
          <button className="nv-ghost" onClick={() => navigate('/cliente')}>Área cliente</button>
          <a className="nv-cta" href={WA_LINK} target="_blank" rel="noopener noreferrer">Hablemos</a>
        </div>

        <button className="nv-burger" onClick={() => setOpen(!open)} aria-label="Menú" aria-expanded={open}>
          <span /><span />
        </button>
      </div>

      <div className="nv-sheet">
        {links.map((l) => (
          <a key={l.id} href={`/#${l.id}`} onClick={(e) => go(e, l.id)}>{l.label}</a>
        ))}
        <Link to="/cliente" onClick={() => setOpen(false)}>Área cliente</Link>
        <Link to="/equipo" onClick={() => setOpen(false)} className="nv-sheet-sm">Acceso equipo (CRM)</Link>
        <a href={WA_LINK} target="_blank" rel="noopener noreferrer" className="nv-sheet-cta">Hablemos</a>
      </div>
    </header>
  );
}
