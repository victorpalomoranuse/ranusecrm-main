import { useState, useEffect } from 'react';
import { isoAInputMadrid, inputMadridAIso, madridAIso, fmtFechaHoraMadrid } from '../utils/zonaMadrid';
import { Pencil, Trash2, Plus, X, CheckCircle, AlertCircle, Target, Search, LayoutGrid, List as ListIcon, MessageSquarePlus, CalendarClock, Info, CalendarCheck, CalendarDays } from 'lucide-react';
import api from '../services/api';
import { CallBigCalendar } from '../components/CallBigCalendar';
import { EmbudoClaro } from '../components/EmbudoClaro';

function useToast() {
  const [toasts, setToasts] = useState([]);
  const add = (message, type = 'success') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3500);
  };
  const remove = (id) => setToasts(prev => prev.filter(t => t.id !== id));
  return { toasts, toast: { success: m => add(m, 'success'), error: m => add(m, 'error') }, remove };
}

function ToastContainer({ toasts, onRemove }) {
  return (
    <div className="ap-toasts">
      {toasts.map(t => (
        <div key={t.id} className={`ap-toast ap-toast--${t.type}`}>
          {t.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
          <span>{t.message}</span>
          <button onClick={() => onRemove(t.id)}><X size={13} /></button>
        </div>
      ))}
    </div>
  );
}

function PestañasMetricas({ pestaña, setPestaña }) {
  return (
    <div style={{ display:'flex', gap:6, padding:'0 0 12px' }}>
      {[['embudo', 'Embudo y leads'], ['resumen', 'Resumen del año']].map(([k, t]) => (
        <button key={k} type="button" onClick={() => setPestaña(k)}
          style={{ padding:'0.45rem 0.9rem', borderRadius:8, border:'1px solid rgba(255,255,255,0.12)', cursor:'pointer', fontSize:'0.8rem', fontWeight:700, background: pestaña===k ? 'rgba(255,255,255,0.14)' : 'transparent', color:'inherit' }}>{t}</button>
      ))}
    </div>
  );
}

function ConfirmDialog({ message, onConfirm, onCancel }) {
  return (
    <div className="ap-confirm-overlay" onClick={onCancel}>
      <div className="ap-confirm" onClick={e => e.stopPropagation()}>
        <div className="ap-confirm-icon"><AlertCircle size={28} /></div>
        <p className="ap-confirm-msg">{message}</p>
        <div className="ap-confirm-actions">
          <button className="ap-btn ap-btn-ghost" onClick={onCancel}>Cancelar</button>
          <button className="ap-btn ap-btn-danger" onClick={onConfirm}>Eliminar</button>
        </div>
      </div>
    </div>
  );
}

// Embudo previo de cualificación/agenda (independiente del de Leads, que no
// se toca): Nuevo → Interesado → No califica / Contacto Nuevo → Pitcheo
// Agenda → Recolectando Información → Prioridad → Venta / No responde.
// "Nuevo" se llamaba antes "ads" — se renombró para no confundirse con el
// CANAL "Ads" (de dónde viene el contacto), que es un dato aparte.
// "agendado" = ya tiene fecha/hora de llamada confirmada con Hernán, viene
// justo después de "pitcheo_agenda" (que es cuando se está intentando
// conseguir esa cita todavía, sin fecha cerrada aún).
// "venta_1"/"venta_2" = dos servicios independientes — se puede comprar solo
// uno o los dos (ver fecha_venta_1/fecha_venta_2, que es lo que alimenta los
// % de cierre por separado/cruzado en las métricas de arriba).
const ESTADOS = {
  nuevo:              { label: 'Nuevo',                 color: '#3b82f6' },
  interesado:         { label: 'Descubriendo',            color: '#8b5cf6' },
  no_califica:        { label: 'No cualificado',            color: '#6b7280' },
  contacto_nuevo:     { label: 'Abierta',          color: '#06b6d4' },
  pitcheo_agenda:     { label: 'Propuesta',          color: '#f59e0b' },
  agendado:           { label: 'Agendado',                color: '#a78bfa' },
  recolectando_info:  { label: 'Cualificando',      color: '#f97316' },
  prioridad:          { label: 'Lead',                color: '#eab308' },
  seguimiento_pago:   { label: 'Cliente',      color: '#14b8a6' },
  venta_1:            { label: 'Venta 1 ✓',                color: '#22c55e' },
  venta_2:            { label: 'Venta 2 ✓',                color: '#16a34a' },
  venta_extra:        { label: 'Venta extra ✓',            color: '#0d9488' },
  rechazo:            { label: 'Perdido',                  color: '#dc2626' },
  seguimiento_futuro: { label: 'Seguimiento futuro',       color: '#0ea5e9' },
  no_responde:        { label: 'No responde',              color: '#ef4444' },
};
// En el orden en que avanza un lead: entrada → conversación → llamada → pago → venta;
// al final, los que quedan aparcados o descartados.
// El tablero usa los mismos 9 estados que DealMakerIA (abierta, descubriendo, cualificando, propuesta, lead, agendado, no cualificado, perdido, cliente).
const ORDEN = ['contacto_nuevo','interesado','recolectando_info','pitcheo_agenda','prioridad','agendado','no_califica','rechazo','seguimiento_pago'];
// Los estados antiguos (que siguen guardados para las métricas) caen en la columna que les toca.
const COLUMNA = { nuevo:'contacto_nuevo', no_responde:'rechazo', seguimiento_futuro:'interesado', venta_1:'seguimiento_pago', venta_2:'seguimiento_pago', venta_extra:'seguimiento_pago' };
const colDe = (e) => COLUMNA[e] || e;
// Origen del contacto — las mismas 4 categorías que usa el Asistente Setter,
// más un par de casos que solo se dan automáticamente (WhatsApp orgánico sin
// anuncio, y Otro para lo suelto).
const CANALES = ['Instagram (nos escriben)', 'Instagram (prospección)', 'Ads', 'Referido', 'WhatsApp', 'TikTok', 'Otro'];
// Desde v99 la prospección en frío (antes "Leads antiguo") vive en este mismo embudo.
const ORIGENES = [['inbound', 'Entrantes'], ['outbound', 'Prospección'], ['', 'Todos']];

const blank = { nombre:'', telefono:'', instagram:'', email:'', canal:'', estado:'nuevo', objetivo:'', medidas:'', maquinarias:'', notas:'', assigned_to:'', fecha_llamada:'', created_at:'', fecha_venta_1:'', fecha_venta_2:'', fecha_venta_extra:'', extra_descripcion:'', extra_importe:'', origen:'inbound', objecion:'', proximo_paso:'' };

// Explicación de cada métrica de la cabecera, en el mismo orden en que se
// muestran — para que cualquiera que abra Setting entienda qué cuenta cada
// número sin tener que preguntar.
const DEFINICIONES_METRICAS = [
  ['Filtro por mes', 'Con un mes elegido, Total, Activos, No responde, No califica, Llamadas y la tasa de calificación cuentan los leads que ENTRARON ese mes. Las ventas (Venta 1, Venta 2, Venta extra y sus %) cuentan por la FECHA DE VENTA: si un lead entró en septiembre y compró en octubre, cuenta como venta de octubre (y sale en el panel verde "Ventas de…", con la fecha en que entró). Sin filtro se muestra el total de siempre.'],
  ['Canales (Instagram, Ads…)', 'Cada canal muestra leads · ventas (% de cierre). Con un mes elegido, las ventas del mes se asignan al canal por el que entró el lead, aunque entrara otro mes, y ese lead también se suma a los leads del canal para que el % sea coherente (ej. Ramiro entró por Ads en septiembre y compró en octubre → en octubre Ads: 1 lead · 1 venta, 100%).'],
  ['Ventas extra / Importe extra', 'Ventas fuera de la escalera de valor (una máquina, un servicio adicional…). Cuentan aparte por su fecha de venta y NO forman parte de Ventas (1 o 2), ni de la tasa de cierre, ni del % cruzado. El importe es la suma de lo indicado en cada venta extra.'],
  ['Total', 'Todos los leads que hay en Setting, sin filtrar.'],
  ['Activos', 'Los que todavía siguen "en juego": el total menos los que ya están cerrados (Venta 1, Venta 2, No responde, No califica o Rechazo). "Seguimiento futuro" SÍ cuenta como activo, porque sigue abierto para retomarlo más adelante.'],
  ['Ventas (1 o 2)', 'Cuántos leads han comprado al menos uno de los dos servicios (Venta 1 y/o Venta 2) — no depende de en qué columna del tablero estén ahora mismo, sino de si tienen fecha de compra guardada.'],
  ['Solo Venta 1', 'Compraron el Servicio 1 pero, de momento, no el Servicio 2.'],
  ['Solo Venta 2', 'Compraron el Servicio 2 pero, de momento, no el Servicio 1.'],
  ['Compraron ambos', 'Compraron los dos servicios (en cualquier orden).'],
  ['% Venta 1', 'De todo el Total de leads, qué porcentaje ha comprado el Servicio 1 (lo haya comprado solo, o junto con el 2) — independiente del resultado de Venta 2.'],
  ['% Venta 2', 'De todo el Total de leads, qué porcentaje ha comprado el Servicio 2 (lo haya comprado solo, o junto con el 1) — independiente del resultado de Venta 1.'],
  ['% cruzado (1→2)', 'De todos los que compraron el Servicio 1, qué porcentaje acabó comprando también el Servicio 2 — mide el cruce de ventas entre ambos servicios.'],
  ['No responde', 'Leads marcados así porque dejaron de responder definitivamente.'],
  ['No califica', 'Leads que, tras hablar, no encajan como cliente potencial.'],
  ['Tasa de cierre', 'Ventas (1 o 2) dividido entre el Total — de todos los leads que han entrado alguna vez, qué % ha acabado comprando algo.'],
  ['Llamadas', 'Cuántos leads han llegado a tener una llamada agendada (con fecha guardada), la hayan hecho ya o esté todavía por venir.'],
  ['Cierre en llamada', 'De los que llegaron a tener una llamada agendada, qué % de ESOS MISMOS acabó comprando algo (Venta 1 y/o Venta 2) — es una intersección, no ventas totales entre llamadas totales, así que nunca puede pasar de 100%.'],
  ['Tasa de calificación', 'Qué % de los leads NO ha terminado en "No califica" — es decir, cuántos sí eran un contacto con potencial real, aunque no hayan comprado (todavía).'],
];

// <input type="datetime-local"> espera "YYYY-MM-DDTHH:mm" en hora local, sin
// zona horaria — convierte desde/hacia el ISO que guarda la base de datos.
// Todas las fechas con hora de Setting se leen y escriben en HORA DE MADRID,
// aunque quien las use (p. ej. Franco, en El Salvador) tenga el navegador en otra zona.
const isoToDatetimeLocal = isoAInputMadrid;
const fmtFechaLlamada = fmtFechaHoraMadrid;

// Busca posibles duplicados por teléfono (últimos 9 dígitos), Instagram (sin
// @, sin distinguir mayúsculas) o nombre exacto — mismo criterio que usa el
// Asistente Setter al buscar, para avisar en el momento de crear a mano.
function encontrarPosiblesDuplicados({ nombre, telefono, instagram }, registros, excludeId) {
  const tel = (telefono || '').replace(/\D/g, '').slice(-9);
  const ig = (instagram || '').trim().toLowerCase().replace(/^@/, '');
  const nom = (nombre || '').trim().toLowerCase();
  if (!tel && !ig && !nom) return [];
  return registros.filter(r => {
    if (r.id === excludeId) return false;
    if (tel && tel.length >= 6 && (r.telefono || '').replace(/\D/g, '').slice(-9) === tel) return true;
    if (ig && (r.instagram || '').trim().toLowerCase().replace(/^@/, '') === ig) return true;
    if (nom && (r.nombre || '').trim().toLowerCase() === nom) return true;
    return false;
  });
}

// Selector de huecos libres del calendario de "Mi Agenda" — reservar aquí
// deja el hueco ocupado Y actualiza fecha_llamada/estado del lead a la vez
// (vía POST /call-slots/:id/reservar), en vez de escribir la fecha a mano.
function ReservarHuecoPicker({ leadId, onReservado, toast }) {
  const [huecos, setHuecos] = useState([]);
  const [seleccionado, setSeleccionado] = useState('');
  const [loading, setLoading] = useState(true);
  const [reservando, setReservando] = useState(false);
  const [verCalendario, setVerCalendario] = useState(false);

  useEffect(() => {
    api.get('/call-slots', { params: { disponibles: 'true' } })
      .then(r => setHuecos((r.data.slots || []).filter(s => s.fecha >= new Date().toISOString().slice(0, 10))))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const reservarId = async (id) => {
    setReservando(true);
    try {
      const { data } = await api.post(`/call-slots/${id}/reservar`, { setting_lead_id: leadId });
      onReservado(data.slot);
      toast.success('Llamada agendada');
      setVerCalendario(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'No se ha podido reservar ese hueco');
    } finally {
      setReservando(false);
    }
  };

  if (loading) return null;
  if (huecos.length === 0) return <p style={{ fontSize:'0.72rem', color:'rgba(255,255,255,0.35)', margin:'4px 0 0' }}>No hay huecos libres en el calendario ahora mismo (ver "Mi Agenda").</p>;

  return (
    <>
      {verCalendario && (
        <div className="ap-modal-overlay" onClick={() => setVerCalendario(false)}>
          <div className="ap-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 900, width: '95vw' }}>
            <div className="ap-modal-head"><h2>Elige un hueco libre</h2><button className="ap-modal-close" onClick={() => setVerCalendario(false)}><X size={16}/></button></div>
            <div style={{ padding: '0 1.25rem 1.25rem' }}>
              <CallBigCalendar slots={huecos} height={520} onSelectEvent={(s) => !s.ocupado && reservarId(s.id)} />
            </div>
          </div>
        </div>
      )}
      <div style={{ display:'flex', gap:6, marginTop:4, flexWrap:'wrap' }}>
        <select className="ap-select" style={{ flex:1, minWidth:220 }} value={seleccionado} onChange={e => setSeleccionado(e.target.value)}>
          <option value="">Elige un hueco libre del calendario…</option>
          {huecos.map(h => (
            <option key={h.id} value={h.id}>
              {h.fecha} · {(h.hora_inicio||'').slice(0,5)}–{(h.hora_fin||'').slice(0,5)} · {h.empleado?.name || 'Sin asignar'}
            </option>
          ))}
        </select>
        <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" disabled={!seleccionado || reservando} onClick={() => reservarId(seleccionado)}>
          <CalendarCheck size={13}/> Reservar
        </button>
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setVerCalendario(true)}>
          <CalendarDays size={13}/> Ver calendario
        </button>
      </div>
    </>
  );
}

function RegistroModal({ registro, registros, empleados, onClose, onSaved, toast }) {
  const isEdit = !!registro;
  const [form, setForm] = useState(registro ? {
    nombre: registro.nombre || '', telefono: registro.telefono || '', instagram: registro.instagram || '',
    email: registro.email || '', canal: registro.canal || '', estado: registro.estado || 'nuevo',
    objetivo: registro.objetivo || '', medidas: registro.medidas || '', maquinarias: registro.maquinarias || '',
    notas: registro.notas || '', assigned_to: registro.assigned_to || '',
    fecha_llamada: isoToDatetimeLocal(registro.fecha_llamada),
    created_at: isoToDatetimeLocal(registro.created_at),
    fecha_venta_1: isoToDatetimeLocal(registro.fecha_venta_1),
    fecha_venta_2: isoToDatetimeLocal(registro.fecha_venta_2),
    fecha_venta_extra: isoToDatetimeLocal(registro.fecha_venta_extra),
    extra_descripcion: registro.extra_descripcion || '',
    extra_importe: registro.extra_importe ?? '',
    origen: registro.origen || 'inbound', objecion: registro.objecion || '', proximo_paso: registro.proximo_paso || '',
  } : blank);
  const [saving, setSaving] = useState(false);
  const [llamadas, setLlamadas] = useState([]);
  useEffect(() => {
    if (!registro?.id) return;
    api.get('/llamadas', { params: { lead: registro.id } }).then(r => setLlamadas(r.data.llamadas || [])).catch(() => {});
  }, [registro?.id]);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const duplicados = encontrarPosiblesDuplicados(form, registros || [], registro?.id);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.nombre.trim()) return;
    setSaving(true);
    try {
      const payload = {
        ...form,
        assigned_to: form.assigned_to || null,
        fecha_llamada: inputMadridAIso(form.fecha_llamada),
        fecha_venta_1: inputMadridAIso(form.fecha_venta_1),
        fecha_venta_2: inputMadridAIso(form.fecha_venta_2),
        fecha_venta_extra: inputMadridAIso(form.fecha_venta_extra),
        extra_importe: form.extra_importe === '' ? null : Number(form.extra_importe),
        created_at: form.created_at ? inputMadridAIso(form.created_at) : undefined,
      };
      if (isEdit) {
        const { data } = await api.put(`/setting/${registro.id}`, payload);
        onSaved(data.registro, true);
      } else {
        const { data } = await api.post('/setting', payload);
        onSaved(data.registro, false);
      }
      onClose();
    } catch {
      toast.error('Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-modal-head"><h2>{isEdit ? 'Editar registro' : 'Nuevo en Setting'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div>
        <form onSubmit={handleSubmit} className="ap-modal-form">
          <div className="ap-field"><label>Nombre *</label><input className="ap-field-input" value={form.nombre} onChange={e=>set('nombre',e.target.value)} required autoFocus/></div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}><label>Teléfono</label><input className="ap-field-input" value={form.telefono} onChange={e=>set('telefono',e.target.value)}/></div>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}><label>Instagram</label><input className="ap-field-input" value={form.instagram} onChange={e=>set('instagram',e.target.value)}/></div>
          </div>
          {duplicados.length > 0 && (
            <div style={{ background:'rgba(234,179,8,0.1)', border:'1px solid rgba(234,179,8,0.35)', borderRadius:8, padding:'0.6rem 0.75rem', display:'flex', gap:8, alignItems:'flex-start' }}>
              <AlertCircle size={15} color="#eab308" style={{ flexShrink:0, marginTop:1 }}/>
              <div style={{ fontSize:'0.75rem', color:'#eab308' }}>
                Posible duplicado — ya existe{duplicados.length > 1 ? 'n' : ''} en Setting:{' '}
                {duplicados.map((d, i) => (
                  <span key={d.id}>
                    {i > 0 && ', '}
                    <strong>{d.nombre}</strong> ({ESTADOS[d.estado]?.label || d.estado})
                  </span>
                ))}
                . Revisa si es la misma persona antes de crear uno nuevo.
              </div>
            </div>
          )}
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}><label>Email</label><input className="ap-field-input" type="email" value={form.email} onChange={e=>set('email',e.target.value)}/></div>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}>
              <label>Canal</label>
              <select className="ap-select" value={form.canal} onChange={e=>{ set('canal',e.target.value); set('origen', e.target.value==='Instagram (prospección)' ? 'outbound' : 'inbound'); }}>
                <option value="">—</option>
                {CANALES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}>
              <label>Estado</label>
              <select className="ap-select" value={form.estado} onChange={e=>set('estado',e.target.value)}>
                {!ORDEN.includes(form.estado) && ESTADOS[form.estado] && <option value={form.estado}>{ESTADOS[form.estado].label} (actual)</option>}
                {ORDEN.map(e => <option key={e} value={e}>{ESTADOS[e].label}</option>)}
              </select>
            </div>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}>
              <label>Origen</label>
              <select className="ap-select" value={form.origen} onChange={e=>set('origen',e.target.value)}>
                <option value="inbound">Entrante (nos escribe / Ads)</option>
                <option value="outbound">Prospección (le escribimos)</option>
              </select>
            </div>
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}><label>Objeción</label><input className="ap-field-input" value={form.objecion} onChange={e=>set('objecion',e.target.value)} placeholder="ej: decide con su pareja, dinero, timing…"/></div>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}><label>Próximo paso</label><input className="ap-field-input" value={form.proximo_paso} onChange={e=>set('proximo_paso',e.target.value)} placeholder="ej: llamada de 15 min con su pareja"/></div>
          </div>
          {llamadas.length > 0 && (
            <div className="ap-field">
              <label>Llamadas grabadas ({llamadas.length})</label>
              <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                {llamadas.map(l => (
                  <details key={l.id} style={{ background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:8, padding:'0.5rem 0.7rem', fontSize:'0.78rem' }}>
                    <summary style={{ cursor:'pointer', color:'#fff' }}>
                      {new Date(l.fecha).toLocaleDateString('es-ES', { day:'2-digit', month:'short', year:'numeric' })} · {l.grabado_por || 'Fathom'}
                      {l.url && <> · <a href={l.url} target="_blank" rel="noreferrer" style={{ color:'#93c5fd' }} onClick={e => e.stopPropagation()}>ver</a></>}
                    </summary>
                    <p style={{ whiteSpace:'pre-wrap', color:'rgba(255,255,255,0.6)', margin:'0.4rem 0 0' }}>{l.resumen || 'Sin resumen.'}</p>
                  </details>
                ))}
              </div>
            </div>
          )}
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <div className="ap-field" style={{ flex:1, minWidth:140 }}>
              <label>Asignado a</label>
              <select className="ap-select" value={form.assigned_to} onChange={e=>set('assigned_to',e.target.value)}>
                <option value="">Sin asignar</option>
                {empleados.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
              </select>
            </div>
            <div className="ap-field" style={{ flex:1, minWidth:180 }}>
              <label>Llamada agendada <span className="ap-optional">(hora de Madrid)</span></label>
              <input type="datetime-local" className="ap-field-input" value={form.fecha_llamada} onChange={e=>set('fecha_llamada',e.target.value)}/>
            </div>
          </div>
          {isEdit && (
            <div className="ap-field">
              <label>Reservar desde el calendario (Mi Agenda)</label>
              <ReservarHuecoPicker
                leadId={registro.id}
                toast={toast}
                onReservado={(slot) => {
                  set('fecha_llamada', isoToDatetimeLocal(madridAIso(slot.fecha, slot.hora_inicio)));
                  set('estado', 'agendado');
                }}
              />
            </div>
          )}
          <div style={{ borderTop:'1px solid rgba(255,255,255,0.07)', paddingTop:'0.75rem', marginTop:'0.25rem' }}>
            <p style={{ fontSize:'0.7rem', fontWeight:600, textTransform:'uppercase', letterSpacing:'0.08em', color:'rgba(255,255,255,0.3)', marginBottom:'0.5rem' }}>Recolectando información</p>
            <div className="ap-field"><label>Objetivo</label><input className="ap-field-input" value={form.objetivo} onChange={e=>set('objetivo',e.target.value)} placeholder="ej: perder grasa, ganar fuerza, rehabilitación…"/></div>
            <div className="ap-field"><label>Medidas del espacio</label><input className="ap-field-input" value={form.medidas} onChange={e=>set('medidas',e.target.value)} placeholder="ej: garaje 4x6m, altura 2.4m"/></div>
            <div className="ap-field"><label>Maquinaria de interés</label><input className="ap-field-input" value={form.maquinarias} onChange={e=>set('maquinarias',e.target.value)} placeholder="ej: rack, cardio, mancuernas…"/></div>
          </div>
          <div className="ap-field"><label>Notas</label><textarea className="ap-diag-textarea" rows={3} value={form.notas} onChange={e=>set('notas',e.target.value)}/></div>
          <div style={{ borderTop:'1px solid rgba(255,255,255,0.07)', paddingTop:'0.75rem', marginTop:'0.25rem' }}>
            <p style={{ fontSize:'0.7rem', fontWeight:600, textTransform:'uppercase', letterSpacing:'0.08em', color:'rgba(255,255,255,0.3)', marginBottom:'0.5rem' }}>Fechas (editable a mano — ej. para datos retroactivos)</p>
            <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
              <div className="ap-field" style={{ flex:1, minWidth:160 }}>
                <label>Fecha de creación</label>
                <input type="datetime-local" className="ap-field-input" value={form.created_at} onChange={e=>set('created_at',e.target.value)}/>
              </div>
              <div className="ap-field" style={{ flex:1, minWidth:160 }}>
                <label>Fecha Venta 1</label>
                <input type="datetime-local" className="ap-field-input" value={form.fecha_venta_1} onChange={e=>set('fecha_venta_1',e.target.value)}/>
              </div>
              <div className="ap-field" style={{ flex:1, minWidth:160 }}>
                <label>Fecha Venta 2</label>
                <input type="datetime-local" className="ap-field-input" value={form.fecha_venta_2} onChange={e=>set('fecha_venta_2',e.target.value)}/>
              </div>
              <div className="ap-field" style={{ flex:1, minWidth:160 }}>
                <label>Fecha venta extra</label>
                <input type="datetime-local" className="ap-field-input" value={form.fecha_venta_extra} onChange={e=>set('fecha_venta_extra',e.target.value)}/>
              </div>
              <div className="ap-field" style={{ flex:2, minWidth:200 }}>
                <label>Qué se vendió (extra)</label>
                <input className="ap-field-input" placeholder="Ej. máquina, servicio adicional…" value={form.extra_descripcion} onChange={e=>set('extra_descripcion',e.target.value)}/>
              </div>
              <div className="ap-field" style={{ flex:1, minWidth:120 }}>
                <label>Importe extra (€)</label>
                <input type="number" step="0.01" className="ap-field-input" value={form.extra_importe} onChange={e=>set('extra_importe',e.target.value)}/>
              </div>
            </div>
          </div>
          <div className="ap-modal-actions">
            <button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="ap-btn ap-btn-primary" disabled={saving || !form.nombre.trim()}>{saving ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Crear'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Comentario rápido de avance (ej. para que Hernán deje notas sin tener que
// abrir el modal completo) — se añade con fecha al historial de "notas" vía
// nota_nueva, nunca sobrescribe lo que ya había.
function QuickNote({ registro, onSaved, toast }) {
  const [open, setOpen] = useState(false);
  const [texto, setTexto] = useState('');
  const [saving, setSaving] = useState(false);

  const guardar = async () => {
    if (!texto.trim()) return;
    setSaving(true);
    try {
      const { data } = await api.put(`/setting/${registro.id}`, { nota_nueva: texto.trim() });
      onSaved(data.registro, true);
      toast.success('Comentario añadido');
      setTexto('');
      setOpen(false);
    } catch {
      toast.error('Error al añadir el comentario');
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.35)', cursor:'pointer', display:'flex', alignItems:'center' }} title="Añadir comentario">
        <MessageSquarePlus size={12}/>
      </button>
    );
  }
  return (
    <div style={{ display:'flex', gap:4, marginTop:4 }} onClick={e => e.stopPropagation()}>
      <input
        className="ap-field-input"
        style={{ fontSize:'0.72rem', padding:'0.3rem 0.5rem' }}
        placeholder="Comentario rápido…"
        value={texto}
        autoFocus
        onChange={e => setTexto(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && guardar()}
      />
      <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" disabled={saving || !texto.trim()} onClick={guardar}>OK</button>
      <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => { setOpen(false); setTexto(''); }}>✕</button>
    </div>
  );
}

// Ventas por fecha de venta (de la sección Ventas), de todos los canales: aquí no importa
// cuándo entró el lead, solo cuándo compró. Con un mes elegido, las de ese mes; si no, las del año.
const NOMBRE_LINEA = { fase_1: 'Fase 1', proyecto_completo: 'Proyecto completo', reforma_montaje: 'Reforma y montaje', maquinaria: 'Máquinas', extra: 'Extra' };
function VentasPeriodo({ ventas, leads, mes, busqueda }) {
  const anio = String(new Date().getFullYear());
  const porId = Object.fromEntries((leads || []).map(l => [l.id, l]));
  const lista = (ventas || [])
    .filter(v => String(v.fecha || '').startsWith(mes || anio))
    .filter(v => !busqueda || [v.clienteNombre, v.nombre, porId[v.settingLeadId]?.nombre].some(x => (x || '').toLowerCase().includes(busqueda)))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const total = lista.reduce((s, v) => s + (Number(v.valor) || 0), 0);
  const eur = (n) => Math.round(n).toLocaleString('es-ES') + ' €';
  return (
    <div style={{ background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.07)', borderRadius:12, padding:'0.9rem 1rem' }}>
      <div style={{ fontSize:'0.8rem', color:'#22c55e', marginBottom:'0.6rem' }}>{lista.length} venta{lista.length === 1 ? '' : 's'} {mes ? 'este mes' : `en ${anio}`} · {eur(total)} · de todos los canales</div>
      <div style={{ overflowX:'auto' }}>
        <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'0.8rem' }}>
          <thead><tr style={{ color:'rgba(255,255,255,0.4)', textAlign:'left', fontSize:'0.7rem' }}><th style={{ padding:'6px 8px 6px 0' }}>Vendido el</th><th>Cliente</th><th>Qué se vendió</th><th>Canal</th><th>Importe</th><th>Entró como lead</th></tr></thead>
          <tbody>
            {lista.map(v => { const l = porId[v.settingLeadId]; return (
              <tr key={v.id} style={{ borderTop:'1px solid rgba(255,255,255,0.05)' }}>
                <td style={{ padding:'6px 8px 6px 0' }}>{new Date(v.fecha).toLocaleDateString('es-ES', { day:'2-digit', month:'short', year:'numeric' })}</td>
                <td><strong style={{ color:'#fff' }}>{l?.nombre || v.clienteNombre || v.nombre}</strong> <span style={{ color:'rgba(255,255,255,0.4)' }}>· {v.nombre}</span></td>
                <td>{NOMBRE_LINEA[v.categoria] || '—'}</td>
                <td style={{ color:'rgba(255,255,255,0.6)' }}>{l?.canal || v.canal || '—'}</td>
                <td style={{ color:'#22c55e', fontWeight:700 }}>{eur(Number(v.valor) || 0)}</td>
                <td style={{ color:'rgba(255,255,255,0.5)' }}>{l?.created_at ? new Date(l.created_at).toLocaleDateString('es-ES', { day:'2-digit', month:'short', year:'numeric' }) : '—'}</td>
              </tr>
            ); })}
            {lista.length === 0 && <tr><td colSpan={6} style={{ padding:10, color:'rgba(255,255,255,0.4)' }}>No hay ventas en este periodo.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Resumen de llamadas agendadas (fecha_llamada de cada lead): cuántas hay y las próximas, de un vistazo.
function LlamadasAgenda({ leads }) {
  const ahora = Date.now();
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const finHoy = hoy.getTime() + 86400000;
  const mes = new Date().toISOString().slice(0, 7);
  const conLlamada = (leads || []).filter(l => l.fecha_llamada);
  const t = (l) => new Date(l.fecha_llamada).getTime();
  const proximas = conLlamada.filter(l => t(l) >= ahora - 3600000).sort((a, b) => t(a) - t(b));
  const cifras = [
    ['Hoy', conLlamada.filter(l => t(l) >= hoy.getTime() && t(l) < finHoy).length],
    ['Próximos 7 días', proximas.filter(l => t(l) < ahora + 7 * 86400000).length],
    ['Agendadas este mes', conLlamada.filter(l => l.fecha_llamada.slice(0, 7) === mes).length],
    ['Ya hechas este mes', conLlamada.filter(l => l.fecha_llamada.slice(0, 7) === mes && t(l) < ahora).length],
  ];
  return (
    <div style={{ background:'rgba(147,197,253,0.04)', border:'1px solid rgba(147,197,253,0.18)', borderRadius:12, padding:'0.8rem 1rem', marginBottom:'1.25rem' }}>
      <div style={{ display:'flex', alignItems:'center', gap:'1.5rem', flexWrap:'wrap' }}>
        <strong style={{ fontSize:'0.82rem', color:'#93c5fd' }}><CalendarClock size={14} style={{ verticalAlign:-2, marginRight:5 }}/>Llamadas agendadas</strong>
        {cifras.map(([l, n]) => (
          <span key={l} style={{ fontSize:'0.75rem', color:'rgba(255,255,255,0.5)' }}><strong style={{ fontSize:'1.05rem', color:'#fff', marginRight:4 }}>{n}</strong>{l}</span>
        ))}
      </div>
      {proximas.length > 0 ? (
        <div style={{ marginTop:'0.6rem', display:'flex', flexDirection:'column' }}>
          {proximas.slice(0, 6).map(l => (
            <div key={l.id} style={{ display:'flex', gap:12, flexWrap:'wrap', fontSize:'0.78rem', padding:'4px 0', borderTop:'1px solid rgba(255,255,255,0.05)' }}>
              <span style={{ width:150, color:'#93c5fd' }}>{fmtFechaLlamada(l.fecha_llamada)}</span>
              <strong style={{ color:'#fff', minWidth:160 }}>{l.nombre}</strong>
              <span style={{ color:'rgba(255,255,255,0.45)' }}>{l.canal || 'sin canal'}{l.empleado?.name ? ` · ${l.empleado.name}` : ''}</span>
            </div>
          ))}
          {proximas.length > 6 && <span style={{ fontSize:'0.7rem', color:'rgba(255,255,255,0.4)', marginTop:4 }}>y {proximas.length - 6} más · todas en Mi Agenda</span>}
        </div>
      ) : <p style={{ fontSize:'0.75rem', color:'rgba(255,255,255,0.4)', margin:'0.5rem 0 0' }}>No hay llamadas agendadas próximamente.</p>}
    </div>
  );
}

// Lista al estilo del CRM de DealMakerIA: estado en pastilla, ficha con avatar, @usuario y canal,
// quién escribió primero y acciones a la derecha. Encima, los estados como fichas con su número.
const COLORES_AVATAR = ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#8b5cf6', '#22c55e', '#0ea5e9', '#ef4444'];
const colorDe = (t) => COLORES_AVATAR[[...String(t || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORES_AVATAR.length];
const iniciales = (n) => String(n || '?').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase() || '?';
const insigniaCanal = (c) => {
  const t = String(c || '');
  if (/instagram/i.test(t)) return ['IG', '#e1306c'];
  if (/whatsapp/i.test(t)) return ['WA', '#22c55e'];
  if (/ads/i.test(t)) return ['ADS', '#3b82f6'];
  if (/tiktok/i.test(t)) return ['TT', '#a3a3a3'];
  if (/referido/i.test(t)) return ['REF', '#f59e0b'];
  return t ? [t.slice(0, 3).toUpperCase(), '#737373'] : null;
};
const fechaCorta = (iso) => { if (!iso) return '—'; const d = new Date(iso); return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'numeric' }) + ', ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); };

function ListaFichas({ registros, base, estadoFiltro, setEstadoFiltro, cambiarEstado, abrir, borrar, handleSaved, toast }) {
  const cuenta = {}; (base || []).forEach(r => { cuenta[colDe(r.estado)] = (cuenta[colDe(r.estado)] || 0) + 1; });
  const chip = (activo) => ({ padding:'0.3rem 0.65rem', borderRadius:999, cursor:'pointer', fontSize:'0.72rem', fontFamily:'inherit', border: activo ? '1px solid #3b82f6' : '1px solid rgba(255,255,255,0.12)', background: activo ? '#3b82f6' : 'transparent', color: activo ? '#fff' : 'rgba(255,255,255,0.75)' });
  const th = { padding:'0.7rem 0.75rem', fontSize:'0.66rem', textTransform:'uppercase', letterSpacing:'0.06em', color:'rgba(255,255,255,0.4)', fontWeight:600, textAlign:'left', whiteSpace:'nowrap' };
  const td = { padding:'0.85rem 0.75rem', verticalAlign:'middle' };
  const boton = { width:30, height:30, display:'inline-flex', alignItems:'center', justifyContent:'center', borderRadius:7, border:'1px solid rgba(255,255,255,0.12)', background:'rgba(255,255,255,0.03)', color:'rgba(255,255,255,0.6)', cursor:'pointer' };
  return (
    <div>
      <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:'0.75rem' }}>
        <button type="button" style={chip(!estadoFiltro)} onClick={() => setEstadoFiltro('')}>Todos <span style={{ opacity:0.7 }}>{(base || []).length}</span></button>
        {ORDEN.filter(e => cuenta[e]).map(e => (
          <button key={e} type="button" style={chip(estadoFiltro === e)} onClick={() => setEstadoFiltro(estadoFiltro === e ? '' : e)}>{ESTADOS[e].label} <span style={{ opacity:0.7 }}>{cuenta[e]}</span></button>
        ))}
      </div>
      <div style={{ fontSize:'0.75rem', color:'rgba(255,255,255,0.45)', marginBottom:'0.4rem' }}><strong style={{ color:'#fff' }}>{registros.length}</strong> personas</div>
      <div style={{ overflowX:'auto', border:'1px solid rgba(255,255,255,0.08)', borderRadius:12 }}>
        <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'0.8rem' }}>
          <thead><tr style={{ borderBottom:'1px solid rgba(255,255,255,0.08)' }}>
            <th style={th}>Estado</th><th style={th}>Información</th><th style={th}>Llamada</th><th style={th}>Último movimiento</th><th style={th}>Asignado a</th><th style={th}>Objeción</th><th style={{ ...th, textAlign:'right' }}>Acciones</th>
          </tr></thead>
          <tbody>
            {registros.map(r => {
              const est = ESTADOS[colDe(r.estado)] || { label: r.estado, color: '#999999' };
              const ins = insigniaCanal(r.canal);
              const ig = r.instagram ? '@' + r.instagram.replace(/^@/, '') : null;
              return (
                <tr key={r.id} style={{ borderTop:'1px solid rgba(255,255,255,0.06)' }}>
                  <td style={td}>
                    <select value={colDe(r.estado)} onChange={e => cambiarEstado(r, e.target.value)}
                      style={{ fontSize:'0.7rem', padding:'0.25rem 0.5rem', borderRadius:999, border:'1px solid ' + est.color, background: est.color + '22', color: est.color, fontFamily:'inherit', cursor:'pointer', maxWidth:160 }}>
                      {ORDEN.map(e => <option key={e} value={e} style={{ color:'#000' }}>{ESTADOS[e].label}</option>)}
                    </select>
                  </td>
                  <td style={{ ...td, minWidth:260 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:10, cursor:'pointer' }} onClick={() => abrir(r)}>
                      <div style={{ width:34, height:34, borderRadius:'50%', flexShrink:0, background: colorDe(r.nombre), color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'0.72rem', fontWeight:700 }}>{iniciales(r.nombre)}</div>
                      <div style={{ minWidth:0 }}>
                        <div style={{ color:'#fff', fontWeight:600 }}>{r.nombre}{ig && <span style={{ color:'rgba(255,255,255,0.5)', fontWeight:400 }}> ({ig})</span>}</div>
                        <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:3, flexWrap:'wrap' }}>
                          {ins && <span style={{ fontSize:'0.6rem', fontWeight:700, padding:'1px 5px', borderRadius:4, border:'1px solid ' + ins[1], color: ins[1] }}>{ins[0]}</span>}
                          <span style={{ fontSize:'0.7rem', color:'rgba(255,255,255,0.45)' }}>{r.origen === 'outbound' ? 'Le escribiste tú' : 'Te escribió'}</span>
                          {r.telefono && <span style={{ fontSize:'0.7rem', color:'rgba(255,255,255,0.35)' }}>· {r.telefono}</span>}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td style={{ ...td, whiteSpace:'nowrap', color: r.fecha_llamada ? '#a78bfa' : 'rgba(255,255,255,0.3)' }}>{fmtFechaLlamada(r.fecha_llamada) || '—'}</td>
                  <td style={{ ...td, whiteSpace:'nowrap', color:'rgba(255,255,255,0.7)' }}>{fechaCorta(r.updated_at || r.created_at)}</td>
                  <td style={{ ...td, whiteSpace:'nowrap' }}>
                    {r.empleado?.name
                      ? <span style={{ display:'inline-flex', alignItems:'center', gap:6, color:'rgba(255,255,255,0.75)' }}><span style={{ width:20, height:20, borderRadius:'50%', background: colorDe(r.empleado.name), color:'#fff', fontSize:'0.58rem', fontWeight:700, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>{iniciales(r.empleado.name)}</span>{r.empleado.name}</span>
                      : <span style={{ color:'rgba(255,255,255,0.3)' }}>—</span>}
                  </td>
                  <td style={td}>{r.objecion
                    ? <span style={{ fontSize:'0.68rem', padding:'2px 8px', borderRadius:999, background:'rgba(255,255,255,0.06)', color:'rgba(255,255,255,0.75)', whiteSpace:'nowrap' }}>{r.objecion.length > 24 ? r.objecion.slice(0, 24) + '…' : r.objecion}</span>
                    : <span style={{ color:'rgba(255,255,255,0.25)' }}>—</span>}</td>
                  <td style={{ ...td, whiteSpace:'nowrap', textAlign:'right' }}>
                    <div style={{ display:'inline-flex', gap:6, alignItems:'center' }}>
                      <QuickNote registro={r} onSaved={handleSaved} toast={toast} />
                      <button type="button" title="Abrir ficha" style={boton} onClick={() => abrir(r)}><Pencil size={13}/></button>
                      <button type="button" title="Eliminar" style={boton} onClick={() => borrar(r)}><Trash2 size={13}/></button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {registros.length === 0 && <tr><td colSpan={7} style={{ padding:'1.5rem', textAlign:'center', color:'rgba(255,255,255,0.3)' }}>Sin resultados</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SectionSetting({ resumen = null }) {
  // Un solo sitio de métricas: pestaña «Embudo y leads» (lo de siempre) y, para quien puede verlo, «Resumen del año».
  const [pestaña, setPestaña] = useState('embudo');
  const [registros, setRegistros] = useState([]);
  const [metricas, setMetricas] = useState(null);
  const [porCanal, setPorCanal] = useState(null);
  const [ventasMes, setVentasMes] = useState(null);
  const [empleados, setEmpleados] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // 'new' | registro object | null
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [mesFiltro, setMesFiltro] = useState('');
  const [asignadoFiltro, setAsignadoFiltro] = useState('');
  const [canalFiltro, setCanalFiltro] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState('');
  const [origenFiltro, setOrigenFiltro] = useState(() => { try { return localStorage.getItem('setting_origen') ?? 'inbound'; } catch { return 'inbound'; } });
  const cambiarOrigen = (o) => { setOrigenFiltro(o); try { localStorage.setItem('setting_origen', o); } catch {} };
  const [sinEnlazar, setSinEnlazar] = useState([]);
  // Leads = quién entró (por fecha de entrada), donde trabaja Hernán. Ventas = qué se vendió (por fecha de venta).
  const [modo, setModo] = useState(() => { try { return localStorage.getItem('setting_modo') || 'leads'; } catch { return 'leads'; } });
  const cambiarModo = (m) => { setModo(m); try { localStorage.setItem('setting_modo', m); } catch {} };
  const [todosRegistros, setTodosRegistros] = useState([]);
  const [ventasLista, setVentasLista] = useState([]);
  const [vista, setVista] = useState(() => { try { return localStorage.getItem('setting_vista') || 'kanban'; } catch { return 'kanban'; } });
  const [mostrarInfoMetricas, setMostrarInfoMetricas] = useState(false);
  const cambiarVista = (v) => { setVista(v); try { localStorage.setItem('setting_vista', v); } catch {} };
  const { toasts, toast, remove } = useToast();

  const cargar = () => {
    // Todos los leads (sin pestaña de origen): para buscar en todos y para la vista de Ventas.
    api.get('/setting').then(r => setTodosRegistros(r.data.registros || [])).catch(() => {});
    api.get('/ventas').then(r => setVentasLista(r.data.ventas || [])).catch(() => {});
    api.get('/llamadas', { params: { sin_enlazar: 'true' } }).then(r => setSinEnlazar(r.data.llamadas || [])).catch(() => {});
    api.get('/setting', { params: { ...(mesFiltro ? { mes: mesFiltro } : {}), ...(modo === 'leads' && origenFiltro ? { origen: origenFiltro } : {}) } }).then(r => { setRegistros(r.data.registros || []); setMetricas(r.data.metricas || null); setPorCanal(r.data.porCanal || null); setVentasMes(r.data.ventasDelMes || null); }).catch(() => {}).finally(() => setLoading(false));
  };
  useEffect(() => { api.get('/employees').then(r => setEmpleados(r.data.employees || [])).catch(() => {}); }, []);
  useEffect(() => { cargar(); }, [mesFiltro, origenFiltro, modo]);

  const enlazarLlamada = async (llamada, cambios) => {
    try {
      await api.put(`/llamadas/${llamada.id}`, cambios);
      setSinEnlazar(prev => prev.filter(l => l.id !== llamada.id));
      toast.success(cambios.setting_lead_id ? 'Llamada enlazada' : 'Llamada apartada');
    } catch {
      toast.error('No se pudo guardar');
    }
  };

  const handleSaved = (registro, wasEdit) => {
    setRegistros(prev => wasEdit ? prev.map(r => r.id === registro.id ? registro : r) : [registro, ...prev]);
    toast.success(wasEdit ? 'Registro actualizado' : 'Registro creado');
    cargar();
  };

  const cambiarEstado = async (registro, estado) => {
    setRegistros(prev => prev.map(r => r.id === registro.id ? { ...r, estado } : r));
    try {
      await api.put(`/setting/${registro.id}`, { estado });
      cargar();
    } catch {
      toast.error('Error al mover el estado');
      cargar();
    }
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/setting/${confirmDelete.id}`);
      setRegistros(prev => prev.filter(r => r.id !== confirmDelete.id));
      toast.success('Registro eliminado');
    } catch {
      toast.error('Solo un admin superior puede eliminar');
    } finally {
      setConfirmDelete(null);
    }
  };

  // Meses presentes en los datos (a partir de created_at), para el
  // desplegable de filtro — más nuevo primero.
  const MESES_ES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const mesesDisponibles = [...new Set(registros.map(r => (r.created_at || '').slice(0, 7)).filter(Boolean))]
    .sort((a, b) => b.localeCompare(a))
    .map(ym => {
      const [y, m] = ym.split('-');
      return { valor: ym, etiqueta: `${MESES_ES[parseInt(m, 10) - 1]} ${y}` };
    });

  // Misma normalización que hace el backend en porCanal — así el filtro
  // coincide exactamente con las etiquetas de los chips ("Instagram",
  // "Ads"...) sin importar mayúsculas/minúsculas del dato guardado.
  const normCanal = (raw) => {
    const s = (raw || 'otro').trim();
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  };

  const q = busqueda.trim().toLowerCase();
  const idsVendidosMes = new Set((ventasMes || []).map(v => v.id));
  // Al buscar se busca en todos los leads, esté la pestaña que esté (si no, "no aparece" quien sí está).
  const registrosFiltrados = (q ? todosRegistros : registros).filter(r => {
    if (!q && mesFiltro && (r.created_at || '').slice(0, 7) !== mesFiltro && !idsVendidosMes.has(r.id)) return false;
    if (asignadoFiltro && r.assigned_to !== asignadoFiltro) return false;
    if (canalFiltro && normCanal(r.canal) !== canalFiltro) return false;
    if (estadoFiltro && colDe(r.estado) !== estadoFiltro) return false;
    if (!q) return true;
    return [r.nombre, r.telefono, r.instagram, r.email].some(v => (v || '').toLowerCase().includes(q));
  });
  // Por fecha de entrada: los que han entrado más recientemente, arriba (lo pidió Víctor).
  const registrosOrdenados = [...registrosFiltrados].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  if (loading) return <div className="ap-loading">Cargando…</div>;

  if (resumen && pestaña === 'resumen') {
    return (
      <div>
        <PestañasMetricas pestaña={pestaña} setPestaña={setPestaña} />
        {resumen}
      </div>
    );
  }

  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove} />
      {resumen && <PestañasMetricas pestaña={pestaña} setPestaña={setPestaña} />}
      {confirmDelete && <ConfirmDialog message={`¿Eliminar a "${confirmDelete.nombre}" de Setting?`} onConfirm={handleDelete} onCancel={() => setConfirmDelete(null)} />}
      {modal && <RegistroModal registro={modal === 'new' ? null : modal} registros={registros} empleados={empleados} onClose={() => setModal(null)} onSaved={handleSaved} toast={toast} />}

      <EmbudoClaro />

      <div className="ap-section-head">
        <div>
          <h1><Target size={20} style={{ verticalAlign:-3, marginRight:6 }}/>Métricas</h1>
          <p>Un solo embudo: los que nos escriben, Ads y la prospección en frío.</p>
        </div>
        <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
          <div style={{ display:'flex', background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:8, padding:2 }}>
            {[['leads', 'Leads (cuándo entraron)'], ['ventas', 'Ventas (cuándo se vendió)']].map(([m, t]) => (
              <button key={m} type="button" onClick={() => cambiarModo(m)}
                style={{ padding:'0.4rem 0.7rem', borderRadius:6, border:'none', cursor:'pointer', fontSize:'0.74rem', fontWeight:700, background: modo===m ? 'rgba(255,255,255,0.14)' : 'transparent', color: modo===m ? '#fff' : 'rgba(255,255,255,0.45)' }}>{t}</button>
            ))}
          </div>
          {modo === 'leads' && <div style={{ display:'flex', background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:8, padding:2 }}>
            {ORIGENES.map(([valor, etiqueta]) => (
              <button key={etiqueta} type="button" onClick={() => cambiarOrigen(valor)}
                style={{ padding:'0.4rem 0.6rem', borderRadius:6, border:'none', cursor:'pointer', fontSize:'0.72rem', background: origenFiltro===valor ? 'rgba(255,255,255,0.1)' : 'transparent', color: origenFiltro===valor ? '#fff' : 'rgba(255,255,255,0.45)' }}>
                {etiqueta}
              </button>
            ))}
          </div>}
          {modo === 'leads' && <div style={{ display:'flex', background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:8, padding:2 }}>
            <button type="button" onClick={() => cambiarVista('kanban')} title="Vista tablero"
              style={{ display:'flex', alignItems:'center', gap:5, padding:'0.4rem 0.6rem', borderRadius:6, border:'none', cursor:'pointer', fontSize:'0.72rem', background: vista==='kanban' ? 'rgba(255,255,255,0.1)' : 'transparent', color: vista==='kanban' ? '#fff' : 'rgba(255,255,255,0.45)' }}>
              <LayoutGrid size={13}/> Tablero
            </button>
            <button type="button" onClick={() => cambiarVista('lista')} title="Vista lista"
              style={{ display:'flex', alignItems:'center', gap:5, padding:'0.4rem 0.6rem', borderRadius:6, border:'none', cursor:'pointer', fontSize:'0.72rem', background: vista==='lista' ? 'rgba(255,255,255,0.1)' : 'transparent', color: vista==='lista' ? '#fff' : 'rgba(255,255,255,0.45)' }}>
              <ListIcon size={13}/> Lista
            </button>
          </div>}
          <button className="ap-btn ap-btn-primary" onClick={() => setModal('new')}><Plus size={15}/> Nuevo</button>
        </div>
      </div>

      {modo === 'leads' && <LlamadasAgenda leads={todosRegistros} />}

      {modo === 'leads' && origenFiltro && (
        <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:'0.75rem', color:'#93c5fd', background:'rgba(147,197,253,0.06)', border:'1px solid rgba(147,197,253,0.2)', borderRadius:8, padding:'0.45rem 0.75rem', marginBottom:'0.75rem', width:'fit-content' }}>
          Estás viendo solo <strong>{{ inbound: 'Entrantes', outbound: 'Prospección' }[origenFiltro]}</strong>
          <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => cambiarOrigen('')}>Ver todos</button>
        </div>
      )}

      {metricas && (
        <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:'0.5rem' }}>
          <button type="button" onClick={() => setMostrarInfoMetricas(v => !v)}
            style={{ display:'flex', alignItems:'center', gap:5, background:'none', border:'none', color:'rgba(255,255,255,0.4)', cursor:'pointer', fontSize:'0.72rem', padding:0 }}>
            <Info size={13}/> {mostrarInfoMetricas ? 'Ocultar' : 'Cómo se calculan estas métricas'}
          </button>
        </div>
      )}

      {mostrarInfoMetricas && (
        <div style={{ background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:10, padding:'0.9rem 1.1rem', marginBottom:'1rem', display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(260px, 1fr))', gap:'0.6rem 1.2rem' }}>
          {DEFINICIONES_METRICAS.map(([label, texto]) => (
            <div key={label}>
              <div style={{ fontSize:'0.72rem', fontWeight:700, color:'#fff', marginBottom:2 }}>{label}</div>
              <div style={{ fontSize:'0.72rem', color:'rgba(255,255,255,0.5)', lineHeight:1.4 }}>{texto}</div>
            </div>
          ))}
        </div>
      )}

      {metricas && (() => {
        const tarjeta = ([label, val, color, nota]) => (
          <div key={label} style={{ background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:10, padding:'0.75rem 1rem', minWidth:120 }}>
            <div style={{ fontSize:'0.65rem', color:'rgba(255,255,255,0.4)', textTransform:'uppercase', letterSpacing:'0.06em' }}>{label}</div>
            <div style={{ fontSize:'1.3rem', fontWeight:700, color: color || '#fff' }}>{val}</div>
            {nota && <div style={{ fontSize:'0.62rem', color:'rgba(255,255,255,0.35)', marginTop:2 }}>{nota}</div>}
          </div>
        );
        // Lo importante: de dónde a dónde va el embudo y cuánto dinero deja. Dinero y llamadas
        // grabadas salen de Ventas y de Fathom, así que cuadran con el Resumen del año.
        const clave = [
          ['Leads', metricas.total],
          ['Con llamada', metricas.conLlamada, null, 'agendada o grabada'],
          ['Llamadas grabadas', metricas.llamadasGrabadas ?? 0, null, 'en Fathom'],
          ['Clientes', metricas.clientes ?? metricas.ventas, '#22c55e', 'compraron algo'],
          ['Ventas', metricas.numVentas ?? 0, '#22c55e', 'registradas en Ventas'],
          ['Vendido', (metricas.euros || 0).toLocaleString('es-ES') + ' €', '#22c55e', 'según Ventas'],
          ['Tasa de cierre', metricas.tasaCierre + '%', null, 'clientes / leads'],
          ['Cierre en llamada', metricas.tasaCierreLlamadas + '%', null, 'de los que tuvieron llamada'],
        ];
        const resto = [
          ['Activos', metricas.activos], ['No responde', metricas.noResponde], ['No califica', metricas.noCalifica],
          ['Tasa de calificación', metricas.tasaCalificacion + '%'], ['Solo Venta 1', metricas.soloVenta1], ['Solo Venta 2', metricas.soloVenta2],
          ['Compraron ambos', metricas.compraronAmbos], ['% cruzado (1→2)', metricas.tasaCrossSell + '%'],
          ['Ventas extra', metricas.ventasExtra ?? 0], ['Importe extra', (metricas.importeExtra || 0).toLocaleString('es-ES') + ' €'],
        ];
        return (
          <div style={{ marginBottom:'1.5rem' }}>
            <div style={{ display:'flex', gap:'0.75rem', flexWrap:'wrap' }}>{clave.map(tarjeta)}</div>
            <details style={{ marginTop:'0.6rem' }}>
              <summary style={{ cursor:'pointer', fontSize:'0.72rem', color:'rgba(255,255,255,0.4)' }}>Ver más métricas</summary>
              <div style={{ display:'flex', gap:'0.75rem', flexWrap:'wrap', marginTop:'0.6rem' }}>{resto.map(tarjeta)}</div>
            </details>
          </div>
        );
      })()}

      {sinEnlazar.length > 0 && (
        <details style={{ background:'rgba(234,179,8,0.06)', border:'1px solid rgba(234,179,8,0.25)', borderRadius:10, padding:'0.7rem 1rem', marginBottom:'1.5rem' }}>
          <summary style={{ cursor:'pointer', fontSize:'0.8rem', color:'#eab308' }}>
            {sinEnlazar.length} llamada{sinEnlazar.length === 1 ? '' : 's'} de Fathom sin enlazar a un lead
          </summary>
          <p style={{ fontSize:'0.72rem', color:'rgba(255,255,255,0.45)', margin:'0.5rem 0' }}>No se ha encontrado solo a quién pertenecen. Elige el lead, o apártala si es interna o con un proveedor (no cuenta como llamada de venta).</p>
          {sinEnlazar.map(l => (
            <div key={l.id} style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap', padding:'6px 0', borderTop:'1px solid rgba(255,255,255,0.05)', fontSize:'0.78rem' }}>
              <span style={{ flex:'1 1 220px', minWidth:0 }}>
                <strong>{new Date(l.fecha).toLocaleDateString('es-ES', { day:'2-digit', month:'short', year:'numeric' })}</strong>
                {' · '}{l.titulo || 'Reunión'}{l.invitados?.length ? ` · ${l.invitados.map(i => i.name || i.email).filter(Boolean).join(', ')}` : ''}
                {l.url && <> · <a href={l.url} target="_blank" rel="noreferrer" style={{ color:'#93c5fd' }}>ver</a></>}
              </span>
              <select className="ap-select" style={{ minWidth:180, maxWidth:260 }} defaultValue="" onChange={e => e.target.value && enlazarLlamada(l, { setting_lead_id: e.target.value })}>
                <option value="">Enlazar a…</option>
                {[...registros].sort((a, b) => a.nombre.localeCompare(b.nombre)).map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
              <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => enlazarLlamada(l, { tipo: 'interna' })}>No es de venta</button>
            </div>
          ))}
        </details>
      )}

      {modo === 'leads' && mesFiltro && ventasMes && (
        <div style={{ background:'rgba(34,197,94,0.06)', border:'1px solid rgba(34,197,94,0.2)', borderRadius:10, padding:'0.85rem 1rem', marginBottom:'1.5rem' }}>
          <div style={{ fontSize:'0.7rem', color:'#22c55e', textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:6 }}>
            Ventas de {(mesesDisponibles.find(m => m.valor === mesFiltro) || {}).etiqueta || mesFiltro} · {ventasMes.length}
          </div>
          {ventasMes.length === 0 ? (
            <p style={{ margin:0, fontSize:'0.8rem', color:'rgba(255,255,255,0.4)' }}>Todavía no hay ventas este mes.</p>
          ) : ventasMes.map(v => (
            <div key={v.id} style={{ display:'flex', justifyContent:'space-between', gap:12, flexWrap:'wrap', fontSize:'0.82rem', padding:'4px 0', borderTop:'1px solid rgba(255,255,255,0.05)' }}>
              <span><strong>{v.nombre}</strong> <span style={{ color:'rgba(255,255,255,0.4)' }}>· {[v.venta1 && 'Venta 1', v.venta2 && 'Venta 2', v.ventaExtra && ('Extra' + (v.extraDescripcion ? ': ' + v.extraDescripcion : '') + (v.extraImporte ? ' (' + v.extraImporte + ' €)' : ''))].filter(Boolean).join(' + ')}{v.canal ? ` · ${v.canal}` : ''}</span></span>
              <span style={{ color:'rgba(255,255,255,0.5)' }}>vendido el {new Date(v.venta2 || v.venta1 || v.ventaExtra).toLocaleDateString('es-ES', { day:'2-digit', month:'short' })} · entró el {new Date(v.created_at).toLocaleDateString('es-ES', { day:'2-digit', month:'short', year:'numeric' })}</span>
            </div>
          ))}
        </div>
      )}

      {porCanal && Object.keys(porCanal).length > 0 && (
        <div style={{ display:'flex', gap:'0.5rem', flexWrap:'wrap', marginBottom:'1.5rem', alignItems:'center' }}>
          {Object.entries(porCanal).sort((a,b) => b[1].total - a[1].total).map(([canal, v]) => {
            const activo = canalFiltro === canal;
            return (
              <button key={canal} type="button" onClick={() => setCanalFiltro(activo ? '' : canal)}
                style={{ background: activo ? 'rgba(186,175,165,0.18)' : 'rgba(255,255,255,0.03)', border: activo ? '1px solid rgba(186,175,165,0.6)' : '1px solid rgba(255,255,255,0.07)', borderRadius:8, padding:'0.45rem 0.75rem', fontSize:'0.75rem', color: activo ? '#fff' : 'rgba(255,255,255,0.6)', cursor:'pointer', fontFamily:'inherit' }}>
                <strong style={{ color: activo ? '#fff' : '#fff' }}>{canal}</strong>: {v.total} lead{v.total === 1 ? '' : 's'}{v.ventas > 0 ? ` · ${v.ventas} venta${v.ventas === 1 ? '' : 's'} ${v.total > 0 ? ` (${Math.round((v.ventas / v.total) * 100)}%)` : ''}` : ''}
              </button>
            );
          })}
          {canalFiltro && (
            <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setCanalFiltro('')}>Quitar filtro de canal</button>
          )}
        </div>
      )}

      <div style={{ display:'flex', gap:'0.6rem', flexWrap:'wrap', marginBottom:'1rem' }}>
        <div style={{ position:'relative', flex:'1 1 260px', minWidth:200 }}>
          <Search size={14} style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'rgba(255,255,255,0.35)' }}/>
          <input
            className="ap-field-input"
            style={{ paddingLeft:32 }}
            placeholder="Buscar por nombre, teléfono, Instagram o email…"
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
          />
        </div>
        <select className="ap-select" style={{ minWidth:170 }} value={mesFiltro} onChange={e => setMesFiltro(e.target.value)}>
          <option value="">Todos los meses</option>
          {mesesDisponibles.map(m => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
        </select>
        <select className="ap-select" style={{ minWidth:160 }} value={asignadoFiltro} onChange={e => setAsignadoFiltro(e.target.value)}>
          <option value="">Todos (asignado a)</option>
          {empleados.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
        </select>
        <select className="ap-select" style={{ minWidth:160 }} value={estadoFiltro} onChange={e => setEstadoFiltro(e.target.value)}>
          <option value="">Todos los estados</option>
          {ORDEN.map(e => <option key={e} value={e}>{ESTADOS[e].label}</option>)}
        </select>
        {(busqueda || mesFiltro || asignadoFiltro || canalFiltro || estadoFiltro) && (
          <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => { setBusqueda(''); setMesFiltro(''); setAsignadoFiltro(''); setCanalFiltro(''); setEstadoFiltro(''); }}>Limpiar filtros</button>
        )}
        {(busqueda || mesFiltro || asignadoFiltro || canalFiltro || estadoFiltro) && (
          <span style={{ fontSize:'0.75rem', color:'rgba(255,255,255,0.4)', alignSelf:'center' }}>{registrosFiltrados.length} resultado{registrosFiltrados.length === 1 ? '' : 's'}</span>
        )}
      </div>

      {modo === 'ventas' ? (
        <VentasPeriodo ventas={ventasLista} leads={todosRegistros} mes={mesFiltro} busqueda={q} />
      ) : vista === 'kanban' ? (
        <div style={{ display:'flex', gap:'0.75rem', overflowX:'auto', paddingBottom:'0.5rem' }}>
          {ORDEN.map(estado => {
            const items = registrosFiltrados.filter(r => colDe(r.estado) === estado);
            const est = ESTADOS[estado];
            return (
              <div key={estado} style={{ flex:'0 0 260px', background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.07)', borderRadius:12, padding:'0.75rem', display:'flex', flexDirection:'column', gap:'0.5rem' }}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                  <span style={{ fontSize:'0.75rem', fontWeight:700, color: est.color }}>{est.label}</span>
                  <span style={{ fontSize:'0.68rem', color:'rgba(255,255,255,0.35)' }}>{items.length}</span>
                </div>
                {items.length === 0 && <p style={{ fontSize:'0.72rem', color:'rgba(255,255,255,0.25)', margin:0 }}>Vacío</p>}
                {items.map(r => (
                  <div key={r.id} style={{ background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:8, padding:'0.6rem 0.7rem', display:'flex', flexDirection:'column', gap:4 }}>
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:6 }}>
                      <strong style={{ fontSize:'0.8rem', color:'#fff' }}>{r.nombre}</strong>
                      <div style={{ display:'flex', gap:4, flexShrink:0 }}>
                        <QuickNote registro={r} onSaved={handleSaved} toast={toast} />
                        <button onClick={() => setModal(r)} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.35)', cursor:'pointer' }}><Pencil size={12}/></button>
                        <button onClick={() => setConfirmDelete(r)} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.35)', cursor:'pointer' }}><Trash2 size={12}/></button>
                      </div>
                    </div>
                    {r.canal && <span style={{ fontSize:'0.68rem', color:'rgba(255,255,255,0.4)' }}>{r.canal}</span>}
                    {r.telefono && <span style={{ fontSize:'0.68rem', color:'rgba(255,255,255,0.3)' }}>{r.telefono}</span>}
                    {r.instagram && <span style={{ fontSize:'0.68rem', color:'rgba(255,255,255,0.3)' }}>@{r.instagram.replace(/^@/, '')}</span>}
                    {r.empleado?.name && <span style={{ fontSize:'0.68rem', color:'rgba(255,255,255,0.3)' }}>→ {r.empleado.name}</span>}
                    {r.fecha_llamada && (
                      <span style={{ fontSize:'0.68rem', color:'#a78bfa', display:'flex', alignItems:'center', gap:3 }}>
                        <CalendarClock size={11}/> {fmtFechaLlamada(r.fecha_llamada)}
                      </span>
                    )}
                    <div style={{ display:'flex', gap:4, flexWrap:'wrap', marginTop:4 }}>
                      {ORDEN.filter(e => e !== estado).map(e => (
                        <button key={e} onClick={() => cambiarEstado(r, e)}
                          style={{ fontSize:8, background:`${ESTADOS[e].color}15`, color:ESTADOS[e].color, border:`1px solid ${ESTADOS[e].color}40`, borderRadius:3, padding:'2px 4px', cursor:'pointer', fontFamily:'inherit' }}>
                          {ESTADOS[e].label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <ListaFichas registros={registrosOrdenados} base={(q ? todosRegistros : registros)} estadoFiltro={estadoFiltro} setEstadoFiltro={setEstadoFiltro}
          cambiarEstado={cambiarEstado} abrir={setModal} borrar={setConfirmDelete} handleSaved={handleSaved} toast={toast} />
      )}
    </div>
  );
}
