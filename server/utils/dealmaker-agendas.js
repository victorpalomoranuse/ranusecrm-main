// DealMakerIA → CRM: las citas (llamadas agendadas) y cómo acaban, cada 5 minutos.
// Se guarda solo lo necesario para las métricas (sin nombres ni teléfonos) en sync_estado → dealmaker_agendas,
// una entrada por cita con su último estado: pendiente · cerrada · perdida · no_show · cancelada.
import { supabase } from '../config/supabase.js';

const API = 'https://setter.closerhub.digital/api/integracion/v1/agendas';
const CLAVE_CURSOR = 'dealmaker_agendas_cursor', CLAVE_DATOS = 'dealmaker_agendas';

const leer = async (clave) => (await supabase.from('sync_estado').select('valor').eq('clave', clave).maybeSingle()).data?.valor || null;
const guardar = (clave, valor) => supabase.from('sync_estado').upsert({ clave, valor, updated_at: new Date().toISOString() });

export async function leerAgendas() {
  try { return JSON.parse((await leer(CLAVE_DATOS)) || '{}'); } catch { return {}; }
}

let enCurso = false;
export async function sincronizarAgendas() {
  const clave = (process.env.DEALMAKER_API_KEY || '').trim();
  if (!clave) return { ok: false, motivo: 'Falta DEALMAKER_API_KEY' };
  if (enCurso) return { ok: false, motivo: 'Ya se está sincronizando' };
  enCurso = true;
  try {
    const citas = await leerAgendas();
    let cursor = await leer(CLAVE_CURSOR), paginas = 0, eventos = 0;
    while (paginas < 20) {
      const r = await fetch(`${API}?limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: { Authorization: `Bearer ${clave}` } });
      if (!r.ok) throw new Error(`DealMakerIA (agendas) respondió ${r.status}`);
      const j = await r.json();
      const lista = j.agendas || [];
      paginas++;
      if (!lista.length) break;
      eventos += lista.length;
      for (const e of lista) {
        if (!e.appointment_id) continue;
        const prev = citas[e.appointment_id];
        if (prev && prev.ts > e.ts) continue; // un aviso viejo no pisa uno más reciente
        citas[e.appointment_id] = {
          lead: e.lead_id || prev?.lead || null,
          cita: e.booked_at || prev?.cita || null,          // cuándo es la llamada
          reservada: prev?.reservada || e.reservada_at || e.ts, // cuándo se agendó
          estado: e.accion === 'cancelada' ? 'cancelada' : (e.outcome || 'pendiente'),
          origen: e.origen || prev?.origen || null,
          closer: e.closer || e.closer_externo || prev?.closer || null,
          canal: e.lead_canal || prev?.canal || null,
          ts: e.ts,
        };
      }
      if (j.cursor) { cursor = j.cursor; }
      if (!j.hay_mas) break;
    }
    await guardar(CLAVE_DATOS, JSON.stringify(citas));
    if (cursor) await guardar(CLAVE_CURSOR, cursor);
    return { ok: true, paginas, eventos, citas: Object.keys(citas).length };
  } finally {
    enCurso = false;
  }
}
