// DealMakerIA → CRM: las citas (llamadas agendadas) y cómo acaban, cada 5 minutos.
// Se guarda en sync_estado → dealmaker_agendas una entrada por cita, con quién es (nombre, teléfono,
// Instagram y su lead del CRM si lo hay) y su último estado: pendiente · cerrada · perdida · no_show · cancelada.
// Cada cambio se le avisa a Víctor por el asistente (WhatsApp): cita nueva, cambio de hora, cancelada,
// no se presentó, perdida, cerrada, llamada pasada sin resultado y, por la mañana, las llamadas del día.
import { supabase } from '../config/supabase.js';
import { encolarAviso } from './proactivo.js';

const API = 'https://setter.closerhub.digital/api/integracion/v1/agendas';
const CLAVE_CURSOR = 'dealmaker_agendas_cursor', CLAVE_DATOS = 'dealmaker_agendas';
const CLAVE_VERSION = 'dealmaker_agendas_version', VERSION = '2'; // al subir de versión se relee todo desde el principio una vez
const CLAVE_CAMPOS = 'dealmaker_agendas_campos'; // qué campos manda DealMakerIA en cada cita (solo los nombres)
const CLAVE_DIA = 'dealmaker_agendas_resumen_dia';
const SIN_RESULTADO_TRAS = 2 * 3600 * 1000; // a las 2 h de la hora de la llamada, si sigue «pendiente», se avisa
const HORA_RESUMEN = 8;

const leer = async (clave) => (await supabase.from('sync_estado').select('valor').eq('clave', clave).maybeSingle()).data?.valor || null;
const guardar = (clave, valor) => supabase.from('sync_estado').upsert({ clave, valor, updated_at: new Date().toISOString() });

const t9 = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };
const handle = (s) => String(s || '').trim().replace(/^@+/, '').toLowerCase();
const primero = (...v) => v.find(x => x != null && String(x).trim() !== '') ?? null;

export async function leerAgendas() {
  try { return JSON.parse((await leer(CLAVE_DATOS)) || '{}'); } catch { return {}; }
}

const madrid = (iso, opts) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', ...opts });
const cuando = (iso) => iso ? madrid(iso, { weekday: 'long', day: 'numeric', month: 'long' }) + ' a las ' + madrid(iso, { hour: '2-digit', minute: '2-digit' }) : 'sin hora';
const hoyMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const horaMadrid = () => parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(new Date()), 10);
const diaMadrid = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(iso));

/** «Ana López (@ana · 612 345 678)» con lo que se sepa de la persona. */
export function quienEs(c) {
  const extra = [c.instagram && '@' + c.instagram, c.telefono].filter(Boolean).join(' · ');
  return (c.nombre || 'Lead sin nombre') + (extra ? ' (' + extra + ')' : '');
}
const conCloser = (c) => c.closer ? ' · closer: ' + c.closer : '';

const ESTADOS = {
  no_show: ['❌', 'No se presentó'], perdida: ['👎', 'Llamada perdida (no compra)'], cerrada: ['✅', '¡Cerrada!'], cancelada: ['🚫', 'Cancelada'],
};

let enCurso = false;
export async function sincronizarAgendas() {
  const clave = (process.env.DEALMAKER_API_KEY || '').trim();
  if (!clave) return { ok: false, motivo: 'Falta DEALMAKER_API_KEY' };
  if (enCurso) return { ok: false, motivo: 'Ya se está sincronizando' };
  enCurso = true;
  try {
    // Una sola vez al cambiar de versión: se relee todo para rellenar quién es cada cita, sin avisar de lo viejo.
    const releer = (await leer(CLAVE_VERSION)) !== VERSION;
    const citas = releer ? {} : await leerAgendas();
    let cursor = releer ? null : await leer(CLAVE_CURSOR), paginas = 0, eventos = 0;
    const campos = new Set(JSON.parse((await leer(CLAVE_CAMPOS)) || '[]'));
    const avisos = [];

    // Leads del CRM, para poner nombre a la cita aunque DealMakerIA no lo mande.
    const { data: leads } = await supabase.from('setting_leads').select('id, nombre, telefono, instagram, dm_lead_id');
    const porDm = new Map(), porTel = new Map(), porIg = new Map();
    for (const l of leads || []) { if (l.dm_lead_id) porDm.set(l.dm_lead_id, l); const t = t9(l.telefono); if (t) porTel.set(t, l); const h = handle(l.instagram); if (h) porIg.set(h, l); }

    while (paginas < 20) {
      const r = await fetch(`${API}?limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: { Authorization: `Bearer ${clave}` } });
      if (!r.ok) throw new Error(`DealMakerIA (agendas) respondió ${r.status}`);
      const j = await r.json();
      const lista = j.agendas || [];
      paginas++;
      if (!lista.length) break;
      eventos += lista.length;
      for (const e of lista) {
        Object.keys(e).forEach(k => campos.add(k));
        if (!e.appointment_id) continue;
        const prev = citas[e.appointment_id];
        if (prev && prev.ts > e.ts) continue; // un aviso viejo no pisa uno más reciente
        const tel = primero(e.lead_telefono, e.telefono, e.lead_phone, e.phone, prev?.telefono);
        const ig = handle(primero(e.lead_handle, e.lead_instagram, e.instagram, prev?.instagram));
        const lead = e.lead_id || prev?.lead || null;
        const enCrm = (lead && porDm.get(lead)) || (t9(tel) && porTel.get(t9(tel))) || (ig && porIg.get(ig)) || null;
        const c = {
          lead,
          setting_lead_id: enCrm?.id || prev?.setting_lead_id || null,
          nombre: primero(e.lead_nombre, e.lead_name, e.nombre, e.invitee_name, enCrm?.nombre, prev?.nombre, ig && '@' + ig),
          telefono: tel || enCrm?.telefono || null,
          instagram: ig || handle(enCrm?.instagram) || null,
          email: primero(e.lead_email, e.email, e.invitee_email, prev?.email),
          cita: e.booked_at || prev?.cita || null,          // cuándo es la llamada
          reservada: prev?.reservada || e.reservada_at || e.ts, // cuándo se agendó
          estado: e.accion === 'cancelada' ? 'cancelada' : (e.outcome || 'pendiente'),
          origen: e.origen || prev?.origen || null,
          closer: e.closer || e.closer_externo || prev?.closer || null,
          canal: e.lead_canal || prev?.canal || null,
          avisoSinResultado: prev?.avisoSinResultado || false,
          ts: e.ts,
        };
        citas[e.appointment_id] = c;
        if (releer) continue;
        if (!prev) {
          if (c.estado === 'pendiente') avisos.push(`📅 Nueva llamada agendada en DealMakerIA\n${quienEs(c)}\n${cuando(c.cita)}${c.canal ? ' · ' + c.canal : ''}${conCloser(c)}`);
          else if (ESTADOS[c.estado]) avisos.push(`${ESTADOS[c.estado][0]} ${ESTADOS[c.estado][1]}: ${quienEs(c)} · ${cuando(c.cita)}`);
        } else if (c.estado !== prev.estado && ESTADOS[c.estado]) {
          avisos.push(`${ESTADOS[c.estado][0]} ${ESTADOS[c.estado][1]}: ${quienEs(c)} · llamada del ${cuando(c.cita)}${conCloser(c)}`);
        } else if (c.estado === 'pendiente' && prev.cita && c.cita && prev.cita !== c.cita) {
          c.avisoSinResultado = false;
          avisos.push(`🔁 Llamada cambiada de hora: ${quienEs(c)}\nAntes: ${cuando(prev.cita)}\nAhora: ${cuando(c.cita)}`);
        }
      }
      if (j.cursor) { cursor = j.cursor; }
      if (!j.hay_mas) break;
    }

    // Llamadas que ya pasaron y siguen sin resultado apuntado.
    const ahora = Date.now();
    const sinResultado = Object.values(citas).filter(c => c.estado === 'pendiente' && c.cita && ahora - new Date(c.cita).getTime() > SIN_RESULTADO_TRAS && !c.avisoSinResultado)
      .sort((a, b) => a.cita.localeCompare(b.cita));
    if (sinResultado.length) {
      if (releer) avisos.push(`⚠️ ${sinResultado.length === 1 ? 'Hay 1 llamada de DealMakerIA que ya pasó y sigue' : `Hay ${sinResultado.length} llamadas de DealMakerIA que ya pasaron y siguen`} sin resultado (no se sabe si se hicieron, si no se presentó o si se cerró):\n` + sinResultado.map(c => `• ${cuando(c.cita)} — ${quienEs(c)}`).join('\n') + '\nPídele a Hernán que les ponga el resultado en DealMakerIA.');
      else sinResultado.forEach(c => avisos.push(`⚠️ La llamada con ${quienEs(c)} del ${cuando(c.cita)} sigue sin resultado en DealMakerIA.${conCloser(c)}`));
      sinResultado.forEach(c => { c.avisoSinResultado = true; });
    }

    // Por la mañana: las llamadas de hoy.
    const hoy = hoyMadrid();
    if (horaMadrid() >= HORA_RESUMEN && (await leer(CLAVE_DIA)) !== hoy) {
      const deHoy = Object.values(citas).filter(c => c.estado === 'pendiente' && c.cita && diaMadrid(c.cita) === hoy && new Date(c.cita).getTime() > ahora).sort((a, b) => a.cita.localeCompare(b.cita));
      if (deHoy.length) avisos.push(`☀️ Hoy hay ${deHoy.length} ${deHoy.length === 1 ? 'llamada' : 'llamadas'} de DealMakerIA:\n` + deHoy.map(c => `• ${madrid(c.cita, { hour: '2-digit', minute: '2-digit' })} — ${quienEs(c)}${conCloser(c)}`).join('\n'));
      await guardar(CLAVE_DIA, hoy);
    }

    await guardar(CLAVE_DATOS, JSON.stringify(citas));
    if (cursor) await guardar(CLAVE_CURSOR, cursor);
    await guardar(CLAVE_CAMPOS, JSON.stringify([...campos].sort()));
    if (releer) await guardar(CLAVE_VERSION, VERSION);
    for (const a of avisos) await encolarAviso(a);
    return { ok: true, paginas, eventos, citas: Object.keys(citas).length, avisos: avisos.length, releido: releer };
  } finally {
    enCurso = false;
  }
}
