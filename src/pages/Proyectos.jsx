import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { LazyImage } from '../components/LazyImage';
import './Proyectos.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

// Categoría de cada proyecto: primero por su enlace (slug) y, si es nuevo, por palabras del título.
const CATEGORIA_POR_SLUG = {
  'a-raillo-home-gym': 'home',
  'np-19-home-gym': 'home',
  'rl-home-gym': 'home',
  'diseno-de-home-gym-familiar-con-jacuzzi': 'home',
  'javier-entrenamiento-y-recuperacion': 'home',
  'f11-futbol': 'comercial',
  'gym-xthor': 'comercial',
  'golf-park': 'otros',
  'vivienda-valdetorres': 'otros',
  'rehab-by-angel-juan': 'otros',
};

function categoriaDe(p) {
  if (['home', 'comercial', 'otros'].includes(p.category)) return p.category;
  if (CATEGORIA_POR_SLUG[p.slug]) return CATEGORIA_POR_SLUG[p.slug];
  const t = (p.title || '').toLowerCase();
  if (/home\s*gym|jacuzzi|privado/.test(t)) return 'home';
  if (/gym|gimnasio|centro|fitness|box/.test(t)) return 'comercial';
  return 'otros';
}

const SECCIONES = [
  { id: 'home', titulo: 'Home gyms' },
  { id: 'comercial', titulo: 'Gimnasios comerciales' },
  { id: 'otros', titulo: 'Otros proyectos' },
];

export function Proyectos() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API_URL}/client-projects/public/portfolio`)
      .then(r => r.json())
      .then(d => setProjects((d.projects || []).filter(p => !/oficina/i.test(p.title || '') && p.slug !== 'next-era-oficinas')))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="proyectos-page">
      <Navbar />

      <main className="proyectos-main">
        <div className="proyectos-header">
          <h1>Proyectos</h1>
        </div>

        {loading && <p className="proyectos-loading">Cargando proyectos...</p>}

        {SECCIONES.map((sec) => {
          const lista = projects.filter(p => categoriaDe(p) === sec.id);
          if (!lista.length) return null;
          return (
            <section key={sec.id} className="proyectos-sec">
              <h2 className="proyectos-sec-title">{sec.titulo}</h2>
              <div className="proyectos-grid">
                {lista.map((project) => {
                  const cover = project.cover_url && !project.cover_url.startsWith('blob:')
                    ? project.cover_url
                    : project.images?.find(u => u && !u.startsWith('blob:'));
                  return (
                    <Link key={project.id} to={`/proyecto/${project.slug}`} className="proyectos-card">
                      <LazyImage src={cover} alt={project.title} />
                      <span className="proyectos-card-shade" />
                      <span className="proyectos-card-name">{project.title}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </main>

      <Footer />
    </div>
  );
}
