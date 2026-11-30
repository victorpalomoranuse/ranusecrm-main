import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, requirePermission } from '../middleware/auth.middleware.js';
import { sincronizarFathom } from '../utils/fathom-sync.js';

// Llamadas grabadas en Fathom, pegadas a su lead del embudo (ver utils/fathom-sync.js).
const router = express.Router();
const requireLeads = requirePermission('leads');
// venta = con alguien que aún no ha comprado; proyecto = con un cliente que ya pagó (no cuenta como venta).
const TIPOS = ['venta', 'proyecto', 'interna', 'proveedor'];

router.get('/', authenticateToken, requireLeads, async (req, res) => {
  try {
    let q = supabase.from('llamadas').select('*, lead:setting_leads(id, nombre, canal)').order('fecha', { ascending: false }).limit(1000);
    if (req.query.lead) q = q.eq('setting_lead_id', req.query.lead);
    if (/^\d{4}$/.test(req.query.anio || '')) q = q.gte('fecha', `${req.query.anio}-01-01`).lt('fecha', `${Number(req.query.anio) + 1}-01-01`);
    if (req.query.sin_enlazar === 'true') {
      // Solo las recientes: las antiguas sin enlazar siguen contando como llamadas, pero no se piden a mano.
      q = q.is('setting_lead_id', null).eq('tipo', 'venta').gte('fecha', new Date(Date.now() - 45 * 86400000).toISOString());
    }
    const { data, error } = await q;
    if (error) {
      // Antes de ejecutar la migración v99 la tabla no existe: la pantalla funciona igual, sin llamadas.
      if (/llamadas/.test(error.message || '')) return res.json({ llamadas: [] });
      throw error;
    }
    res.json({ llamadas: data || [] });
  } catch (error) {
    console.error('Error al listar llamadas:', error);
    res.status(500).json({ error: 'Error al listar llamadas' });
  }
});

router.put('/:id', authenticateToken, requireLeads, async (req, res) => {
  try {
    const updates = {};
    if (req.body.setting_lead_id !== undefined) { updates.setting_lead_id = req.body.setting_lead_id || null; updates.enlazada_a_mano = true; }
    if (TIPOS.includes(req.body.tipo)) updates.tipo = req.body.tipo;
    const { data, error } = await supabase.from('llamadas').update(updates).eq('id', req.params.id).select('*, lead:setting_leads(id, nombre, canal)').single();
    if (error) throw error;
    if (data.setting_lead_id) {
      const { data: lead } = await supabase.from('setting_leads').select('fecha_llamada').eq('id', data.setting_lead_id).maybeSingle();
      if (lead && !lead.fecha_llamada) await supabase.from('setting_leads').update({ fecha_llamada: data.fecha }).eq('id', data.setting_lead_id);
    }
    res.json({ llamada: data });
  } catch (error) {
    console.error('Error al actualizar llamada:', error);
    res.status(500).json({ error: 'Error al actualizar la llamada' });
  }
});

router.post('/sincronizar', authenticateToken, requireLeads, async (req, res) => {
  try {
    res.json(await sincronizarFathom());
  } catch (error) {
    console.error('Sincronizar Fathom:', error);
    res.status(500).json({ error: error.message || 'No se pudo sincronizar con Fathom' });
  }
});

export default router;
