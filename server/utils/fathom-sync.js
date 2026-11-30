// Trae las llamadas grabadas en Fathom (de todo el equipo) a la tabla `llamadas`
// y las pega a su lead del embudo (setting_leads) sin que nadie tenga que apuntarlas.
//
// Claves: FATHOM_API_KEY (la de Víctor) y, opcional, FATHOM_API_KEYS con las de
// Hernán, la setter… separadas por comas. Cada clave ve las grabaciones de su dueño.
// Hernán y la setter también hacen videollamadas para otras empresas: de sus claves solo
// se guardan las llamadas que se reconocen con seguridad como de un lead del CRM; el resto
// se descarta sin guardar nada (ni título ni resumen).
import { supabase } from '../config/supabase.js';
import { leerTodo } from './leer-todo.js';

const API = 'https://api.fathom.ai/external/v1/meetings';
const INICIO = '2026-01-01T00:00:00Z';
// Una llamada agendada a una hora y la grabación de Fathom no empiezan exactamente a la vez.
const MARGEN_MS = 90 * 60 * 1000;

const MARGEN_ESTRICTO_MS = 30 * 60 * 1000;
const claves = () => {
  const propia = (process.env.FATHOM_API_KEY || '').trim();
  const equipo = (process.env.FATHOM_API_KEYS || '').split(',').map(c => c.trim()).filter(c => c && c !== propia);
  return [...(propia ? [{ clave: propia, soloDeLeads: false }] : []), ...[...new Set(equipo)].map(clave => ({ clave, soloDeLeads: true }))];
};

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9@. ]+/g, ' ').replace(/\s+/g, ' ').trim();
const digitos = (s) => String(s || '').replace(/\D/g, '');

function resumenDe(m) {
  const d = m.default_summary || m.summary;
  return String(typeof d === 'string' ? d : (d?.markdown_formatted || d?.text || '')).slice(0, 6000) || null;
}

async function pedirPagina(clave, desde, cursor) {
  const qs = new URLSearchParams({ include_summary: 'true', created_after: desde });
  if (cursor) qs.set('cursor', cursor);
  const r = await fetch(`${API}?${qs}`, { headers: { 'X-Api-Key': clave } });
  if (!r.ok) throw new Error(`Fathom respondió ${r.status}`);
  const j = await r.json().catch(() => ({}));
  return { items: j.items || j.meetings || j.data || [], next: j.next_cursor || null };
}

// Busca a quién pertenece una llamada: por email del invitado, por teléfono o nombre en el
// título o el resumen, y si no, por la hora de una llamada agendada en el CRM.
export function buscarLead(llamada, leads, { estricto = false } = {}) {
  const emails = (llamada.invitados || []).map(i => norm(i.email)).filter(Boolean);
  const porEmail = leads.find(l => l.email && emails.includes(norm(l.email)));
  if (porEmail) return porEmail;

  const texto = norm(`${llamada.titulo || ''} ${(llamada.invitados || []).map(i => i.name).join(' ')}`);
  const textoDig = digitos(llamada.titulo);
  const porTelefono = leads.find(l => { const d = digitos(l.telefono).slice(-9); return d.length === 9 && textoDig.includes(d); });
  if (porTelefono) return porTelefono;

  const nombreEn = (t) => leads.filter(l => { const n = norm(l.nombre); return n.split(' ').length >= 2 && n.length >= 8 && t.includes(n); });
  const enTitulo = nombreEn(texto);
  if (enTitulo.length === 1) return enTitulo[0];
  const porIg = leads.filter(l => l.instagram && norm(l.instagram).length >= 4 && texto.includes(norm(l.instagram)));
  if (porIg.length === 1) return porIg[0];

  const t = new Date(llamada.fecha).getTime();
  const porHora = leads.filter(l => l.fecha_llamada && Math.abs(new Date(l.fecha_llamada).getTime() - t) <= (estricto ? MARGEN_ESTRICTO_MS : MARGEN_MS));
  if (porHora.length === 1) return porHora[0];

  if (estricto) return null; // en cuentas del equipo, un nombre que sale en el resumen no basta
  const enResumen = nombreEn(norm(llamada.resumen));
  if (enResumen.length === 1) return enResumen[0];
  return null;
}

let enCurso = false;
export async function sincronizarFathom({ desde } = {}) {
  const lista = claves();
  if (!lista.length) return { ok: false, motivo: 'Falta FATHOM_API_KEY en Railway' };
  if (enCurso) return { ok: false, motivo: 'Ya se está sincronizando' };
  enCurso = true;
  try {
    let inicio = desde;
    if (!inicio) {
      const { data: ultima } = await supabase.from('llamadas').select('fecha').order('fecha', { ascending: false }).limit(1);
      inicio = ultima?.[0]?.fecha ? new Date(new Date(ultima[0].fecha).getTime() - 3 * 86400000).toISOString() : INICIO;
    }
    const { data: leads } = await leerTodo('setting_leads', 'id, nombre, telefono, email, instagram, fecha_llamada, fecha_venta_1, fecha_venta_2', q => q.order('id'));
    const { data: yaEstan } = await leerTodo('llamadas', 'fathom_id', q => q.order('id'));
    const vistos = new Set((yaEstan || []).map(x => x.fathom_id));

    let nuevas = 0, enlazadas = 0, descartadas = 0;
    for (const { clave, soloDeLeads } of lista) {
      let cursor = null, paginas = 0;
      do {
        const { items, next } = await pedirPagina(clave, inicio, cursor);
        for (const m of items) {
          const fathomId = String(m.recording_id || m.id || m.url || '');
          if (!fathomId || vistos.has(fathomId)) continue;
          vistos.add(fathomId);
          const fila = {
            fathom_id: fathomId,
            fecha: m.recording_start_time || m.scheduled_start_time || m.created_at,
            titulo: m.title || m.meeting_title || null,
            url: m.share_url || m.url || null,
            grabado_por: m.recorded_by?.name || m.recorded_by?.email || null,
            invitados: (m.calendar_invitees || []).filter(i => i.is_external !== false).map(i => ({ name: i.name || null, email: i.email || null })),
            resumen: resumenDe(m),
          };
          if (!fila.fecha) continue;
          const lead = buscarLead(fila, leads || [], { estricto: soloDeLeads });
          // Cuenta de Hernán o la setter: si no es de un lead nuestro, puede ser de otra empresa → no se guarda.
          if (!lead && soloDeLeads) { descartadas++; continue; }
          if (lead) fila.setting_lead_id = lead.id;
          // Si ya había comprado antes de esta llamada, es una reunión de proyecto, no de venta.
          const compro = lead && [lead.fecha_venta_1, lead.fecha_venta_2].filter(Boolean).some(f => new Date(f) < new Date(fila.fecha));
          if (compro) fila.tipo = 'proyecto';
          const { error } = await supabase.from('llamadas').insert(fila);
          if (error) { console.error('Fathom → llamadas:', error.message); continue; }
          nuevas++;
          if (lead) {
            enlazadas++;
            // Si el lead no tenía la llamada apuntada, la ponemos: así cuenta en "Llamadas" de Métricas.
            if (!lead.fecha_llamada) {
              await supabase.from('setting_leads').update({ fecha_llamada: fila.fecha }).eq('id', lead.id);
              lead.fecha_llamada = fila.fecha;
            }
          }
        }
        cursor = next;
        paginas++;
      } while (cursor && paginas < 50);
    }
    return { ok: true, nuevas, enlazadas, descartadas };
  } finally {
    enCurso = false;
  }
}
