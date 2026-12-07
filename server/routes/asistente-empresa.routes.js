import express from 'express';
import { supabase } from '../config/supabase.js';
import crypto from 'crypto';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { callClaude } from '../utils/anthropic.js';
import { leerJson, guardarJson } from '../utils/asistente-personal.js';

// Asistente de la empresa para todo el equipo: conoce a qué se dedica Ranuse, a quién se dirige y qué proyectos hace, para sacar ideas de contenido,
// textos o explicar el servicio. NO tiene datos de personas (clientes, leads, empleados, importes): solo el texto de contexto que escribe el administrador
// y un resumen anónimo de los proyectos (cuántos hay de cada tipo y fase, sin nombres).
const router = express.Router();
router.use(authenticateToken);
router.use((req, res, next) => (req.user?.role === 'cliente' ? res.status(403).json({ error: 'Solo para el equipo' }) : next()));

const RUTA = 'crm/empresa/contexto.json';
const TEXTO_INICIAL = `Ranuse Design es una empresa de diseño de espacios deportivos: gimnasios, boxes y home gyms. Diseñamos el espacio (planos, 3D, renders y tours virtuales), presupuestamos el equipamiento y acompañamos el proyecto por fases hasta la obra.

(El administrador puede editar este texto desde esta misma sección: a quién nos dirigimos, qué servicios ofrecemos, nuestro estilo de marca, mensajes que funcionan, lo que NO queremos decir…)`;
const FASES = ['Fase 0', 'Fase 1', 'Fase 2', 'Fase 3', 'Fase 4', 'Fase 5'];

const soloAdmin = (req, res, next) => (req.user?.role === 'admin_superior' ? next() : res.status(403).json({ error: 'Solo el administrador puede editar el contexto' }));

router.get('/contexto', async (req, res) => {
  try {
    const d = await leerJson(RUTA, { texto: TEXTO_INICIAL });
    res.json({ texto: d.texto ?? TEXTO_INICIAL, notas: d.notas || [], puedeEditar: req.user.role === 'admin_superior' });
  } catch { res.status(500).json({ error: 'No se pudo leer el contexto' }); }
});
router.put('/contexto', soloAdmin, async (req, res) => {
  try {
    const texto = String(req.body?.texto ?? '').slice(0, 12000);
    const d = await leerJson(RUTA, { texto: TEXTO_INICIAL });
    await guardarJson(RUTA, { ...d, texto, actualizado: new Date().toISOString() });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'No se pudo guardar' }); }
});
router.delete('/notas/:id', soloAdmin, async (req, res) => {
  try {
    const d = await leerJson(RUTA, { texto: TEXTO_INICIAL });
    await guardarJson(RUTA, { ...d, notas: (d.notas || []).filter(n => n.id !== req.params.id) });
    res.json({ ok: true });
  } catch { res.status(500).json({ error: 'No se pudo borrar' }); }
});

// Resumen anónimo de los proyectos: solo recuentos por tipo y fase
async function resumenProyectos() {
  try {
    const { data, error } = await supabase.from('client_projects').select('tipo_proyecto, phase');
    if (error || !data?.length) return '';
    const porTipo = {}, porFase = {};
    data.forEach(p => { const t = p.tipo_proyecto || 'sin clasificar'; porTipo[t] = (porTipo[t] || 0) + 1; const f = FASES[Number(p.phase)] || 'Fase ' + p.phase; porFase[f] = (porFase[f] || 0) + 1; });
    const lista = o => Object.entries(o).map(([k, v]) => k + ': ' + v).join(', ');
    return 'RESUMEN ANÓNIMO DE PROYECTOS (' + data.length + ' en total). Por tipo: ' + lista(porTipo) + '. Por fase: ' + lista(porFase) + '.';
  } catch { return ''; }
}

router.post('/chat', async (req, res) => {
  try {
    const mensajes = (Array.isArray(req.body?.messages) ? req.body.messages : []).slice(-24)
      .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content ?? '').slice(0, 6000) })).filter(m => m.content.trim());
    if (!mensajes.length || mensajes[mensajes.length - 1].role !== 'user') return res.status(400).json({ error: 'Escribe tu pregunta' });
    const ctx = await leerJson(RUTA, { texto: TEXTO_INICIAL });
    // El administrador le enseña cosas con «recuerda que…», «apunta que…»: se guardan como notas y valen para todo el equipo
    const ultimo = mensajes[mensajes.length - 1].content.trim();
    const aprende = req.user.role === 'admin_superior' ? /^(recuerda|apunta|anota|guarda)(\s+que|:)?\s+([\s\S]{6,})$/i.exec(ultimo) : null;
    if (aprende) {
      const nota = { id: crypto.randomUUID().slice(0, 6), texto: aprende[3].trim().slice(0, 700), fecha: new Date().toISOString().slice(0, 10) };
      await guardarJson(RUTA, { ...ctx, notas: [...(ctx.notas || []), nota].slice(-80) });
      return res.json({ respuesta: 'Apuntado ✓ Desde ahora lo tendré en cuenta con todo el equipo: «' + nota.texto + '». Si me has dado datos de una persona o importes, bórralos desde «Qué sabe de la empresa».', aprendido: true });
    }
    const system = [
      'Eres el asistente de la empresa Ranuse Design para todo su equipo. Respondes siempre en español, con claridad y sin rodeos.',
      'Ayudas a sacar ideas de contenido para redes (reels, publicaciones, guiones, ganchos), a redactar textos y mensajes, y a explicar qué hace la empresa, a quién se dirige y qué tipo de proyectos hace.',
      'REGLAS: no tienes ni inventas datos de personas (clientes, leads, empleados, proveedores), ni importes, precios, facturas o cobros. Si te preguntan por una persona concreta o por dinero, di que no tienes esa información y que lo consulten en el CRM. No inventes proyectos, cifras ni resultados que no estén en el contexto: si no lo sabes, dilo y propón cómo averiguarlo.',
      'CONTEXTO DE LA EMPRESA (escrito por la dirección):\n' + String(ctx.texto ?? TEXTO_INICIAL),
      (ctx.notas || []).length ? 'NOTAS RECIENTES DE LA DIRECCIÓN (más nuevas al final; si contradicen el contexto, mandan estas):\n' + ctx.notas.map(n => '- (' + n.fecha + ') ' + n.texto).join('\n') : '',
      await resumenProyectos(),
    ].filter(Boolean).join('\n\n');
    const r = await callClaude({ system, messages: mensajes, maxTokens: 2500 });
    const texto = (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n\n').trim();
    res.json({ respuesta: texto || 'No he podido responder, prueba a reformular la pregunta.' });
  } catch (e) { console.error('asistente-empresa:', e); res.status(500).json({ error: 'El asistente no ha podido responder' }); }
});

export default router;
