import express from 'express';
import archiver from 'archiver';
import { supabase } from '../config/supabase.js';
import { getHistoriaPublica } from '../utils/historia.js';
import { generarHistoriaPdf } from '../utils/historia-pdf.js';
import { generarMoodboardPdf, generarGuiaEstiloPdf } from '../utils/portal-pdf.js';
import { puedeDescargar, firmaDescarga } from '../utils/portal.js';

// Descargas públicas (con el código de acceso del cliente) de la historia.
// Solo sirven lo que el cliente ya ve en su portal.
const router = express.Router();

const limpio = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x';
const extension = (url, tipoMime) => {
  const m = /\.(png|jpe?g|webp)(\?|$)/i.exec(url);
  if (m) return m[1].toLowerCase().replace('jpeg', 'jpg');
  if (tipoMime?.includes('png')) return 'png';
  if (tipoMime?.includes('webp')) return 'webp';
  return 'jpg';
};

// ZIP con todos los renders del proyecto: el principal de cada capítulo y las
// imágenes de sus bloques, en el orden de la historia.
// los botones de descarga piden aquí un enlace firmado de 2 minutos; solo se da a quien tiene usuario con acceso
router.post('/:code/enlace', async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('id').eq('access_code', String(req.params.code).toUpperCase()).single();
    if (!project) return res.status(404).json({ error: 'Código no válido' });
    if (!(await puedeDescargar(req, project.id))) return res.status(403).json({ error: 'Para descargar necesitas acceder con tu usuario' });
    res.json({ token: firmaDescarga(project.id) });
  } catch (e) { res.status(500).json({ error: 'No se pudo preparar la descarga' }); }
});

// Descargables sueltos del panel del portal. Todos exigen usuario (o su enlace firmado)
async function proyectoConPermiso(req, res) {
  const { data: p } = await supabase.from('client_projects').select('id, project_name, moodboard_description, moodboard_palette').eq('access_code', String(req.params.code).toUpperCase()).maybeSingle();
  if (!p) { res.status(404).json({ error: 'Código no válido' }); return null; }
  if (!(await puedeDescargar(req, p.id))) { res.status(403).json({ error: 'Para descargar necesitas acceder con tu usuario' }); return null; }
  return p;
}
const imagenesMood = async id => ((await supabase.from('project_moodboard_images').select('url').eq('project_id', id).order('display_order', { ascending: true })).data || []).map(x => x.url);
const comoPdf = (res, nombre) => { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${nombre}.pdf"`); };

router.get('/:code/documento/:docId', async (req, res) => {
  try {
    const p = await proyectoConPermiso(req, res); if (!p) return;
    const { data: d } = await supabase.from('project_documents').select('url, name').eq('id', req.params.docId).eq('project_id', p.id).eq('doc_type', 'plano').maybeSingle();
    if (!d) return res.status(404).json({ error: 'Documento no encontrado' });
    const r = await fetch(d.url); if (!r.ok) throw new Error('almacenamiento ' + r.status);
    comoPdf(res, `${limpio(d.name || 'planos')}-${limpio(p.project_name)}`);
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error('descarga documento:', e); if (!res.headersSent) res.status(500).json({ error: 'No se pudo descargar' }); }
});

router.get('/:code/moodboard.pdf', async (req, res) => {
  try {
    const p = await proyectoConPermiso(req, res); if (!p) return;
    const imagenes = await imagenesMood(p.id);
    if (!imagenes.length) return res.status(404).json({ error: 'Todavía no hay moodboard' });
    comoPdf(res, 'moodboard-' + limpio(p.project_name));
    await generarMoodboardPdf(res, { proyecto: p.project_name, imagenes, paleta: p.moodboard_palette || [] });
  } catch (e) { console.error('descarga moodboard:', e); if (!res.headersSent) res.status(500).json({ error: 'No se pudo preparar el moodboard' }); }
});

router.get('/:code/guia-estilo.pdf', async (req, res) => {
  try {
    const p = await proyectoConPermiso(req, res); if (!p) return;
    const [historia, imagenes, { data: materiales }] = await Promise.all([getHistoriaPublica(p.id).catch(() => null), imagenesMood(p.id),
      supabase.from('project_material_selections').select('name, brand, image_url').eq('project_id', p.id).order('display_order', { ascending: true, nullsFirst: false })]);
    comoPdf(res, 'guia-de-estilo-' + limpio(p.project_name));
    await generarGuiaEstiloPdf(res, { proyecto: p.project_name, nombre: historia?.estilo?.nombre, texto: historia?.estilo?.texto || p.moodboard_description || '', paleta: p.moodboard_palette || [], imagenes, materiales: materiales || [] });
  } catch (e) { console.error('descarga guía:', e); if (!res.headersSent) res.status(500).json({ error: 'No se pudo preparar la guía' }); }
});

router.get('/:code/renders.zip', async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('id, project_name').eq('access_code', String(req.params.code).toUpperCase()).single();
    if (!project) return res.status(404).json({ error: 'Código no válido' });
    if (!(await puedeDescargar(req, project.id))) return res.status(403).json({ error: 'Para descargar necesitas acceder con tu usuario' });
    const historia = await getHistoriaPublica(project.id);
    if (!historia) return res.status(404).json({ error: 'Este proyecto no tiene historia' });

    const imagenes = [];
    historia.capitulos.forEach((c, ci) => {
      const prefijo = `${String(ci + 1).padStart(2, '0')}-${limpio(c.titulo)}`;
      let n = 0;
      if (c.render_url) imagenes.push({ url: c.render_url, nombre: `${prefijo}-${++n}` });
      c.bloques.forEach(b => {
        if (b.tipo === 'plano') return; // el plano no es un render
        if (b.imagen_url) imagenes.push({ url: b.imagen_url, nombre: `${prefijo}-${++n}` });
        if (b.tipo === 'galeria') (b.elementos || []).forEach(u => imagenes.push({ url: u, nombre: `${prefijo}-${++n}` }));
      });
    });
    if (!imagenes.length) return res.status(404).json({ error: 'Todavía no hay renders para descargar' });

    const nombreZip = `renders-${limpio(project.project_name)}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${nombreZip}"`);

    const zip = archiver('zip', { zlib: { level: 0 } }); // las imágenes ya van comprimidas
    zip.on('error', (e) => { console.error('Error al crear el ZIP de renders:', e); res.destroy(e); });
    zip.pipe(res);

    for (const img of imagenes) {
      try {
        const r = await fetch(img.url);
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        zip.append(buf, { name: `${img.nombre}.${extension(img.url, r.headers.get('content-type'))}` });
      } catch (e) { console.error('No se pudo añadir una imagen al ZIP:', e.message); }
    }
    await zip.finalize();
  } catch (e) {
    console.error('Error en la descarga de renders:', e);
    if (!res.headersSent) res.status(500).json({ error: 'Error al preparar la descarga' });
  }
});

// PDF de la historia (portada, atmósfera, capítulos, dossier y siguiente paso)
router.get('/:code/historia.pdf', async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects')
      .select('id, client_name, project_name, cover_image_url, moodboard_description, moodboard_palette, responsible:employees!responsible_id(name, email)')
      .eq('access_code', String(req.params.code).toUpperCase()).single();
    if (!project) return res.status(404).json({ error: 'Código no válido' });
    if (!(await puedeDescargar(req, project.id))) return res.status(403).json({ error: 'Para descargar necesitas acceder con tu usuario' });
    const historia = await getHistoriaPublica(project.id);
    if (!historia) return res.status(404).json({ error: 'Este proyecto no tiene historia' });
    const { data: equipo } = await supabase.from('project_equipment_selections').select('name, brand, image_url, quantity, show_quantity').eq('project_id', project.id).not('image_url', 'is', null).order('display_order', { ascending: true, nullsFirst: false }).limit(8);
    const { data: imagenes } = await supabase.from('project_moodboard_images').select('url').eq('project_id', project.id).order('display_order', { ascending: true });

    const [{ data: eqSel }, { data: matSel }] = await Promise.all([
      supabase.from('project_equipment_selections').select('id, name, brand, image_url, quantity, show_quantity').eq('project_id', project.id),
      supabase.from('project_material_selections').select('id, name, brand, image_url, quantity').eq('project_id', project.id),
    ]);
    const seleccionables = [...(eqSel || []).map(e => ({ ...e, clave: 'e:' + e.id })), ...(matSel || []).map(m => ({ ...m, clave: 'm:' + m.id }))];

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="proyecto-creativo-${limpio(project.project_name)}.pdf"`);
    await generarHistoriaPdf(res, {
      project, historia, equipo: equipo || [], seleccionables,
      moodboard: { description: project.moodboard_description || '', palette: project.moodboard_palette || [], images: imagenes || [] },
      responsable: project.responsible,
    });
  } catch (e) {
    console.error('Error al generar el PDF de la historia:', e);
    if (!res.headersSent) res.status(500).json({ error: 'Error al generar el PDF' });
    else res.end();
  }
});

export default router;
