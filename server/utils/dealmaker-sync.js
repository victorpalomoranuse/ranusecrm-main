// DealMakerIA (el setter con IA donde trabaja Hernán) → CRM, cada 5 minutos.
// Su API solo deja leer (clave de solo lectura, DEALMAKER_API_KEY en Railway) y devuelve
// "eventos" en orden: cada mensaje del lead, de la IA o del equipo, y cada cambio de estado.
// Aquí se convierten en: una ficha en Métricas por lead (con su estado y sus mensajes) y
// el recuento diario de mensajes enviados y recibidos.
import { supabase } from '../config/supabase.js';
import { leerTodo } from './leer-todo.js';

const API = 'https://setter.closerhub.digital/api/integracion/v1/eventos';
const PAGINAS_POR_PASADA = 40; // 500 eventos por página: el historial entra poco a poco, sin bloquear el servidor

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const t9 = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };
const handle = (s) => String(s || '').trim().replace(/^@+/, '').toLowerCase();

// Estados de DealMakerIA → estados del embudo del CRM. Las ventas no se marcan desde aquí:
// una venta solo cuenta cuando se registra en Ventas (con su importe).
const ESTADO = {
  abierta: 'contacto_nuevo', descubriendo: 'interesado', cualificando: 'recolectando_info',
  propuesta: 'pitcheo_agenda', lead: 'prioridad', 'llamada propuesta': 'pitcheo_agenda', 'listo para cerrar': 'prioridad', agendado: 'agendado',
  cliente: 'seguimiento_pago', 'no cualificado': 'no_califica', perdido: 'rechazo',
};
const estadoCrm = (dm) => ESTADO[norm(dm).replace(/_/g, ' ')] || null;
const esVenta = (e) => /^venta/.test(e || '');

async function leerCursor() {
  const { data } = await supabase.from('sync_estado').select('valor').eq('clave', 'dealmaker_cursor').maybeSingle();
  return data?.valor || null;
}
async function guardarCursor(valor) {
  await supabase.from('sync_estado').upsert({ clave: 'dealmaker_cursor', valor, updated_at: new Date().toISOString() });
}

let enCurso = false;
export async function sincronizarDealMaker() {
  const clave = (process.env.DEALMAKER_API_KEY || '').trim();
  if (!clave) return { ok: false, motivo: 'Falta DEALMAKER_API_KEY en Railway' };
  if (enCurso) return { ok: false, motivo: 'Ya se está sincronizando' };
  enCurso = true;
  try {
    const { data: leads } = await leerTodo('setting_leads', 'id, nombre, telefono, instagram, estado, dm_lead_id, dm_mensajes_equipo, dm_mensajes_lead, dm_primer_mensaje, dm_ultimo_mensaje, dm_quien_empezo', q => q.order('id'));
    const porDm = new Map(), porTel = new Map(), porIg = new Map();
    const indexar = (l) => { if (l.dm_lead_id) porDm.set(l.dm_lead_id, l); const t = t9(l.telefono); if (t) porTel.set(t, l); const h = handle(l.instagram); if (h) porIg.set(h, l); };
    (leads || []).forEach(indexar);

    let cursor = await leerCursor(), paginas = 0, eventos = 0, creados = 0, actualizados = 0;
    while (paginas < PAGINAS_POR_PASADA) {
      const r = await fetch(`${API}?limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: { Authorization: `Bearer ${clave}` } });
      if (!r.ok) throw new Error(`DealMakerIA respondió ${r.status}${r.status === 401 ? ' (la clave no vale o se revocó)' : ''}`);
      const j = await r.json();
      const lista = j.eventos || [];
      paginas++;
      if (!lista.length) break;
      eventos += lista.length;

      // 1) Agrupar la página por lead y por día.
      const porLead = new Map(), porDia = new Map();
      for (const e of lista) {
        const g = porLead.get(e.lead_id) || { e, equipo: 0, lead: 0, primero: null, ultimo: null, quien: null, estado: null };
        g.e = { ...g.e, ...Object.fromEntries(Object.entries(e).filter(([, v]) => v != null)) };
        if (e.tipo === 'mensaje') {
          const nuestro = e.autor !== 'lead';
          nuestro ? g.equipo++ : g.lead++;
          if (!g.primero) { g.primero = e.ts; g.quien = nuestro ? 'nosotros' : 'lead'; }
          g.ultimo = e.ts;
          const k = `${String(e.ts).slice(0, 10)}|${e.lead_canal || 'otro'}`;
          const d = porDia.get(k) || { enviados: 0, recibidos: 0, leads: new Set() };
          nuestro ? d.enviados++ : d.recibidos++;
          d.leads.add(e.lead_id);
          porDia.set(k, d);
        }
        if (e.estado_a) g.estado = e.estado_a;
        porLead.set(e.lead_id, g);
      }

      // 2) Cada lead de DealMakerIA → su ficha en Métricas (nueva si no existe).
      const enCrm = new Set();
      for (const [dmId, g] of porLead) {
        const e = g.e;
        const esWhats = /whatsapp/.test(e.lead_canal || '');
        let l = porDm.get(dmId) || porTel.get(t9(e.lead_telefono)) || (!esWhats && porIg.get(handle(e.lead_handle)));
        // El WhatsApp directo de DealMakerIA también registra chats personales: de ahí solo
        // se actualizan leads que ya están en el CRM, no se crean.
        if (!l && esWhats) continue;
        if (!l) {
          const quien = g.quien || 'lead';
          const fila = {
            nombre: e.lead_nombre || (e.lead_handle ? '@' + handle(e.lead_handle) : 'Lead de DealMakerIA'),
            telefono: e.lead_telefono || null,
            instagram: e.lead_handle ? handle(e.lead_handle) : null,
            canal: quien === 'nosotros' ? 'Instagram (prospección)' : 'Instagram (nos escriben)',
            origen: quien === 'nosotros' ? 'outbound' : 'inbound',
            estado: estadoCrm(g.estado) || 'contacto_nuevo',
            created_at: e.lead_creado_at || g.primero || new Date().toISOString(),
            notas: 'Entró desde DealMakerIA.',
            dm_lead_id: dmId,
          };
          const { data, error } = await supabase.from('setting_leads').insert(fila).select('id, nombre, telefono, instagram, estado, dm_lead_id, dm_mensajes_equipo, dm_mensajes_lead, dm_primer_mensaje, dm_ultimo_mensaje, dm_quien_empezo').single();
          if (error) { console.error('DealMakerIA → lead:', error.message); continue; }
          l = data; indexar(l); creados++;
        }
        const upd = {
          dm_lead_id: dmId,
          dm_mensajes_equipo: (l.dm_mensajes_equipo || 0) + g.equipo,
          dm_mensajes_lead: (l.dm_mensajes_lead || 0) + g.lead,
        };
        if (g.primero && !l.dm_primer_mensaje) { upd.dm_primer_mensaje = g.primero; upd.dm_quien_empezo = g.quien; }
        if (g.ultimo) upd.dm_ultimo_mensaje = g.ultimo;
        if (g.estado) {
          upd.dm_estado = g.estado;
          const nuevo = estadoCrm(g.estado);
          if (nuevo && !esVenta(l.estado)) upd.estado = nuevo; // una venta registrada no se pisa
        }
        if (!l.telefono && e.lead_telefono) upd.telefono = e.lead_telefono;
        if (!l.instagram && e.lead_handle && !esWhats) upd.instagram = handle(e.lead_handle);
        const { error } = await supabase.from('setting_leads').update(upd).eq('id', l.id);
        if (error) { console.error('DealMakerIA → lead:', error.message); continue; }
        Object.assign(l, upd); indexar(l); enCrm.add(dmId); actualizados++;
      }

      // 3) Mensajes por día, solo de leads que están en el CRM (no de chats personales).
      const sumar = new Map();
      for (const e of lista) {
        if (e.tipo !== 'mensaje' || !enCrm.has(e.lead_id)) continue;
        const k = `${String(e.ts).slice(0, 10)}|${/whatsapp/.test(e.lead_canal || '') ? 'whatsapp' : 'instagram'}`;
        const s = sumar.get(k) || { enviados: 0, recibidos: 0 };
        e.autor === 'lead' ? s.recibidos++ : s.enviados++;
        sumar.set(k, s);
      }
      for (const [k, s] of sumar) {
        const [fecha, canal] = k.split('|');
        const { data: ya } = await supabase.from('actividad_mensajes').select('enviados, recibidos').eq('fecha', fecha).eq('canal', canal).maybeSingle();
        await supabase.from('actividad_mensajes').upsert({ fecha, canal, enviados: (ya?.enviados || 0) + s.enviados, recibidos: (ya?.recibidos || 0) + s.recibidos });
      }

      // Se guarda por dónde va después de cada página: si algo falla, se sigue desde aquí.
      if (j.cursor) { cursor = j.cursor; await guardarCursor(cursor); }
      if (!j.hay_mas) break;
    }
    return { ok: true, paginas, eventos, creados, actualizados };
  } finally {
    enCurso = false;
  }
}
