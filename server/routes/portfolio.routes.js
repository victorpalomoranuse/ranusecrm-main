import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requirePermission } from '../middleware/auth.middleware.js';

const requireTrabajos = requirePermission('trabajos');
import { uploadPortfolioImages, uploadProjectPDF, handleMulterError } from '../middleware/upload.middleware.js';
import { uploadPortfolioImage, deletePortfolioImage, planoWebUrl, subirPlanoWeb, borrarPlanoWeb, leerDatosWeb, guardarDatoWeb } from '../utils/storage.js';
import { callClaude } from '../utils/anthropic.js';

const router = express.Router();

// GET /api/portfolio — público, sin auth
router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('portfolio_projects')
      .select('*')
      .order('display_order', { ascending: true });

    if (error) throw error;
    res.json({ projects: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al obtener proyectos' });
  }
});

// POST /api/portfolio/ai-text — la IA escribe la frase de presentación de un trabajo
// (mirando hasta 3 fotos si las hay). Genera, no guarda: se revisa y se guarda a mano.
router.post('/ai-text', authenticateToken, requireTrabajos, async (req, res) => {
  const { title, category, notes } = req.body || {};
  const urls = (Array.isArray(req.body?.images) ? req.body.images : []).filter(u => typeof u === 'string' && /^https:\/\//.test(u)).slice(0, 3);
  const tipo = { home: 'un home gym privado', comercial: 'un gimnasio comercial', otros: 'un espacio deportivo' }[category] || 'un espacio deportivo';
  const system = `Eres el redactor de la web de Ranuse Design, estudio de diseño de espacios deportivos (home gyms para deportistas de alto rendimiento) en España. Escribe la frase de presentación de un proyecto para su página pública: 2 frases (máximo 230 caracteres en total), tono sobrio, seguro y cercano, en español de España. Habla de lo que se ve (materiales, luz, distribución, ambiente) y de cómo se entrena en ese espacio. NUNCA menciones nombres de clientes ni deportistas, ubicaciones, precios ni cifras que no aparezcan claramente en la información. No uses comillas, títulos ni emojis. Responde solo con el texto.`;
  const userText = `PROYECTO: ${title || '—'}\nTIPO: ${tipo}\nNOTAS DE VÍCTOR (si hay):\n${(notes || '').trim() || 'No hay.'}`;
  const pedir = async (conImagenes) => {
    const content = [
      ...(conImagenes ? urls.map(url => ({ type: 'image', source: { type: 'url', url } })) : []),
      { type: 'text', text: userText },
    ];
    const r = await callClaude({ system, messages: [{ role: 'user', content }], maxTokens: 300 });
    return (r.content || []).find(b => b.type === 'text')?.text?.trim();
  };
  try {
    let text;
    try { text = await pedir(urls.length > 0); } catch (e) { if (!urls.length) throw e; text = await pedir(false); }
    if (!text) return res.status(502).json({ error: 'La IA no devolvió texto' });
    res.json({ text });
  } catch (err) {
    console.error('Error al generar texto IA de trabajo:', err);
    res.status(500).json({ error: err.message || 'Error al generar el texto' });
  }
});

// Plano en PDF que se enseña en la página pública (vale para trabajos sueltos y proyectos del CRM)
const idValido = (req, res, next) => (/^[a-zA-Z0-9-]+$/.test(req.params.id) ? next() : res.status(400).json({ error: 'Identificador no válido' }));

router.get('/:id/datos', authenticateToken, requireTrabajos, idValido, async (req, res) => {
  try { res.json((await leerDatosWeb())[req.params.id] || {}); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.put('/:id/datos', authenticateToken, requireTrabajos, idValido, async (req, res) => {
  try {
    const m2 = Math.round(Number(req.body?.m2));
    res.json(await guardarDatoWeb(req.params.id, { m2: m2 > 0 && m2 < 100000 ? m2 : null }));
  } catch (err) {
    console.error('Error al guardar datos web:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/plano', authenticateToken, requireTrabajos, idValido, async (req, res) => {
  try { res.json({ url: await planoWebUrl(req.params.id) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/:id/plano', authenticateToken, requireTrabajos, idValido, uploadProjectPDF, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Elige un PDF' });
    res.json({ url: await subirPlanoWeb(req.file.buffer, req.params.id) });
  } catch (err) {
    console.error('Error al subir plano:', err);
    res.status(500).json({ error: err.message });
  }
});
router.delete('/:id/plano', authenticateToken, requireTrabajos, idValido, async (req, res) => {
  try { await borrarPlanoWeb(req.params.id); res.json({ ok: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/portfolio — crear proyecto con imágenes
router.post('/', authenticateToken, requireTrabajos, uploadPortfolioImages, handleMulterError, async (req, res) => {
  try {
    const { title, description, slug, category } = req.body;
    const files = req.files || [];

    if (!title || !slug) {
      return res.status(400).json({ error: 'Título y slug son requeridos' });
    }

    const imageUrls = await Promise.all(
      files.map(f => uploadPortfolioImage(f.buffer, f.originalname, f.mimetype, slug))
    );

    const { data, error } = await supabase
      .from('portfolio_projects')
      .insert({
        title: title.trim(),
        description: description?.trim() || null,
        slug: slug.trim(),
        ...(category ? { category } : {}),
        cover_url: imageUrls[0] || null,
        images: imageUrls,
        created_by: req.user.id
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') return res.status(400).json({ error: 'El slug ya existe' });
      throw error;
    }

    res.status(201).json({ project: data });
  } catch (err) {
    console.error('Error al crear proyecto portfolio:', err);
    res.status(500).json({ error: 'Error al crear proyecto' });
  }
});

// PUT /api/portfolio/:id — editar texto
router.put('/:id', authenticateToken, requireTrabajos, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, slug, display_order, cover_url, category } = req.body;

    const updates = {};
    if (title !== undefined) updates.title = title.trim();
    if (description !== undefined) updates.description = description?.trim() || null;
    if (slug !== undefined) updates.slug = slug.trim();
    if (display_order !== undefined) updates.display_order = parseInt(display_order);
    if (cover_url !== undefined) updates.cover_url = cover_url;
    if (category !== undefined) updates.category = category || null;

    const { data, error } = await supabase
      .from('portfolio_projects')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    res.json({ project: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al actualizar proyecto' });
  }
});

// POST /api/portfolio/:id/images — añadir imágenes a proyecto existente
router.post('/:id/images', authenticateToken, requireTrabajos, uploadPortfolioImages, handleMulterError, async (req, res) => {
  try {
    const { id } = req.params;
    const files = req.files || [];

    if (!files.length) return res.status(400).json({ error: 'No se enviaron imágenes' });

    const { data: project, error: fetchErr } = await supabase
      .from('portfolio_projects')
      .select('slug, images, cover_url')
      .eq('id', id)
      .single();

    if (fetchErr || !project) return res.status(404).json({ error: 'Proyecto no encontrado' });

    const newUrls = await Promise.all(
      files.map(f => uploadPortfolioImage(f.buffer, f.originalname, f.mimetype, project.slug))
    );

    const updatedImages = [...(project.images || []), ...newUrls];

    const { data, error } = await supabase
      .from('portfolio_projects')
      .update({
        images: updatedImages,
        cover_url: project.cover_url || newUrls[0]
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    res.json({ project: data });
  } catch (err) {
    console.error('Error al añadir imágenes:', err);
    res.status(500).json({ error: 'Error al subir imágenes' });
  }
});

// DELETE /api/portfolio/:id/images — eliminar una imagen
router.delete('/:id/images', authenticateToken, requireTrabajos, async (req, res) => {
  try {
    const { id } = req.params;
    const { imageUrl } = req.body;

    const { data: project, error: fetchErr } = await supabase
      .from('portfolio_projects')
      .select('images, cover_url')
      .eq('id', id)
      .single();

    if (fetchErr || !project) return res.status(404).json({ error: 'Proyecto no encontrado' });

    const updatedImages = project.images.filter(u => u !== imageUrl);
    const coverUrl = project.cover_url === imageUrl ? (updatedImages[0] || null) : project.cover_url;

    await deletePortfolioImage(imageUrl);

    const { data, error } = await supabase
      .from('portfolio_projects')
      .update({ images: updatedImages, cover_url: coverUrl })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    res.json({ project: data });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar imagen' });
  }
});

// DELETE /api/portfolio/:id — eliminar proyecto completo
router.delete('/:id', authenticateToken, requireTrabajos, async (req, res) => {
  try {
    const { id } = req.params;

    const { data: project } = await supabase
      .from('portfolio_projects')
      .select('images')
      .eq('id', id)
      .single();

    if (project?.images?.length) {
      await Promise.all(project.images.map(url => deletePortfolioImage(url)));
    }

    const { error } = await supabase.from('portfolio_projects').delete().eq('id', id);
    if (error) throw error;

    res.json({ message: 'Proyecto eliminado' });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar proyecto' });
  }
});

export default router;
