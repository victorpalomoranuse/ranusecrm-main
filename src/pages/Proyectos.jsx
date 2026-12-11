import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { LazyImage } from '../components/LazyImage';
import './Proyectos.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

import { categoriaDe } from '../utils/categoriaProyecto';

const SECCIONES = [
  { id: 'home', titulo: 'Home gyms', etiqueta: 'Home gym' },
  { id: 'comercial', titulo: 'Gimnasios comerciales', etiqueta: 'Gimnasio comercial' },
  { id: 'otros', titulo: 'Otros proyectos', etiqueta: 'Proyecto' },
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
          <p className="proyectos-eyebrow">Proyectos seleccionados</p>
          <h1>Espacios que se entrenan</h1>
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
                      <span className="proyectos-card-img"><LazyImage src={cover} alt={project.title} /></span>
                      <span className="proyectos-card-cap"><b>{project.title}</b><i>{[sec.etiqueta, project.m2 && `${project.m2} m²`].filter(Boolean).join(' · ')}</i><em aria-hidden="true">↗</em></span>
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
