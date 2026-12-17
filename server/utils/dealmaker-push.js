// CRM → DealMakerIA: cuando cambias el estado de un lead en Métricas, se apunta también allí.
// Usa la clave de lectura y escritura (DEALMAKER_API_KEY). Lo que escribimos con esa clave no nos vuelve
// como aviso, así que no hay bucles. Si falla, no se bloquea el guardado: queda en el log.
import { supabase } from '../config/supabase.js';

const API = 'https://setter.closerhub.digital/api/integracion/v1';
// Estado del CRM → estado de DealMakerIA (los 9: abierta, descubriendo, cualificando, propuesta, lead, agendado, no_cualificado, perdido, cliente)
const A_DM = {
  nuevo: 'abierta', contacto_nuevo: 'abierta', interesado: 'descubriendo', seguimiento_futuro: 'descubriendo',
  recolectando_info: 'cualificando', pitcheo_agenda: 'propuesta', prioridad: 'lead', agendado: 'agendado',
  no_califica: 'no_cualificado', rechazo: 'perdido', no_responde: 'perdido',
  seguimiento_pago: 'cliente', venta_1: 'cliente', venta_2: 'cliente', venta_extra: 'cliente',
};
export const estadoParaDealMaker = (estado) => A_DM[estado] || null;

export async function empujarEstado(lead) {
  const clave = (process.env.DEALMAKER_API_KEY || '').trim();
  const nuevo = estadoParaDealMaker(lead?.estado);
  if (!clave || !lead?.dm_lead_id || !nuevo) return { ok: false, motivo: 'sin enlace o sin clave' };
  const actual = String(lead.dm_estado || '').toLowerCase().replace(/\s+/g, '_');
  if (actual === nuevo) return { ok: true, motivo: 'ya estaba igual' };
  try {
    const r = await fetch(`${API}/leads/${encodeURIComponent(lead.dm_lead_id)}`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ estado: nuevo }),
    });
    if (!r.ok) { console.error('CRM → DealMakerIA (estado):', r.status); return { ok: false, motivo: `DealMakerIA respondió ${r.status}` }; }
    await supabase.from('setting_leads').update({ dm_estado: nuevo }).eq('id', lead.id);
    return { ok: true };
  } catch (e) {
    console.error('CRM → DealMakerIA (estado):', e.message);
    return { ok: false, motivo: e.message };
  }
}
