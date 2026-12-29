import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requirePermission, requireAdminSuperior } from '../middleware/auth.middleware.js';

import { disenadorDe, guardiaProyecto, proyectosDe } from '../utils/asignados.js';
// permiso de proyectos + (si es diseñador) solo los proyectos que tiene asignados
const requireProyectos = [requirePermission('proyectos'), guardiaProyecto];
const requireTrabajos = requirePermission('trabajos');
import { uploadProjectRender, deleteProjectRender, uploadProjectDocument, deleteProjectDocument, uploadProjectInvoice, deleteProjectInvoice, uploadDiagnosisImage, deleteDiagnosisImage, uploadMoodboardImage, deleteMoodboardImage, planoWebUrl, leerDatosWeb } from '../utils/storage.js';
import { uploadRenderFile, uploadDocumentFile, uploadDiagnosisImageFile, uploadMoodboardImages, handleMulterError } from '../middleware/upload.middleware.js';
import { callClaude } from '../utils/anthropic.js';
import { crearHistoria, getHistoriaPublica, TIPOS_PROYECTO } from '../utils/historia.js';
import { puedeDescargar } from '../utils/portal.js';

import { TIPOS_REFERENCIA } from '../utils/moodboard-notas.js';
import { lineasListado, gruposProveedor, fotosListado, excelPorProveedor, moverAProveedor, enlaceOrientativo, claveProveedor } from '../utils/proveedor-listado.js';
const router = express.Router();

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

async function generateUniqueCode() {
  let code, exists;
  do {
    code = generateCode();
    const { data } = await supabase
      .from('client_projects')
      .select('id')
      .eq('access_code', code)
      .single();
    exists = !!data;
  } while (exists);
  return code;
}

/**
 * Genera las tareas de la plantilla de checklist de una fase para un proyecto,
 * saltándose las plantillas que ya se hayan aplicado antes (para que ir y
 * volver de una fase no duplique tareas).
 */
async function applyPhaseTaskTemplates(projectId, phaseNumber) {
  try {
    const { data: templates } = await supabase
      .from('phase_task_templates')
      .select('*')
      .eq('phase_number', phaseNumber);
    if (!templates?.length) return;

    const { data: existing } = await supabase
      .from('tasks')
      .select('template_id')
      .eq('project_id', projectId)
      .not('template_id', 'is', null);
    const existingTemplateIds = new Set((existing || []).map(t => t.template_id));

    const toInsert = templates
      .filter(t => !existingTemplateIds.has(t.id))
      .map(t => ({
        title: t.title,
        description: t.description,
        project_id: projectId,
        phase_number: phaseNumber,
        template_id: t.id,
        priority: 'normal',
      }));

    if (toInsert.length) await supabase.from('tasks').insert(toInsert);
  } catch (err) {
    console.error('Error al generar checklist de fase:', err);
  }
}

// Categorías con las que arranca cada proyecto nuevo, para no tener que
// crearlas a mano cada vez — se pueden renombrar, reordenar o borrar
// después en cualquier proyecto sin que afecte a los demás.
const DEFAULT_CATEGORIES = [
  {
    name: 'Diseño previo',
    intro_text: 'En esta fase definimos el concepto estético del proyecto, la distribución del espacio y una primera orientación de acabados (paredes, iluminación, etc.) — aquí encontrarás la presentación y los renders de tu diseño.',
  },
  {
    name: 'Proyecto de ejecución',
    intro_text: 'Aquí encontrarás toda la documentación técnica para ejecutar el proyecto: planos, instalaciones, materiales y equipamiento definitivo.',
  },
];

async function applyDefaultCategories(projectId) {
  try {
    const toInsert = DEFAULT_CATEGORIES.map((c, i) => ({
      project_id: projectId,
      name: c.name,
      intro_text: c.intro_text,
      display_order: i,
    }));
    await supabase.from('project_categories').insert(toInsert);
  } catch (err) {
    console.error('Error al crear categorías por defecto:', err);
  }
}

/**
 * GET /api/client-projects
 * Listar todos los proyectos de clientes
 */
router.get('/', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const emp = await disenadorDe(req); // diseñadores: solo sus proyectos asignados
    let query = supabase
      .from('client_projects')
      .select('*, responsible:employees!responsible_id(id, name)')
      .order('created_at', { ascending: false });
    if (emp) {
      const ids = await proyectosDe(emp);
      if (!ids.length) return res.json({ projects: [] });
      query = query.in('id', ids);
    }
    const { data, error } = await query;

    if (error) throw error;
    res.json({ projects: data });
  } catch (error) {
    console.error('Error al listar proyectos:', error);
    res.status(500).json({ error: 'Error al listar proyectos' });
  }
});

/**
 * GET /api/client-projects/my-projects
 * Proyectos asignados al cliente autenticado
 */
router.get('/my-projects', authenticateToken, async (req, res) => {
  if (req.user.role !== 'cliente') {
    return res.status(403).json({ error: 'Acceso solo para clientes' });
  }
  try {
    const { data, error } = await supabase
      .from('client_user_projects')
      .select('client_projects(id, client_name, project_name, phase, access_code, cover_image_url)')
      .eq('user_id', req.user.id);

    if (error) throw error;
    const projects = data.map(r => r.client_projects).filter(Boolean);
    res.json({ projects });
  } catch (err) {
    console.error('Error al obtener proyectos del cliente:', err);
    res.status(500).json({ error: 'Error al obtener proyectos' });
  }
});

/**
 * POST /api/client-projects/generate-code
 * Generar un código único (para usar en el formulario del admin)
 */
router.post('/generate-code', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const code = await generateUniqueCode();
    res.json({ code });
  } catch (error) {
    res.status(500).json({ error: 'Error al generar código' });
  }
});

/**
 * GET /api/client-projects/all-renders
 * Todos los renders de todos los proyectos (para la biblioteca de renders)
 */
router.get('/all-renders', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_renders')
      .select('*, project:client_projects!project_id(id, client_name, project_name)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ renders: data });
  } catch (err) {
    console.error('Error al obtener renders:', err);
    res.status(500).json({ error: 'Error al obtener renders' });
  }
});

/**
 * GET /api/client-projects/by-code/:code
 * Buscar proyecto por código de acceso (sin autenticación, para el portal del cliente)
 * Returns project + responsible email + renders + documents + diagnosis (with images) + materials + equipment
 */
router.get('/by-code/:code', async (req, res) => {
  try {
    const { data: project, error } = await supabase
      .from('client_projects')
      .select('id, client_name, project_name, phase, cover_image_url, moodboard_description, moodboard_palette, listados_intro_text, listados_title, responsible:employees!responsible_id(name, email)')
      .eq('access_code', req.params.code.toUpperCase())
      .single();

    if (error || !project) {
      console.error('by-code error:', error);
      return res.status(404).json({ error: 'Código no válido' });
    }

    const projectId = project.id;

    const [
      rendersResult,
      documentsResult,
      diagnosisResult,
      materialsResult,
      equipmentResult,
      notesResult,
      toursResult,
      categoriesResult,
      moodboardImagesResult,
      catalogTypesResult,
    ] = await Promise.all([
      supabase.from('project_renders').select('*').eq('project_id', projectId).order('display_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }),
      supabase.from('project_documents').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
      supabase.from('project_diagnosis').select('*').eq('project_id', projectId).single(),
      supabase.from('project_material_selections').select('*').eq('project_id', projectId).order('display_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }),
      supabase.from('project_equipment_selections').select('*').eq('project_id', projectId).order('display_order', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }),
      supabase.from('project_notes').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
      supabase.from('project_tours').select('*').eq('project_id', projectId).order('created_at', { ascending: true }),
      supabase.from('project_categories').select('*').eq('project_id', projectId).order('display_order', { ascending: true }),
      supabase.from('project_moodboard_images').select('*').eq('project_id', projectId).order('display_order', { ascending: true }),
      // Tipos de catálogo (Materiales, Mobiliario, Iluminación...) — para agrupar
      // los "Listados" del cliente en un desplegable por tipo, con su nombre y orden.
      supabase.from('catalog_types').select('name, slug, display_order').order('display_order', { ascending: true, nullsFirst: false }),
    ]);

    let diagnosisData = diagnosisResult.data || null;
    let diagnosisImages = [];

    if (diagnosisData) {
      const { data: imgs } = await supabase
        .from('project_diagnosis_images')
        .select('*')
        .eq('diagnosis_id', diagnosisData.id)
        .order('created_at', { ascending: false });
      diagnosisImages = imgs || [];
    }

    // Solo proyectos con capítulos: los antiguos devuelven null y el portal no cambia
    const historiaCompleta = await getHistoriaPublica(projectId).catch(() => null);
    // sin usuario asignado el proyecto se ve como en un portfolio: sin documentos ni entregables descargables
    const descarga = await puedeDescargar(req, projectId).catch(() => false);
    const historia = historiaCompleta && !descarga ? { ...historiaCompleta, entregables: [] } : historiaCompleta;

    const responsible_email = project.responsible?.email || null;
    const responsible_name = project.responsible?.name || null;

    const allRenders = rendersResult.data || [];
    const allTours = toursResult.data || [];
    // vista de portfolio (sin usuario): se ve la selección (foto, nombre, marca…) pero nada comercial ni interno
    const soloVista = (x) => (descarga ? x : { ...x, purchase_link: null, show_purchase_link: false, datasheet_url: null, quantity: null, show_quantity: false, notes: null });
    const allMaterials = (materialsResult.data || []).map(soloVista);
    const allEquipment = (equipmentResult.data || []).map(soloVista);
    const allCategories = categoriesResult.data || [];

    const categoryIds = allCategories.map(c => c.id);
    const { data: allCategoryItems } = categoryIds.length
      ? await supabase.from('category_items').select('*').in('category_id', categoryIds).order('display_order', { ascending: true })
      : { data: [] };

    const categories = allCategories.map(c => ({
      ...c,
      items: (allCategoryItems || []).filter(i => i.category_id === c.id).map(i => (descarga ? i : { ...i, file_url: null })),
      materials: allMaterials.filter(m => m.category_id === c.id),
      equipment: allEquipment.filter(e => e.category_id === c.id),
    }));

    res.json({
      project: {
        ...project,
        responsible_name,
        responsible_email,
        renders: allRenders,
        puede_descargar: descarga,
        documents: descarga ? (documentsResult.data || []) : [],
        diagnosis: diagnosisData
          ? { ...diagnosisData, images: diagnosisImages }
          : null,
        materials: allMaterials,
        equipment: allEquipment,
        catalog_types: catalogTypesResult.data || [],
        notes: descarga ? (notesResult.data || []) : [],
        tours: allTours,
        categories,
        historia,
        moodboard: {
          description: project.moodboard_description || '',
          images: moodboardImagesResult.data || [],
          palette: project.moodboard_palette || [],
        },
      },
    });
  } catch (err) {
    console.error('by-code exception:', err);
    res.status(500).json({ error: 'Error al buscar proyecto' });
  }
});

// ══════════════════════════════════════════════════════════════════════
// TRABAJOS (portfolio público) — proyectos reales con portfolio_published
// = true. Solo se devuelven campos seguros: nunca cliente, contacto,
// presupuesto ni notas internas.
// ══════════════════════════════════════════════════════════════════════

router.get('/public/portfolio', async (req, res) => {
  try {
    // Los trabajos antiguos (tabla portfolio_projects, sueltos) se siguen
    // enseñando tal cual para no romper lo que ya hay publicado — se
    // enseñan primero, en su orden de siempre, y los proyectos nuevos
    // conectados van después. Con el tiempo, todo pasará a ser conectado.
    const [{ data: legacy }, { data: linked, error }] = await Promise.all([
      supabase.from('portfolio_projects').select('id, title, slug, description, cover_url, images, display_order, category').order('display_order', { ascending: true }),
      supabase.from('client_projects')
        .select('id, project_name, portfolio_slug, portfolio_concept, cover_image_url, portfolio_order, portfolio_category')
        .eq('portfolio_published', true)
        .not('portfolio_slug', 'is', null)
        .order('created_at', { ascending: false }),
    ]);
    if (error) throw error;

    const legacyProjects = (legacy || []).map(p => ({
      id: p.id,
      type: 'legacy',
      slug: p.slug,
      title: p.title,
      description: p.description || '',
      cover_url: (p.cover_url && !p.cover_url.startsWith('blob:')) ? p.cover_url : (p.images || []).find(u => u && !u.startsWith('blob:')) || null,
      // El listado de admin (SectionTrabajos) necesita el array completo para
      // precargar las imágenes ya subidas al editar y para el badge "N fotos"
      // — antes no se mandaba, así que el modal de edición se abría siempre
      // vacío aunque el proyecto ya tuviera fotos guardadas.
      images: p.images || [],
      category: p.category || null,
      order: p.display_order ?? Infinity,
    }));
    const linkedProjects = (linked || []).map(p => ({
      id: p.id,
      type: 'linked',
      slug: p.portfolio_slug,
      title: p.project_name,
      description: p.portfolio_concept ? p.portfolio_concept.slice(0, 160) : '',
      cover_url: p.cover_image_url,
      category: p.portfolio_category || null,
      order: p.portfolio_order ?? Infinity,
    }));
    // Orden único: si tiene un orden guardado (por arrastrar/flechas en el
    // panel) se respeta ese; si no, los antiguos van primero (como siempre)
    // y los nuevos conectados detrás, por fecha de creación.
    const merged = [...legacyProjects, ...linkedProjects]
      .sort((a, b) => a.order - b.order)
      .map(({ order, ...p }) => p);
    // Metros cuadrados y, en los proyectos del CRM, algunas fotos (para el mosaico de ideas)
    const datos = await leerDatosWeb().catch(() => ({}));
    const idsLinked = linkedProjects.map(p => p.id);
    const { data: renders } = idsLinked.length
      ? await supabase.from('project_renders').select('project_id, url').in('project_id', idsLinked).order('display_order', { ascending: true, nullsFirst: false })
      : { data: [] };
    for (const p of merged) {
      p.m2 = datos[p.id]?.m2 || null;
      if (p.type === 'linked') p.images = (renders || []).filter(r => r.project_id === p.id).slice(0, 6).map(r => r.url);
    }
    res.json({ projects: merged });
  } catch (err) {
    console.error('Error al listar trabajos:', err);
    res.status(500).json({ error: 'Error al listar trabajos' });
  }
});

// GET /client-projects/portfolio/candidates — todos los proyectos reales con sus
// datos de publicación, para el panel de Trabajos (publicar / editar / quitar).
router.get('/portfolio/candidates', authenticateToken, requireTrabajos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('client_projects')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ projects: data || [] });
  } catch (err) {
    console.error('Error al listar proyectos para publicar:', err);
    res.status(500).json({ error: 'Error al listar proyectos' });
  }
});

// PUT /client-projects/portfolio/reorder — guarda el orden único de Trabajos
// (mezcla proyectos antiguos sueltos y nuevos conectados). Recibe la lista
// completa en el orden deseado: [{id, type: 'legacy'|'linked'}, ...].
router.put('/portfolio/reorder', authenticateToken, requireTrabajos, async (req, res) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items)) return res.status(400).json({ error: 'Formato inválido' });

    await Promise.all(items.map((item, i) => {
      if (item.type === 'legacy') {
        return supabase.from('portfolio_projects').update({ display_order: i }).eq('id', item.id);
      }
      return supabase.from('client_projects').update({ portfolio_order: i }).eq('id', item.id);
    }));

    res.json({ message: 'Orden guardado' });
  } catch (err) {
    console.error('Error al guardar el orden de trabajos:', err);
    res.status(500).json({ error: 'Error al guardar el orden' });
  }
});

router.get('/public/portfolio/:slug', async (req, res) => {
  try {
    const { data: project, error } = await supabase
      .from('client_projects')
      .select('id, project_name, portfolio_slug, portfolio_concept, portfolio_before_text, portfolio_result_text, cover_image_url, testimonial_video_url, moodboard_palette')
      .eq('portfolio_slug', req.params.slug)
      .eq('portfolio_published', true)
      .maybeSingle();
    if (error) throw error;

    if (!project) {
      // Trabajo antiguo (tabla suelta portfolio_projects) — se enseña tal
      // cual, solo con la sección "El resultado" (sus fotos de siempre).
      const { data: legacy } = await supabase.from('portfolio_projects').select('*').eq('slug', req.params.slug).maybeSingle();
      if (!legacy) return res.status(404).json({ error: 'No encontrado' });
      return res.json({
        project: {
          kind: 'legacy',
          m2: (await leerDatosWeb().catch(() => ({})))[legacy.id]?.m2 || null,
          plano_url: await planoWebUrl(legacy.id).catch(() => null),
          slug: legacy.slug,
          title: legacy.title,
          concept: legacy.description || '',
          before_text: '',
          result_text: '',
          cover_url: (legacy.cover_url && !legacy.cover_url.startsWith('blob:')) ? legacy.cover_url : null,
          moodboard_images: [],
          moodboard_palette: [],
          before_photos: [],
          result_images: (legacy.images || []).filter(u => u && !u.startsWith('blob:')),
          testimonial_video_url: null,
        },
      });
    }

    const [{ data: moodboardImgs }, { data: renders }, needsForm, { data: eqSel }, { data: matSel }] = await Promise.all([
      supabase.from('project_moodboard_images').select('url').eq('project_id', project.id).order('display_order', { ascending: true }),
      supabase.from('project_renders').select('url').eq('project_id', project.id).order('display_order', { ascending: true, nullsFirst: false }),
      supabase.from('project_needs_forms').select('id').eq('project_id', project.id).maybeSingle().then(r => r.data),
      supabase.from('project_equipment_selections').select('name, brand, image_url').eq('project_id', project.id).order('display_order', { ascending: true, nullsFirst: false }).limit(60),
      supabase.from('project_material_selections').select('name, brand, image_url').eq('project_id', project.id).order('display_order', { ascending: true, nullsFirst: false }).limit(60),
    ]);
    // Solo nombre, marca y foto: nunca precios ni datos del cliente. Primero los que tienen foto.
    const publicos = (list) => { const vistos = new Set(); return (list || []).filter(i => i.name && !vistos.has(i.name.toLowerCase()) && vistos.add(i.name.toLowerCase())).sort((a, b) => (b.image_url ? 1 : 0) - (a.image_url ? 1 : 0)).slice(0, 12).map(i => ({ name: i.name, brand: i.brand || '', image_url: i.image_url || null })); };

    let beforePhotos = [];
    if (needsForm) {
      const { data: photos } = await supabase.from('project_needs_form_photos').select('url').eq('form_id', needsForm.id).order('display_order', { ascending: true });
      beforePhotos = (photos || []).map(p => p.url);
    }

    res.json({
      project: {
        slug: project.portfolio_slug,
        title: project.project_name,
        concept: project.portfolio_concept || '',
        before_text: project.portfolio_before_text || '',
        result_text: project.portfolio_result_text || '',
        cover_url: project.cover_image_url,
        // Las imágenes del moodboard son referencias internas (inspiración de terceros): no se publican.
        moodboard_images: [],
        moodboard_palette: project.moodboard_palette || [],
        before_photos: beforePhotos,
        result_images: (renders || []).map(r => r.url),
        testimonial_video_url: project.testimonial_video_url || null,
        plano_url: await planoWebUrl(project.id).catch(() => null),
        m2: (await leerDatosWeb().catch(() => ({})))[project.id]?.m2 || null,
        equipment: publicos(eqSel),
        materials: publicos(matSel),
      },
    });
  } catch (err) {
    console.error('Error al cargar trabajo público:', err);
    res.status(500).json({ error: 'Error al cargar el proyecto' });
  }
});

/**
 * POST /api/client-projects
 * Crear un nuevo proyecto de cliente
 */
router.post('/', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { client_name, project_name, client_email, access_code, phase = 0, urgency = 'normal', responsible_id, notes, lead_id, venta_id, tipo_proyecto, capitulos_orden, capitulos_extra } = req.body;

    if (!client_name || !project_name || !access_code) {
      return res.status(400).json({ error: 'Nombre del cliente, proyecto y código son requeridos' });
    }

    const { data: existing } = await supabase
      .from('client_projects')
      .select('id')
      .eq('access_code', access_code.toUpperCase())
      .single();

    if (existing) {
      return res.status(400).json({ error: 'Este código ya está en uso' });
    }

    const { data, error } = await supabase
      .from('client_projects')
      .insert({
        client_name: client_name.trim(),
        project_name: project_name.trim(),
        client_email: client_email?.trim() || null,
        access_code: access_code.toUpperCase(),
        phase: parseInt(phase),
        urgency,
        responsible_id: responsible_id || null,
        notes: notes?.trim() || null,
        lead_id: lead_id || null,
        venta_id: venta_id || null,
        // Solo si llega un tipo válido; sin él, el proyecto se crea igual que siempre
        ...(TIPOS_PROYECTO.includes(tipo_proyecto) ? { tipo_proyecto } : {}),
      })
      .select('*, responsible:employees!responsible_id(id, name)')
      .single();

    if (error) throw error;
    await applyPhaseTaskTemplates(data.id, data.phase);
    await applyDefaultCategories(data.id);
    if (TIPOS_PROYECTO.includes(tipo_proyecto)) {
      // La historia es opcional: si falla, el proyecto ya está creado y se puede generar luego
      await crearHistoria(data.id, tipo_proyecto, capitulos_orden, capitulos_extra).catch(e => console.error('Error al crear la historia del proyecto:', e));
    }
    res.status(201).json({ project: data });
  } catch (error) {
    console.error('Error al crear proyecto:', error);
    res.status(500).json({ error: 'Error al crear proyecto' });
  }
});

/**
 * PUT /api/client-projects/:id
 * Actualizar un proyecto de cliente
 */
router.put('/:id', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { client_name, project_name, client_email, phase, urgency, responsible_id, notes, active, lead_id, venta_id, status, cover_image_url, memoria_intro, portfolio_published, portfolio_category, portfolio_slug, portfolio_concept, portfolio_before_text, portfolio_result_text, portfolio_result_notes, testimonial_video_url } = req.body;

    const updates = {};
    if (memoria_intro !== undefined) updates.memoria_intro = memoria_intro?.trim() || null;
    if (portfolio_published !== undefined) updates.portfolio_published = !!portfolio_published;
    if (portfolio_category !== undefined) updates.portfolio_category = portfolio_category || null;
    if (portfolio_slug !== undefined) updates.portfolio_slug = portfolio_slug?.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || null;
    if (portfolio_concept !== undefined) updates.portfolio_concept = portfolio_concept?.trim() || null;
    if (portfolio_before_text !== undefined) updates.portfolio_before_text = portfolio_before_text?.trim() || null;
    if (portfolio_result_text !== undefined) updates.portfolio_result_text = portfolio_result_text?.trim() || null;
    if (portfolio_result_notes !== undefined) updates.portfolio_result_notes = portfolio_result_notes?.trim() || null;
    if (testimonial_video_url !== undefined) updates.testimonial_video_url = testimonial_video_url?.trim() || null;
    if (client_name !== undefined) updates.client_name = client_name.trim();
    if (project_name !== undefined) updates.project_name = project_name.trim();
    if (client_email !== undefined) updates.client_email = client_email?.trim() || null;
    if (phase !== undefined) updates.phase = parseInt(phase);
    if (urgency !== undefined) updates.urgency = urgency;
    if (responsible_id !== undefined) updates.responsible_id = responsible_id || null;
    if (notes !== undefined) updates.notes = notes?.trim() || null;
    if (active !== undefined) updates.active = active;
    if (lead_id !== undefined) updates.lead_id = lead_id || null;
    if (venta_id !== undefined) updates.venta_id = venta_id || null;
    if (status !== undefined) updates.status = status;
    if (cover_image_url !== undefined) updates.cover_image_url = cover_image_url?.trim() || null;
    // cambiar el código anula el enlace antiguo del cliente; todo lo demás (planos, documentos, historia…) va por id y se queda
    if (req.body.access_code !== undefined) {
      const nuevo = String(req.body.access_code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      const { data: actual } = await supabase.from('client_projects').select('access_code').eq('id', req.params.id).maybeSingle();
      if (nuevo !== actual?.access_code) {
      if (nuevo.length < 6) return res.status(400).json({ error: 'El código debe tener al menos 6 letras o números' });
      const { data: otro } = await supabase.from('client_projects').select('id').eq('access_code', nuevo).neq('id', req.params.id).maybeSingle();
      if (otro) return res.status(400).json({ error: 'Ese código ya lo usa otro proyecto' });
      updates.access_code = nuevo;
      }
    }

    const { data, error } = await supabase
      .from('client_projects')
      .update(updates)
      .eq('id', req.params.id)
      .select('*, responsible:employees!responsible_id(id, name)')
      .single();

    if (error) throw error;
    if (updates.phase !== undefined) await applyPhaseTaskTemplates(req.params.id, updates.phase);
    res.json({ project: data });
  } catch (error) {
    if (error.code === '23505' && error.message?.includes('portfolio_slug')) {
      return res.status(400).json({ error: 'Esa URL de Trabajos ya la usa otro proyecto — elige otra.' });
    }
    console.error('Error al actualizar proyecto:', error);
    res.status(500).json({ error: 'Error al actualizar proyecto' });
  }
});

/**
 * DELETE /api/client-projects/:id
 * Eliminar un proyecto (solo admin_superior)
 */
router.delete('/:id', authenticateToken, requireAdminSuperior, async (req, res) => {
  try {
    const { error } = await supabase
      .from('client_projects')
      .delete()
      .eq('id', req.params.id);

    if (error) throw error;
    res.json({ message: 'Proyecto eliminado' });
  } catch (error) {
    console.error('Error al eliminar proyecto:', error);
    res.status(500).json({ error: 'Error al eliminar proyecto' });
  }
});

/**
 * POST /api/client-projects/:id/cover
 * Sube (o reemplaza) la portada del proyecto
 */
router.post('/:id/cover', authenticateToken, requireProyectos, uploadRenderFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo' });
    const url = await uploadProjectRender(req.file.buffer, req.file.originalname, req.file.mimetype, req.params.id);
    const { data, error } = await supabase
      .from('client_projects')
      .update({ cover_image_url: url })
      .eq('id', req.params.id)
      .select('cover_image_url')
      .single();
    if (error) throw error;
    res.json({ cover_image_url: data.cover_image_url });
  } catch (error) {
    console.error('Error al subir portada:', error);
    res.status(500).json({ error: 'Error al subir portada' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// RENDERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/renders
 */
router.put('/:id/renders/reorder', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids requeridos' });
    }
    await Promise.all(
      ids.map((renderId, index) =>
        supabase.from('project_renders').update({ display_order: index }).eq('id', renderId).eq('project_id', req.params.id)
      )
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al reordenar renders' });
  }
});

router.get('/:id/renders', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_renders')
      .select('*')
      .eq('project_id', req.params.id)
      .order('display_order', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ renders: data });
  } catch (error) {
    console.error('Error al obtener renders:', error);
    res.status(500).json({ error: 'Error al obtener renders' });
  }
});

/**
 * POST /api/client-projects/:id/renders
 */
router.post('/:id/renders', authenticateToken, requireProyectos, uploadRenderFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }

    const { name, version, phase_number } = req.body;
    const projectId = req.params.id;

    const url = await uploadProjectRender(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
      projectId
    );

    const { data: maxRow } = await supabase
      .from('project_renders')
      .select('display_order')
      .eq('project_id', projectId)
      .order('display_order', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    const nextOrder = (maxRow?.display_order ?? -1) + 1;

    const { data, error } = await supabase
      .from('project_renders')
      .insert({
        project_id: projectId,
        url,
        name: name?.trim() || req.file.originalname,
        version: version?.trim() || null,
        display_order: nextOrder,
        phase_number: phase_number != null && phase_number !== '' ? parseInt(phase_number) : null,
      })
      .select('*')
      .single();

    if (error) throw error;
    res.status(201).json({ render: data });
  } catch (error) {
    console.error('Error al subir render:', error);
    res.status(500).json({ error: 'Error al subir render' });
  }
});

/**
 * POST /api/client-projects/:id/portfolio-concept-ai
 * Genera (no guarda) un texto de concepto para Trabajos a partir del
 * moodboard y el planteamiento interno — nunca menciona datos
 * confidenciales. Se revisa y se guarda a mano con PUT /:id.
 */
router.post('/:id/portfolio-concept-ai', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('project_name, moodboard_description, moodboard_palette, memoria_intro').eq('id', req.params.id).single();
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado' });

    const paletteText = (project.moodboard_palette || []).length ? project.moodboard_palette.join(', ') : 'No hay.';

    const system = `Eres el redactor de la web de Ranuse Design, un estudio de diseño de espacios deportivos (home gyms) en España. Te paso información interna de un proyecto ya diseñado, incluida su paleta de colores (códigos hex). Escribe un texto de CONCEPTO breve (3-5 frases) para la página pública de "Trabajos" de este proyecto, en tono profesional e inspirador, centrado en la idea de diseño, la paleta de colores y el resultado buscado — NUNCA menciones nombres de clientes, direcciones, precios ni ningún dato confidencial o personal, aunque aparezcan en la información que te paso. Responde solo con el texto del concepto, sin títulos ni comillas.`;
    const userMsg = `PROYECTO: ${project.project_name || '—'}\n\nDESCRIPCIÓN DE ESTILO/MOODBOARD:\n${project.moodboard_description?.trim() || 'No hay.'}\n\nPALETA DE COLORES (hex):\n${paletteText}\n\nPLANTEAMIENTO INTERNO:\n${project.memoria_intro?.trim() || 'No hay.'}`;

    const response = await callClaude({ system, messages: [{ role: 'user', content: userMsg }], maxTokens: 400 });
    const textBlock = (response.content || []).find(b => b.type === 'text');
    const concept = textBlock?.text?.trim();
    if (!concept) return res.status(502).json({ error: 'La IA no devolvió texto' });
    res.json({ concept });
  } catch (err) {
    console.error('Error al generar concepto IA:', err);
    res.status(500).json({ error: err.message || 'Error al generar el concepto' });
  }
});

/**
 * POST /api/client-projects/:id/portfolio-before-ai
 * Genera (no guarda) el texto de "El antes" para Trabajos — qué problema u
 * objetivo había, a partir de la descripción libre y notas del Programa de
 * Necesidades. Nunca menciona datos confidenciales.
 */
router.post('/:id/portfolio-before-ai', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('project_name').eq('id', req.params.id).single();
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado' });
    const { data: form } = await supabase.from('project_needs_forms').select('brief, admin_notes').eq('project_id', req.params.id).maybeSingle();

    const brief = form?.brief?.trim() || '';
    const notas = form?.admin_notes?.trim() || '';
    if (!brief && !notas) return res.status(400).json({ error: 'Rellena antes la descripción del Programa de Necesidades — la IA la necesita para escribir "El antes".' });

    const system = `Eres el redactor de la web de Ranuse Design, un estudio de diseño de espacios deportivos (home gyms) en España. Te paso información interna sobre la situación de partida de un proyecto (lo que había antes de intervenir, qué problema o inconveniente tenía el cliente, qué buscaba conseguir). Escribe un texto breve (2-4 frases) para la sección "El antes" de la página pública de "Trabajos" de este proyecto, explicando el punto de partida y el objetivo que se buscaba, en tono profesional — NUNCA menciones nombres de clientes, direcciones, precios ni ningún dato confidencial o personal, aunque aparezcan en la información que te paso. Responde solo con el texto, sin títulos ni comillas.`;
    const userMsg = `PROYECTO: ${project.project_name || '—'}\n\nDESCRIPCIÓN LIBRE:\n${brief || 'No hay.'}\n\nNOTAS INTERNAS:\n${notas || 'No hay.'}`;

    const response = await callClaude({ system, messages: [{ role: 'user', content: userMsg }], maxTokens: 300 });
    const textBlock = (response.content || []).find(b => b.type === 'text');
    const text = textBlock?.text?.trim();
    if (!text) return res.status(502).json({ error: 'La IA no devolvió texto' });
    res.json({ text });
  } catch (err) {
    console.error('Error al generar texto "El antes" IA:', err);
    res.status(500).json({ error: err.message || 'Error al generar el texto' });
  }
});

/**
 * POST /api/client-projects/:id/portfolio-result-ai
 * Genera (no guarda) el texto de "El resultado" para Trabajos — qué se
 * consiguió — a partir de tus propias indicaciones (portfolio_result_notes)
 * y del resto del contexto del proyecto. Nunca menciona datos confidenciales.
 */
router.post('/:id/portfolio-result-ai', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('project_name, portfolio_before_text, portfolio_concept, portfolio_result_notes').eq('id', req.params.id).single();
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado' });

    const indicaciones = project.portfolio_result_notes?.trim() || '';
    if (!indicaciones) return res.status(400).json({ error: 'Escribe antes tus indicaciones sobre el resultado — la IA las necesita para escribir el texto.' });

    const system = `Eres el redactor de la web de Ranuse Design, un estudio de diseño de espacios deportivos (home gyms) en España. Te paso el punto de partida del proyecto, el concepto de diseño, y tus propias indicaciones sobre lo conseguido con el resultado final. Escribe un texto breve (2-4 frases) para la sección "El resultado" de la página pública de "Trabajos" de este proyecto, destacando qué se logró y cómo responde al objetivo inicial, en tono profesional e inspirador — NUNCA menciones nombres de clientes, direcciones, precios ni ningún dato confidencial o personal, aunque aparezcan en la información que te paso. Responde solo con el texto, sin títulos ni comillas.`;
    const userMsg = `PROYECTO: ${project.project_name || '—'}\n\nEL ANTES:\n${project.portfolio_before_text?.trim() || 'No hay.'}\n\nCONCEPTO/SOLUCIÓN:\n${project.portfolio_concept?.trim() || 'No hay.'}\n\nTUS INDICACIONES SOBRE LO CONSEGUIDO:\n${indicaciones}`;

    const response = await callClaude({ system, messages: [{ role: 'user', content: userMsg }], maxTokens: 300 });
    const textBlock = (response.content || []).find(b => b.type === 'text');
    const text = textBlock?.text?.trim();
    if (!text) return res.status(502).json({ error: 'La IA no devolvió texto' });
    res.json({ text });
  } catch (err) {
    console.error('Error al generar texto "El resultado" IA:', err);
    res.status(500).json({ error: err.message || 'Error al generar el texto' });
  }
});

/**
 * DELETE /api/client-projects/:id/renders/:renderId
 */
router.delete('/:id/renders/:renderId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: render, error: fetchError } = await supabase
      .from('project_renders')
      .select('url')
      .eq('id', req.params.renderId)
      .eq('project_id', req.params.id)
      .single();

    if (fetchError || !render) {
      return res.status(404).json({ error: 'Render no encontrado' });
    }

    await deleteProjectRender(render.url);

    const { error } = await supabase
      .from('project_renders')
      .delete()
      .eq('id', req.params.renderId);

    if (error) throw error;
    res.json({ message: 'Render eliminado' });
  } catch (error) {
    console.error('Error al eliminar render:', error);
    res.status(500).json({ error: 'Error al eliminar render' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// MOODBOARD (imágenes + descripción del estilo, a nivel de proyecto entero —
// se muestra al cliente justo después del Programa de Necesidades)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/moodboard
 */
router.get('/:id/moodboard', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const [{ data: project, error: errProject }, { data: images, error: errImages }] = await Promise.all([
      supabase.from('client_projects').select('moodboard_description, moodboard_palette').eq('id', req.params.id).single(),
      supabase.from('project_moodboard_images').select('*').eq('project_id', req.params.id).order('display_order', { ascending: true }),
    ]);
    if (errProject) throw errProject;
    if (errImages) throw errImages;
    res.json({ description: project?.moodboard_description || '', palette: project?.moodboard_palette || [], images: images || [] });
  } catch (error) {
    console.error('Error al obtener moodboard:', error);
    res.status(500).json({ error: 'Error al obtener el moodboard' });
  }
});

/**
 * PUT /api/client-projects/:id/moodboard
 * Body: { description, palette }
 * palette: array de códigos hex, ej. ["#0a0a0a", "#beb0a2"]
 */
router.put('/:id/moodboard', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { description, palette } = req.body;
    const updates = {};
    if (description !== undefined) updates.moodboard_description = description?.trim() || null;
    if (palette !== undefined) updates.moodboard_palette = Array.isArray(palette) ? palette.filter(c => /^#[0-9a-fA-F]{3,8}$/.test(c)) : [];
    const { error } = await supabase
      .from('client_projects')
      .update(updates)
      .eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Moodboard actualizado' });
  } catch (error) {
    console.error('Error al actualizar moodboard:', error);
    res.status(500).json({ error: 'Error al actualizar el moodboard' });
  }
});

/**
 * PUT /api/client-projects/:id/listados-intro
 * Texto de introducción de la sección "Listados" que ve el cliente. Si se
 * deja vacío, el cliente ve un texto genérico por defecto (definido en el
 * frontend), igual que ya pasa con el intro_text de las categorías.
 */
router.put('/:id/listados-intro', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { intro, title } = req.body;
    const updates = {};
    if (intro !== undefined) updates.listados_intro_text = intro?.trim() || null;
    if (title !== undefined) updates.listados_title = title?.trim() || null;
    const { error } = await supabase
      .from('client_projects')
      .update(updates)
      .eq('id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Listados actualizado' });
  } catch (error) {
    console.error('Error al actualizar la introducción de Listados:', error);
    res.status(500).json({ error: 'Error al actualizar la introducción' });
  }
});

/**
 * POST /api/client-projects/:id/moodboard/images
 * Acepta una o varias imágenes a la vez (campo "images").
 */
router.post('/:id/moodboard/images', authenticateToken, requireProyectos, uploadMoodboardImages, handleMulterError, async (req, res) => {
  try {
    const files = req.files || [];
    if (files.length === 0) return res.status(400).json({ error: 'No se recibió ninguna imagen' });

    const projectId = req.params.id;
    const { data: maxRow } = await supabase
      .from('project_moodboard_images')
      .select('display_order')
      .eq('project_id', projectId)
      .order('display_order', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    let nextOrder = (maxRow?.display_order ?? -1) + 1;

    const inserted = [];
    for (const file of files) {
      const url = await uploadMoodboardImage(file.buffer, file.originalname, file.mimetype, projectId);
      const { data, error } = await supabase
        .from('project_moodboard_images')
        .insert({ project_id: projectId, url, display_order: nextOrder })
        .select('*')
        .single();
      if (error) throw error;
      inserted.push(data);
      nextOrder += 1;
    }

    res.status(201).json({ images: inserted });
  } catch (error) {
    console.error('Error al subir imagen del moodboard:', error);
    res.status(500).json({ error: 'Error al subir la imagen' });
  }
});

/**
 * POST /api/client-projects/:id/moodboard/images/from-url
 * Añade al moodboard una imagen que ya existe en otro sitio (p.ej. tu
 * biblioteca de Referencias), sin volver a subirla — solo guarda la URL.
 * Body: { urls: [url, url, ...] }
 */
router.post('/:id/moodboard/images/from-url', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const urls = (req.body.urls || []).filter(Boolean);
    if (urls.length === 0) return res.status(400).json({ error: 'No se recibió ninguna URL' });

    const projectId = req.params.id;
    const { data: maxRow } = await supabase
      .from('project_moodboard_images')
      .select('display_order')
      .eq('project_id', projectId)
      .order('display_order', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    let nextOrder = (maxRow?.display_order ?? -1) + 1;

    const toInsert = urls.map(url => ({ project_id: projectId, url, display_order: nextOrder++ }));
    const { data, error } = await supabase.from('project_moodboard_images').insert(toInsert).select('*');
    if (error) throw error;

    res.status(201).json({ images: data });
  } catch (error) {
    console.error('Error al añadir imagen al moodboard:', error);
    res.status(500).json({ error: 'Error al añadir la imagen' });
  }
});

/**
 * PUT /api/client-projects/:id/moodboard/images/reorder
 * Body: { ids: [imageId, imageId, ...] }
 */
router.put('/:id/moodboard/images/reorder', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids debe ser un array' });
    await Promise.all(
      ids.map((imageId, index) =>
        supabase.from('project_moodboard_images').update({ display_order: index }).eq('id', imageId).eq('project_id', req.params.id)
      )
    );
    res.json({ message: 'Orden guardado' });
  } catch (error) {
    console.error('Error al reordenar moodboard:', error);
    res.status(500).json({ error: 'Error al reordenar el moodboard' });
  }
});

/**
 * PUT /api/client-projects/:id/moodboard/images/:imageId
 * Body: { tipo?, nota? } — qué se quiere de esa imagen (estilo general, detalle, material…) y un comentario libre.
 * La IA lo usa para entender por qué está la imagen en el moodboard.
 */
router.put('/:id/moodboard/images/:imageId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const cambios = {};
    if (req.body?.tipo !== undefined) {
      const tipo = String(req.body.tipo || '').trim();
      if (tipo && !Object.keys(TIPOS_REFERENCIA).includes(tipo)) return res.status(400).json({ error: 'Tipo de referencia no válido' });
      cambios.tipo = tipo || null;
    }
    if (req.body?.nota !== undefined) cambios.nota = String(req.body.nota || '').trim().slice(0, 600) || null;
    if (!Object.keys(cambios).length) return res.status(400).json({ error: 'Nada que guardar' });
    const { data, error } = await supabase.from('project_moodboard_images').update(cambios).eq('id', req.params.imageId).eq('project_id', req.params.id).select('*').single();
    if (error) {
      if (error.code === '42703' || /column .* does not exist|tipo|nota/i.test(error.message || '')) return res.status(409).json({ error: 'Falta ejecutar el SQL v80 en Supabase (columnas «tipo» y «nota» del moodboard)' });
      throw error;
    }
    res.json({ image: data });
  } catch (error) {
    console.error('Error al guardar la nota de la imagen del moodboard:', error);
    res.status(500).json({ error: 'No se pudo guardar la nota' });
  }
});

/**
 * DELETE /api/client-projects/:id/moodboard/images/:imageId
 */
router.delete('/:id/moodboard/images/:imageId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: image, error: fetchError } = await supabase
      .from('project_moodboard_images')
      .select('url')
      .eq('id', req.params.imageId)
      .eq('project_id', req.params.id)
      .single();
    if (fetchError || !image) return res.status(404).json({ error: 'Imagen no encontrada' });

    await deleteMoodboardImage(image.url);

    const { error } = await supabase.from('project_moodboard_images').delete().eq('id', req.params.imageId);
    if (error) throw error;
    res.json({ message: 'Imagen eliminada' });
  } catch (error) {
    console.error('Error al eliminar imagen del moodboard:', error);
    res.status(500).json({ error: 'Error al eliminar la imagen' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DOCUMENTS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/documents
 */
router.get('/:id/documents', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_documents')
      .select('*')
      .eq('project_id', req.params.id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ documents: data });
  } catch (error) {
    console.error('Error al obtener documentos:', error);
    res.status(500).json({ error: 'Error al obtener documentos' });
  }
});

/**
 * POST /api/client-projects/:id/documents
 */
router.post('/:id/documents', authenticateToken, requireProyectos, uploadDocumentFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }

    const { name, doc_type } = req.body;
    const projectId = req.params.id;

    const url = await uploadProjectDocument(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
      projectId
    );

    const { data, error } = await supabase
      .from('project_documents')
      .insert({
        project_id: projectId,
        url,
        name: name?.trim() || req.file.originalname,
        doc_type: doc_type?.trim() || 'otro',
      })
      .select('*')
      .single();

    if (error) throw error;
    res.status(201).json({ document: data });
  } catch (error) {
    console.error('Error al subir documento:', error);
    res.status(500).json({ error: 'Error al subir documento' });
  }
});

/**
 * DELETE /api/client-projects/:id/documents/:docId
 */
router.delete('/:id/documents/:docId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: doc, error: fetchError } = await supabase
      .from('project_documents')
      .select('url')
      .eq('id', req.params.docId)
      .eq('project_id', req.params.id)
      .single();

    if (fetchError || !doc) {
      return res.status(404).json({ error: 'Documento no encontrado' });
    }

    await deleteProjectDocument(doc.url);

    const { error } = await supabase
      .from('project_documents')
      .delete()
      .eq('id', req.params.docId);

    if (error) throw error;
    res.json({ message: 'Documento eliminado' });
  } catch (error) {
    console.error('Error al eliminar documento:', error);
    res.status(500).json({ error: 'Error al eliminar documento' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// INVOICES (facturas de compra/venta — SOLO INTERNO, el cliente nunca las ve)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/invoices
 */
router.get('/:id/invoices', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_invoices')
      .select('*')
      .eq('project_id', req.params.id)
      .order('fecha', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ invoices: data });
  } catch (error) {
    console.error('Error al obtener facturas:', error);
    res.status(500).json({ error: 'Error al obtener facturas' });
  }
});

/**
 * POST /api/client-projects/:id/invoices
 */
router.post('/:id/invoices', authenticateToken, requireProyectos, uploadDocumentFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }
    const { tipo, numero_factura, fecha, importe, contraparte, notas } = req.body;
    if (!['compra', 'venta'].includes(tipo)) {
      return res.status(400).json({ error: 'tipo debe ser "compra" o "venta"' });
    }
    const projectId = req.params.id;

    const url = await uploadProjectInvoice(req.file.buffer, req.file.originalname, req.file.mimetype, projectId);

    const { data, error } = await supabase
      .from('project_invoices')
      .insert({
        project_id: projectId,
        tipo,
        numero_factura: numero_factura?.trim() || null,
        fecha: fecha || null,
        importe: importe ? parseFloat(importe) : null,
        contraparte: contraparte?.trim() || null,
        notas: notas?.trim() || null,
        url,
        file_name: req.file.originalname,
        uploaded_by: req.user.id,
      })
      .select('*')
      .single();

    if (error) throw error;
    res.status(201).json({ invoice: data });
  } catch (error) {
    console.error('Error al subir factura:', error);
    res.status(500).json({ error: 'Error al subir factura' });
  }
});

/**
 * DELETE /api/client-projects/:id/invoices/:invoiceId
 */
router.delete('/:id/invoices/:invoiceId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: inv, error: fetchError } = await supabase
      .from('project_invoices')
      .select('url')
      .eq('id', req.params.invoiceId)
      .eq('project_id', req.params.id)
      .single();

    if (fetchError || !inv) {
      return res.status(404).json({ error: 'Factura no encontrada' });
    }

    await deleteProjectInvoice(inv.url);

    const { error } = await supabase.from('project_invoices').delete().eq('id', req.params.invoiceId);
    if (error) throw error;
    res.json({ message: 'Factura eliminada' });
  } catch (error) {
    console.error('Error al eliminar factura:', error);
    res.status(500).json({ error: 'Error al eliminar factura' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PHASE DOCUMENTS (documentos con código, agrupados por fase 0-5)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/phase-documents
 */
router.get('/:id/phase-documents', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_phase_documents')
      .select('*')
      .eq('project_id', req.params.id)
      .order('phase_number', { ascending: true })
      .order('display_order', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ documents: data });
  } catch (error) {
    console.error('Error al obtener documentos de fase:', error);
    res.status(500).json({ error: 'Error al obtener documentos de fase' });
  }
});

/**
 * POST /api/client-projects/:id/phase-documents
 */
router.post('/:id/phase-documents', authenticateToken, requireProyectos, uploadDocumentFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }

    const { name, code, phase_number } = req.body;
    const projectId = req.params.id;

    if (!code?.trim() || phase_number === undefined || phase_number === '') {
      return res.status(400).json({ error: 'Código y fase son requeridos' });
    }

    const url = await uploadProjectDocument(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
      projectId
    );

    const { data, error } = await supabase
      .from('project_phase_documents')
      .insert({
        project_id: projectId,
        phase_number: parseInt(phase_number),
        code: code.trim(),
        name: name?.trim() || req.file.originalname,
        file_url: url,
      })
      .select('*')
      .single();

    if (error) throw error;
    res.status(201).json({ document: data });
  } catch (error) {
    console.error('Error al subir documento de fase:', error);
    res.status(500).json({ error: 'Error al subir documento de fase' });
  }
});

/**
 * PUT /api/client-projects/:id/phase-documents/:docId
 */
router.put('/:id/phase-documents/:docId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { name, code, phase_number } = req.body;
    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (code !== undefined) updates.code = code.trim();
    if (phase_number !== undefined) updates.phase_number = parseInt(phase_number);

    const { data, error } = await supabase
      .from('project_phase_documents')
      .update(updates)
      .eq('id', req.params.docId)
      .eq('project_id', req.params.id)
      .select('*')
      .single();

    if (error) throw error;
    res.json({ document: data });
  } catch (error) {
    console.error('Error al actualizar documento de fase:', error);
    res.status(500).json({ error: 'Error al actualizar documento de fase' });
  }
});

/**
 * DELETE /api/client-projects/:id/phase-documents/:docId
 */
router.delete('/:id/phase-documents/:docId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: doc, error: fetchError } = await supabase
      .from('project_phase_documents')
      .select('file_url')
      .eq('id', req.params.docId)
      .eq('project_id', req.params.id)
      .single();

    if (fetchError || !doc) {
      return res.status(404).json({ error: 'Documento no encontrado' });
    }

    await deleteProjectDocument(doc.file_url);

    const { error } = await supabase
      .from('project_phase_documents')
      .delete()
      .eq('id', req.params.docId);

    if (error) throw error;
    res.json({ message: 'Documento eliminado' });
  } catch (error) {
    console.error('Error al eliminar documento de fase:', error);
    res.status(500).json({ error: 'Error al eliminar documento de fase' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PHASE CONTENT (texto de introducción editable por fase)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/phase-content
 */
router.get('/:id/phase-content', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_phase_content')
      .select('*')
      .eq('project_id', req.params.id);

    if (error) throw error;
    res.json({ content: data });
  } catch (error) {
    console.error('Error al obtener contenido de fase:', error);
    res.status(500).json({ error: 'Error al obtener contenido de fase' });
  }
});

/**
 * PUT /api/client-projects/:id/phase-content/:phaseNumber
 * Upsert del intro_text de una fase
 */
router.put('/:id/phase-content/:phaseNumber', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { intro_text } = req.body;
    const projectId = req.params.id;
    const phaseNumber = parseInt(req.params.phaseNumber);

    const { data, error } = await supabase
      .from('project_phase_content')
      .upsert(
        { project_id: projectId, phase_number: phaseNumber, intro_text: intro_text ?? '', updated_at: new Date().toISOString() },
        { onConflict: 'project_id,phase_number' }
      )
      .select('*')
      .single();

    if (error) throw error;
    res.json({ content: data });
  } catch (error) {
    console.error('Error al actualizar contenido de fase:', error);
    res.status(500).json({ error: 'Error al actualizar contenido de fase' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DIAGNOSIS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/asignados — diseñadores con acceso al proyecto (además del responsable)
 * PUT /api/client-projects/:id/asignados { employee_ids: [...] } — solo el administrador
 */
router.get('/:id/asignados', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase.from('project_assignees').select('employee_id, employee:employees(id, name, email)').eq('project_id', req.params.id);
    if (error) return res.json({ asignados: [], sinTabla: true });
    res.json({ asignados: (data || []).map(a => a.employee).filter(Boolean) });
  } catch (e) { console.error('asignados:', e); res.status(500).json({ error: 'No se pudieron cargar los asignados' }); }
});
router.put('/:id/asignados', authenticateToken, requireAdminSuperior, async (req, res) => {
  try {
    const ids = [...new Set((Array.isArray(req.body?.employee_ids) ? req.body.employee_ids : []).filter(x => typeof x === 'string'))];
    const pid = req.params.id;
    const { error: e0 } = await supabase.from('project_assignees').delete().eq('project_id', pid);
    if (e0) return res.status(500).json({ error: 'Falta crear la tabla de asignados (ejecuta el SQL v75 en Supabase).' });
    if (ids.length) {
      const { error } = await supabase.from('project_assignees').insert(ids.map(employee_id => ({ project_id: pid, employee_id })));
      if (error) throw error;
    }
    res.json({ ok: true, total: ids.length });
  } catch (e) { console.error('asignados put:', e); res.status(500).json({ error: 'No se pudieron guardar los asignados' }); }
});

/**
 * GET /api/client-projects/:id/panel
 * Todo lo que un diseñador necesita ver de un vistazo: cómo está el espacio ahora,
 * qué se ha pedido (cliente y equipo) y cómo va cada parte del proyecto.
 */
router.get('/:id/panel', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const pid = req.params.id;
    const { data: proy, error: errP } = await supabase.from('client_projects')
      .select('id, client_name, project_name, phase, urgency, status, tipo_proyecto, cover_image_url, created_at, notes, responsible:employees!responsible_id(id, name)')
      .eq('id', pid).maybeSingle();
    if (errP) throw errP;
    if (!proy) return res.status(404).json({ error: 'Proyecto no encontrado' });
    const cuenta = (tabla, col = 'project_id') => supabase.from(tabla).select('id', { count: 'exact', head: true }).eq(col, pid).then(r => r.count || 0);
    const asig = await supabase.from('project_assignees').select('employee:employees(id, name)').eq('project_id', pid).then(r => (r.data || []).map(x => x.employee?.name).filter(Boolean));
    const [form, notas, tareas, planos, moodN, rendersN, docsN, equipN, matN, caps] = await Promise.all([
      supabase.from('project_needs_forms').select('id, status, brief, client_summary, admin_notes, filled_by_name, submitted_at').eq('project_id', pid).maybeSingle().then(r => r.data),
      supabase.from('project_notes').select('id, content, created_at').eq('project_id', pid).order('created_at', { ascending: false }).limit(8).then(r => r.data || []),
      supabase.from('tasks').select('id, title, description, done, priority, due_date, assigned_to').eq('project_id', pid).order('done', { ascending: true }).order('due_date', { ascending: true, nullsFirst: false }).limit(30).then(r => r.data || []),
      supabase.from('mediciones').select('id, nombre, resumen, updated_at').eq('project_id', pid).order('updated_at', { ascending: false }).limit(5).then(r => r.data || []),
      cuenta('project_moodboard_images'), cuenta('project_renders'), cuenta('project_documents'),
      cuenta('project_equipment_selections'), cuenta('project_material_selections'),
      supabase.from('capitulos').select('id, titulo, render_url').eq('proyecto_id', pid).order('orden', { ascending: true }).then(r => r.data || []),
    ]);
    let fotos = [], medidas = [];
    if (form?.id) {
      const [f, m] = await Promise.all([
        supabase.from('project_needs_form_photos').select('url, caption').eq('form_id', form.id).order('display_order', { ascending: true }).limit(12).then(r => r.data || []),
        supabase.from('project_needs_form_measurements').select('space_name, largo, ancho, alto, notes').eq('form_id', form.id).order('display_order', { ascending: true }).then(r => r.data || []),
      ]);
      fotos = f; medidas = m;
    }
    const p0 = planos[0] || null, r = p0?.resumen || null;
    const plano = p0 ? {
      id: p0.id, nombre: p0.nombre || 'Sin nombre', actualizado: p0.updated_at, total: planos.length,
      m2: r ? Math.round((r.salas || []).reduce((t, x) => t + (x.area_m2 || 0), 0) * 10) / 10 : null,
      salas: r ? (r.salas || []).length : null, altura: r?.altura_cm || null,
      puertas: r?.puertas ?? null, ventanas: r?.ventanas ?? null,
      equipos: r ? (r.equipos || []).reduce((t, x) => t + (x.n || 0), 0) : null,
      luminarias: r ? (r.luminarias || []).reduce((t, x) => t + (x.n || 0), 0) : null,
    } : null;
    res.json({
      proyecto: { id: proy.id, cliente: proy.client_name, nombre: proy.project_name, fase: proy.phase, urgencia: proy.urgency, estado: proy.status, tipo: proy.tipo_proyecto, responsable: proy.responsible?.name || null, asignados: asig, creado: proy.created_at },
      espacio: { fotos, medidas, plano },
      pedido: {
        brief: form?.brief || '', resumen_cliente: form?.client_summary || '', notas_equipo: form?.admin_notes || '',
        formulario: form ? { estado: form.status, rellenado_por: form.filled_by_name || null, enviado: form.submitted_at } : null,
        notas: notas, tareas,
      },
      progreso: {
        necesidades: { formulario: form?.status || null, fotos: fotos.length, medidas: medidas.length },
        portada: !!proy.cover_image_url, moodboard: moodN, renders: rendersN, documentos: docsN,
        historia: { capitulos: caps.length },
        planos: planos.length, equipos: equipN, materiales: matN,
      },
    });
  } catch (e) {
    console.error('Error en el panel del proyecto:', e);
    res.status(500).json({ error: 'No se pudo cargar el resumen del proyecto' });
  }
});

/**
 * GET /api/client-projects/:id/diagnosis
 */
router.get('/:id/diagnosis', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: diagnosis, error } = await supabase
      .from('project_diagnosis')
      .select('*')
      .eq('project_id', req.params.id)
      .single();

    if (error && error.code !== 'PGRST116') throw error;

    if (!diagnosis) {
      return res.json({ diagnosis: null });
    }

    const { data: images, error: imgError } = await supabase
      .from('project_diagnosis_images')
      .select('*')
      .eq('diagnosis_id', diagnosis.id)
      .order('created_at', { ascending: false });

    if (imgError) throw imgError;

    res.json({ diagnosis: { ...diagnosis, images: images || [] } });
  } catch (error) {
    console.error('Error al obtener diagnóstico:', error);
    res.status(500).json({ error: 'Error al obtener diagnóstico' });
  }
});

/**
 * PUT /api/client-projects/:id/diagnosis
 * Upsert diagnosis content (text)
 */
router.put('/:id/diagnosis', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { content } = req.body;
    const projectId = req.params.id;

    const { data, error } = await supabase
      .from('project_diagnosis')
      .upsert(
        { project_id: projectId, content: content ?? '', updated_at: new Date().toISOString() },
        { onConflict: 'project_id' }
      )
      .select('*')
      .single();

    if (error) throw error;
    res.json({ diagnosis: data });
  } catch (error) {
    console.error('Error al actualizar diagnóstico:', error);
    res.status(500).json({ error: 'Error al actualizar diagnóstico' });
  }
});

/**
 * POST /api/client-projects/:id/diagnosis/images
 */
router.post('/:id/diagnosis/images', authenticateToken, requireProyectos, uploadDiagnosisImageFile, handleMulterError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }

    const projectId = req.params.id;

    // Ensure diagnosis row exists
    const { data: existing } = await supabase
      .from('project_diagnosis')
      .select('id')
      .eq('project_id', projectId)
      .single();

    let diagnosisId;
    if (existing) {
      diagnosisId = existing.id;
    } else {
      const { data: created, error: createError } = await supabase
        .from('project_diagnosis')
        .insert({ project_id: projectId, content: '' })
        .select('id')
        .single();
      if (createError) throw createError;
      diagnosisId = created.id;
    }

    const url = await uploadDiagnosisImage(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
      projectId
    );

    const { data, error } = await supabase
      .from('project_diagnosis_images')
      .insert({ diagnosis_id: diagnosisId, url })
      .select('*')
      .single();

    if (error) throw error;
    res.status(201).json({ image: data });
  } catch (error) {
    console.error('Error al subir imagen de diagnóstico:', error);
    res.status(500).json({ error: 'Error al subir imagen de diagnóstico' });
  }
});

/**
 * DELETE /api/client-projects/:id/diagnosis/images/:imgId
 */
router.delete('/:id/diagnosis/images/:imgId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: img, error: fetchError } = await supabase
      .from('project_diagnosis_images')
      .select('url')
      .eq('id', req.params.imgId)
      .single();

    if (fetchError || !img) {
      return res.status(404).json({ error: 'Imagen no encontrada' });
    }

    await deleteDiagnosisImage(img.url);

    const { error } = await supabase
      .from('project_diagnosis_images')
      .delete()
      .eq('id', req.params.imgId);

    if (error) throw error;
    res.json({ message: 'Imagen eliminada' });
  } catch (error) {
    console.error('Error al eliminar imagen de diagnóstico:', error);
    res.status(500).json({ error: 'Error al eliminar imagen de diagnóstico' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// MATERIALS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/materials
 */
router.put('/:id/materials/reorder', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids requeridos' });
    }
    await Promise.all(
      ids.map((selId, index) =>
        supabase.from('project_material_selections').update({ display_order: index }).eq('id', selId).eq('project_id', req.params.id)
      )
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al reordenar materiales' });
  }
});

router.get('/:id/materials', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_material_selections')
      .select('*')
      .eq('project_id', req.params.id)
      .order('display_order', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ materials: data });
  } catch (error) {
    console.error('Error al obtener materiales:', error);
    res.status(500).json({ error: 'Error al obtener materiales' });
  }
});

/**
 * POST /api/client-projects/:id/materials
 */
router.post('/:id/materials', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { name, brand, category, category_type, location, notes, image_url, catalog_product_id, phase_number, category_id, code, datasheet_url, quantity, purchase_link, show_purchase_link, lumens, watts, color_temperature, color } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'El nombre del material es requerido' });
    }

    const { data, error } = await supabase
      .from('project_material_selections')
      .insert({
        project_id: req.params.id,
        name: name.trim(),
        brand: brand?.trim() || null,
        category: category?.trim() || null,
        category_type: category_type?.trim() || 'material',
        location: location?.trim() || null,
        notes: notes?.trim() || null,
        image_url: image_url?.trim() || null,
        catalog_product_id: catalog_product_id || null,
        phase_number: phase_number != null && phase_number !== '' ? parseInt(phase_number) : null,
        category_id: category_id || null,
        code: code?.trim() || null,
        datasheet_url: datasheet_url?.trim() || null,
        quantity: quantity != null && quantity !== '' ? parseFloat(quantity) : 1,
        purchase_link: purchase_link?.trim() || null,
        show_purchase_link: !!show_purchase_link,
        lumens: lumens ? parseInt(lumens) : null,
        watts: watts ? parseFloat(watts) : null,
        color_temperature: color_temperature?.trim() || null,
        color: color?.trim() || null,
      })
      .select('*')
      .single();

    if (error) throw error;
    res.status(201).json({ material: data });
  } catch (error) {
    console.error('Error al crear material:', error);
    res.status(500).json({ error: 'Error al crear material' });
  }
});

/**
 * PUT /api/client-projects/:id/materials/:selId
 */
router.put('/:id/materials/:selId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { brand, category, location, notes, phase_number, code, datasheet_url, quantity, purchase_link, show_purchase_link, lumens, watts, color_temperature, color, name, image_url, catalog_product_id } = req.body;

    const updates = {};
    if (name !== undefined && String(name).trim()) updates.name = String(name).trim();
    if (image_url !== undefined) updates.image_url = image_url?.trim() || null;
    if (catalog_product_id !== undefined) updates.catalog_product_id = /^[0-9a-f-]{36}$/i.test(String(catalog_product_id || '')) ? catalog_product_id : null;
    if (brand !== undefined) updates.brand = brand?.trim() || null;
    if (category !== undefined) updates.category = category?.trim() || null;
    if (location !== undefined) updates.location = location?.trim() || null;
    if (notes !== undefined) updates.notes = notes?.trim() || null;
    if (phase_number !== undefined) updates.phase_number = phase_number != null && phase_number !== '' ? parseInt(phase_number) : null;
    if (code !== undefined) updates.code = code?.trim() || null;
    if (datasheet_url !== undefined) updates.datasheet_url = datasheet_url?.trim() || null;
    if (quantity !== undefined) updates.quantity = quantity != null && quantity !== '' ? parseFloat(quantity) : 1;
    if (purchase_link !== undefined) updates.purchase_link = purchase_link?.trim() || null;
    if (show_purchase_link !== undefined) updates.show_purchase_link = !!show_purchase_link;
    if (lumens !== undefined) updates.lumens = lumens ? parseInt(lumens) : null;
    if (watts !== undefined) updates.watts = watts ? parseFloat(watts) : null;
    if (color_temperature !== undefined) updates.color_temperature = color_temperature?.trim() || null;
    if (color !== undefined) updates.color = color?.trim() || null;

    const { data, error } = await supabase
      .from('project_material_selections')
      .update(updates)
      .eq('id', req.params.selId)
      .eq('project_id', req.params.id)
      .select('*')
      .single();

    if (error) throw error;
    res.json({ material: data });
  } catch (error) {
    console.error('Error al actualizar material:', error);
    res.status(500).json({ error: 'Error al actualizar material' });
  }
});

/**
 * DELETE /api/client-projects/:id/materials/:selId
 */
router.delete('/:id/materials/:selId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { error } = await supabase
      .from('project_material_selections')
      .delete()
      .eq('id', req.params.selId)
      .eq('project_id', req.params.id);

    if (error) throw error;
    res.json({ message: 'Material eliminado' });
  } catch (error) {
    console.error('Error al eliminar material:', error);
    res.status(500).json({ error: 'Error al eliminar material' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// EQUIPMENT
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/equipment
 */
router.put('/:id/equipment/reorder', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids requeridos' });
    }
    await Promise.all(
      ids.map((selId, index) =>
        supabase.from('project_equipment_selections').update({ display_order: index }).eq('id', selId).eq('project_id', req.params.id)
      )
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al reordenar equipamiento' });
  }
});

router.get('/:id/equipment', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_equipment_selections')
      .select('*')
      .eq('project_id', req.params.id)
      .order('display_order', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ equipment: data });
  } catch (error) {
    console.error('Error al obtener equipamiento:', error);
    res.status(500).json({ error: 'Error al obtener equipamiento' });
  }
});

/**
 * POST /api/client-projects/:id/equipment
 */
router.post('/:id/equipment', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { name, brand, category, category_type, quantity, color, notes, catalog_product_id, image_url, purchase_link, show_purchase_link, show_quantity, phase_number, category_id, code, datasheet_url, location, lumens, watts, color_temperature } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'El nombre del equipo es requerido' });
    }

    // Si viene de un producto del catálogo y no se indica enlace propio, se hereda el suyo
    let resolvedLink = purchase_link?.trim() || null;
    if (!resolvedLink && catalog_product_id) {
      const { data: catalogProduct } = await supabase
        .from('catalog_products')
        .select('link')
        .eq('id', catalog_product_id)
        .single();
      resolvedLink = catalogProduct?.link || null;
    }

    const { data, error } = await supabase
      .from('project_equipment_selections')
      .insert({
        project_id: req.params.id,
        name: name.trim(),
        brand: brand?.trim() || null,
        category: category?.trim() || null,
        category_type: category_type?.trim() || 'mobiliario',
        quantity: quantity != null ? parseInt(quantity) : 1,
        color: color?.trim() || null,
        notes: notes?.trim() || null,
        catalog_product_id: catalog_product_id || null,
        image_url: image_url?.trim() || null,
        purchase_link: resolvedLink,
        show_purchase_link: show_purchase_link === true,
        show_quantity: show_quantity !== undefined ? show_quantity === true : true,
        phase_number: phase_number != null && phase_number !== '' ? parseInt(phase_number) : null,
        category_id: category_id || null,
        code: code?.trim() || null,
        datasheet_url: datasheet_url?.trim() || null,
        location: location?.trim() || null,
        lumens: lumens ? parseInt(lumens) : null,
        watts: watts ? parseFloat(watts) : null,
        color_temperature: color_temperature?.trim() || null,
      })
      .select('*')
      .single();

    if (error) throw error;
    res.status(201).json({ equipment: data });
  } catch (error) {
    console.error('Error al crear equipo:', error);
    res.status(500).json({ error: 'Error al crear equipo' });
  }
});

/**
 * GET /api/client-projects/:id/link-info?url=...
 * Lee el nombre y la foto principal de la página de un producto (etiquetas og:title / og:image) para rellenar un producto suelto al pegar su enlace.
 */
router.get('/:id/link-info', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const u = new URL(String(req.query.url || '').trim());
    if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i.test(u.hostname) || !u.hostname.includes('.')) return res.status(400).json({ error: 'Enlace no válido' });
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(u.href, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RanuseBot/1.0)', 'Accept': 'text/html' } }).finally(() => clearTimeout(t));
    const html = (await r.text()).slice(0, 1500000);
    const meta = (k) => {
      const a = html.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + k + '["\'][^>]*content=["\']([^"\']+)["\']', 'i')) || html.match(new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]*(?:property|name)=["\']' + k + '["\']', 'i'));
      return a ? a[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() : '';
    };
    let title = meta('og:title') || meta('twitter:title') || (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').trim();
    let image = meta('og:image') || meta('twitter:image') || '';
    if (image) { try { image = new URL(image, u.href).href; } catch { image = ''; } }
    res.json({ title: title.slice(0, 160), image });
  } catch (error) {
    res.status(200).json({ title: '', image: '' });
  }
});

/**
 * POST /api/client-projects/:id/equipment-suelto
 * Producto de un solo uso para el listado del proyecto: nombre, enlace y foto (archivo o URL). No se guarda en el catálogo.
 */
router.post('/:id/equipment-suelto', authenticateToken, requireProyectos, uploadRenderFile, handleMulterError, async (req, res) => {
  try {
    const b = req.body || {}, name = String(b.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Falta el nombre' });
    let image_url = /^https?:\/\//i.test(b.image_url || '') ? String(b.image_url).trim() : null;
    if (req.file) image_url = await uploadProjectRender(req.file.buffer, req.file.originalname || 'foto.png', req.file.mimetype, req.params.id);
    const link = /^https?:\/\//i.test(b.purchase_link || '') ? String(b.purchase_link).trim() : null;
    const { data, error } = await supabase.from('project_equipment_selections').insert({
      project_id: req.params.id, name: name.slice(0, 200), brand: b.brand?.trim() || null, category: b.category?.trim() || null,
      category_type: b.category_type?.trim() || 'mobiliario', quantity: Number(b.quantity) > 0 ? parseInt(b.quantity) : 1,
      notes: b.notes?.trim() || null, catalog_product_id: null, image_url, purchase_link: link, show_purchase_link: !!link, show_quantity: true,
      category_id: b.category_id || null,
    }).select('*').single();
    if (error) throw error;
    res.status(201).json({ equipment: data });
  } catch (error) {
    console.error('Error al crear producto suelto:', error);
    res.status(500).json({ error: 'No se pudo añadir el producto' });
  }
});

/**
 * DELETE /api/client-projects/:id/equipment/:selId
 */
router.delete('/:id/equipment/:selId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { error } = await supabase
      .from('project_equipment_selections')
      .delete()
      .eq('id', req.params.selId)
      .eq('project_id', req.params.id);

    if (error) throw error;
    res.json({ message: 'Equipo eliminado' });
  } catch (error) {
    console.error('Error al eliminar equipo:', error);
    res.status(500).json({ error: 'Error al eliminar equipo' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// TOURS 3D
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/tours
 */
router.get('/:id/tours', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_tours')
      .select('*')
      .eq('project_id', req.params.id)
      .order('created_at', { ascending: true });
    if (error) throw error;
    res.json({ tours: data });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener tours' });
  }
});

/**
 * POST /api/client-projects/:id/tours
 */
router.post('/:id/tours', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { name, url, phase_number } = req.body;
    if (!name?.trim() || !url?.trim()) {
      return res.status(400).json({ error: 'Nombre y URL son requeridos' });
    }
    const { data, error } = await supabase
      .from('project_tours')
      .insert({
        project_id: req.params.id,
        name: name.trim(),
        url: url.trim(),
        phase_number: phase_number != null && phase_number !== '' ? parseInt(phase_number) : null,
      })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json({ tour: data });
  } catch (error) {
    res.status(500).json({ error: 'Error al crear tour' });
  }
});

/**
 * PUT /api/client-projects/:id/tours/:tourId
 */
router.put('/:id/tours/:tourId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { name, url, phase_number } = req.body;
    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (url !== undefined) updates.url = url.trim();
    if (phase_number !== undefined) updates.phase_number = phase_number != null && phase_number !== '' ? parseInt(phase_number) : null;

    const { data, error } = await supabase
      .from('project_tours')
      .update(updates)
      .eq('id', req.params.tourId)
      .eq('project_id', req.params.id)
      .select('*')
      .single();
    if (error) throw error;
    res.json({ tour: data });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar tour' });
  }
});

/**
 * DELETE /api/client-projects/:id/tours/:tourId
 */
router.delete('/:id/tours/:tourId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { error } = await supabase
      .from('project_tours')
      .delete()
      .eq('id', req.params.tourId)
      .eq('project_id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Tour eliminado' });
  } catch (error) {
    res.status(500).json({ error: 'Error al eliminar tour' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// NOTES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/client-projects/:id/notes
 */
router.get('/:id/notes', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_notes')
      .select('*')
      .eq('project_id', req.params.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ notes: data });
  } catch (error) {
    console.error('Error al obtener notas:', error);
    res.status(500).json({ error: 'Error al obtener notas' });
  }
});

/**
 * POST /api/client-projects/:id/notes
 */
router.post('/:id/notes', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content?.trim()) return res.status(400).json({ error: 'El contenido es requerido' });
    const { data, error } = await supabase
      .from('project_notes')
      .insert({ project_id: req.params.id, content: content.trim() })
      .select('*')
      .single();
    if (error) throw error;
    res.status(201).json({ note: data });
  } catch (error) {
    console.error('Error al crear nota:', error);
    res.status(500).json({ error: 'Error al crear nota' });
  }
});

/**
 * DELETE /api/client-projects/:id/notes/:noteId
 */
router.delete('/:id/notes/:noteId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { error } = await supabase
      .from('project_notes')
      .delete()
      .eq('id', req.params.noteId)
      .eq('project_id', req.params.id);
    if (error) throw error;
    res.json({ message: 'Nota eliminada' });
  } catch (error) {
    console.error('Error al eliminar nota:', error);
    res.status(500).json({ error: 'Error al eliminar nota' });
  }
});
router.put('/:id/equipment/:selId', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { quantity, youtube_url, extra_images, purchase_link, show_purchase_link, show_quantity, phase_number, code, datasheet_url, location, lumens, watts, color_temperature, color, name, brand, image_url, catalog_product_id, notes } = req.body;

    const updates = {};
    if (name !== undefined && String(name).trim()) updates.name = String(name).trim();
    if (brand !== undefined) updates.brand = brand?.trim() || null;
    if (image_url !== undefined) updates.image_url = image_url?.trim() || null;
    if (catalog_product_id !== undefined) updates.catalog_product_id = /^[0-9a-f-]{36}$/i.test(String(catalog_product_id || '')) ? catalog_product_id : null;
    if (quantity !== undefined) updates.quantity = parseInt(quantity);
    if (youtube_url !== undefined) updates.youtube_url = youtube_url?.trim() || null;
    if (extra_images !== undefined) updates.extra_images = Array.isArray(extra_images) ? extra_images : [];
    if (purchase_link !== undefined) updates.purchase_link = purchase_link?.trim() || null;
    if (show_purchase_link !== undefined) updates.show_purchase_link = show_purchase_link === true;
    if (show_quantity !== undefined) updates.show_quantity = show_quantity === true;
    if (phase_number !== undefined) updates.phase_number = phase_number != null && phase_number !== '' ? parseInt(phase_number) : null;
    if (code !== undefined) updates.code = code?.trim() || null;
    if (datasheet_url !== undefined) updates.datasheet_url = datasheet_url?.trim() || null;
    if (location !== undefined) updates.location = location?.trim() || null;
    if (lumens !== undefined) updates.lumens = lumens ? parseInt(lumens) : null;
    if (watts !== undefined) updates.watts = watts ? parseFloat(watts) : null;
    if (color_temperature !== undefined) updates.color_temperature = color_temperature?.trim() || null;
    if (color !== undefined) updates.color = color?.trim() || null;
    if (notes !== undefined) updates.notes = notes?.trim() || null;

    const { data, error } = await supabase
      .from('project_equipment_selections')
      .update(updates)
      .eq('id', req.params.selId)
      .eq('project_id', req.params.id)
      .select('*')
      .single();

    if (error) throw error;
    res.json({ equipment: data });
  } catch (error) {
    console.error('Error al actualizar equipo:', error);
    res.status(500).json({ error: 'Error al actualizar equipo' });
  }
});
/**
 * GET /api/client-projects/:id/listado-proveedores?tipo=&categoria=
 * Proveedores que hay en el listado con sus productos, y los demás proveedores del CRM (otros) para poder mover a ellos
 */
async function listadoProveedores(projectId, q) {
  const [grupos, contactos] = await Promise.all([lineasListado(projectId, q).then(gruposProveedor), supabase.from('contacts').select('name').order('name')]);
  const ya = new Set(grupos.map(g => g.clave));
  return {
    proveedores: grupos.map(g => ({ clave: g.clave, proveedor: g.proveedor, productos: g.items.length, items: g.items.map(x => ({ id: x.id, name: x.name, quantity: x.quantity ?? 1, image_url: x.image_url, manual: x._prov !== undefined })) })),
    otros: (contactos.data || []).map(c => c.name).filter(n => n && !ya.has(claveProveedor(n))),
  };
}
router.get('/:id/listado-proveedores', authenticateToken, requireProyectos, async (req, res) => {
  try {
    res.json(await listadoProveedores(req.params.id, req.query));
  } catch (error) {
    console.error('Error al agrupar por proveedor:', error);
    res.status(500).json({ error: 'No se pudieron leer los proveedores' });
  }
});

/**
 * PUT /api/client-projects/:id/listado-proveedores?tipo=&categoria=   { ids: [...], proveedor: 'TZFIT' | '' | null }
 * Mueve productos a otro proveedor. '' = sin proveedor · null = volver a deducirlo solo. Devuelve el listado actualizado.
 */
router.put('/:id/listado-proveedores', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { ids, proveedor } = req.body || {};
    if (!Array.isArray(ids) || !(proveedor === null || typeof proveedor === 'string')) return res.status(400).json({ error: 'Datos no válidos' });
    const delProyecto = new Set((await lineasListado(req.params.id)).map(x => x.id)), validos = ids.filter(id => delProyecto.has(id));
    if (!validos.length) return res.status(400).json({ error: 'Esos productos no están en el listado' });
    await moverAProveedor(req.params.id, validos, proveedor);
    res.json(await listadoProveedores(req.params.id, req.query));
  } catch (error) {
    console.error('Error al mover de proveedor:', error);
    res.status(500).json({ error: 'No se pudo mover' });
  }
});

/**
 * GET /api/client-projects/:id/xlsx-proveedores?tipo=&categoria=&proveedor=<clave>
 * Excel con una pestaña por proveedor (o solo la del indicado)
 */
router.get('/:id/xlsx-proveedores', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('project_name, client_name, listados_title').eq('id', req.params.id).single();
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado' });
    let grupos = await gruposProveedor(await lineasListado(req.params.id, req.query));
    if (req.query.proveedor) grupos = grupos.filter(g => g.clave === req.query.proveedor);
    if (!grupos.length) return res.status(400).json({ error: 'No hay nada de ese proveedor para exportar' });
    const titulo = [project.listados_title || project.project_name, project.client_name].filter(Boolean).join(' · ');
    const buf = await excelPorProveedor({ grupos, fotos: await fotosListado(grupos.flatMap(g => g.items)), titulo });
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="listado-proveedores.xlsx"' }).send(buf);
  } catch (error) {
    console.error('Error al generar el Excel por proveedor:', error);
    res.status(500).json({ error: 'No se pudo generar el Excel' });
  }
});

// PDF con fichas (foto, nombre, marca, color, especificaciones, enlace y unidades). Devuelve el Buffer.
// pedido: lista de compra para el cliente; si no, solicitud de presupuesto con huecos para que el proveedor ponga precio y plazo.
async function pdfListado({ project, items, proveedor, fotos, pedido }) {
    const PDFDocument = (await import('pdfkit')).default;
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true }), trozos = [];
    const hecho = new Promise((ok, mal) => { doc.on('data', t => trozos.push(t)); doc.on('end', () => ok(Buffer.concat(trozos))); doc.on('error', mal); });
    const W = doc.page.width, M = 36, ancho = W - M * 2, norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
    doc.font('Helvetica-Bold').fontSize(18).fillColor('#111').text((pedido ? 'Pedido' : 'Solicitud de presupuesto') + (proveedor ? ' · ' + norm(proveedor) : ''), M, M, { width: ancho });
    doc.font('Helvetica').fontSize(10).fillColor('#555').text(norm(project.listados_title || project.project_name || '') + (project.client_name ? '  ·  ' + norm(project.client_name) : '') + '  ·  ' + new Date().toLocaleDateString('es-ES'), M, doc.y + 2);
    const uds = items.reduce((s, it) => s + (Number(it.quantity ?? 1) || 0), 0);
    doc.moveDown(0.6).fontSize(9).fillColor('#333').text(pedido
      ? `${items.length} ${items.length === 1 ? 'producto' : 'productos'}  ·  ${uds} ${uds === 1 ? 'unidad' : 'unidades'} en total`
      : 'Rogamos nos remitan su oferta con precio unitario, plazo de entrega, condiciones de pago y garantía para los siguientes artículos. Si algún artículo no está disponible, indiquen la alternativa equivalente.', M, doc.y, { width: ancho });
    let y = doc.y + 12;
    items.forEach((it) => {
      const tw0 = ancho - 108 - 118;
      doc.font('Helvetica-Bold').fontSize(11);
      const nameH = doc.heightOfString(norm(it.name), { width: tw0 });
      const notesH = it.notes ? Math.min(60, doc.font('Helvetica').fontSize(8.5).heightOfString(norm(it.notes), { width: tw0 })) : 0;
      const H = Math.max(104, Math.ceil(9 + nameH + 14 + 14 + (notesH ? notesH + 3 : 0) + 22));
      if (y + H > doc.page.height - 50) { doc.addPage(); y = M; }
      doc.roundedRect(M, y, ancho, H, 6).lineWidth(0.7).strokeColor('#c9c9c9').stroke();
      const f = fotos.get(it), fx = M + 8;
      if (f) { try { doc.image(f, fx, y + 8, { fit: [88, 88], align: 'center', valign: 'center' }); } catch { /* imagen no válida */ } }
      else { doc.rect(fx, y + 8, 88, 88).fillColor('#f1f1f1').fill(); doc.fontSize(7).fillColor('#aaa').text('sin foto', fx, y + 48, { width: 88, align: 'center' }); }
      const tx = M + 108, tw = ancho - 108 - 118;
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#111').text(norm(it.name), tx, y + 9, { width: tw });
      doc.font('Helvetica').fontSize(8.5).fillColor('#666').text([it.brand, it.category, it.code && '#' + it.code].filter(Boolean).map(norm).join('  ·  '), tx, doc.y + 1, { width: tw, height: 11, ellipsis: true });
      const specs = [it.color && 'Color/acabado: ' + norm(it.color), it.lumens && it.lumens + ' lm', it.watts && it.watts + ' W', it.color_temperature && norm(it.color_temperature), it.location && 'Ubicación: ' + norm(it.location)].filter(Boolean).join('   ');
      if (specs) doc.fontSize(8.5).fillColor('#333').text(specs, tx, doc.y + 3, { width: tw, height: 11, ellipsis: true });
      if (it.notes) doc.fontSize(8.5).fillColor('#333').text(norm(it.notes), tx, doc.y + 3, { width: tw, height: 60, ellipsis: true });
      const link = /^https?:\/\//i.test(it.purchase_link || '') ? it.purchase_link : (/^https?:\/\//i.test(it.datasheet_url || '') ? it.datasheet_url : '');
      const pre = link && enlaceOrientativo(it, link) ? 'Orientativo: ' : '', cabe = 70 - pre.length;
      if (link) doc.fontSize(7.5).fillColor('#1a56db').text(pre + norm(link).slice(0, cabe) + (link.length > cabe ? '…' : ''), tx, y + H - 15, { width: tw, link, underline: true, lineBreak: false });
      const rx = M + ancho - 110;
      doc.moveTo(rx - 6, y + 8).lineTo(rx - 6, y + H - 8).lineWidth(0.5).strokeColor('#ddd').stroke();
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#111').text('Cantidad', rx, y + 9, { width: 104 }).fontSize(15).text(String(it.quantity ?? 1) + ' ud', rx, y + 20, { width: 104 });
      if (!pedido) {
        doc.font('Helvetica').fontSize(8).fillColor('#555').text('Precio unitario:', rx, y + 46).text('Plazo (días):', rx, y + 72);
        doc.moveTo(rx, y + 66).lineTo(rx + 100, y + 66).lineWidth(0.5).strokeColor('#999').stroke(); doc.moveTo(rx, y + 92).lineTo(rx + 100, y + 92).stroke();
      }
      y += H + 8;
    });
    const n = doc.bufferedPageRange().count;
    // sin margen inferior: si no, el pie salta a una página nueva en blanco
    for (let p = 0; p < n; p++) { doc.switchToPage(p); doc.page.margins.bottom = 0; doc.font('Helvetica').fontSize(8).fillColor('#999').text('Ranuse Design · ' + (p + 1) + '/' + n, M, doc.page.height - 30, { width: ancho, align: 'right', lineBreak: false }); }
    doc.end();
    return hecho;
}

/**
 * GET /api/client-projects/:id/pdf-presupuesto?tipo=<slug de la sección>|todo&categoria=&modo=pedido&proveedor=<clave>
 * modo=pedido: lista de compra para el cliente; sin modo: solicitud de presupuesto. Con proveedor solo sale lo de ese proveedor.
 */
router.get('/:id/pdf-presupuesto', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('project_name, client_name, listados_title').eq('id', req.params.id).single();
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado' });
    let items = await lineasListado(req.params.id, req.query), proveedor = '';
    if (req.query.proveedor) {
      const g = (await gruposProveedor(items)).find(x => x.clave === req.query.proveedor);
      items = g?.items || []; proveedor = g && g.clave !== 'sin-proveedor' ? g.proveedor : '';
    }
    if (!items.length) return res.status(400).json({ error: 'No hay nada en esta sección para exportar' });
    const pdf = await pdfListado({ project, items, proveedor, fotos: await fotosListado(items), pedido: req.query.modo === 'pedido' });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="listado.pdf"' }).send(pdf);
  } catch (error) {
    console.error('Error al generar el PDF del listado:', error);
    res.status(500).json({ error: 'No se pudo generar el PDF' });
  }
});

/**
 * GET /api/client-projects/:id/zip-proveedores?tipo=&categoria=&modo=pedido
 * ZIP con un PDF por proveedor
 */
router.get('/:id/zip-proveedores', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: project } = await supabase.from('client_projects').select('project_name, client_name, listados_title').eq('id', req.params.id).single();
    if (!project) return res.status(404).json({ error: 'Proyecto no encontrado' });
    const grupos = await gruposProveedor(await lineasListado(req.params.id, req.query));
    if (!grupos.length) return res.status(400).json({ error: 'No hay nada en esta sección para exportar' });
    const JSZip = (await import('jszip')).default, zip = new JSZip(), pedido = req.query.modo === 'pedido';
    const fotos = await fotosListado(grupos.flatMap(g => g.items));
    for (const g of grupos) {
      const pdf = await pdfListado({ project, items: g.items, proveedor: g.clave === 'sin-proveedor' ? '' : g.proveedor, fotos, pedido });
      zip.file((pedido ? 'Pedido - ' : 'Presupuesto - ') + g.proveedor.replace(/[\\/:*?"<>|]/g, ' ') + '.pdf', pdf);
    }
    res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="proveedores.zip"' }).send(await zip.generateAsync({ type: 'nodebuffer' }));
  } catch (error) {
    console.error('Error al generar el ZIP por proveedor:', error);
    res.status(500).json({ error: 'No se pudo generar el ZIP' });
  }
});
router.get('/:id/pdf-materiales', authenticateToken, requireProyectos, async (req, res) => {
  try {
    const { data: project, error } = await supabase
      .from('client_projects')
      .select('*, responsible:employees!responsible_id(name)')
      .eq('id', req.params.id)
      .single();
    if (error || !project) return res.status(404).json({ error: 'Proyecto no encontrado' });

    const [matsRes, equipRes] = await Promise.all([
      supabase.from('project_material_selections').select('*').eq('project_id', req.params.id).order('display_order', { ascending: true, nullsFirst: false }),
      supabase.from('project_equipment_selections').select('*').eq('project_id', req.params.id).order('display_order', { ascending: true, nullsFirst: false }),
    ]);

    const materials = matsRes.data || [];
    const equipment = equipRes.data || [];

    const PDFDocument = (await import('pdfkit')).default;
    const https = await import('https');
    const http = await import('http');
    const path = await import('path');
    const { fileURLToPath } = await import('url');

    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);

    function fetchBuf(url) {
      return new Promise((resolve) => {
        try {
          const urlObj = new URL(url);
          const client = urlObj.protocol === 'https:' ? https.default : http.default;
          const req2 = client.get(url, { timeout: 5000 }, (r) => {
            if (r.statusCode !== 200) { resolve(null); return; }
            const chunks = [];
            r.on('data', c => chunks.push(c));
            r.on('end', () => resolve(Buffer.concat(chunks)));
            r.on('error', () => resolve(null));
          });
          req2.on('error', () => resolve(null));
          req2.on('timeout', () => { req2.destroy(); resolve(null); });
        } catch { resolve(null); }
      });
    }

    const BRAND = {
      primary: '#beb0a2', dark: '#0a0a0a',
      contact: 'Víctor Palomo Díaz', name: 'Ranuse Design',
      address: 'Calle de la Constitución 100, 2ºC', city: 'Alcobendas, 28100 Madrid',
      nif: '53853605W', phone: '657 589 503', email: 'victor.palomo@ranusedesign.com',
    };

    const doc = new PDFDocument({ margin: 0, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="materiales-' + project.client_name.replace(/\s+/g, '-') + '.pdf"');
    doc.pipe(res);

    const W = 595, H = 842, margin = 45;
    const dateStr = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
    const logoPath = path.join(__dirname, '..', 'Icono Blanco.png');

    // HEADER
    doc.rect(0, 0, W, 70).fill(BRAND.dark);
    try { doc.image(logoPath, margin, 12, { height: 46 }); } catch {}
    doc.fillColor('#999999').fontSize(8).font('Helvetica').text('LISTA DE MATERIALES', 0, 14, { align: 'right', width: W - margin });
    doc.fillColor('#ffffff').fontSize(11).font('Helvetica-Bold').text(project.client_name, 0, 27, { align: 'right', width: W - margin });
    doc.fillColor('#999999').fontSize(8).font('Helvetica').text(project.project_name + '  ·  ' + dateStr, 0, 44, { align: 'right', width: W - margin });

    let y = 90;

    const drawSection = async (title, items, showQty) => {
      if (items.length === 0) return;

      if (y > H - 100) { doc.addPage(); y = margin; }

      // Section title
      doc.rect(margin, y, W - margin * 2, 22).fill('#f5f3f0');
      doc.fillColor(BRAND.dark).fontSize(8).font('Helvetica-Bold').text(title.toUpperCase(), margin + 8, y + 7);
      y += 28;

      for (const item of items) {
        const imgH = 42;
        const rowH = imgH + 12;

        if (y + rowH > H - 60) { doc.addPage(); y = margin; }

        if (items.indexOf(item) % 2 === 1) doc.rect(margin, y, W - margin * 2, rowH).fill('#faf9f8');

        // Image
        const imgX = margin + 8;
        if (item.image_url) {
          const buf = await fetchBuf(item.image_url);
          if (buf) { try { doc.image(buf, imgX, y + 6, { width: imgH, height: imgH, cover: [imgH, imgH] }); } catch {} }
        } else {
          doc.rect(imgX, y + 6, imgH, imgH).fill('#eeeeee');
        }

        // Info
        const textX = imgX + imgH + 10;
        const textW = W - margin - textX - (showQty ? 80 : 20);
        doc.fillColor(BRAND.dark).fontSize(9).font('Helvetica-Bold').text(item.name, textX, y + 10, { width: textW, lineBreak: false });
        let subY = y + 22;
        if (item.brand) { doc.fillColor('#777777').fontSize(8).font('Helvetica').text(item.brand, textX, subY, { width: textW }); subY += 11; }
        if (item.category) { doc.fillColor('#aaaaaa').fontSize(7.5).font('Helvetica').text(item.category, textX, subY, { width: textW }); }

        // Quantity
        if (showQty) {
          const qty = item.quantity || 1;
          doc.fillColor(BRAND.primary).fontSize(11).font('Helvetica-Bold').text('x' + qty, W - margin - 70, y + rowH / 2 - 7, { width: 60, align: 'right' });
        }

        doc.moveTo(margin, y + rowH).lineTo(W - margin, y + rowH).strokeColor('#eeeeee').lineWidth(0.3).stroke();
        y += rowH;
      }
      y += 12;
    };

    await drawSection('Materiales', materials, false);
    await drawSection('Mobiliario y Equipamiento', equipment, true);

    // FOOTER
    doc.rect(0, H - 42, W, 42).fill(BRAND.dark);
    try { doc.image(logoPath, W / 2 - 15, H - 36, { height: 24 }); } catch {}

    doc.end();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'Error al generar PDF' });
  }
});
export default router;
