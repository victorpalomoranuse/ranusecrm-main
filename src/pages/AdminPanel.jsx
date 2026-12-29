import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../auth/AdminAuthContext';
import api from '../services/api';
import { Sparkles, Table2, Home, Ruler, LayoutGrid, Users, UserCheck, LogOut, ChevronUp, ChevronDown, Pencil, Trash2, Plus, Star, X, CheckCircle, Circle, AlertCircle, FolderOpen, Copy, RefreshCw, Settings, BookOpen, ShoppingCart, Eye, EyeOff, Bookmark, Phone, Download, ExternalLink, Image, GripVertical, BarChart2, Calculator, Save, Target, Shield, TrendingUp, Wallet, Package, Hammer, MessageSquare, MessageCircle, Send, PhoneCall, Menu, CalendarDays, Search, Building2, Film } from 'lucide-react';
import { SectionPresupuestos } from './SectionPresupuestos';
import CobrosPanel from '../components/CobrosPanel';
import ChatImagenes from '../components/ChatImagenes';
import { SectionAsistenteIA } from './SectionAsistenteIA';
import { SectionAsistenteEmpresa } from './SectionAsistenteEmpresa';
import { SectionAsistenteFinanzas } from './SectionAsistenteFinanzas';
import { SectionAsistentePersonal } from './SectionAsistentePersonal';
import { SectionEstudioVideo, SectionRedes } from './SectionEstudioVideo';
import SectionMobiliario from './SectionMobiliario';
import SectionManuales from './SectionManuales';
import { SectionAsistenteDiseno } from './SectionAsistenteDiseno';
import { SectionAsistenteSetter } from './SectionAsistenteSetter';
import { SectionAgenda } from './SectionAgenda';
import { SectionHomeGym } from './SectionHomeGym';
import { SectionSetting } from './SectionSetting';
import { SectionResumenAnual } from './SectionResumenAnual';
import { SectionPedidos } from './SectionPedidos';
import { SectionTareas } from './SectionTareas';
import { SectionAjustes } from './SectionAjustes';
import { SectionDashboard } from './SectionDashboard';
import { SectionLeads } from './SectionLeads';
import { SectionVentas } from './SectionVentas';
import { SectionFinanzas } from './SectionFinanzas';
import { SectionRelacionObra } from './SectionRelacionObra';
import { SectionMisComisiones } from './SectionMisComisiones';
import { SectionMiDashboard } from './SectionMiDashboard';
import { SectionOficinas } from './SectionOficinas';
import { SectionPlanos } from './SectionPlanos';
import { enlacePlanosEditor } from './PlanosEditor';
import { SectionHojas } from './SectionHojas';
import { NavLateral, useNavPrefs } from '../components/NavLateral';
import { BloqueEditor } from '../components/BloqueEditor';
import { BloquePreview } from '../components/BloquePreview';
import { SectionInicio } from './SectionInicio';
import { ProyectoCompletoModal } from './ProyectoCompleto';
import { MedicionProyecto } from '../components/MedicionProyecto';
import { TabHistoria, SelectorTipoHistoria, GuiaProyecto, EstiloMoodboard } from '../components/HistoriaEditor';
import { ResumenProyecto } from '../components/ResumenProyecto';
import { RenderPrompts } from '../components/RenderPrompts';
import { ImportarDePlanos } from '../components/ImportarDePlanos';
import { ModeloSkp } from '../components/ModeloSkp';
import { AgenteProyecto } from '../components/AgenteProyecto';
import { RecetaColor } from '../components/RecetaColor';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, arrayMove, rectSortingStrategy, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import './AdminPanel.css';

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

function useToast() {
  const [toasts, setToasts] = useState([]);
  const add = useCallback((message, type = 'success') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3500);
  }, []);
  const remove = useCallback(id => setToasts(prev => prev.filter(t => t.id !== id)), []);
  return { toasts, toast: { success: m => add(m, 'success'), error: m => add(m, 'error') }, remove };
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

function Pagination({ page, total, pageSize, onPage }) {
  const totalPages = Math.ceil(total / pageSize);
  if (totalPages <= 1) return null;
  return (
    <div className="ap-pagination">
      <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => onPage(page - 1)} disabled={page === 1}>← Anterior</button>
      <span className="ap-pagination-info">{page} / {totalPages}</span>
      <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => onPage(page + 1)} disabled={page === totalPages}>Siguiente →</button>
    </div>
  );
}

const PHASE_LABELS = { 0: 'Diseño previo', 1: 'Planos generales', 2: 'Instalaciones', 3: 'Interiorismo y materialidad', 4: 'Renders', 5: 'Maquinaria y equipamiento', 6: 'Documentación de apoyo' };
const URGENCY_OPTIONS = ['baja', 'normal', 'alta', 'urgente'];
const PROJECT_STATUS_LABELS = { en_marcha: 'En marcha', finalizado: 'Finalizado', archivado: 'Archivado' };

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function ClientProjectModal({ project, onClose, onSaved }) {
  const isEdit = !!project;
  const [clientName, setClientName] = useState(project?.client_name || '');
  const [projectName, setProjectName] = useState(project?.project_name || '');
  const [clientEmail, setClientEmail] = useState(project?.client_email || '');
  const [accessCode, setAccessCode] = useState(project?.access_code || generateCode());
  const [phase, setPhase] = useState(project?.phase ?? 0);
  const [urgency, setUrgency] = useState(project?.urgency || 'normal');
  const [status, setStatus] = useState(project?.status || 'en_marcha');
  const [notes, setNotes] = useState(project?.notes || '');
  const [clientNif, setClientNif] = useState(project?.client_nif || '');
  const [clientPhone, setClientPhone] = useState(project?.client_phone || '');
  const [clientAddress, setClientAddress] = useState(project?.client_address || '');
  const [clientCity, setClientCity] = useState(project?.client_city || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [employees, setEmployees] = useState([]);
  const [responsibleId, setResponsibleId] = useState(project?.responsible?.id || project?.responsible_id || '');
  const [asignados, setAsignados] = useState([]); // otros diseñadores con acceso (además del responsable)
  const [asigAviso, setAsigAviso] = useState('');
  const [ventaId, setVentaId] = useState(project?.venta_id || '');
  const [ventas, setVentas] = useState([]);
  const [buscarVenta, setBuscarVenta] = useState('');
  const [tipoProyecto, setTipoProyecto] = useState('');
  const [capitulosSel, setCapitulosSel] = useState([]);
  const [capitulosExtra, setCapitulosExtra] = useState([]);

  useEffect(() => { api.get('/employees').then(r => setEmployees(r.data.employees || [])).catch(() => {}); }, []);
  useEffect(() => { if (project?.id) api.get('/client-projects/' + project.id + '/asignados').then(r => { setAsignados((r.data.asignados || []).map(a => a.id)); if (r.data.sinTabla) setAsigAviso('Para asignar a más de una persona falta ejecutar el SQL v75 en Supabase.'); }).catch(() => {}); }, [project?.id]);
  useEffect(() => { api.get('/ventas').then(r => setVentas(r.data.ventas || [])).catch(() => {}); }, []);

  // Si es un proyecto ya creado sin enlazar, sugiere automáticamente la venta
  // cuyo cliente coincide con el del proyecto (no lo aplica solo, solo lo
  // resalta para elegir con un clic).
  const sugerida = !ventaId && isEdit && clientName
    ? ventas.find(v => (v.clienteNombre || v.nombre || '').trim().toLowerCase() === clientName.trim().toLowerCase())
    : null;

  const ventasFiltradas = buscarVenta.trim()
    ? ventas.filter(v => v.nombre.toLowerCase().includes(buscarVenta.trim().toLowerCase()) || (v.clienteNombre || '').toLowerCase().includes(buscarVenta.trim().toLowerCase()))
    : ventas;

  const handleSelectVenta = (id) => {
    setVentaId(id);
    const venta = ventas.find(v => v.id === id);
    if (venta) {
      setClientName(venta.clienteNombre || venta.nombre || '');
      if (!projectName) setProjectName(venta.nombre || '');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault(); setError(''); setLoading(true);
    try {
      const payload = { client_name: clientName, project_name: projectName, client_email: clientEmail || null, access_code: accessCode, phase, urgency, status, notes: notes || null, responsible_id: responsibleId || null, client_nif: clientNif || null, client_phone: clientPhone || null, client_address: clientAddress || null, client_city: clientCity || null, venta_id: ventaId || null, ...(!isEdit && tipoProyecto ? { tipo_proyecto: tipoProyecto, capitulos_orden: capitulosSel, capitulos_extra: capitulosExtra } : {}) };
      let saved;
      if (isEdit) { const { data } = await api.put(`/client-projects/${project.id}`, payload); saved = data.project; }
      else { const { data } = await api.post('/client-projects', payload); saved = data.project; }
      try { await api.put('/client-projects/' + saved.id + '/asignados', { employee_ids: asignados.filter(id => id !== responsibleId) }); }
      catch (err2) { if (asignados.length) { setError(err2.response?.data?.error || 'El proyecto se guardó, pero no se pudieron guardar los diseñadores asignados'); setLoading(false); onSaved(saved); return; } }
      onSaved(saved);
    } catch (err) { setError(err.response?.data?.error || 'Error al guardar el proyecto'); } finally { setLoading(false); }
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-modal-head"><h2>{isEdit ? 'Editar proyecto' : 'Nuevo proyecto'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16} /></button></div>
        <form onSubmit={handleSubmit} className="ap-modal-form">
          <div className="ap-field">
            <label>Venta de origen <span className="ap-optional">(opcional, pero rellena el resto automáticamente)</span></label>
            {sugerida && (
              <div style={{ background:'rgba(167,139,250,0.1)', border:'1px solid rgba(167,139,250,0.3)', borderRadius:8, padding:'6px 10px', marginBottom:6, display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                <span style={{ fontSize:12, color:'#a78bfa' }}>¿Es esta venta? {sugerida.nombre} {sugerida.fecha ? `(${sugerida.fecha.slice(0,10)})` : ''}</span>
                <button type="button" className="ap-btn ap-btn-primary ap-btn-xs" onClick={() => handleSelectVenta(sugerida.id)}>Enlazar</button>
              </div>
            )}
            {ventas.length > 8 && (
              <input value={buscarVenta} onChange={e => setBuscarVenta(e.target.value)} placeholder="Buscar por nombre…" className="ap-select" style={{ marginBottom: 6 }} />
            )}
            <select className="ap-select" value={ventaId} onChange={e => handleSelectVenta(e.target.value)}>
              <option value="">— Sin enlazar / cliente sin venta registrada —</option>
              {ventasFiltradas.map(v => <option key={v.id} value={v.id}>{v.nombre} {v.fecha ? `(${v.fecha.slice(0,10)})` : ''}</option>)}
            </select>
            <span className="ap-field-hint">Al elegir la venta, se rellenan nombre del cliente y proyecto solos. Así ves cobros y estado desde Ventas.</span>
          </div>
          <div className="ap-field"><label>Nombre del cliente *</label><input value={clientName} onChange={e => setClientName(e.target.value)} placeholder="Pedro García" required /></div>
          <div className="ap-field"><label>Nombre del proyecto *</label><input value={projectName} onChange={e => setProjectName(e.target.value)} placeholder="Home gym residencia Madrid" required /></div>
          <div className="ap-field"><label>Correo del cliente <span className="ap-optional">(opcional)</span></label><input type="email" value={clientEmail} onChange={e => setClientEmail(e.target.value)} placeholder="pedro@email.com" /></div>
          <div className="ap-field"><label>Teléfono del cliente <span className="ap-optional">(opcional)</span></label><input value={clientPhone} onChange={e => setClientPhone(e.target.value)} placeholder="+34 600 000 000" /></div>
          <div className="ap-field"><label>NIF / NIE <span className="ap-optional">(opcional)</span></label><input value={clientNif} onChange={e => setClientNif(e.target.value)} placeholder="12345678A" /></div>
          <div className="ap-field"><label>Dirección <span className="ap-optional">(opcional)</span></label><input value={clientAddress} onChange={e => setClientAddress(e.target.value)} placeholder="Calle Mayor 1, 2ºA" /></div>
          <div className="ap-field"><label>Ciudad <span className="ap-optional">(opcional)</span></label><input value={clientCity} onChange={e => setClientCity(e.target.value)} placeholder="Madrid, 28001" /></div>
          <div className="ap-field">
            <label>Código de acceso *</label>
            <div className="ap-code-input-row">
              <input value={accessCode} onChange={e => !isEdit && setAccessCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12))} placeholder="XXXXXXXX" required readOnly={isEdit} className="ap-code-input" />
              {!isEdit && <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setAccessCode(generateCode())}><RefreshCw size={13}/> Regenerar</button>}
              {isEdit && <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => { if (window.confirm('El enlace y el código actuales dejarán de funcionar. Planos, documentos y todo lo demás se quedan igual. ¿Cambiar el código?')) setAccessCode(generateCode()); }}><RefreshCw size={13}/> Cambiar código</button>}
            </div>
            {!isEdit && <span className="ap-field-hint">El cliente usará este código para acceder a su proyecto.</span>}
            {isEdit && accessCode !== project.access_code && <span className="ap-field-hint" style={{ color: '#f59e0b' }}>Al pulsar Guardar, el enlace antiguo ({project.access_code}) dejará de funcionar. Para deshacerlo, cierra sin guardar.</span>}
          </div>
          <div className="ap-field">
            <label>Fase</label>
            <div className="ap-phase-selector">{[0,1,2,3,4,5,6].map(n => <button key={n} type="button" className={`ap-phase-btn${phase===n?' active':''}`} onClick={() => setPhase(n)}>{n} · {PHASE_LABELS[n]}</button>)}</div>
          </div>
          <div className="ap-field">
            <label>Estado del proyecto</label>
            <div className="ap-urgency-selector">{Object.entries(PROJECT_STATUS_LABELS).map(([val, label]) => <button key={val} type="button" className={`ap-urgency-btn ap-urgency--${val==='en_marcha'?'normal':val==='finalizado'?'alta':'baja'}${status===val?' active':''}`} onClick={() => setStatus(val)}>{label}</button>)}</div>
          </div>
          <div className="ap-field">
            <label>Urgencia</label>
            <div className="ap-urgency-selector">{URGENCY_OPTIONS.map(u => <button key={u} type="button" className={`ap-urgency-btn ap-urgency--${u}${urgency===u?' active':''}`} onClick={() => setUrgency(u)}>{u}</button>)}</div>
          </div>
          <div className="ap-field">
            <label>Responsable <span className="ap-optional">(opcional)</span></label>
            <select value={responsibleId} onChange={e => setResponsibleId(e.target.value)} className="ap-select">
              <option value="">Sin asignar</option>
              {employees.map(e => <option key={e.id} value={e.id}>{e.name} — {e.email}</option>)}
            </select>
          </div>
          <div className="ap-field">
            <label>Más personas con acceso <span className="ap-optional">(también ven este proyecto y sus planos)</span></label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {employees.filter(e => e.id !== responsibleId).map(e => (
                <label key={e.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 20, cursor: 'pointer', fontSize: '0.78rem' }}>
                  <input type="checkbox" checked={asignados.includes(e.id)} onChange={() => setAsignados(a => a.includes(e.id) ? a.filter(x => x !== e.id) : [...a, e.id])} /> {e.name}
                </label>
              ))}
            </div>
            {asigAviso && <span className="ap-field-hint" style={{ color: '#f59e0b' }}>{asigAviso}</span>}
            <span className="ap-field-hint">El responsable y estas personas ven el proyecto. El administrador ve todos.</span>
          </div>
          {!isEdit && (
            <div className="ap-field">
              <label>Tipo de proyecto <span className="ap-optional">(Proyecto creativo: historia por capítulos)</span></label>
              <SelectorTipoHistoria tipo={tipoProyecto} setTipo={setTipoProyecto} seleccion={capitulosSel} setSeleccion={setCapitulosSel} extras={capitulosExtra} setExtras={setCapitulosExtra} />
              <span className="ap-field-hint">Si eliges un tipo, se crea la historia con sus capítulos y el portal del cliente la mostrará. Sin tipo, el proyecto es como siempre.</span>
            </div>
          )}
          <div className="ap-field"><label>Notas internas <span className="ap-optional">(opcional)</span></label><textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Notas sobre el proyecto..." /></div>
          {error && <p className="ap-error">{error}</p>}
          <div className="ap-modal-actions">
            <button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="ap-btn ap-btn-primary" disabled={loading}>{loading ? 'Guardando...' : isEdit ? 'Guardar cambios' : 'Crear proyecto'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function slugify(text) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9\s-]/g,'').trim().replace(/\s+/g,'-');
}

// Metros cuadrados para la web: se guardan al salir de la casilla
function MetrosWeb({ id }) {
  const [m2, setM2] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api.get(`/portfolio/${id}/datos`).then(r => setM2(r.data.m2 || '')).catch(() => {}); }, [id]);
  const guardar = async () => {
    try { await api.put(`/portfolio/${id}/datos`, { m2 }); setMsg('Guardado'); }
    catch (err) { setMsg(err.response?.data?.error || 'No se pudo guardar'); }
  };
  return (
    <div className="ap-field">
      <label>Superficie (m²) <span className="ap-optional">{msg}</span></label>
      <input className="ap-field-input" type="number" min="1" value={m2} onChange={e => { setM2(e.target.value); setMsg(''); }} onBlur={guardar} placeholder="45" />
    </div>
  );
}

// Plano en PDF para la web: se guarda al momento (no depende del botón Guardar)
function PlanoWeb({ id }) {
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef();
  useEffect(() => { api.get(`/portfolio/${id}/plano`).then(r => setUrl(r.data.url)).catch(() => {}); }, [id]);
  const subir = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    setBusy(true); setError('');
    try { const form = new FormData(); form.append('pdf', file); const { data } = await api.post(`/portfolio/${id}/plano`, form); setUrl(data.url); }
    catch (err) { setError(err.response?.data?.error || 'No se pudo subir el plano'); }
    finally { setBusy(false); e.target.value = ''; }
  };
  const quitar = async () => {
    setBusy(true); setError('');
    try { await api.delete(`/portfolio/${id}/plano`); setUrl(null); }
    catch { setError('No se pudo quitar el plano'); }
    finally { setBusy(false); }
  };
  return (
    <div className="ap-field">
      <label>Plano con medidas (PDF) <span className="ap-optional">(lo ve cualquiera en la web: sin nombres ni direcciones)</span></label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => ref.current.click()} disabled={busy}>{busy ? 'Un momento…' : url ? 'Cambiar PDF' : 'Subir PDF'}</button>
        {url && <a className="ap-btn ap-btn-ghost ap-btn-sm" href={url} target="_blank" rel="noopener noreferrer">Ver</a>}
        {url && <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={quitar} disabled={busy}>Quitar</button>}
      </div>
      {error && <p style={{ color: '#f87171', fontSize: '0.8rem', marginTop: 6 }}>{error}</p>}
      <input ref={ref} type="file" accept="application/pdf" onChange={subir} style={{ display: 'none' }} />
    </div>
  );
}

function ProjectModal({ project, onClose, onSaved }) {
  const isEdit = !!project;
  const [title, setTitle] = useState(project?.title || '');
  const [slug, setSlug] = useState(project?.slug || '');
  const [category, setCategory] = useState(project?.category || '');
  const [writing, setWriting] = useState(false);
  const [description, setDescription] = useState(project?.description || '');
  const [files, setFiles] = useState([]);
  const [previews, setPreviews] = useState(project?.images || []);
  const [coverUrl, setCoverUrl] = useState(project?.cover_url || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef();

  const writeWithAI = async () => {
    setWriting(true); setError('');
    try {
      const imgs = (project?.images || []).filter(u => u && !u.startsWith('blob:')).slice(0, 3);
      const { data } = await api.post('/portfolio/ai-text', { title, category, notes: description, images: imgs });
      setDescription(data.text || '');
    } catch (err) { setError(err.response?.data?.error || 'No se pudo generar el texto'); } finally { setWriting(false); }
  };
  const handleTitleChange = (e) => { setTitle(e.target.value); if (!isEdit) setSlug(slugify(e.target.value)); };
  const handleFiles = (e) => { const newFiles = Array.from(e.target.files); setFiles(prev => [...prev, ...newFiles]); setPreviews(prev => [...prev, ...newFiles.map(f => URL.createObjectURL(f))]); };
  const removeNewFile = (index) => { const existingCount = isEdit ? (project.images?.length || 0) : 0; const fileIndex = index - existingCount; if (fileIndex >= 0) setFiles(prev => prev.filter((_,i) => i !== fileIndex)); setPreviews(prev => prev.filter((_,i) => i !== index)); };
  const deleteExistingImage = async (imgUrl) => {
    try { await api.delete(`/portfolio/${project.id}/images`, { data: { imageUrl: imgUrl } }); setPreviews(prev => prev.filter(u => u !== imgUrl)); if (coverUrl === imgUrl) { const next = previews.find(u => u !== imgUrl && !u.startsWith('blob:')); setCoverUrl(next || null); } } catch { setError('Error al eliminar la imagen'); }
  };
  const handleSubmit = async (e) => {
    e.preventDefault(); setError(''); setLoading(true);
    try {
      if (isEdit) {
        const safeCover = coverUrl && !coverUrl.startsWith('blob:') ? coverUrl : null;
        await api.put(`/portfolio/${project.id}`, { title, slug, description, cover_url: safeCover, category });
        if (files.length > 0) { const form = new FormData(); files.forEach(f => form.append('images', f)); await api.post(`/portfolio/${project.id}/images`, form); }
      } else {
        const form = new FormData(); form.append('title', title); form.append('slug', slug); form.append('category', category); form.append('description', description); files.forEach(f => form.append('images', f));
        await api.post('/portfolio', form);
      }
      onSaved();
    } catch (err) { setError(err.response?.data?.error || 'Error al guardar el proyecto'); } finally { setLoading(false); }
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-modal-head"><h2>{isEdit ? 'Editar proyecto' : 'Nuevo proyecto'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16} /></button></div>
        <form onSubmit={handleSubmit} className="ap-modal-form">
          <div className="ap-field"><label>Título *</label><input value={title} onChange={handleTitleChange} placeholder="F11 · Centro de Fútbol" required /></div>
          <div className="ap-field"><label>Slug (URL) *</label><input value={slug} onChange={e => setSlug(e.target.value)} placeholder="f11-futbol" required /><span className="ap-field-hint">/proyecto/{slug || '...'}</span></div>
          <div className="ap-field"><label>Categoría en la web</label><select className="ap-select" value={category} onChange={e => setCategory(e.target.value)}><option value="">Automática (por el título)</option><option value="home">Home gym</option><option value="comercial">Gimnasio comercial</option><option value="otros">Otro proyecto</option></select></div>
          <div className="ap-field"><label>Descripción <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{ marginLeft: 8 }} onClick={writeWithAI} disabled={writing || !title.trim()}>{writing ? 'Escribiendo…' : '✨ Escribir con IA'}</button></label><textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} placeholder="Descripción breve del proyecto..." /></div>
          {isEdit && <MetrosWeb id={project.id} />}
          {isEdit && <PlanoWeb id={project.id} />}
          <div className="ap-field">
            <label>Imágenes</label>
            <div className="ap-images-grid">
              {previews.map((src, i) => (
                <div key={i} className={`ap-img-thumb ${coverUrl === src ? 'is-cover' : ''}`}>
                  <img src={src} alt={`img ${i}`} />
                  <div className="ap-img-actions">
                    {isEdit && project.images?.includes(src) ? (<><button type="button" onClick={() => setCoverUrl(src)}><Star size={13}/></button><button type="button" onClick={() => deleteExistingImage(src)}><X size={13}/></button></>) : (<button type="button" onClick={() => removeNewFile(i)}><X size={13}/></button>)}
                  </div>
                  {coverUrl === src && <span className="ap-cover-badge">Portada</span>}
                </div>
              ))}
              <button type="button" className="ap-add-img" onClick={() => fileInputRef.current.click()}><Plus size={18}/><span>Añadir</span></button>
            </div>
            <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFiles} style={{display:'none'}} />
          </div>
          {error && <p className="ap-error">{error}</p>}
          <div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={loading}>{loading ? 'Guardando...' : isEdit ? 'Guardar cambios' : 'Crear proyecto'}</button></div>
        </form>
      </div>
    </div>
  );
}

const MGR_TABS = [{id:'resumen',label:'Resumen'},{id:'necesidades',label:'1 · Necesidades'},{id:'portada',label:'2 · Portada'},{id:'moodboard',label:'3 · Moodboard'},{id:'historia',label:'4 · Historia'},{id:'agente',label:'Asistente'},{id:'promptsrender',label:'Prompts de render'},{id:'medicion',label:'Planos'},{id:'catalogo',label:'Listados'},{id:'documentos',label:'Documentos'},{id:'tours',label:'Tour 3D'},{id:'notas',label:'Notas'},{id:'renders',label:'Resultado',soloSinHistoria:true},{id:'fases',label:'Categorías',soloSinHistoria:true},{id:'facturas',label:'Facturas'},{id:'trabajos',label:'Trabajos web'}];
const DOC_TYPES = ['plano','contrato','factura','otro'];

function SortableRenderThumb({ r, onDelete, isFirst }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: r.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, zIndex: isDragging ? 10 : undefined };
  return (
    <div ref={setNodeRef} style={style} className={`ap-render-thumb${isFirst?' ap-render-thumb--hero':''}`}>
      <img src={r.url} alt={r.name}/>
      {isFirst && <span className="ap-render-hero-badge">Hero</span>}
      <button {...attributes} {...listeners} className="ap-render-drag-handle" type="button"><GripVertical size={12}/></button>
      <div className="ap-render-overlay"><span className="ap-render-name">{r.name}</span>{r.version&&<span className="ap-render-ver">{r.version}</span>}<button className="ap-btn-icon ap-render-del" onClick={()=>onDelete(r.id)}><Trash2 size={13}/></button></div>
    </div>
  );
}

function TabRenders({ projectId, phaseNumber }) {
  const [renders, setRenders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState('');
  const [version, setVersion] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    api.get(`/client-projects/${projectId}/renders`).then(r=>{
      const all = r.data.renders||[];
      setRenders(phaseNumber != null ? all.filter(x=>x.phase_number===phaseNumber) : all);
    }).catch(()=>{}).finally(()=>setLoading(false));
  },[projectId, phaseNumber]);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0]; if (!file) return; setUploading(true); setError('');
    try { const form = new FormData(); form.append('file',file); if(name) form.append('name',name); if(version) form.append('version',version); if(phaseNumber != null) form.append('phase_number', phaseNumber); const {data} = await api.post(`/client-projects/${projectId}/renders`,form); setRenders(prev=>[...prev,data.render]); setName(''); setVersion(''); fileRef.current.value=''; } catch(err){setError(err.response?.data?.error||'Error al subir render');} finally{setUploading(false);}
  };
  const handleDelete = async (id) => { try{await api.delete(`/client-projects/${projectId}/renders/${id}`);setRenders(prev=>prev.filter(r=>r.id!==id));}catch{setError('Error al eliminar render');} };
  const handleDragEnd = async (event) => {
    const {active,over}=event; if(!active||!over||active.id===over.id) return;
    const oldIndex=renders.findIndex(r=>r.id===active.id); const newIndex=renders.findIndex(r=>r.id===over.id);
    const newRenders=arrayMove(renders,oldIndex,newIndex); setRenders(newRenders);
    try{await api.put(`/client-projects/${projectId}/renders/reorder`,{ids:newRenders.map(r=>r.id)});}catch{setError('Error al guardar el orden');}
  };

  return (
    <div className="ap-tab-content">
      <div className="ap-upload-row">
        <input className="ap-field-input" value={name} onChange={e=>setName(e.target.value)} placeholder="Nombre del render"/>
        <input className="ap-field-input" value={version} onChange={e=>setVersion(e.target.value)} placeholder="Versión (ej: v1)"/>
        <label className="ap-btn ap-btn-primary ap-btn-sm ap-upload-label">{uploading?'Subiendo…':<><Plus size={13}/> Subir imagen</>}<input ref={fileRef} type="file" accept="image/*" onChange={handleUpload} disabled={uploading} style={{display:'none'}}/></label>
      </div>
      {error && <p className="ap-error">{error}</p>}
      {renders.length>0&&<p className="ap-order-hint" style={{marginBottom:'0.5rem'}}>El primero se muestra como portada. Arrastra para reordenar. Esto es lo que se enseña en Trabajos como "El resultado" — sube renders mientras tanto, y cuando el proyecto esté ejecutado, borra los renders y sube aquí mismo las fotos reales.</p>}
      {loading?<div className="ap-loading">Cargando…</div>:renders.length===0?<div className="ap-empty"><p>No hay renders todavía.</p></div>:(
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={renders.map(r=>r.id)} strategy={rectSortingStrategy}>
            <div className="ap-renders-grid">{renders.map((r,i)=><SortableRenderThumb key={r.id} r={r} onDelete={handleDelete} isFirst={i===0}/>)}</div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}

// qué se quiere de cada imagen (la IA lo usa para entender por qué está en el moodboard)
const TIPOS_REFERENCIA = [
  ['', '¿Qué me gusta de esta imagen?'],
  ['estilo', 'El estilo general'],
  ['detalle', 'Un detalle concreto'],
  ['material', 'Los materiales / acabados'],
  ['color', 'Los colores'],
  ['iluminacion', 'La iluminación'],
  ['distribucion', 'La distribución'],
  ['evitar', 'Lo que NO quiero'],
];
function SortableMoodboardThumb({ img, onDelete, onNota }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: img.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, zIndex: isDragging ? 10 : undefined, display: 'flex', flexDirection: 'column', gap: 6 };
  const [nota, setNota] = useState(img.nota || '');
  const guardaNota = () => { if ((img.nota || '') !== nota.trim()) onNota(img.id, { nota: nota.trim() }); };
  return (
    <div ref={setNodeRef} style={style}>
      <div className="ap-render-thumb" style={{ position: 'relative' }}>
        <img src={img.url} alt=""/>
        <button {...attributes} {...listeners} className="ap-render-drag-handle" type="button"><GripVertical size={12}/></button>
        <div className="ap-render-overlay"><span/><button className="ap-btn-icon ap-render-del" onClick={()=>onDelete(img.id)}><Trash2 size={13}/></button></div>
        {img.tipo==='evitar'&&<span style={{ position: 'absolute', left: 6, bottom: 6, background: '#b3402e', color: '#fff', fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 4 }}>EVITAR</span>}
      </div>
      <select className="ap-field-input" style={{ fontSize: 12, padding: '4px 6px' }} value={img.tipo || ''} onChange={e=>onNota(img.id, { tipo: e.target.value })}>
        {TIPOS_REFERENCIA.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <textarea className="ap-field-input" rows={2} style={{ fontSize: 12, padding: '4px 6px', resize: 'vertical' }} placeholder="Explica qué te gusta (ej. la luz cálida indirecta, el suelo de caucho oscuro…)" value={nota} maxLength={600} onChange={e=>setNota(e.target.value)} onBlur={guardaNota}/>
    </div>
  );
}

function TabMoodboard({ projectId }) {
  const [images, setImages] = useState([]);
  const [description, setDescription] = useState('');
  const [palette, setPalette] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [savingDesc, setSavingDesc] = useState(false);
  const [savingPalette, setSavingPalette] = useState(false);
  const [error, setError] = useState('');
  const [showRefPicker, setShowRefPicker] = useState(false);
  const [references, setReferences] = useState(null);
  const [addingRefIds, setAddingRefIds] = useState([]);
  const [showCombinador, setShowCombinador] = useState(false);
  const [comboSaved, setComboSaved] = useState(false);
  const fileRef = useRef();
  const comboRef = useRef();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    api.get(`/client-projects/${projectId}/moodboard`).then(r => {
      setImages(r.data.images || []);
      setDescription(r.data.description || '');
      setPalette(r.data.palette || []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [projectId]);

  // Escucha al Combinador de colores (public/combinador/index.html, cargado en el
  // iframe de abajo) — cuando Víctor pulsa "Guardar en el proyecto" en una de sus
  // combinaciones, nos manda la paleta + el texto por postMessage y lo guardamos
  // aquí igual que si lo hubiera escrito/elegido a mano en los campos de arriba.
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin) return;
      const tipo = e.data?.type;
      const responder = (msg) => comboRef.current?.contentWindow?.postMessage(msg, window.location.origin);
      // El Combinador pide su catálogo propio (colores, suelos y estilos del estudio)
      if (tipo === 'ranuse-combo-listo') {
        api.get('/combinador/custom').then(r => responder({ type: 'ranuse-combo-datos', custom: r.data.custom })).catch(() => {});
        return;
      }
      if (tipo === 'ranuse-combo-guardar-custom') {
        api.put('/combinador/custom', { custom: e.data.custom })
          .then(() => responder({ type: 'ranuse-combo-guardado', ok: true }))
          .catch(() => responder({ type: 'ranuse-combo-guardado', ok: false }));
        return;
      }
      // «Proponer desde el moodboard»: la IA mira las imágenes y elige el punto de partida
      if (tipo === 'ranuse-combo-pedir-moodboard') {
        api.post(`/combinador/moodboard/${projectId}`, { catalogo: e.data.catalogo })
          .then(r => responder({ type: 'ranuse-combo-sugerencia', ok: true, data: r.data.data }))
          .catch(err => responder({ type: 'ranuse-combo-sugerencia', ok: false, error: err.response?.data?.error || 'No se pudo proponer desde el moodboard' }));
        return;
      }
      if (tipo !== 'ranuse-combo-selected') return;
      const nuevaDescripcion = e.data.description || '';
      const nuevaPaleta = Array.isArray(e.data.palette) ? e.data.palette : [];
      setDescription(nuevaDescripcion);
      setPalette(nuevaPaleta);
      api.put(`/client-projects/${projectId}/moodboard`, { description: nuevaDescripcion, palette: nuevaPaleta })
        .then(() => { setComboSaved(true); setTimeout(() => setComboSaved(false), 3000); })
        .catch(() => setError('Error al guardar la combinación'));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [projectId]);

  const uploadFiles = async (files) => {
    if (!files.length) return;
    setUploading(true); setError('');
    try {
      const form = new FormData();
      files.forEach(f => form.append('images', f));
      const { data } = await api.post(`/client-projects/${projectId}/moodboard/images`, form);
      setImages(prev => [...prev, ...data.images]);
    } catch (err) { setError(err.response?.data?.error || 'Error al subir las imágenes'); } finally { setUploading(false); }
  };

  const handleUpload = async (e) => {
    const files = Array.from(e.target.files || []); if (files.length === 0) return;
    await uploadFiles(files);
    fileRef.current.value = '';
  };

  useEffect(() => {
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.items || [])]
        .filter(i => i.type.startsWith('image/'))
        .map(i => i.getAsFile())
        .filter(Boolean);
      if (!files.length) return;
      e.preventDefault();
      uploadFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [projectId]);

  const [pinUrl, setPinUrl] = useState('');
  const [resolvingPin, setResolvingPin] = useState(false);
  const handleAddFromPinterest = async () => {
    if (!pinUrl.trim()) return;
    setResolvingPin(true); setError('');
    try {
      const { data: resolved } = await api.post('/references/resolve-pin', { url: pinUrl.trim() });
      const { data } = await api.post(`/client-projects/${projectId}/moodboard/images/from-url`, { urls: [resolved.image_url] });
      setImages(prev => [...prev, ...data.images]);
      setPinUrl('');
    } catch (err) { setError(err.response?.data?.error || 'No se pudo leer ese enlace de Pinterest'); } finally { setResolvingPin(false); }
  };

  const openRefPicker = () => {
    setShowRefPicker(true);
    if (references === null) {
      api.get('/references').then(r => setReferences((r.data.references || []).filter(x => x.image_url))).catch(() => setReferences([]));
    }
  };

  const handleAddFromReference = async (ref) => {
    setAddingRefIds(prev => [...prev, ref.id]);
    try {
      const { data } = await api.post(`/client-projects/${projectId}/moodboard/images/from-url`, { urls: [ref.image_url] });
      setImages(prev => [...prev, ...data.images]);
    } catch { setError('Error al añadir la imagen de referencia'); } finally {
      setAddingRefIds(prev => prev.filter(id => id !== ref.id));
    }
  };
  const handleNota = async (id, cambios) => {
    setImages(prev => prev.map(i => i.id === id ? { ...i, ...cambios } : i));
    try { await api.put(`/client-projects/${projectId}/moodboard/images/${id}`, cambios); setError(''); }
    catch (e) { setError(e.response?.data?.error || 'No se pudo guardar la nota de la imagen'); }
  };
  const handleDelete = async (id) => { try { await api.delete(`/client-projects/${projectId}/moodboard/images/${id}`); setImages(prev => prev.filter(i => i.id !== id)); } catch { setError('Error al eliminar la imagen'); } };
  const handleDragEnd = async (event) => {
    const { active, over } = event; if (!active || !over || active.id === over.id) return;
    const oldIndex = images.findIndex(i => i.id === active.id); const newIndex = images.findIndex(i => i.id === over.id);
    const newImages = arrayMove(images, oldIndex, newIndex); setImages(newImages);
    try { await api.put(`/client-projects/${projectId}/moodboard/images/reorder`, { ids: newImages.map(i => i.id) }); } catch { setError('Error al guardar el orden'); }
  };
  const handleSaveDesc = async () => {
    setSavingDesc(true); setError('');
    try { await api.put(`/client-projects/${projectId}/moodboard`, { description }); } catch { setError('Error al guardar la descripción'); } finally { setSavingDesc(false); }
  };
  const handleAddColor = () => setPalette(prev => [...prev, '#baafa5']);
  const handleChangeColor = (i, hex) => setPalette(prev => prev.map((c, idx) => idx === i ? hex : c));
  const handleRemoveColor = (i) => setPalette(prev => prev.filter((_, idx) => idx !== i));
  const handleSavePalette = async () => {
    setSavingPalette(true); setError('');
    try { await api.put(`/client-projects/${projectId}/moodboard`, { palette }); } catch { setError('Error al guardar la paleta'); } finally { setSavingPalette(false); }
  };

  if (loading) return <div className="ap-loading">Cargando…</div>;
  return (
    <div className="ap-tab-content">
      <p className="ap-tab-desc">El moodboard aparece en el portal del cliente justo después del Programa de Necesidades: imágenes de inspiración + el texto que explica el estilo y las soluciones que van a guiar el proyecto.</p>

      <div className="ap-field" style={{ marginBottom: '1.25rem' }}>
        <div className="ap-diag-save-row">
          <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setShowCombinador(s => !s)}>
            {showCombinador ? 'Ocultar Combinador de colores' : 'Abrir Combinador de colores'}
          </button>
          {comboSaved && <span style={{ color: '#8bae8f', fontSize: '0.8rem' }}>✓ Combinación guardada en el moodboard</span>}
        </div>
        {showCombinador && (
          <>
            <p className="ap-order-hint" style={{ margin: '0.5rem 0' }}>Elige una combinación y pulsa "Guardar en el proyecto" en la tarjeta — rellena la descripción y la paleta de abajo automáticamente.</p>
            <iframe
              ref={comboRef}
              src="/combinador/index.html?embed=1"
              title="Combinador de colores"
              style={{ width: '100%', height: 720, border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, background: '#F3F1EE' }}
            />
          </>
        )}
      </div>

      <RecetaColor description={description} palette={palette} onGuardar={async (d, p) => { await api.put(`/client-projects/${projectId}/moodboard`, { description: d, palette: p }); setDescription(d); setPalette(p); }} />

      <div className="ap-field">
        <label>Descripción del estilo</label>
        <textarea className="ap-diag-textarea" value={description} onChange={e => setDescription(e.target.value)} rows={5} placeholder="Ej. Un estilo minimalista y cálido, con maderas claras y acero negro mate. Iluminación indirecta para crear ambiente..." />
      </div>
      <div className="ap-diag-save-row" style={{ marginBottom: '1.25rem' }}>
        <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleSaveDesc} disabled={savingDesc}>{savingDesc ? 'Guardando…' : 'Guardar descripción'}</button>
      </div>

      <div className="ap-field">
        <label>Paleta de colores <span className="ap-optional">(la IA la tiene en cuenta al escribir el concepto de Trabajos)</span></label>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.4rem' }}>
          {palette.map((hex, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <div style={{ position: 'relative' }}>
                <label style={{ display: 'block', width: 40, height: 40, borderRadius: '50%', background: /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : '#333', border: '2px solid rgba(255,255,255,0.15)', cursor: 'pointer' }}>
                  <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#baafa5'} onChange={e => handleChangeColor(i, e.target.value)} style={{ opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }} />
                </label>
                <button type="button" onClick={() => handleRemoveColor(i)} style={{ position: 'absolute', top: -4, right: -4, background: '#1a1a1a', border: 'none', borderRadius: '50%', width: 16, height: 16, color: '#fff', cursor: 'pointer', fontSize: 10, lineHeight: 1 }}>✕</button>
              </div>
              <input className="ap-field-input" value={hex} onChange={e => handleChangeColor(i, e.target.value)} style={{ width: 74, fontSize: '0.7rem', textAlign: 'center', padding: '0.25rem' }} placeholder="#RRGGBB" />
            </div>
          ))}
          <button type="button" onClick={handleAddColor} style={{ width: 40, height: 40, borderRadius: '50%', border: '2px dashed rgba(255,255,255,0.25)', background: 'transparent', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: 18 }}>+</button>
        </div>
      </div>
      <div className="ap-diag-save-row" style={{ marginBottom: '1.25rem' }}>
        <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleSavePalette} disabled={savingPalette}>{savingPalette ? 'Guardando…' : 'Guardar paleta'}</button>
      </div>

      <div className="ap-upload-row">
        <label className="ap-btn ap-btn-primary ap-btn-sm ap-upload-label">{uploading ? 'Subiendo…' : <><Plus size={13}/> Subir imágenes</>}<input ref={fileRef} type="file" accept="image/*" multiple onChange={handleUpload} disabled={uploading} style={{ display: 'none' }}/></label>
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={openRefPicker}>Elegir de tus Referencias</button>
        <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.3)', alignSelf: 'center' }}>o pega con Ctrl+V</span>
      </div>
      <div className="ap-upload-row" style={{ marginTop: '-0.5rem', marginBottom: '1rem' }}>
        <input className="ap-field-input" value={pinUrl} onChange={e => setPinUrl(e.target.value)} placeholder="https://www.pinterest.com/pin/... — pega el enlace de un Pin" style={{ flex: 1, minWidth: 220 }} />
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleAddFromPinterest} disabled={resolvingPin || !pinUrl.trim()}>{resolvingPin ? 'Leyendo…' : 'Añadir desde Pinterest'}</button>
      </div>

      {showRefPicker && (
        <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, padding: 12, marginBottom: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <p style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'rgba(255,255,255,0.4)', margin: 0 }}>Tus Referencias</p>
            <button type="button" className="ap-btn-icon" onClick={() => setShowRefPicker(false)}><X size={13}/></button>
          </div>
          {references === null ? <div className="ap-loading">Cargando…</div> : references.length === 0 ? (
            <p className="ap-empty-sm">No tienes referencias con imagen todavía. Añádelas desde la sección Referencias.</p>
          ) : (
            <div className="ap-renders-grid">
              {references.map(ref => {
                const yaEnMoodboard = images.some(i => i.url === ref.image_url);
                const adding = addingRefIds.includes(ref.id);
                return (
                  <div key={ref.id} className="ap-render-thumb" style={{ cursor: yaEnMoodboard ? 'default' : 'pointer', opacity: yaEnMoodboard ? 0.5 : 1 }} onClick={() => !yaEnMoodboard && !adding && handleAddFromReference(ref)}>
                    <img src={ref.image_url} alt={ref.title}/>
                    <div className="ap-render-overlay"><span className="ap-render-name">{ref.title}</span>{yaEnMoodboard ? <span style={{ fontSize: 11, color: '#8bae8f' }}>✓ Añadida</span> : adding ? <span style={{ fontSize: 11 }}>Añadiendo…</span> : <Plus size={13}/>}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {error && <p className="ap-error">{error}</p>}
      {images.length > 0 && <p className="ap-order-hint" style={{ marginBottom: '0.5rem' }}>Arrastra para reordenar.</p>}
      {images.length === 0 ? <div className="ap-empty"><p>No hay imágenes todavía.</p></div> : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={images.map(i => i.id)} strategy={rectSortingStrategy}>
            <div className="ap-renders-grid" style={{gridTemplateColumns:"repeat(auto-fill,minmax(190px,1fr))"}}>{images.map(img => <SortableMoodboardThumb key={img.id} img={img} onDelete={handleDelete} onNota={handleNota}/>)}</div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}

// Qué subir en cada parte del proyecto (las fases del portal). Cada fila rellena el nombre y el tipo al pulsarla.
const GUIA_SUBIDA = [
  { fase: 'Fase 0 · Diseño previo', items: ['Anteproyecto · distribución (PDF desde Planos)', 'Planos del anteproyecto con la propuesta de zonas'] },
  { fase: 'Fase 1 · Planos generales', items: ['Plano · Estado actual', 'Plano · Cotas', 'Plano · Demoliciones', 'Plano · Distribución', 'Plano · Implantación (obra nueva)'] },
  { fase: 'Fase 2 · Instalaciones', items: ['Plano · Electricidad', 'Plano · Iluminación', 'Climatización y fontanería (si las coordináis vosotros)'] },
  { fase: 'Fase 3 · Interiorismo y materialidad', items: ['Plano · Techos', 'Plano · Suelos', 'Plano · Acabados', 'Plano · Alzados', 'Memoria de calidades', 'Detalles constructivos'] },
  { fase: 'Fase 5 · Maquinaria y equipamiento', items: ['Plano · Distribución con maquinaria', 'Listado de maquinaria y equipamiento'] },
  { fase: 'Fase 6 · Documentación de apoyo', items: ['Planos · dossier completo', 'Memoria de carpintería', 'Otra documentación de apoyo'] },
];
function GuiaSubida({ onElegir }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div style={{ margin: '0 0 0.8rem', border: '1px solid rgba(186,175,165,0.25)', borderRadius: 10, padding: '0.5rem 0.8rem' }}>
      <button type="button" className="ap-btn ap-btn-sm" onClick={() => setAbierta(a => !a)}>{abierta ? 'Ocultar' : 'Ver'} qué subir en cada parte</button>
      {abierta && GUIA_SUBIDA.map(g => (
        <div key={g.fase} style={{ marginTop: '0.6rem' }}>
          <div style={{ fontSize: '0.8rem', opacity: 0.7, marginBottom: 4 }}>{g.fase}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {g.items.map(it => <button key={it} type="button" className="ap-btn ap-btn-sm" onClick={() => onElegir(it)} title="Rellena el nombre del documento">{it}</button>)}
          </div>
        </div>
      ))}
      {abierta && <p style={{ fontSize: '0.78rem', opacity: 0.65, margin: '0.6rem 0 0' }}>Pulsa una opción para rellenar el nombre; después elige el archivo. Los planos de la herramienta de Planos se suben desde ahí y te dicen a qué fase van.</p>}
    </div>
  );
}

function TabDocumentos({ projectId }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [docName, setDocName] = useState('');
  const [docType, setDocType] = useState('otro');
  const [error, setError] = useState('');
  const fileRef = useRef();

  useEffect(()=>{api.get(`/client-projects/${projectId}/documents`).then(r=>setDocuments(r.data.documents||[])).catch(()=>{}).finally(()=>setLoading(false));},[projectId]);
  const handleUpload = async (e) => {
    const file=e.target.files?.[0]; if(!file) return; setUploading(true); setError('');
    try{const form=new FormData(); form.append('file',file); form.append('name',docName||file.name); form.append('doc_type',docType); const{data}=await api.post(`/client-projects/${projectId}/documents`,form); setDocuments(prev=>[data.document,...prev]); setDocName(''); fileRef.current.value='';}catch(err){setError(err.response?.data?.error||'Error al subir documento');}finally{setUploading(false);}
  };
  const handleDelete = async (id)=>{try{await api.delete(`/client-projects/${projectId}/documents/${id}`);setDocuments(prev=>prev.filter(d=>d.id!==id));}catch{setError('Error al eliminar documento');}};

  return (
    <div className="ap-tab-content">
      <GuiaSubida onElegir={(txt) => { setDocName(txt); setDocType(/^Plano|^Planos|^Anteproyecto/i.test(txt) ? 'plano' : 'otro'); }} />
      <div className="ap-upload-row">
        <input className="ap-field-input" value={docName} onChange={e=>setDocName(e.target.value)} placeholder="Nombre del documento"/>
        <select className="ap-select ap-select-sm" value={docType} onChange={e=>setDocType(e.target.value)}>{DOC_TYPES.map(t=><option key={t} value={t}>{t}</option>)}</select>
        <label className="ap-btn ap-btn-primary ap-btn-sm ap-upload-label">{uploading?'Subiendo…':<><Plus size={13}/> Subir archivo</>}<input ref={fileRef} type="file" accept="image/*,application/pdf" onChange={handleUpload} disabled={uploading} style={{display:'none'}}/></label>
      </div>
      {error&&<p className="ap-error">{error}</p>}
      {loading?<div className="ap-loading">Cargando…</div>:documents.length===0?<div className="ap-empty"><p>No hay documentos todavía.</p></div>:(
        <div className="ap-doc-list">{documents.map(d=>(<div key={d.id} className="ap-doc-row"><span className={`ap-doc-type ap-doc-type--${d.doc_type}`}>{d.doc_type}</span><a href={d.url} target="_blank" rel="noopener noreferrer" className="ap-doc-name">{d.name}</a><button className="ap-btn-icon" onClick={()=>handleDelete(d.id)}><Trash2 size={13}/></button></div>))}</div>
      )}
    </div>
  );
}

function TabFacturas({ projectId }) {
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [tipo, setTipo] = useState('compra');
  const [numeroFactura, setNumeroFactura] = useState('');
  const [fecha, setFecha] = useState('');
  const [importe, setImporte] = useState('');
  const [contraparte, setContraparte] = useState('');
  const [notas, setNotas] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef();

  useEffect(()=>{api.get(`/client-projects/${projectId}/invoices`).then(r=>setInvoices(r.data.invoices||[])).catch(()=>{}).finally(()=>setLoading(false));},[projectId]);

  const handleUpload = async (e) => {
    const file=e.target.files?.[0]; if(!file) return; setUploading(true); setError('');
    try{
      const form=new FormData();
      form.append('file',file);
      form.append('tipo',tipo);
      if(numeroFactura)form.append('numero_factura',numeroFactura.trim());
      if(fecha)form.append('fecha',fecha);
      if(importe)form.append('importe',importe);
      if(contraparte)form.append('contraparte',contraparte.trim());
      if(notas)form.append('notas',notas.trim());
      const{data}=await api.post(`/client-projects/${projectId}/invoices`,form);
      setInvoices(prev=>[data.invoice,...prev]);
      setNumeroFactura('');setFecha('');setImporte('');setContraparte('');setNotas('');
      fileRef.current.value='';
    }catch(err){setError(err.response?.data?.error||'Error al subir factura');}finally{setUploading(false);}
  };
  const handleDelete = async (id)=>{try{await api.delete(`/client-projects/${projectId}/invoices/${id}`);setInvoices(prev=>prev.filter(i=>i.id!==id));}catch{setError('Error al eliminar factura');}};

  const compras = invoices.filter(i=>i.tipo==='compra');
  const ventas = invoices.filter(i=>i.tipo==='venta');

  return (
    <div className="ap-tab-content">
      <p style={{fontSize:'0.75rem',color:'rgba(255,255,255,0.35)',marginBottom:'0.75rem'}}>Solo visible internamente — el cliente nunca ve esta pestaña ni estos archivos.</p>
      <div style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)',borderRadius:10,padding:'0.9rem',marginBottom:'1rem'}}>
        <div style={{display:'flex',gap:'0.5rem',marginBottom:'0.5rem'}}>
          {['compra','venta'].map(t=>(
            <button key={t} type="button" onClick={()=>setTipo(t)} className={`ap-catalog-pill${tipo===t?' active':''}`} style={{fontSize:'0.75rem'}}>
              {t==='compra'?'Factura de compra (a proveedor)':'Factura de venta (al cliente)'}
            </button>
          ))}
        </div>
        <div style={{display:'flex',gap:'0.5rem',flexWrap:'wrap',marginBottom:'0.5rem'}}>
          <input className="ap-field-input" style={{flex:'1 1 160px'}} value={contraparte} onChange={e=>setContraparte(e.target.value)} placeholder={tipo==='compra'?'Proveedor':'Cliente / entidad'}/>
          <input className="ap-field-input" style={{flex:'1 1 120px'}} value={numeroFactura} onChange={e=>setNumeroFactura(e.target.value)} placeholder="Nº factura"/>
          <input className="ap-field-input" type="date" style={{flex:'1 1 140px'}} value={fecha} onChange={e=>setFecha(e.target.value)}/>
          <input className="ap-field-input" type="number" step="0.01" style={{flex:'1 1 100px'}} value={importe} onChange={e=>setImporte(e.target.value)} placeholder="Importe €"/>
        </div>
        <input className="ap-field-input" style={{marginBottom:'0.5rem'}} value={notas} onChange={e=>setNotas(e.target.value)} placeholder="Notas (opcional)"/>
        <label className="ap-btn ap-btn-primary ap-btn-sm ap-upload-label">{uploading?'Subiendo…':<><Plus size={13}/> Subir factura (PDF o foto)</>}<input ref={fileRef} type="file" accept="image/*,application/pdf" onChange={handleUpload} disabled={uploading} style={{display:'none'}}/></label>
      </div>
      {error&&<p className="ap-error">{error}</p>}
      {loading?<div className="ap-loading">Cargando…</div>:invoices.length===0?<div className="ap-empty"><p>No hay facturas todavía.</p></div>:(
        <>
          {compras.length>0 && <>
            <p style={{fontSize:'0.7rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.06em',color:'rgba(255,255,255,0.3)',margin:'0.5rem 0'}}>Compras a proveedor ({compras.length})</p>
            <div className="ap-doc-list">{compras.map(i=>(
              <div key={i.id} className="ap-doc-row">
                <span className="ap-doc-type ap-doc-type--otro">{i.numero_factura||'s/n'}</span>
                <a href={i.url} target="_blank" rel="noopener noreferrer" className="ap-doc-name">{i.contraparte||i.file_name}{i.fecha&&` · ${new Date(i.fecha+'T00:00:00').toLocaleDateString('es-ES',{day:'2-digit',month:'short',year:'numeric'})}`}{i.importe!=null&&` · ${Number(i.importe).toLocaleString('es-ES',{style:'currency',currency:'EUR'})}`}</a>
                <button className="ap-btn-icon" onClick={()=>handleDelete(i.id)}><Trash2 size={13}/></button>
              </div>
            ))}</div>
          </>}
          {ventas.length>0 && <>
            <p style={{fontSize:'0.7rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.06em',color:'rgba(255,255,255,0.3)',margin:'0.5rem 0'}}>Ventas al cliente ({ventas.length})</p>
            <div className="ap-doc-list">{ventas.map(i=>(
              <div key={i.id} className="ap-doc-row">
                <span className="ap-doc-type ap-doc-type--otro">{i.numero_factura||'s/n'}</span>
                <a href={i.url} target="_blank" rel="noopener noreferrer" className="ap-doc-name">{i.contraparte||i.file_name}{i.fecha&&` · ${new Date(i.fecha+'T00:00:00').toLocaleDateString('es-ES',{day:'2-digit',month:'short',year:'numeric'})}`}{i.importe!=null&&` · ${Number(i.importe).toLocaleString('es-ES',{style:'currency',currency:'EUR'})}`}</a>
                <button className="ap-btn-icon" onClick={()=>handleDelete(i.id)}><Trash2 size={13}/></button>
              </div>
            ))}</div>
          </>}
        </>
      )}
    </div>
  );
}

function TabTour({ projectId, phaseNumber }) {
  const [tours,setTours]=useState([]); const [loading,setLoading]=useState(true); const [name,setName]=useState(''); const [url,setUrl]=useState(''); const [saving,setSaving]=useState(false); const [error,setError]=useState(''); const [editingId,setEditingId]=useState(null); const [editName,setEditName]=useState(''); const [editUrl,setEditUrl]=useState('');
  useEffect(()=>{
    api.get(`/client-projects/${projectId}/tours`).then(r=>{
      const all = r.data.tours||[];
      setTours(phaseNumber != null ? all.filter(t=>t.phase_number===phaseNumber) : all);
    }).catch(()=>{}).finally(()=>setLoading(false));
  },[projectId, phaseNumber]);
  const handleAdd=async()=>{if(!name.trim()||!url.trim()){setError('Nombre y URL son requeridos');return;}setSaving(true);setError('');try{const payload={name,url};if(phaseNumber!=null)payload.phase_number=phaseNumber;const{data}=await api.post(`/client-projects/${projectId}/tours`,payload);setTours(prev=>[...prev,data.tour]);setName('');setUrl('');}catch(err){setError(err.response?.data?.error||'Error al añadir tour');}finally{setSaving(false);}};
  const handleSaveEdit=async(id)=>{setSaving(true);setError('');try{const{data}=await api.put(`/client-projects/${projectId}/tours/${id}`,{name:editName,url:editUrl});setTours(prev=>prev.map(t=>t.id===id?data.tour:t));setEditingId(null);}catch(err){setError(err.response?.data?.error||'Error al actualizar tour');}finally{setSaving(false);}};
  const handleDelete=async(id)=>{try{await api.delete(`/client-projects/${projectId}/tours/${id}`);setTours(prev=>prev.filter(t=>t.id!==id));}catch{setError('Error al eliminar tour');}};
  if(loading) return <div className="ap-loading">Cargando…</div>;
  return (
    <div className="ap-tab-content">
      <p className="ap-tab-desc">Añade links de muestras 3D interactivas.</p>
      <div className="ap-tour-add"><input className="ap-field-input" value={name} onChange={e=>setName(e.target.value)} placeholder="Nombre del tour"/><input className="ap-field-input ap-tour-url-input" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://..." type="url"/><button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAdd} disabled={saving}><Plus size={13}/> Añadir</button></div>
      {error&&<p className="ap-error" style={{marginTop:'0.5rem'}}>{error}</p>}
      {tours.length===0?<p className="ap-empty-sm">Sin tours añadidos todavía.</p>:(
        <div className="ap-tour-list">{tours.map(t=>(<div key={t.id} className="ap-tour-item">{editingId===t.id?(<><input className="ap-field-input" value={editName} onChange={e=>setEditName(e.target.value)}/><input className="ap-field-input ap-tour-url-input" value={editUrl} onChange={e=>setEditUrl(e.target.value)} type="url"/><button className="ap-btn ap-btn-primary ap-btn-sm" onClick={()=>handleSaveEdit(t.id)} disabled={saving}>Guardar</button><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setEditingId(null)}>Cancelar</button></>):(<><div className="ap-tour-info"><span className="ap-tour-name">{t.name}</span><a className="ap-tour-url" href={t.url} target="_blank" rel="noopener noreferrer">{t.url}</a></div><div className="ap-tour-actions"><button className="ap-btn-icon" onClick={()=>{setEditingId(t.id);setEditName(t.name);setEditUrl(t.url);}}><Pencil size={13}/></button><button className="ap-btn-icon" onClick={()=>handleDelete(t.id)}><Trash2 size={13}/></button></div></>)}</div>))}</div>
      )}
    </div>
  );
}

function TabNotas({ projectId }) {
  const [notes,setNotes]=useState([]); const [loading,setLoading]=useState(true); const [text,setText]=useState(''); const [saving,setSaving]=useState(false); const [error,setError]=useState('');
  useEffect(()=>{api.get(`/client-projects/${projectId}/notes`).then(r=>setNotes(r.data.notes||[])).catch(()=>{}).finally(()=>setLoading(false));},[projectId]);
  const handleAdd=async()=>{if(!text.trim()) return;setSaving(true);setError('');try{const{data}=await api.post(`/client-projects/${projectId}/notes`,{content:text.trim()});setNotes(prev=>[data.note,...prev]);setText('');}catch{setError('Error al añadir nota');}finally{setSaving(false);}};
  const handleDelete=async(id)=>{try{await api.delete(`/client-projects/${projectId}/notes/${id}`);setNotes(prev=>prev.filter(n=>n.id!==id));}catch{setError('Error al eliminar nota');}};
  if(loading) return <div className="ap-loading">Cargando…</div>;
  return (
    <div className="ap-tab-content">
      <div className="ap-field"><label>Nueva nota para el cliente</label><textarea className="ap-diag-textarea" value={text} onChange={e=>setText(e.target.value)} rows={4} placeholder="Escribe una nota…"/></div>
      <div className="ap-diag-save-row">{error&&<p className="ap-error" style={{margin:0}}>{error}</p>}<button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAdd} disabled={saving||!text.trim()}>{saving?'Añadiendo…':<><Plus size={13}/> Añadir nota</>}</button></div>
      {notes.length>0&&(<div className="ap-notes-list">{notes.map(n=>(<div key={n.id} className="ap-note-item"><p className="ap-note-content">{n.content}</p><div className="ap-note-footer"><span className="ap-note-date">{new Date(n.created_at).toLocaleDateString('es-ES',{day:'2-digit',month:'short',year:'numeric'})}</span><button className="ap-btn-icon" onClick={()=>handleDelete(n.id)}><Trash2 size={13}/></button></div></div>))}</div>)}
      {notes.length===0&&<p className="ap-empty-sm">Sin notas todavía.</p>}
    </div>
  );
}

function ProductModal({ categories, allProducts, product, onClose, onSaved }) {
  const isEdit = !!product;
  const [name,setName]=useState(product?.name||''); const [brand,setBrand]=useState(product?.brand||''); const [series,setSeries]=useState(product?.series||''); const [carga,setCarga]=useState(product?.carga||''); const [texFile,setTexFile]=useState(null); const [texUrl,setTexUrl]=useState(product?.textura_url||''); const [categoryId,setCategoryId]=useState(product?.category_id||categories[0]?.id||''); const [price,setPrice]=useState(product?.price!=null?String(product.price):''); const [link,setLink]=useState(product?.link||''); const [notes,setNotes]=useState(product?.notes||''); const [file,setFile]=useState(null); const [preview,setPreview]=useState(product?.photo_url||null); const [saving,setSaving]=useState(false); const [error,setError]=useState('');
  const [longitud,setLongitud]=useState(product?.longitud!=null?String(product.longitud):'');
  const [ancho,setAncho]=useState(product?.ancho!=null?String(product.ancho):'');
  const [altura,setAltura]=useState(product?.altura!=null?String(product.altura):'');
  const [colorBastidor,setColorBastidor]=useState(product?.color_bastidor||'');
  const [colorAcolchado,setColorAcolchado]=useState(product?.color_acolchado||'');
  const [tipoAcolchado,setTipoAcolchado]=useState(product?.tipo_acolchado||'');
  const [lumens,setLumens]=useState(product?.lumens!=null?String(product.lumens):'');
  const [watts,setWatts]=useState(product?.watts!=null?String(product.watts):'');
  const [colorTemperature,setColorTemperature]=useState(product?.color_temperature||'');
  const [color,setColor]=useState(product?.color||'');
  const [purchaseDto,setPurchaseDto]=useState(product?.purchase_dto!=null?String(product.purchase_dto):'');
  const [defaultMarginPct,setDefaultMarginPct]=useState(product?.default_margin_pct!=null?String(product.default_margin_pct):'');
  const [pricingUnit,setPricingUnit]=useState(product?.pricing_unit||'ud');
  const [includedAccessories,setIncludedAccessories]=useState(product?.included_accessories||'');
  const [descCliente,setDescCliente]=useState(product?.descripcion_cliente||'');
  const [nivelUso,setNivelUso]=useState(product?.nivel_uso||'');
  const [searchKeywords,setSearchKeywords]=useState(product?.search_keywords||'');
  const [extraCategoryIds,setExtraCategoryIds]=useState(product?.extra_categories?.map(c=>c.id)||[]);
  const [complementIds,setComplementIds]=useState(product?.complements?.map(c=>c.id)||[]);
  const [complementSearch,setComplementSearch]=useState('');
  const inputId=useRef(`file-${Math.random()}`).current;
  const [providers,setProviders]=useState([]);
  useEffect(()=>{api.get('/contacts').then(r=>setProviders(r.data.contacts||[])).catch(()=>{});},[]);
  useEffect(()=>{document.body.style.overflow='hidden';return()=>{document.body.style.overflow='';};},[]);
  const setPhotoFile=(f)=>{if(!f)return;setFile(f);setPreview(URL.createObjectURL(f));};
  const handleFile=(e)=>{setPhotoFile(e.target.files?.[0]);};
  const [showBloques,setShowBloques]=useState(false); const [tieneBloque,setTieneBloque]=useState(!!product?.bloques); const [bloqueDatos,setBloqueDatos]=useState(product?.bloques||null);
  const handleBloqueGuardado=(p)=>{if(!p)return;if(product)product.bloques=p.bloques;setTieneBloque(!!p.bloques);setBloqueDatos(p.bloques||null);setLongitud(p.longitud!=null?String(p.longitud):'');setAncho(p.ancho!=null?String(p.ancho):'');setAltura(p.altura!=null?String(p.altura):'');};
  const [iaBusy,setIaBusy]=useState(false); const [iaMsg,setIaMsg]=useState('');
  const handleIaFoto=async()=>{
    if(!file&&!product?.photo_url)return; setIaBusy(true); setIaMsg('');
    try{
      const form=new FormData(); if(file)form.append('file',file); else form.append('url',product.photo_url);
      const{data}=await api.post('/catalog/products/ia-foto',form); const s=data.sugerencia||{};
      // Solo rellena lo que está vacío: lo que ya escribiste no se pisa
      let n=0; const poner=(valor,actual,set)=>{if(valor!=null&&valor!==''&&!String(actual||'').trim()){set(String(valor));n++;}};
      poner(s.nombre,name,setName); poner(s.marca,brand,setBrand); poner(s.longitud,longitud,setLongitud); poner(s.ancho,ancho,setAncho); poner(s.altura,altura,setAltura);
      poner(s.color_bastidor,colorBastidor,setColorBastidor); poner(s.color_acolchado,colorAcolchado,setColorAcolchado); poner(s.tipo_acolchado,tipoAcolchado,setTipoAcolchado); poner(s.color,color,setColor);
      poner(s.lumens,lumens,setLumens); poner(s.watts,watts,setWatts); poner(s.color_temperature,colorTemperature,setColorTemperature); poner(s.nivel_uso,nivelUso,setNivelUso);
      poner(s.search_keywords,searchKeywords,setSearchKeywords); poner(s.notes,notes,setNotes);
      if(s.categoria_id&&(!isEdit)&&categories.some(c=>c.id===s.categoria_id)){setCategoryId(s.categoria_id);n++;}
      setIaMsg(`${n?`He rellenado ${n} campo${n===1?'':'s'}`:'No he encontrado nada nuevo que rellenar'} (confianza ${s.confianza}). ${s.aviso||''} Revísalo antes de guardar. No pongo precios.`);
    }catch(err){setIaMsg(err.response?.data?.error||'No se pudo analizar la foto');}
    finally{setIaBusy(false);}
  };
  useEffect(()=>{
    const onPaste=(e)=>{
      const item=[...(e.clipboardData?.items||[])].find(i=>i.type.startsWith('image/'));
      if(!item)return;
      e.preventDefault();
      setPhotoFile(item.getAsFile());
    };
    window.addEventListener('paste',onPaste);
    return()=>window.removeEventListener('paste',onPaste);
  },[]);
  const handleSubmit=async(e)=>{e.preventDefault();if(!name.trim()||!categoryId)return;setSaving(true);setError('');try{const form=new FormData();form.append('category_id',categoryId);form.append('name',name.trim());if(brand)form.append('brand',brand.trim());form.append('series',series.trim());form.append('carga',carga);if(price)form.append('price',price);if(link)form.append('link',link.trim());if(notes)form.append('notes',notes.trim());if(file)form.append('file',file);if(longitud)form.append('longitud',longitud);if(ancho)form.append('ancho',ancho);if(altura)form.append('altura',altura);if(colorBastidor)form.append('color_bastidor',colorBastidor.trim());if(colorAcolchado)form.append('color_acolchado',colorAcolchado.trim());if(tipoAcolchado)form.append('tipo_acolchado',tipoAcolchado.trim());if(lumens)form.append('lumens',lumens);if(watts)form.append('watts',watts);if(colorTemperature)form.append('color_temperature',colorTemperature.trim());if(color)form.append('color',color.trim());if(purchaseDto)form.append('purchase_dto',purchaseDto);if(defaultMarginPct)form.append('default_margin_pct',defaultMarginPct);form.append('pricing_unit',pricingUnit);if(includedAccessories)form.append('included_accessories',includedAccessories.trim());if(descCliente||product?.descripcion_cliente)form.append('descripcion_cliente',descCliente.trim());if(nivelUso)form.append('nivel_uso',nivelUso);if(searchKeywords)form.append('search_keywords',searchKeywords.trim());const primaryType=categories.find(c=>c.id===categoryId)?.type;const validExtraIds=extraCategoryIds.filter(id=>id!==categoryId&&categories.find(c=>c.id===id)?.type===primaryType);form.append('extra_category_ids',JSON.stringify(validExtraIds));form.append('complement_ids',JSON.stringify(complementIds.filter(id=>id!==product?.id)));let data;if(isEdit){({data}=await api.put(`/catalog/products/${product.id}`,form));}else{({data}=await api.post('/catalog/products',form));}if(texFile){const ft=new FormData();ft.append('file',texFile);try{const rt=await api.post(`/catalog/products/${data.product.id}/textura`,ft);data.product.textura_url=rt.data.textura_url;}catch(er){window.alert(er.response?.data?.error||'El producto se ha guardado, pero no se pudo subir la textura');}}onSaved(data.product);onClose();}catch{setError('Error al guardar producto');}finally{setSaving(false);}};
  return (
    <div className="ap-confirm-overlay" onClick={onClose}>
      <div className="ap-modal-inner" style={{maxWidth:420}} onClick={e=>e.stopPropagation()}>
        <div className="ap-modal-header"><h3>{isEdit?'Editar producto':'Nuevo producto'}</h3><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div>
        <form onSubmit={handleSubmit} className="ap-modal-body">
          <div className="ap-field"><label htmlFor={inputId}>Foto</label><label htmlFor={inputId} className="ap-photo-drop">{preview?<img src={preview} alt="preview" style={{width:'100%',height:'100%',objectFit:'cover',borderRadius:8}}/>:<span style={{color:'rgba(255,255,255,0.3)',fontSize:'0.82rem',textAlign:'center'}}>Haz clic para subir imagen<br/>o pega con Ctrl+V</span>}</label><input id={inputId} type="file" accept="image/*" onChange={handleFile} style={{display:'none'}}/>{preview&&<><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{marginTop:8}} onClick={handleIaFoto} disabled={iaBusy}>{iaBusy?'Analizando la foto…':'✨ Rellenar con IA desde la foto'}</button>{iaMsg&&<p style={{fontSize:'0.74rem',color:'rgba(255,255,255,0.55)',margin:'6px 0 0',lineHeight:1.4}}>{iaMsg}</p>}</>}{isEdit&&('bloques' in product)&&<><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{marginTop:8,marginLeft:preview?8:0}} onClick={()=>setShowBloques(true)}>📐 {tieneBloque?'Editar bloques':'Dibujar bloques'} (planta, alzado, lateral)</button>{tieneBloque&&<span style={{fontSize:'0.72rem',color:'#8bae8f',marginLeft:8}}>✓ con bloque</span>}{bloqueDatos?.svg&&<BloquePreview bloques={bloqueDatos} onOpen={()=>setShowBloques(true)}/>}</>}{showBloques&&product&&<BloqueEditor product={product} onClose={()=>setShowBloques(false)} onSaved={handleBloqueGuardado}/>}</div>
          <div className="ap-field"><label>Nombre *</label><input className="ap-field-input" value={name} onChange={e=>setName(e.target.value)} placeholder="ej: Roble natural 20mm" required autoFocus/></div>
          {isEdit&&product?.id&&<ModeloSkp product={product}/>}
          <div className="ap-field"><label>Marca / Proveedor</label><input className="ap-field-input" list="product-providers" value={brand} onChange={e=>setBrand(e.target.value)} placeholder="ej: Tarkett…"/><datalist id="product-providers">{providers.map(p=><option key={p.id} value={p.name}/>)}</datalist></div>
          <div className="ap-field"><label>Serie <span className="ap-optional">(opcional — ej. Genesis, Genesis RX, Black Series)</span></label><input className="ap-field-input" list="series-sugeridas" value={series} onChange={e=>setSeries(e.target.value)} placeholder="ej: Genesis RX"/></div>
          <div className="ap-field"><label>Textura para el 3D <span className="ap-optional">(materiales: una imagen que se repite sin cortes; no es la foto del producto)</span></label>{texUrl&&!texFile&&<div style={{display:'flex',alignItems:'center',gap:8,marginBottom:6}}><img src={texUrl} alt="" style={{width:46,height:46,objectFit:'cover',borderRadius:6}}/><span style={{fontSize:'0.75rem',opacity:0.7}}>Tiene textura</span>{product?.id&&<button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={async()=>{try{await api.delete(`/catalog/products/${product.id}/textura`);setTexUrl('');}catch{}}}>Quitar</button>}</div>}<input type="file" accept="image/*" onChange={e=>setTexFile(e.target.files?.[0]||null)} style={{fontSize:'0.78rem'}}/></div>
          <div className="ap-field"><label>Tipo de carga <span className="ap-optional">(máquinas: discos o placas)</span></label><select className="ap-field-input" value={carga} onChange={e=>setCarga(e.target.value)} style={{colorScheme:'dark'}}><option value="">— sin indicar —</option>{CARGAS.map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></div>
          <div className="ap-field"><label>Categoría *</label><select className="ap-select" value={categoryId} onChange={e=>setCategoryId(e.target.value)} required><option value="">Seleccionar…</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          {(() => { const sameTypeOthers = categories.filter(c => c.id !== categoryId && c.type === categories.find(x => x.id === categoryId)?.type); if (!sameTypeOthers.length) return null; return (
            <div className="ap-field">
              <label>Categorías adicionales <span className="ap-optional">(opcional — para que este producto también aparezca en otras categorías)</span></label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {sameTypeOthers.map(c => { const checked = extraCategoryIds.includes(c.id); return (
                  <button key={c.id} type="button" className={`ap-catalog-pill${checked ? ' active' : ''}`} style={{ fontSize: '0.72rem' }} onClick={() => setExtraCategoryIds(prev => checked ? prev.filter(id => id !== c.id) : [...prev, c.id])}>{c.name}</button>
                ); })}
              </div>
            </div>
          ); })()}
          <div className="ap-field">
            <label>Complementos <span className="ap-optional">(opcional — productos que se venden aparte, con su propio precio, ej. un kit de poleas para un rack)</span></label>
            <input className="ap-field-input" value={complementSearch} onChange={e=>setComplementSearch(e.target.value)} placeholder="Buscar producto por nombre…" style={{marginBottom:'0.4rem'}}/>
            {complementIds.length>0&&(
              <div style={{display:'flex',flexWrap:'wrap',gap:'0.4rem',marginBottom:'0.4rem'}}>
                {complementIds.map(cid=>{const p=(allProducts||[]).find(x=>x.id===cid);if(!p)return null;return(
                  <span key={cid} className="ap-catalog-pill active" style={{fontSize:'0.72rem',cursor:'pointer'}} onClick={()=>setComplementIds(prev=>prev.filter(id=>id!==cid))}>{p.name} ✕</span>
                );})}
              </div>
            )}
            {complementSearch.trim().length>=2&&(
              <div style={{maxHeight:160,overflowY:'auto',border:'1px solid rgba(255,255,255,0.1)',borderRadius:8,padding:'0.4rem'}}>
                {(allProducts||[]).filter(p=>p.id!==product?.id&&!complementIds.includes(p.id)&&p.name.toLowerCase().includes(complementSearch.trim().toLowerCase())).slice(0,20).map(p=>(
                  <div key={p.id} onClick={()=>{setComplementIds(prev=>[...prev,p.id]);setComplementSearch('');}} style={{padding:'0.35rem 0.5rem',fontSize:'0.78rem',color:'#fff',cursor:'pointer',borderRadius:6}} onMouseEnter={e=>e.currentTarget.style.background='rgba(255,255,255,0.06)'} onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                    {p.name}{p.price!=null&&<span style={{color:'rgba(255,255,255,0.4)',marginLeft:6}}>{Number(p.price).toLocaleString('es-ES',{style:'currency',currency:'EUR'})}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="ap-field"><label>Precio (€)</label><input className="ap-field-input" type="number" step="0.01" min="0" value={price} onChange={e=>setPrice(e.target.value)} placeholder="0.00"/></div>
          <div className="ap-field"><label>Link del producto</label><input className="ap-field-input" value={link} onChange={e=>setLink(e.target.value)} placeholder="https://..."/></div>
          <div className="ap-field"><label>Notas</label><input className="ap-field-input" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Observaciones opcionales"/></div>
          <div className="ap-field"><label>Palabras clave <span className="ap-optional">(opcional — abreviaturas para encontrarlo rápido al buscar, separadas por comas. Útil en partidas con nombre largo, ej. "pladur, tabique, durlock")</span></label><input className="ap-field-input" value={searchKeywords} onChange={e=>setSearchKeywords(e.target.value)} placeholder="ej: pladur, tabique, durlock"/></div>
          <div className="ap-field">
            <label>Nivel de uso <span className="ap-optional">(opcional — para que la IA asesore mejor según el perfil del cliente)</span></label>
            <div style={{display:'flex',gap:'0.4rem',flexWrap:'wrap'}}>
              {[{v:'',l:'Sin clasificar'},{v:'domestico',l:'Doméstico'},{v:'semi_profesional',l:'Semi profesional'},{v:'profesional',l:'Profesional'}].map(o=>(
                <button key={o.v} type="button" className={`ap-catalog-pill${nivelUso===o.v?' active':''}`} style={{fontSize:'0.72rem'}} onClick={()=>setNivelUso(o.v)}>{o.l}</button>
              ))}
            </div>
          </div>
          <div style={{borderTop:'1px solid rgba(255,255,255,0.07)',marginTop:'0.5rem',paddingTop:'0.75rem'}}>
            <p style={{fontSize:'0.7rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.08em',color:'rgba(255,255,255,0.3)',marginBottom:'0.75rem'}}>Especificaciones técnicas</p>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:'0.5rem'}}>
              <div className="ap-field" style={{margin:0}}><label>Long. (cm)</label><input className="ap-field-input" type="number" step="0.1" min="0" value={longitud} onChange={e=>setLongitud(e.target.value)} placeholder="—"/></div>
              <div className="ap-field" style={{margin:0}}><label>Ancho (cm)</label><input className="ap-field-input" type="number" step="0.1" min="0" value={ancho} onChange={e=>setAncho(e.target.value)} placeholder="—"/></div>
              <div className="ap-field" style={{margin:0}}><label>Altura (cm)</label><input className="ap-field-input" type="number" step="0.1" min="0" value={altura} onChange={e=>setAltura(e.target.value)} placeholder="—"/></div>
            </div>
            <div className="ap-field" style={{marginTop:'0.5rem'}}><label>Color bastidor</label><input className="ap-field-input" value={colorBastidor} onChange={e=>setColorBastidor(e.target.value)} placeholder="ej: Negro mate RAL 9005"/></div>
            <div className="ap-field"><label>Color acolchados</label><input className="ap-field-input" value={colorAcolchado} onChange={e=>setColorAcolchado(e.target.value)} placeholder="ej: Negro / Gris antracita"/></div>
            <div className="ap-field"><label>Tipo acolchados</label><input className="ap-field-input" value={tipoAcolchado} onChange={e=>setTipoAcolchado(e.target.value)} placeholder="ej: Vinilo / Cuero sintético"/></div>
          </div>
          <div style={{borderTop:'1px solid rgba(255,255,255,0.07)',marginTop:'0.5rem',paddingTop:'0.75rem'}}>
            <p style={{fontSize:'0.7rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.08em',color:'rgba(255,255,255,0.3)',marginBottom:'0.75rem'}}>Iluminación <span style={{textTransform:'none',fontWeight:400,color:'rgba(255,255,255,0.25)'}}>(opcional, solo si aplica)</span></p>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'0.5rem'}}>
              <div className="ap-field" style={{margin:0}}><label>Lúmenes</label><input className="ap-field-input" type="number" step="1" min="0" value={lumens} onChange={e=>setLumens(e.target.value)} placeholder="ej: 800"/></div>
              <div className="ap-field" style={{margin:0}}><label>Vatios (W)</label><input className="ap-field-input" type="number" step="0.1" min="0" value={watts} onChange={e=>setWatts(e.target.value)} placeholder="ej: 9.5"/></div>
            </div>
            <div className="ap-field" style={{marginTop:'0.5rem'}}><label>Temperatura de color</label><input className="ap-field-input" value={colorTemperature} onChange={e=>setColorTemperature(e.target.value)} placeholder="ej: 3000K cálida"/></div>
            <div className="ap-field"><label>Color</label><input className="ap-field-input" value={color} onChange={e=>setColor(e.target.value)} placeholder="ej: Negro mate"/></div>
          </div>
          <div style={{borderTop:'1px solid rgba(255,255,255,0.07)',marginTop:'0.5rem',paddingTop:'0.75rem'}}>
            <p style={{fontSize:'0.7rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.08em',color:'rgba(255,255,255,0.3)',marginBottom:'0.5rem'}}>Precios y presupuesto</p>
            <p style={{fontSize:'0.72rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.75rem'}}>Si este precio ya es un PVP con descuento tuyo de compra, pon el dto. Si es tu coste puro, deja el dto. vacío y pon el margen que le quieras sumar (por defecto 20%). Se usa así tanto al insertar este producto en un presupuesto como cuando lo arma el Asistente IA.</p>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'0.5rem'}}>
              <div className="ap-field" style={{margin:0}}><label>Dto. de compra (%)</label><input className="ap-field-input" type="number" step="0.5" min="0" max="100" value={purchaseDto} onChange={e=>setPurchaseDto(e.target.value)} placeholder="ej: 40"/></div>
              <div className="ap-field" style={{margin:0}}><label>Margen por defecto (%)</label><input className="ap-field-input" type="number" step="0.5" min="0" value={defaultMarginPct} onChange={e=>setDefaultMarginPct(e.target.value)} placeholder="20"/></div>
            </div>
            <div className="ap-field" style={{marginTop:'0.5rem'}}>
              <label>El precio es por</label>
              <select className="ap-select" value={pricingUnit} onChange={e=>setPricingUnit(e.target.value)}>
                <option value="ud">Unidad</option>
                <option value="m2">Metro cuadrado (m²)</option>
                <option value="ml">Metro lineal (ml)</option>
                <option value="paquete">Paquete</option>
              </select>
            </div>
            <div className="ap-field"><label>Descripción para el cliente <span className="ap-optional">(texto largo que sale en el presupuesto del cliente; el nombre de arriba puede ser corto)</span></label><textarea className="ap-diag-textarea" rows={4} value={descCliente} onChange={e=>setDescCliente(e.target.value)} placeholder="ej: Demolición de tabique de fábrica de ladrillo hasta 10 cm de espesor, incluida carga manual de escombros."/></div>
            <div className="ap-field"><label>Accesorios incluidos <span className="ap-optional">(opcional)</span></label><textarea className="ap-diag-textarea" rows={2} value={includedAccessories} onChange={e=>setIncludedAccessories(e.target.value)} placeholder="ej: J-cups y barra de seguridad"/></div>
          </div>
          {error&&<p className="ap-error" style={{margin:0}}>{error}</p>}
          <div className="ap-modal-footer"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={saving||!name.trim()||!categoryId}>{saving?'Guardando…':isEdit?'Guardar cambios':'Guardar producto'}</button></div>
        </form>
      </div>
    </div>
  );
}

function CartPanel({ cart, onRemove, onClear, onClose, toast }) {
  const [projects,setProjects]=useState([]); const [projectId,setProjectId]=useState(''); const [assignedIds,setAssignedIds]=useState(new Set()); const [loadingAssigned,setLoadingAssigned]=useState(false); const [assigning,setAssigning]=useState(false);
  useEffect(()=>{api.get('/client-projects').then(r=>{const list=r.data.projects||[];setProjects(list);if(list.length>0)setProjectId(list[0].id);}).catch(()=>{});},[]);
  useEffect(()=>{if(!projectId)return;setLoadingAssigned(true);Promise.all([api.get(`/client-projects/${projectId}/materials`),api.get(`/client-projects/${projectId}/equipment`)]).then(([mats,equip])=>{const ids=new Set([...(mats.data.materials||[]).map(m=>m.catalog_product_id).filter(Boolean),...(equip.data.equipment||[]).map(e=>e.catalog_product_id).filter(Boolean)]);setAssignedIds(ids);}).catch(()=>{}).finally(()=>setLoadingAssigned(false));},[projectId]);
  const duplicates=cart.filter(p=>assignedIds.has(p.id)); const hasDuplicates=duplicates.length>0;
  const handleAssign=async()=>{if(!projectId||hasDuplicates)return;setAssigning(true);let ok=0;let fail=0;for(const product of cart){const isMat=product.category?.type==='material';const endpoint=isMat?`/client-projects/${projectId}/materials`:`/client-projects/${projectId}/equipment`;const payload=isMat?{name:product.name,category:product.category?.name,catalog_product_id:product.id,image_url:product.photo_url||null}:{name:product.name,category:product.category?.name,catalog_product_id:product.id,quantity:1,image_url:product.photo_url||null};try{await api.post(endpoint,payload);ok++;}catch{fail++;}}setAssigning(false);if(ok>0){toast.success(`${ok} producto${ok>1?'s':''} asignado${ok>1?'s':''} al proyecto`);onClear();onClose();}if(fail>0)toast.error(`${fail} producto(s) no se pudieron asignar`);};
  return (
    <div className="ap-cart-overlay" onClick={onClose}>
      <div className="ap-cart-panel" onClick={e=>e.stopPropagation()}>
        <div className="ap-cart-header"><span className="ap-cart-title"><ShoppingCart size={16}/> Carrito ({cart.length})</span><button className="ap-btn-icon" onClick={onClose}><X size={15}/></button></div>
        <div className="ap-cart-items">{cart.map(p=>{const isDup=assignedIds.has(p.id);return(<div key={p.id} className={`ap-cart-item${isDup?' ap-cart-item--dup':''}`}>{p.photo_url?<img src={p.photo_url} alt={p.name} className="ap-cart-item-img"/>:<div className="ap-cart-item-img ap-cart-item-no-img"/>}<div className="ap-cart-item-info"><span className="ap-cart-item-name">{p.name}</span>{isDup?<span className="ap-cart-item-dup-tag">Ya asignado</span>:p.category&&<span className="ap-cart-item-cat">{p.category.name}</span>}</div><button className="ap-btn-icon" onClick={()=>onRemove(p.id)}><X size={12}/></button></div>);})}</div>
        <div className="ap-cart-footer">
          <label style={{fontSize:'0.72rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.35rem',display:'block'}}>Asignar al proyecto</label>
          <select className="ap-select" value={projectId} onChange={e=>setProjectId(e.target.value)}>{projects.map(p=>(<option key={p.id} value={p.id}>{p.client_name} — {p.project_name}</option>))}</select>
          {hasDuplicates&&<p className="ap-cart-dup-warning">{duplicates.length} producto(s) ya están en este proyecto.</p>}
          <button className="ap-btn ap-btn-primary" style={{width:'100%',marginTop:'0.75rem'}} onClick={handleAssign} disabled={assigning||!projectId||hasDuplicates||loadingAssigned}>{assigning?'Asignando…':loadingAssigned?'Comprobando…':hasDuplicates?'Resuelve los duplicados':`Asignar ${cart.length} producto${cart.length>1?'s':''}`}</button>
          <button className="ap-btn ap-btn-ghost" style={{width:'100%',marginTop:'0.4rem',fontSize:'0.78rem'}} onClick={onClear}>Vaciar carrito</button>
        </div>
      </div>
    </div>
  );
}

function RendersLibrary() {
  const [renders,setRenders]=useState([]); const [loading,setLoading]=useState(true); const [filterProject,setFilterProject]=useState('all'); const [downloading,setDownloading]=useState(null); const [confirm,setConfirm]=useState(null);
  const {toast}=useToast();
  useEffect(()=>{api.get('/client-projects/all-renders').then(r=>setRenders(r.data.renders||[])).catch(()=>{}).finally(()=>setLoading(false));},[]);
  const projects=[...new Map(renders.map(r=>[r.project_id,r.project])).values()].filter(Boolean);
  const visible=filterProject==='all'?renders:renders.filter(r=>r.project_id===filterProject);
  const handleDownload=async(url,name)=>{setDownloading(url);try{const res=await fetch(url);const blob=await res.blob();const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name||'render';document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(a.href);}catch{}finally{setDownloading(null);}};
  const handleDeleteRender=(render)=>{setConfirm({message:`¿Eliminar el render "${render.name||'Sin nombre'}"?`,onConfirm:async()=>{try{await api.delete(`/client-projects/${render.project_id}/renders/${render.id}`);setRenders(prev=>prev.filter(r=>r.id!==render.id));toast.success('Render eliminado');}catch{toast.error('Error al eliminar el render');}setConfirm(null);},onCancel:()=>setConfirm(null)});};
  if(loading) return <div className="ap-loading">Cargando renders…</div>;
  if(renders.length===0) return <div className="ap-empty"><p>No hay renders subidos todavía.</p></div>;
  return (
    <div className="ap-renders-lib">
      {confirm&&<ConfirmDialog {...confirm}/>}
      <div className="ap-renders-lib-filters"><button className={`ap-catalog-pill${filterProject==='all'?' active':''}`} onClick={()=>setFilterProject('all')}>Todos ({renders.length})</button>{projects.map(p=>(<button key={p.id} className={`ap-catalog-pill${filterProject===p.id?' active':''}`} onClick={()=>setFilterProject(p.id)}>{p.client_name} — {p.project_name}<span className="ap-catalog-pill-count">{renders.filter(r=>r.project_id===p.id).length}</span></button>))}</div>
      <div className="ap-renders-lib-grid">{visible.map(r=>(<div key={r.id} className="ap-render-lib-card"><div className="ap-render-lib-img"><img src={r.url} alt={r.name}/><button className="ap-render-lib-dl" onClick={()=>handleDownload(r.url,r.name)} disabled={downloading===r.url}><Download size={14}/></button><button className="ap-render-lib-del" onClick={()=>handleDeleteRender(r)}><Trash2 size={14}/></button></div><div className="ap-render-lib-info"><span className="ap-render-lib-name">{r.name||'Sin nombre'}</span>{r.version&&<span className="ap-render-lib-ver">{r.version}</span>}<span className="ap-render-lib-project">{r.project?.client_name} — {r.project?.project_name}</span></div></div>))}</div>
    </div>
  );
}

function SortableCategoryPill({ cat, active, count, onClick, onRename, onDelete }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: cat.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, zIndex: isDragging ? 10 : undefined };
  return (
    <button ref={setNodeRef} style={style} {...attributes} {...listeners} className={`ap-catalog-pill${active ? ' active' : ''}`} onClick={onClick}>
      {cat.name}
      <span className="ap-catalog-pill-count">{count}</span>
      <span className="ap-catalog-pill-del" role="button" onClick={e => { e.stopPropagation(); onRename(cat); }} title="Renombrar" style={{ marginLeft: 2 }}><Pencil size={10} /></span>
      <span className="ap-catalog-pill-del" role="button" onClick={e => { e.stopPropagation(); onDelete(cat.id, cat.name); }}>×</span>
    </button>
  );
}

function CatalogoLibrary() {
  const [tab,setTab]=useState('material'); const [busca,setBusca]=useState('');const [activeCat,setActiveCat]=useState('all'); const [categories,setCategories]=useState([]); const [products,setProducts]=useState([]); const [types,setTypes]=useState([]); const [loading,setLoading]=useState(true); const [newCatName,setNewCatName]=useState(''); const [addingCat,setAddingCat]=useState(false); const [showCatInput,setShowCatInput]=useState(false); const [showProductModal,setShowProductModal]=useState(false); const [editProduct,setEditProduct]=useState(null); const [confirm,setConfirm]=useState(null); const [cart,setCart]=useState([]); const [showCart,setShowCart]=useState(false); const [showTypeInput,setShowTypeInput]=useState(false); const [newTypeName,setNewTypeName]=useState(''); const [addingType,setAddingType]=useState(false);
  const [cargaF,setCargaF]=useState(''); const [vista,setVista]=useState('marcas'); const [marcasAbiertas,setMarcasAbiertas]=useState({});
  const {toast}=useToast();
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:5}}));
  const addToCart=(product)=>setCart(prev=>prev.some(p=>p.id===product.id)?prev:[...prev,product]);
  const removeFromCart=(id)=>setCart(prev=>prev.filter(p=>p.id!==id));
  const clearCart=()=>setCart([]);
  useEffect(()=>{Promise.all([api.get('/catalog/categories'),api.get('/catalog/products'),api.get('/catalog/types')]).then(([cats,prods,typs])=>{setCategories(cats.data.categories||[]);setProducts(prods.data.products||[]);const t=typs.data.types||[];setTypes(t);if(t.length&&!t.some(x=>x.slug===tab))setTab(t[0].slug);}).catch(()=>toast.error('Error al cargar catálogo')).finally(()=>setLoading(false));},[]);
  const handleTabChange=(t)=>{setTab(t);setActiveCat('all');};
  // los tipos con marcas se pueden ver por marca → categoría; reformas y proyectos no tienen marcas
  const conMarcas=['mobiliario','material','iluminacion'].includes(tab);
  const verMarcas=conMarcas&&vista==='marcas';
  const handleAddType=async(e)=>{e.preventDefault();if(!newTypeName.trim())return;setAddingType(true);try{const{data}=await api.post('/catalog/types',{name:newTypeName.trim()});setTypes(prev=>[...prev,data.type]);setTab(data.type.slug);setActiveCat('all');setNewTypeName('');setShowTypeInput(false);}catch{toast.error('Error al crear tipo');}finally{setAddingType(false);}};
  const handleRenameType=async(type)=>{const name=window.prompt(`Nuevo nombre para "${type.name}"`,type.name);if(!name||!name.trim()||name.trim()===type.name)return;try{const{data}=await api.put(`/catalog/types/${type.id}`,{name:name.trim()});setTypes(prev=>prev.map(t=>t.id===type.id?data.type:t));toast.success('Tipo renombrado');}catch{toast.error('Error al renombrar tipo');}};
  const filteredCats=categories.filter(c=>c.type===tab);
  const inCategory=(p,catId)=>p.category_id===catId||p.extra_categories?.some(ec=>ec.id===catId);
  const qBusca=busca.trim().toLowerCase();const norm=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');const qn=norm(qBusca);const visibleProducts=products.filter(p=>p.category?.type===tab&&(qn?norm([p.name,p.brand,p.code,p.reference,p.description,p.category?.name].join(' ')).includes(qn):(activeCat==='all'||inCategory(p,activeCat)))).sort((a,b)=>{if(activeCat==='all'){const catA=a.category?.name||'';const catB=b.category?.name||'';if(catA!==catB)return catA.localeCompare(catB);}return(a.display_order??999999)-(b.display_order??999999);});
  const handleAddCategory=async(e)=>{e.preventDefault();if(!newCatName.trim())return;setAddingCat(true);try{const{data}=await api.post('/catalog/categories',{name:newCatName.trim(),type:tab});setCategories(prev=>[...prev,data.category]);setNewCatName('');setShowCatInput(false);}catch{toast.error('Error al crear categoría');}finally{setAddingCat(false);}};
  const handleDeleteCategory=(id,name)=>{setConfirm({message:`¿Eliminar "${name}" y todos sus productos?`,onConfirm:async()=>{try{await api.delete(`/catalog/categories/${id}`);setCategories(prev=>prev.filter(c=>c.id!==id));setProducts(prev=>prev.filter(p=>p.category_id!==id));if(activeCat===id)setActiveCat('all');toast.success('Categoría eliminada');}catch{toast.error('Error al eliminar');}setConfirm(null);},onCancel:()=>setConfirm(null)});};
  const handleRenameCategory=async(cat)=>{const name=window.prompt(`Nuevo nombre para "${cat.name}"`,cat.name);if(!name||!name.trim()||name.trim()===cat.name)return;try{const{data}=await api.put(`/catalog/categories/${cat.id}`,{name:name.trim()});setCategories(prev=>prev.map(c=>c.id===cat.id?data.category:c));toast.success('Categoría renombrada');}catch{toast.error('Error al renombrar categoría');}};
  const handleCategoryDragEnd=async(event)=>{const{active,over}=event;if(!active||!over||active.id===over.id)return;const oldIndex=filteredCats.findIndex(c=>c.id===active.id);const newIndex=filteredCats.findIndex(c=>c.id===over.id);const newFiltered=arrayMove(filteredCats,oldIndex,newIndex);setCategories(prev=>{const others=prev.filter(c=>c.type!==tab);return[...others,...newFiltered];});try{await api.put('/catalog/categories/reorder',{ids:newFiltered.map(c=>c.id)});}catch{toast.error('Error al guardar el orden de categorías');}};
  const handleDeleteProduct=(id)=>{setConfirm({message:'¿Eliminar este producto del catálogo? Si ya está en algún proyecto o presupuesto, se mantiene allí con su foto y datos; solo desaparece del catálogo.',onConfirm:async()=>{try{await api.delete(`/catalog/products/${id}`);setProducts(prev=>prev.filter(p=>p.id!==id));toast.success('Producto eliminado');}catch{toast.error('Error al eliminar producto');}setConfirm(null);},onCancel:()=>setConfirm(null)});};
  const handleDuplicateProduct=async(id)=>{try{const{data}=await api.post(`/catalog/products/${id}/duplicate`);setProducts(prev=>[data.product,...prev]);toast.success('Producto duplicado');}catch{toast.error('Error al duplicar producto');}};
  const handleProductSaved=(product)=>{setProducts(prev=>{const idx=prev.findIndex(p=>p.id===product.id);if(idx>=0){const updated=[...prev];updated[idx]=product;return updated;}return[...prev,product];});setActiveCat(product.category_id);};
  const handleCatalogDragEnd=async(event)=>{const{active,over}=event;if(!active||!over||active.id===over.id||activeCat==='all'||qBusca)return;const oldIndex=visibleProducts.findIndex(p=>p.id===active.id);const newIndex=visibleProducts.findIndex(p=>p.id===over.id);const newVisible=arrayMove(visibleProducts,oldIndex,newIndex);setProducts(prev=>prev.map(p=>{const idx=newVisible.findIndex(v=>v.id===p.id);if(idx>=0)return{...p,display_order:idx};return p;}));try{await api.put('/catalog/products/reorder',{ids:newVisible.map(p=>p.id)});}catch{toast.error('Error al guardar el orden');const{data}=await api.get('/catalog/products');setProducts(data.products||[]);}};
  // vista por marcas: marca → tipo de producto (la categoría sin su prefijo «E1.»)
  const recargarProductos=()=>api.get('/catalog/products').then(r=>setProducts(r.data.products||[])).catch(()=>{});
  const porMarcas=useMemo(()=>{
    const limpio=n=>String(n||'').replace(/^[A-Za-z]{1,2}\.?\d+\.?\s*/,'').trim()||'Sin categoría';
    const filtrados=products.filter(p=>p.category?.type===tab&&(!cargaF||String(p.carga||'')===cargaF)&&(!qn||norm([p.name,p.brand,p.series,p.code,p.reference,p.description,p.category?.name].join(' ')).includes(qn)));
    const grupos=new Map();
    filtrados.forEach(p=>{
      const b=String(p.brand||'').trim();const k=b?norm(b).replace(/\s+/g,' '):'';
      if(!grupos.has(k))grupos.set(k,{k,nombres:{},tipos:new Map(),series:new Map(),n:0});
      const g=grupos.get(k);g.nombres[b]=(g.nombres[b]||0)+1;g.n++;
      const t=limpio(p.category?.name);if(!g.tipos.has(t))g.tipos.set(t,[]);g.tipos.get(t).push(p);
      const sn=String(p.series||'').trim(),sk=sn?norm(sn).replace(/\s+/g,' '):'';
      if(!g.series.has(sk))g.series.set(sk,{sk,s:sn,n:0,tipos:new Map()});
      const se=g.series.get(sk);se.n++;if(!se.tipos.has(t))se.tipos.set(t,[]);se.tipos.get(t).push(p);
    });
    const orden=(a,b)=>(a.display_order??999999)-(b.display_order??999999)||String(a.name||'').localeCompare(String(b.name||''),'es');
    const aTipos=m=>[...m.entries()].sort((a,b)=>a[0].localeCompare(b[0],'es')).map(([t,ps])=>({t,ps:ps.sort(orden)}));
    return [...grupos.values()].map(g=>({k:g.k,n:g.n,nombre:g.k?Object.entries(g.nombres).sort((a,b)=>b[1]-a[1])[0][0]:'Sin marca',tipos:aTipos(g.tipos),series:[...g.series.values()].sort((a,b)=>(a.sk===''?1:0)-(b.sk===''?1:0)||a.s.localeCompare(b.s,'es')).map(se=>({sk:se.sk,s:se.s,n:se.n,tipos:aTipos(se.tipos)}))}))
      .sort((a,b)=>(a.k===''?1:0)-(b.k===''?1:0)||a.nombre.localeCompare(b.nombre,'es'));
  },[products,qn,tab,cargaF]);
  if(loading) return <div className="ap-loading">Cargando catálogo…</div>;
  return (
    <div className="ap-catalog-shell">
      {confirm&&<ConfirmDialog {...confirm}/>}
      {showProductModal&&<ProductModal categories={categories} allProducts={products} onClose={()=>setShowProductModal(false)} onSaved={handleProductSaved}/>}
      {editProduct&&<ProductModal categories={categories} allProducts={products} product={editProduct} onClose={()=>setEditProduct(null)} onSaved={(p)=>{handleProductSaved(p);setEditProduct(null);}}/>}
      {showCart&&<CartPanel cart={cart} onRemove={removeFromCart} onClear={clearCart} onClose={()=>setShowCart(false)} toast={toast}/>}
      <div className="ap-catalog-type-tabs" style={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:'0.3rem'}}>
        {types.map(t=>(
          <div key={t.id} style={{display:'inline-flex',alignItems:'center'}}>
            <button className={`ap-catalog-type-btn${tab===t.slug?' active':''}`} onClick={()=>handleTabChange(t.slug)}>{t.name}</button>
            {tab===t.slug&&<button type="button" className="ap-btn-icon" style={{marginLeft:2}} onClick={()=>handleRenameType(t)} title="Renombrar tipo"><Pencil size={11}/></button>}
          </div>
        ))}
        {showTypeInput?(
          <form onSubmit={handleAddType} style={{display:'inline-flex',gap:4,alignItems:'center'}}>
            <input className="ap-catalog-cat-input" value={newTypeName} onChange={e=>setNewTypeName(e.target.value)} placeholder="Nuevo tipo…" autoFocus/>
            <button type="submit" className="ap-btn ap-btn-primary ap-btn-sm" disabled={addingType||!newTypeName.trim()}>{addingType?'…':'Crear'}</button>
            <button type="button" className="ap-btn-icon" onClick={()=>{setShowTypeInput(false);setNewTypeName('');}}><X size={13}/></button>
          </form>
        ):(
          <button type="button" className="ap-catalog-type-btn" style={{opacity:0.6}} onClick={()=>setShowTypeInput(true)}><Plus size={13}/> Tipo</button>
        )}
        <button className={`ap-catalog-type-btn${tab==='renders'?' active':''}`} onClick={()=>handleTabChange('renders')}><Image size={13}/> Renders</button>
      </div>
      <datalist id="series-sugeridas">{[...new Set(products.map(p=>String(p.series||'').trim()).filter(Boolean))].map(sv=><option key={sv} value={sv}/>)}</datalist>
      {tab==='renders'&&<RendersLibrary/>}
      {tab!=='renders'&&<div className="ap-catalog-filters">
        <div style={{position:'relative',flex:'1 1 100%',marginBottom:8}}><Search size={14} style={{position:'absolute',left:10,top:'50%',transform:'translateY(-50%)',opacity:0.5}}/><input className="ap-field-input" style={{paddingLeft:30,paddingRight:30}} placeholder="Buscar en el catálogo (nombre, marca, código, categoría)…" value={busca} onChange={e=>setBusca(e.target.value)}/>{busca&&<button type="button" aria-label="Borrar búsqueda" onClick={()=>setBusca('')} style={{position:'absolute',right:8,top:'50%',transform:'translateY(-50%)',background:'none',border:0,color:'inherit',cursor:'pointer',opacity:0.6}}>×</button>}</div>
        {conMarcas&&<div style={{display:'inline-flex',gap:4,marginBottom:8}}><button type="button" className={`ap-catalog-pill${vista==='marcas'?' active':''}`} onClick={()=>setVista('marcas')}>Por marcas</button><button type="button" className={`ap-catalog-pill${vista==='categorias'?' active':''}`} onClick={()=>setVista('categorias')}>Por categorías</button></div>}
        {tab==='mobiliario'&&<div style={{display:'inline-flex',gap:4,marginBottom:8,marginLeft:8,flexWrap:'wrap',alignItems:'center'}}><span style={{opacity:0.5,fontSize:'0.75rem'}}>Carga:</span><button type="button" className={`ap-catalog-pill${cargaF===''?' active':''}`} onClick={()=>setCargaF('')}>Todas</button>{CARGAS.map(([k,n])=><button key={k} type="button" className={`ap-catalog-pill${cargaF===k?' active':''}`} onClick={()=>setCargaF(k)}>{n} ({products.filter(p=>p.category?.type===tab&&p.carga===k).length})</button>)}<CargaBulk onDone={recargarProductos}/></div>}
        {!verMarcas&&<div className="ap-catalog-filter-pills">
          <button className={`ap-catalog-pill${activeCat==='all'?' active':''}`} onClick={()=>setActiveCat('all')}>Todo ({products.filter(p=>p.category?.type===tab).length})</button>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleCategoryDragEnd}>
            <SortableContext items={filteredCats.map(c=>c.id)} strategy={rectSortingStrategy}>
              {filteredCats.map(cat=>(<SortableCategoryPill key={cat.id} cat={cat} active={activeCat===cat.id} count={products.filter(p=>inCategory(p,cat.id)).length} onClick={()=>setActiveCat(cat.id)} onRename={handleRenameCategory} onDelete={handleDeleteCategory}/>))}
            </SortableContext>
          </DndContext>
          {showCatInput?(<form onSubmit={handleAddCategory} className="ap-catalog-cat-form"><input className="ap-catalog-cat-input" value={newCatName} onChange={e=>setNewCatName(e.target.value)} placeholder="Nueva categoría…" autoFocus/><button type="submit" className="ap-btn ap-btn-primary ap-btn-sm" disabled={addingCat||!newCatName.trim()}>{addingCat?'…':'Crear'}</button><button type="button" className="ap-btn-icon" onClick={()=>{setShowCatInput(false);setNewCatName('');}}><X size={13}/></button></form>):(<button className="ap-catalog-pill ap-catalog-pill--add" onClick={()=>setShowCatInput(true)}><Plus size={11}/> Categoría</button>)}
        </div>}
        <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={()=>setShowProductModal(true)}><Plus size={13}/> Producto</button>
      </div>}
      {tab!=='renders'&&verMarcas&&(porMarcas.length===0?(<p className="ap-empty-sm" style={{textAlign:'center',paddingTop:'2rem'}}>{qBusca?`Nada coincide con «${busca.trim()}».`:'No hay productos. Añade el primero.'}</p>):(
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={()=>{}}>
          <SortableContext items={porMarcas.flatMap(g=>(qn||marcasAbiertas[g.k])?g.tipos.flatMap(t=>t.ps.map(p=>p.id)):[])} strategy={rectSortingStrategy}>
            {porMarcas.map(g=>{const abierta=!!qn||!!marcasAbiertas[g.k];return(
              <div key={g.k||'sin'} style={{marginBottom:'0.6rem',border:'1px solid rgba(255,255,255,0.08)',borderRadius:10,overflow:'hidden'}}>
                <button type="button" className="ap-catalog-brand-head" onClick={()=>setMarcasAbiertas(prev=>({...prev,[g.k]:!prev[g.k]}))} style={{display:'flex',width:'100%',alignItems:'center',gap:'0.6rem',padding:'0.7rem 0.9rem',background:'rgba(255,255,255,0.04)',border:0,color:'inherit',cursor:'pointer',textAlign:'left',font:'inherit'}}>
                  <span style={{display:'inline-block',transform:abierta?'rotate(90deg)':'none',transition:'transform .15s'}}>▸</span>
                  <strong style={{fontSize:'0.95rem'}}>{g.nombre}</strong>
                  <span style={{opacity:0.5,fontSize:'0.78rem'}}>{g.n} producto{g.n!==1?'s':''} · {g.tipos.length} tipo{g.tipos.length!==1?'s':''}</span>
                </button>
                {abierta&&<div style={{padding:'0.4rem 0.9rem 0.9rem'}}>
                  {g.k&&<SeriesBulk marca={g.nombre} series={g.series.filter(se=>se.sk).map(se=>se.s)} onDone={recargarProductos}/>}
                  {g.series.map(se=>{const nombreSerie=se.sk?se.s:(g.series.length>1?'Sin serie':null);return(
                    <div key={se.sk||'sin'} style={{marginTop:'0.9rem'}}>
                      {nombreSerie&&<div style={{display:'flex',alignItems:'center',gap:8,padding:'0.4rem 0.7rem',background:'rgba(186,175,165,0.12)',borderRadius:8,fontWeight:700,fontSize:'0.88rem'}}>{nombreSerie}<span style={{opacity:0.55,fontWeight:400,fontSize:'0.75rem'}}>{se.n} producto{se.n!==1?'s':''}</span></div>}
                      {se.tipos.map(t=>(
                        <div key={t.t} style={{marginTop:'0.7rem'}}>
                          <div style={{fontSize:'0.78rem',textTransform:'uppercase',letterSpacing:'0.06em',opacity:0.6,marginBottom:'0.4rem'}}>{t.t} <span style={{opacity:0.6}}>({t.ps.length})</span></div>
                          <div className="ap-catalog-grid">{t.ps.map(p=>(<SortableCatalogCard key={p.id} p={p} inCart={cart.some(c=>c.id===p.id)} onEdit={setEditProduct} onDelete={handleDeleteProduct} onDuplicate={handleDuplicateProduct} onCart={addToCart} onRemoveCart={removeFromCart} showHandle={false}/>))}</div>
                        </div>
                      ))}
                    </div>
                  );})}
                </div>}
              </div>
            );})}
          </SortableContext>
        </DndContext>
      ))}
      {tab!=='renders'&&!verMarcas&&(visibleProducts.length===0?(<p className="ap-empty-sm" style={{textAlign:'center',paddingTop:'2rem'}}>{qBusca?`Nada coincide con «${busca.trim()}».`:filteredCats.length===0?'Crea una categoría primero.':'No hay productos. Añade el primero.'}</p>):(
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleCatalogDragEnd}>
          <SortableContext items={visibleProducts.map(p=>p.id)} strategy={rectSortingStrategy}>
            <div className="ap-catalog-grid">{visibleProducts.map(p=>(<SortableCatalogCard key={p.id} p={p} inCart={cart.some(c=>c.id===p.id)} onEdit={setEditProduct} onDelete={handleDeleteProduct} onDuplicate={handleDuplicateProduct} onCart={addToCart} onRemoveCart={removeFromCart} showHandle={activeCat!=='all'&&!qBusca}/>))}</div>
          </SortableContext>
        </DndContext>
      ))}
      {cart.length>0&&(<button className="ap-cart-bar" onClick={()=>setShowCart(true)}><ShoppingCart size={16}/><span>{cart.length} producto{cart.length>1?'s':''} en el carrito</span><span className="ap-cart-bar-arrow">→</span></button>)}
    </div>
  );
}

function SortableCatalogCard({ p, inCart, onEdit, onDelete, onDuplicate, onCart, onRemoveCart, showHandle }) {
  const {attributes,listeners,setNodeRef,transform,transition,isDragging}=useSortable({id:p.id});
  const style={transform:CSS.Transform.toString(transform),transition,opacity:isDragging?0.4:1,zIndex:isDragging?10:undefined};
  return (
    <div ref={setNodeRef} style={style} className={`ap-catalog-card${inCart?' in-cart':''}`}>
      {showHandle&&(<button {...attributes} {...listeners} className="ap-catalog-drag-handle" type="button"><GripVertical size={13}/></button>)}
      <div className="ap-catalog-card-img-wrap">
        {p.photo_url?<img src={p.photo_url} alt={p.name}/>:<div className="ap-catalog-card-no-img"><Plus size={20} style={{opacity:0.2}}/></div>}
        <button className="ap-catalog-card-del" onClick={()=>onDelete(p.id)}><Trash2 size={12}/></button>
        <button className="ap-catalog-card-edit" onClick={()=>onEdit(p)}><Pencil size={12}/></button>
        <button className="ap-catalog-card-duplicate" title="Duplicar producto" onClick={()=>onDuplicate(p.id)}><Copy size={12}/></button>
        <button className={`ap-catalog-card-cart-btn${inCart?' added':''}`} onClick={()=>inCart?onRemoveCart(p.id):onCart(p)}>{inCart?<X size={12}/>:<Plus size={12}/>}</button>
        {p.category&&<span className="ap-catalog-card-cat">{p.category.name}{p.extra_categories?.length>0&&` +${p.extra_categories.length}`}</span>}
      </div>
      <div className="ap-catalog-card-body">
        <span className="ap-catalog-card-name">{p.name}</span>
        {p.brand&&<span className="ap-catalog-card-brand">{p.brand}</span>}{p.carga&&<span className="ap-catalog-card-brand" style={{color:'#d4c9bb',opacity:0.9}}>{cargaNombre(p.carga)}</span>}
        {p.price!=null&&<span className="ap-catalog-card-price">{Number(p.price).toLocaleString('es-ES',{style:'currency',currency:'EUR'})}</span>}
        {p.notes&&<span className="ap-catalog-card-notes">{p.notes}</span>}
        {p.link&&<a href={p.link} target="_blank" rel="noopener noreferrer" className="ap-catalog-card-link">Ver ↗</a>}
      </div>
    </div>
  );
}

// Series de una marca (Genesis, Genesis RX, Black Series…): se asignan por una palabra del nombre y quedan en el campo «Serie» de cada producto
function SeriesBulk({ marca, series, onDone }) {
  const [abierto, setAbierto] = useState(false); const [contiene, setContiene] = useState(''); const [serie, setSerie] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const aplicar = async (quitar) => {
    if (!contiene.trim() || (!quitar && !serie.trim())) { setMsg('Escribe la palabra del nombre y el nombre de la serie'); return; }
    setBusy(true); setMsg('');
    try { const { data } = await api.post('/catalog/series-bulk', { brand: marca, contiene: contiene.trim(), serie: quitar ? '' : serie.trim() }); setMsg(`${data.actualizados} producto${data.actualizados===1?'':'s'} ${quitar?'sin serie':'en «'+serie.trim()+'»'}`); setContiene(''); if (!quitar) setSerie(''); onDone?.(); }
    catch (e) { setMsg(e.response?.data?.error || 'No se pudo asignar'); } finally { setBusy(false); }
  };
  return (
    <div style={{marginTop:'0.4rem'}}>
      <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setAbierto(v=>!v)}>{abierto?'Cerrar series':'Series de esta marca…'}</button>
      {series.length>0&&<span style={{marginLeft:8,fontSize:'0.74rem',opacity:0.55}}>{series.join(' · ')}</span>}
      {abierto&&(
        <div style={{marginTop:8,padding:'0.6rem 0.8rem',border:'1px dashed rgba(255,255,255,0.18)',borderRadius:8,fontSize:'0.78rem'}}>
          <div style={{opacity:0.7,marginBottom:6}}>Los productos de <b>{marca}</b> cuyo nombre contenga una palabra pasan a una serie. Ejemplo: palabra «Genesis RX» → serie «Genesis RX».</div>
          <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
            <input className="ap-field-input" style={{maxWidth:200}} placeholder="Palabra en el nombre" value={contiene} onChange={e=>setContiene(e.target.value)}/>
            <span>→</span>
            <input className="ap-field-input" style={{maxWidth:200}} placeholder="Nombre de la serie" list="series-sugeridas" value={serie} onChange={e=>setSerie(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')aplicar(false);}}/>
            <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" disabled={busy} onClick={()=>aplicar(false)}>{busy?'…':'Asignar'}</button>
            <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" disabled={busy} onClick={()=>aplicar(true)} title="Quita la serie a los productos que contengan esa palabra">Quitar serie</button>
          </div>
          {msg&&<div style={{marginTop:6,color:'#d4c9bb'}}>{msg}</div>}
        </div>
      )}
    </div>
  );
}

// Tipo de carga de las máquinas: discos (plate loaded), placas (selectorizada)… Se asigna por palabra del nombre o en la ficha del producto
const CARGAS=[['discos','Discos'],['placas','Placas'],['libre','Peso libre'],['cardio','Cardio'],['funcional','Funcional']];
const cargaNombre=v=>(CARGAS.find(x=>x[0]===v)||[v,v])[1];
function CargaBulk({ onDone }) {
  const [abierto, setAbierto] = useState(false); const [contiene, setContiene] = useState(''); const [valor, setValor] = useState('discos'); const [marca, setMarca] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const aplicar = async (quitar) => {
    if (!contiene.trim()) { setMsg('Escribe la palabra que lleva el nombre de esas máquinas'); return; }
    setBusy(true); setMsg('');
    try { const { data } = await api.post('/catalog/carga-bulk', { brand: marca.trim(), contiene: contiene.trim(), valor: quitar ? '' : valor }); setMsg(`${data.actualizados} producto${data.actualizados===1?'':'s'} ${quitar?'sin tipo de carga':'como «'+cargaNombre(valor)+'»'}`); setContiene(''); onDone?.(); }
    catch (e) { setMsg(e.response?.data?.error || 'No se pudo asignar'); } finally { setBusy(false); }
  };
  return (
    <span style={{display:'inline-block',marginLeft:8}}>
      <button type="button" className="ap-catalog-pill" onClick={()=>setAbierto(v=>!v)}>{abierto?'Cerrar':'Clasificar por carga…'}</button>
      {abierto&&(
        <div style={{marginTop:8,padding:'0.6rem 0.8rem',border:'1px dashed rgba(255,255,255,0.18)',borderRadius:8,fontSize:'0.78rem',maxWidth:560}}>
          <div style={{opacity:0.7,marginBottom:6}}>Las máquinas cuyo nombre contenga una palabra pasan a un tipo de carga. Ejemplos: «plate loaded» → Discos, «selectorizada» → Placas.</div>
          <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
            <input className="ap-field-input" style={{maxWidth:170}} placeholder="Palabra en el nombre" value={contiene} onChange={e=>setContiene(e.target.value)}/>
            <span>→</span>
            <select className="ap-field-input" style={{maxWidth:150,colorScheme:'dark'}} value={valor} onChange={e=>setValor(e.target.value)}>{CARGAS.map(([k,n])=><option key={k} value={k}>{n}</option>)}</select>
            <input className="ap-field-input" style={{maxWidth:150}} placeholder="Solo marca (opcional)" value={marca} onChange={e=>setMarca(e.target.value)}/>
            <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" disabled={busy} onClick={()=>aplicar(false)}>{busy?'…':'Asignar'}</button>
            <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" disabled={busy} onClick={()=>aplicar(true)}>Quitar</button>
          </div>
          {msg&&<div style={{marginTop:6,color:'#d4c9bb'}}>{msg}</div>}
        </div>
      )}
    </span>
  );
}

function SectionCatalogo() {
  return (
    <div className="ap-section">
      <div className="ap-section-head"><h2 className="ap-section-title">Catálogo</h2><p className="ap-section-sub">Tu biblioteca de materiales y mobiliario</p></div>
      <CatalogoLibrary/>
    </div>
  );
}

function SortableAssignedItem({ item, onUnassign, onUpdate, type, productos = [] }) {
  const {attributes,listeners,setNodeRef,transform,transition,isDragging}=useSortable({id:item.id});
  const style={transform:CSS.Transform.toString(transform),transition,opacity:isDragging?0.4:1};
  const [expanded,setExpanded]=useState(false); const [qty,setQty]=useState(item.quantity??1); const [ytUrl,setYtUrl]=useState(item.youtube_url||''); const [extraImgs,setExtraImgs]=useState(item.extra_images||[]); const [newImg,setNewImg]=useState(''); const [saving,setSaving]=useState(false); const [purchaseLink,setPurchaseLink]=useState(item.purchase_link||''); const [showLink,setShowLink]=useState(item.show_purchase_link||false); const [showQty,setShowQty]=useState(item.show_quantity!==false);
  const [code,setCode]=useState(item.code||''); const [datasheetUrl,setDatasheetUrl]=useState(item.datasheet_url||''); const [location,setLocation]=useState(item.location||'');
  const [fName,setFName]=useState(item.name||''); const [fBrand,setFBrand]=useState(item.brand||''); const [fColor,setFColor]=useState(item.color||''); const [fNotes,setFNotes]=useState(item.notes||''); const [fImg,setFImg]=useState(item.image_url||'');
  const isMob=type==='mobiliario';
  // enlazar (o desenlazar) con un producto del catálogo, aunque el elemento se haya creado desde un plano sin él
  const [busca,setBusca]=useState('');
  const candidatos=useMemo(()=>{const q=busca.trim().toLowerCase();if(!q)return [];return productos.filter(p=>(isMob?p.category?.type!=='material':p.category?.type==='material')&&(`${p.name||''} ${p.brand||''}`.toLowerCase().includes(q))).slice(0,8)},[busca,productos,isMob]);
  const enlazar=async(p)=>{
    const campos=p?{catalog_product_id:p.id,brand:item.brand||p.brand||null,image_url:item.image_url||p.photo_url||null}:{catalog_product_id:null};
    try{
      await api.put(`/client-projects/${item.project_id}/${isMob?'equipment':'materials'}/${item.id}`,campos);
      onUpdate({...item,...campos},type);setBusca('');
    }catch{window.alert('No se pudo enlazar con el catálogo');}
  };
  const handleSave=async()=>{
    setSaving(true);
    try{
      const shared={code:code||null,datasheet_url:datasheetUrl||null,location:location||null,quantity:qty,purchase_link:purchaseLink||null,show_purchase_link:showLink};
      if(isMob){
        const ficha={name:fName.trim()||item.name,brand:fBrand||null,color:fColor||null,notes:fNotes||null,image_url:fImg||null};
        await api.put(`/client-projects/${item.project_id}/equipment/${item.id}`,{...shared,...ficha,youtube_url:ytUrl||null,extra_images:extraImgs,show_quantity:showQty});
        onUpdate({...item,...shared,...ficha,youtube_url:ytUrl||null,extra_images:extraImgs,show_quantity:showQty},type);
      }else{
        await api.put(`/client-projects/${item.project_id}/materials/${item.id}`,shared);
        onUpdate({...item,...shared},type);
      }
      setExpanded(false);
    }catch{}finally{setSaving(false);}
  };
  const addImg=()=>{const url=newImg.trim();if(!url||extraImgs.includes(url))return;setExtraImgs(prev=>[...prev,url]);setNewImg('');};
  const removeImg=(url)=>setExtraImgs(prev=>prev.filter(u=>u!==url));
  return (
    <div ref={setNodeRef} style={{...style,gridColumn:expanded?'1 / -1':undefined,display:'flex',flexDirection:'column',flexWrap:'nowrap',gap:0,minWidth:0,alignItems:'stretch',background:'rgba(255,255,255,0.035)',border:'1px solid rgba(255,255,255,0.09)',borderRadius:12,overflow:'hidden',padding:0}} className="ap-catalog-product ap-catalog-product--expand">
      <div style={{position:'relative',...(expanded?{height:220}:{aspectRatio:'4 / 3'}),flexShrink:0,background:'#fff',display:'flex',alignItems:'center',justifyContent:'center'}}>
        {item.image_url?<img src={item.image_url} alt={item.name} style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain'}}/>:<span style={{color:'#999',fontSize:'0.72rem'}}>sin foto</span>}
        <button {...attributes} {...listeners} title="Arrastra para cambiar el orden" style={{position:'absolute',top:6,left:6,background:'rgba(0,0,0,0.55)',border:'none',borderRadius:6,cursor:'grab',color:'#fff',padding:'3px 4px',display:'flex'}} type="button"><GripVertical size={13}/></button>
        {isMob&&<span style={{position:'absolute',bottom:6,right:6,background:'rgba(0,0,0,0.75)',color:'#fff',borderRadius:12,padding:'1px 9px',fontSize:'0.74rem',fontWeight:700}}>×{qty}</span>}
      </div>
      <div style={{padding:'10px 12px',display:'flex',flexDirection:'column',gap:3,flex:1}}>
        <span style={{fontWeight:600,fontSize:'0.9rem',lineHeight:1.25}}>{item.name}</span>
        <span style={{fontSize:'0.72rem',color:'rgba(255,255,255,0.5)'}}>{[item.brand,item.category].filter(Boolean).join(' · ')}{item.code?` · #${item.code}`:''}</span>
        {item.color&&<span style={{fontSize:'0.72rem',color:'rgba(255,255,255,0.75)'}}>Color: {item.color}</span>}
        {item.notes&&<span style={{fontSize:'0.72rem',color:'rgba(255,255,255,0.55)',display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical',overflow:'hidden'}}>{item.notes}</span>}
        <span style={{fontSize:'0.68rem',color:'rgba(255,255,255,0.4)'}}>{item.location?`→ ${item.location}`:''}{showLink&&purchaseLink?' · 🔗':''}{!item.catalog_product_id?<span style={{color:'#f5b748'}} title="No está enlazado con ningún producto del catálogo"> · suelto</span>:null}</span>
        <div style={{marginTop:'auto',paddingTop:6,display:'flex',gap:6}}><button className="ap-btn ap-btn-ghost ap-btn-sm" style={{fontSize:'0.72rem',flex:1,minWidth:0,gap:6}} onClick={()=>setExpanded(v=>!v)} type="button"><Pencil size={11}/>{expanded?'Cerrar':'Editar ficha'}</button><button className="ap-btn ap-btn-ghost ap-btn-sm" style={{color:'#ff8a8a',flexShrink:0,padding:'0.35rem 0.6rem'}} onClick={()=>{ if (window.confirm('¿Quitar «'+item.name+'» del listado de este proyecto?')) onUnassign(item.id,type); }} type="button" title="Quitar del listado" aria-label={'Quitar '+item.name+' del listado'}><Trash2 size={14}/></button></div>
      </div>
      {expanded&&(
        <div className="ap-eq-detail-panel">
          {isMob&&(<div style={{marginBottom:'0.75rem'}}>
            <div style={{display:'flex',gap:'0.5rem',marginBottom:'0.5rem'}}>
              <div className="ap-field" style={{flex:2}}><label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',display:'block',marginBottom:'0.3rem'}}>Nombre</label><input className="ap-field-input" value={fName} onChange={e=>setFName(e.target.value)}/></div>
              <div className="ap-field" style={{flex:1}}><label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',display:'block',marginBottom:'0.3rem'}}>Marca</label><input className="ap-field-input" value={fBrand} onChange={e=>setFBrand(e.target.value)}/></div>
            </div>
            <div style={{display:'flex',gap:'0.5rem',marginBottom:'0.5rem'}}>
              <div className="ap-field" style={{flex:1}}><label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',display:'block',marginBottom:'0.3rem'}}>Color / acabado</label><input className="ap-field-input" value={fColor} onChange={e=>setFColor(e.target.value)} placeholder="Ej. Negro mate con tapizado marrón"/></div>
              <div className="ap-field" style={{flex:1}}><label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',display:'block',marginBottom:'0.3rem'}}>Foto (enlace)</label><input className="ap-field-input" value={fImg} onChange={e=>setFImg(e.target.value)} placeholder="https://…"/></div>
            </div>
            <div className="ap-field"><label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',display:'block',marginBottom:'0.3rem'}}>Especificaciones (medidas, peso, potencia, materiales…)</label><textarea className="ap-diag-textarea" rows={3} value={fNotes} onChange={e=>setFNotes(e.target.value)} placeholder="Ej. 210×90×150 cm · 120 kg · motor 3 CV · tapizado antideslizante"/></div>
          </div>)}
          <div className="ap-field" style={{marginBottom:'0.75rem'}}>
            <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Producto del catálogo</label>
            {item.catalog_product_id
              ?<div style={{display:'flex',alignItems:'center',gap:'0.5rem',flexWrap:'wrap'}}><span style={{fontSize:'0.8rem',color:'#8bae8f'}}>✓ Enlazado con un producto del catálogo</span><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>enlazar(null)}>Quitar enlace</button></div>
              :<>
                <input className="ap-field-input" value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Busca un producto del catálogo para enlazarlo…"/>
                {candidatos.map(p=>(<button key={p.id} type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{display:'flex',width:'100%',justifyContent:'flex-start',marginTop:4,gap:8,alignItems:'center'}} onClick={()=>enlazar(p)}>{p.photo_url&&<img src={p.photo_url} alt="" style={{width:24,height:24,objectFit:'cover',borderRadius:4}}/>}<span>{p.name}{p.brand?` · ${p.brand}`:''}</span></button>))}
                {busca.trim()&&candidatos.length===0&&<p style={{fontSize:'0.72rem',color:'rgba(255,255,255,0.45)',marginTop:4}}>No hay productos con ese nombre en el catálogo.</p>}
                <p style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginTop:4}}>Al enlazarlo se completa la marca y la foto si estaban vacías. Lo demás que hayas editado se queda como está.</p>
              </>}
          </div>
          <div className="ap-field" style={{marginBottom:'0.75rem'}}>
            <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Unidades</label>
            <div style={{display:'flex',alignItems:'center',gap:'0.4rem'}}>
              <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setQty(q=>Math.max(1,q-1))}>−</button>
              <input type="number" min="1" className="ap-field-input" style={{width:60,textAlign:'center'}} value={qty} onChange={e=>setQty(Math.max(1,parseInt(e.target.value)||1))}/>
              <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setQty(q=>q+1)}>+</button>
            </div>
          </div>
          <div style={{display:'flex',gap:'0.5rem',marginBottom:'0.75rem'}}>
            <div className="ap-field" style={{flex:1}}>
              <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Código</label>
              <input className="ap-field-input" value={code} onChange={e=>setCode(e.target.value)} placeholder="Ej. MO.01"/>
            </div>
            <div className="ap-field" style={{flex:1}}>
              <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Ubicación</label>
              <input className="ap-field-input" value={location} onChange={e=>setLocation(e.target.value)} placeholder="Ej. Pared norte"/>
            </div>
          </div>
          <div className="ap-field" style={{marginBottom:'0.75rem'}}>
            <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Ficha técnica (enlace)</label>
            <input className="ap-field-input" value={datasheetUrl} onChange={e=>setDatasheetUrl(e.target.value)} placeholder="https://..."/>
          </div>
          {isMob&&(<div className="ap-field" style={{marginBottom:'0.75rem'}}>
            <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Vídeo YouTube (URL)</label>
            <input className="ap-field-input" value={ytUrl} onChange={e=>setYtUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..."/>
          </div>)}
          {isMob&&(<div className="ap-field" style={{marginBottom:'0.75rem'}}>
            <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Imágenes adicionales (URLs)</label>
            {extraImgs.length>0&&(<div style={{display:'flex',flexWrap:'wrap',gap:'0.4rem',marginBottom:'0.5rem'}}>{extraImgs.map(url=>(<div key={url} style={{position:'relative',width:52,height:52}}><img src={url} alt="" style={{width:'100%',height:'100%',objectFit:'cover',borderRadius:6,border:'1px solid rgba(255,255,255,0.1)'}}/><button type="button" onClick={()=>removeImg(url)} style={{position:'absolute',top:-5,right:-5,background:'#1a1a1a',border:'1px solid rgba(255,255,255,0.15)',borderRadius:'50%',width:16,height:16,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',padding:0,color:'rgba(255,255,255,0.6)'}}><X size={9}/></button></div>))}</div>)}
            <div style={{display:'flex',gap:'0.4rem'}}>
              <input className="ap-field-input" value={newImg} onChange={e=>setNewImg(e.target.value)} placeholder="https://..." onKeyDown={e=>e.key==='Enter'&&(e.preventDefault(),addImg())}/>
              <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={addImg}><Plus size={12}/> Añadir</button>
            </div>
          </div>)}
          <div className="ap-field" style={{marginBottom:'0.75rem'}}>
            <label style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',marginBottom:'0.3rem',display:'block'}}>Enlace de compra</label>
            <input className="ap-field-input" value={purchaseLink} onChange={e=>setPurchaseLink(e.target.value)} placeholder="https://..."/>
            {isMob&&(<label style={{display:'flex',alignItems:'center',gap:'0.4rem',marginTop:'0.5rem',fontSize:'0.72rem',color:'rgba(255,255,255,0.7)',cursor:'pointer'}}>
              <input type="checkbox" checked={showQty} onChange={e=>setShowQty(e.target.checked)}/>
              Mostrar cantidad al cliente
            </label>)}
            <label style={{display:'flex',alignItems:'center',gap:'0.4rem',marginTop:'0.4rem',fontSize:'0.72rem',color:'rgba(255,255,255,0.7)',cursor:'pointer'}}>
              <input type="checkbox" checked={showLink} onChange={e=>setShowLink(e.target.checked)}/>
              Mostrar enlace de compra al cliente
            </label>
          </div>
          <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleSave} disabled={saving} style={{width:'100%'}}>{saving?'Guardando…':<><Save size={12}/> Guardar cambios</>}</button>
        </div>
      )}
    </div>
  );
}

// Producto de un solo uso para el listado: se pega la foto (Ctrl+V), el enlace y el nombre. No pasa por el catálogo
function ProductoSuelto({ projectId, categoryType, categoryId, onCreado }) {
  const [abierto, setAbierto] = useState(false); const [name, setName] = useState(''); const [link, setLink] = useState(''); const [qty, setQty] = useState(1); const [notes, setNotes] = useState('');
  const [foto, setFoto] = useState(null); const [fotoUrl, setFotoUrl] = useState(''); const [prev, setPrev] = useState(''); const [busy, setBusy] = useState(false); const [leyendo, setLeyendo] = useState(false);
  const { toast } = useToast();
  useEffect(() => { if (!foto) { setPrev(fotoUrl); return; } const u = URL.createObjectURL(foto); setPrev(u); return () => URL.revokeObjectURL(u); }, [foto, fotoUrl]);
  const onPaste = (e) => {
    const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
    if (it) { e.preventDefault(); setFoto(it.getAsFile()); setFotoUrl(''); }
  };
  const leerEnlace = async (url) => {
    if (!/^https?:\/\//i.test(url)) return; setLeyendo(true);
    try { const { data } = await api.get(`/client-projects/${projectId}/link-info`, { params: { url } }); if (data.title && !name.trim()) setName(data.title); if (data.image && !foto && !fotoUrl) setFotoUrl(data.image); }
    catch { /* si no se puede leer, se rellena a mano */ } finally { setLeyendo(false); }
  };
  const anadir = async () => {
    if (!name.trim()) return; setBusy(true);
    try {
      const f = new FormData(); f.append('name', name.trim()); f.append('quantity', String(qty || 1)); f.append('category_type', categoryType || 'mobiliario');
      if (link.trim()) f.append('purchase_link', link.trim()); if (notes.trim()) f.append('notes', notes.trim()); if (categoryId != null) f.append('category_id', categoryId);
      if (foto) f.append('file', foto, foto.name || 'foto.png'); else if (fotoUrl) f.append('image_url', fotoUrl);
      const { data } = await api.post(`/client-projects/${projectId}/equipment-suelto`, f);
      onCreado(data.equipment); toast.success(`"${name.trim()}" añadido al listado`);
      setName(''); setLink(''); setQty(1); setNotes(''); setFoto(null); setFotoUrl('');
    } catch (err) { toast.error(err.response?.data?.error || 'No se pudo añadir'); } finally { setBusy(false); }
  };
  return (
    <div style={{ marginBottom: '1.25rem', border: '1px dashed rgba(255,255,255,0.18)', borderRadius: 10, padding: '0.7rem 0.9rem' }} onPaste={onPaste}>
      <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setAbierto(v => !v)}><Plus size={13} /> Producto suelto (sin catálogo)</button>
      <span style={{ marginLeft: 10, fontSize: '0.74rem', color: 'rgba(255,255,255,0.45)' }}>Pega la foto, el enlace y el nombre: solo vale para este proyecto y no se guarda en el catálogo.</span>
      {abierto && (
        <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '120px 1fr', gap: 12 }}>
          <div style={{ width: 120, height: 120, borderRadius: 8, background: 'rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', textAlign: 'center', fontSize: '0.7rem', color: 'rgba(255,255,255,0.45)', padding: 4, boxSizing: 'border-box' }}>
            {prev ? <img src={prev} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : 'Pega aquí la foto (Ctrl+V)'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input className="ap-field-input" placeholder="Enlace del producto (se intenta leer su nombre y foto)" value={link} onChange={e => setLink(e.target.value)} onBlur={e => leerEnlace(e.target.value.trim())} onPaste={e => { const t = e.clipboardData?.getData('text'); if (t && /^https?:\/\//i.test(t.trim()) && !e.clipboardData.files?.length) setTimeout(() => leerEnlace(t.trim()), 50); }} />
            <input className="ap-field-input" placeholder={leyendo ? 'Leyendo el enlace…' : 'Nombre'} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') anadir(); }} />
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.74rem', color: 'rgba(255,255,255,0.5)' }}>Cantidad</span>
              <input className="ap-field-input" type="number" min="1" style={{ width: 70 }} value={qty} onChange={e => setQty(e.target.value)} />
              <input className="ap-field-input" placeholder="Nota (opcional)" style={{ flex: 1, minWidth: 120 }} value={notes} onChange={e => setNotes(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <label className="ap-btn ap-btn-ghost ap-btn-sm" style={{ cursor: 'pointer' }}>Elegir foto…<input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { setFoto(e.target.files?.[0] || null); setFotoUrl(''); e.target.value = ''; }} /></label>
              <input className="ap-field-input" placeholder="…o enlace de la imagen" style={{ flex: 1, minWidth: 140 }} value={fotoUrl} onChange={e => { setFotoUrl(e.target.value); setFoto(null); }} />
              <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" disabled={!name.trim() || busy} onClick={anadir}>{busy ? 'Añadiendo…' : 'Añadir al listado'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Exportar el listado separado por proveedor: PDF o Excel de cada uno, o todos juntos
function ExportarPorProveedor({ projectId, tipo, categoryId, lineas }) {
  const [abierto, setAbierto] = useState(false); const [provs, setProvs] = useState(null); const [error, setError] = useState(false); const [bajando, setBajando] = useState('');
  const { toast } = useToast();
  const params = useMemo(() => ({ tipo, ...(categoryId != null ? { categoria: categoryId } : {}) }), [tipo, categoryId]);
  useEffect(() => {
    if (!abierto) return; let vivo = true; setError(false);
    api.get(`/client-projects/${projectId}/listado-proveedores`, { params }).then(r => { if (vivo) { setProvs(r.data.proveedores || []); setOtros(r.data.otros || []); } }).catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, [abierto, projectId, params, lineas]);
  const bajar = async (formato, p) => {
    setBajando(formato + (p?.clave || ''));
    try {
      const excel = formato === 'excel', ruta = excel ? 'xlsx-proveedores' : p ? 'pdf-presupuesto' : 'zip-proveedores';
      const { data } = await api.get(`/client-projects/${projectId}/${ruta}`, { params: { ...params, ...(p ? { proveedor: p.clave } : {}), ...(formato === 'pedido' ? { modo: 'pedido' } : {}) }, responseType: 'blob', timeout: 180000 });
      const url = URL.createObjectURL(data), a = document.createElement('a');
      a.href = url; a.download = `${{ pedido: 'Pedido', presupuesto: 'Presupuesto', excel: 'Listado' }[formato]} - ${(p ? p.proveedor : 'Todos los proveedores').replace(/[\\/:*?"<>|]/g, ' ')}.${excel ? 'xlsx' : p ? 'pdf' : 'zip'}`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { toast.error('No se pudo exportar'); } finally { setBajando(''); }
  };
  const [otros, setOtros] = useState([]); const [verDe, setVerDe] = useState(null); const [moviendo, setMoviendo] = useState(false);
  const mover = async (items, valor) => {
    let proveedor = valor === 'auto' ? null : valor === 'sin' ? '' : valor.slice(2);
    if (valor === 'nuevo') { proveedor = (window.prompt('Nombre del proveedor') || '').trim(); if (!proveedor) return; }
    setMoviendo(true);
    try {
      const { data } = await api.put(`/client-projects/${projectId}/listado-proveedores`, { ids: items.map(i => i.id), proveedor }, { params });
      setProvs(data.proveedores || []); setOtros(data.otros || []);
    } catch { toast.error('No se pudo mover'); } finally { setMoviendo(false); }
  };
  const selectorMover = (p, items, texto) => (
    <select className="ap-field-input ap-select" aria-label={texto} style={{ width: 'auto', maxWidth: 170, padding: '4px 6px', fontSize: '0.74rem' }} value="" disabled={moviendo} onChange={e => mover(items, e.target.value)}>
      <option value="" disabled>{texto}</option>
      {provs.filter(x => x.clave !== p.clave && x.clave !== 'sin-proveedor').map(x => <option key={x.clave} value={'p:' + x.proveedor}>{x.proveedor}</option>)}
      <option value="nuevo">Otro proveedor…</option>
      {p.clave !== 'sin-proveedor' && <option value="sin">Sin proveedor</option>}
      {items.some(i => i.manual) && <option value="auto">Volver al automático</option>}
      {otros.length > 0 && <optgroup label="Tus proveedores">{otros.map(n => <option key={n} value={'p:' + n}>{n}</option>)}</optgroup>}
    </select>
  );
  const FORMATOS = [['pedido', 'Pedido', 'PDF para el cliente: qué comprar, sin huecos de precio'], ['presupuesto', 'Presupuesto', 'PDF para pedir precio y plazo al proveedor'], ['excel', 'Excel', 'Excel con precio y total']];
  const botones = (p) => FORMATOS.map(([f, texto, ayuda]) => (<button key={f} type="button" title={ayuda} className="ap-btn ap-btn-ghost ap-btn-sm" disabled={!!bajando} onClick={() => bajar(f, p)}>{bajando === f + (p?.clave || '') ? 'Preparando…' : texto}</button>));
  const fila = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.07)' };
  return (
    <div style={{ marginBottom: '1rem' }}>
      <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" onClick={() => setAbierto(v => !v)}>{abierto ? '▾' : '▸'} Exportar por proveedor</button>
      {abierto && (<div style={{ marginTop: 8, maxWidth: 600, border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, padding: '6px 14px', fontSize: '0.82rem' }}>
        {error ? <p>No se pudieron leer los proveedores.</p> : !provs ? <p>Cargando…</p> : (<>
          <div style={fila}><span style={{ flex: 1 }}><strong>Todos de una vez</strong><br /><span style={{ fontSize: '0.7rem', opacity: 0.5 }}>Un PDF por proveedor, en un ZIP</span></span>{botones(null)}</div>
          {provs.map(p => (<div key={p.clave}>
            <div style={fila}>
              <button type="button" aria-expanded={verDe === p.clave} onClick={() => setVerDe(v => v === p.clave ? null : p.clave)} style={{ flex: 1, minWidth: 130, textAlign: 'left', background: 'none', border: 'none', padding: '4px 0', font: 'inherit', cursor: 'pointer', color: p.clave === 'sin-proveedor' ? '#f5b748' : '#fff' }}>{verDe === p.clave ? '▾' : '▸'} {p.proveedor} <span style={{ opacity: 0.5 }}>({p.productos})</span></button>
              {botones(p)}
            </div>
            {verDe === p.clave && (<div style={{ padding: '6px 0 10px 14px', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              {p.items.length > 1 && <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>{selectorMover(p, p.items, `Mover los ${p.items.length} a…`)}</div>}
              {p.items.map(i => (<div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                {i.image_url ? <img src={i.image_url} alt="" style={{ width: 34, height: 34, objectFit: 'contain', background: '#fff', borderRadius: 5, flexShrink: 0 }} /> : <span style={{ width: 34, height: 34, background: 'rgba(255,255,255,0.08)', borderRadius: 5, flexShrink: 0 }} />}
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.76rem', lineHeight: 1.3 }}>{i.name} <span style={{ opacity: 0.5 }}>×{i.quantity}</span></span>
                {selectorMover(p, [i], 'Mover a…')}
              </div>))}
            </div>)}
          </div>))}
          <p style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.45)', margin: '8px 0' }}>Pulsa un proveedor para ver sus productos y moverlos a otro.</p>
        </>)}
      </div>)}
    </div>
  );
}

function TabAsignaciones({ projectId, categoryId, listadosIntro, listadosTitle, onIntroUpdated }) {
  const [tab,setTab]=useState('material'); const [categories,setCategories]=useState([]); const [products,setProducts]=useState([]); const [types,setTypes]=useState([]); const [assigned,setAssigned]=useState({materials:[],equipment:[]}); const [loading,setLoading]=useState(true); const [expandedCat,setExpandedCat]=useState(null);
  const [intro,setIntro]=useState(listadosIntro||''); const [title,setTitle]=useState(listadosTitle||''); const [savingIntro,setSavingIntro]=useState(false);
  const [showImp,setShowImp]=useState(false);
  const {toast}=useToast();
  const recargarAsignados=()=>Promise.all([api.get(`/client-projects/${projectId}/materials`),api.get(`/client-projects/${projectId}/equipment`)]).then(([m,e])=>setAssigned({materials:m.data.materials||[],equipment:e.data.equipment||[]})).catch(()=>{});
  const handleSaveIntro=async()=>{setSavingIntro(true);try{await api.put(`/client-projects/${projectId}/listados-intro`,{intro,title});onIntroUpdated?.(intro,title);toast.success('Guardado');}catch{toast.error('Error al guardar');}finally{setSavingIntro(false);}};
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:5}}));
  useEffect(()=>{Promise.all([api.get('/catalog/categories'),api.get('/catalog/products'),api.get('/catalog/types'),api.get(`/client-projects/${projectId}/materials`),api.get(`/client-projects/${projectId}/equipment`)]).then(([cats,prods,typs,mats,equip])=>{setCategories(cats.data.categories||[]);setProducts(prods.data.products||[]);const t=typs.data.types||[];setTypes(t);if(t.length&&!t.some(x=>x.slug===tab))setTab(t[0].slug);setAssigned({materials:mats.data.materials||[],equipment:equip.data.equipment||[]});}).catch(()=>{}).finally(()=>setLoading(false));},[projectId]);
  const visibleAssigned=(list)=>categoryId!=null?list.filter(a=>a.category_id===categoryId):list;
  // El array "equipment" guarda TODO lo que no es material (mobiliario,
  // iluminación, cualquier tipo nuevo) — hay que filtrar además por
  // category_type para que cada pestaña (tab) muestre solo lo suyo.
  const assignedForTab=(t)=>{const source=t==='material'?assigned.materials:assigned.equipment;return visibleAssigned(source).filter(a=>(a.category_type||(t==='material'?'material':'mobiliario'))===t);};
  const isAssigned=(productId,type)=>assignedForTab(type).some(a=>a.catalog_product_id===productId);
  const handleAssignedDragEnd=async(event)=>{const{active,over}=event;if(!active||!over||active.id===over.id)return;const isMat=tab==='material';const list=assignedForTab(tab);const oldIndex=list.findIndex(a=>a.id===active.id);const newIndex=list.findIndex(a=>a.id===over.id);const newList=arrayMove(list,oldIndex,newIndex);setAssigned(prev=>{const key=isMat?'materials':'equipment';const others=prev[key].filter(x=>!newList.some(n=>n.id===x.id));return{...prev,[key]:[...others,...newList]};});const endpoint=isMat?`/client-projects/${projectId}/materials/reorder`:`/client-projects/${projectId}/equipment/reorder`;try{await api.put(endpoint,{ids:newList.map(a=>a.id)});}catch{toast.error('Error al guardar el orden');}};
  const assign=async(product)=>{const isMat=product.category?.type==='material';const type=isMat?'material':(product.category?.type||'mobiliario');if(isAssigned(product.id,type)){toast.error(`"${product.name}" ya está asignado`);return;}const endpoint=isMat?`/client-projects/${projectId}/materials`:`/client-projects/${projectId}/equipment`;try{const lightingSpecs={lumens:product.lumens||null,watts:product.watts||null,color_temperature:product.color_temperature||null,color:product.color||null};const payload=isMat?{name:product.name,category:product.category?.name,category_type:product.category?.type,catalog_product_id:product.id,image_url:product.photo_url||null,...lightingSpecs}:{name:product.name,category:product.category?.name,category_type:product.category?.type,catalog_product_id:product.id,quantity:1,image_url:product.photo_url||null,extra_images:[],youtube_url:null,...lightingSpecs};if(categoryId!=null)payload.category_id=categoryId;const{data}=await api.post(endpoint,payload);setAssigned(prev=>isMat?{...prev,materials:[data.material,...prev.materials]}:{...prev,equipment:[data.equipment,...prev.equipment]});toast.success(`"${product.name}" añadido`);}catch{toast.error('Error al asignar producto');}};
  const descargarPdf=async(tipo)=>{try{const base=import.meta.env.VITE_API_URL||'http://localhost:3001/api';const token=localStorage.getItem('admin_token');const res=await fetch(`${base}/client-projects/${projectId}/pdf-presupuesto?tipo=${encodeURIComponent(tipo)}`,{headers:{Authorization:`Bearer ${token}`}});if(!res.ok)throw new Error();const blob=await res.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`listado-presupuesto-${tipo}.pdf`;a.click();URL.revokeObjectURL(url);}catch{toast.error('No se pudo generar el PDF');}};
  const unassign=async(id,type)=>{const isMat=type==='material';const endpoint=isMat?`/client-projects/${projectId}/materials/${id}`:`/client-projects/${projectId}/equipment/${id}`;try{await api.delete(endpoint);setAssigned(prev=>isMat?{...prev,materials:prev.materials.filter(m=>m.id!==id)}:{...prev,equipment:prev.equipment.filter(e=>e.id!==id)});}catch{toast.error('Error al quitar producto');}};
  const handleItemUpdate=(updatedItem,type)=>{const key=type==='mobiliario'?'equipment':'materials';setAssigned(prev=>({...prev,[key]:prev[key].map(x=>x.id===updatedItem.id?updatedItem:x)}));toast.success('Detalles guardados');};
  if(loading) return <div className="ap-loading">Cargando…</div>;
  const filteredCats=categories.filter(c=>c.type===tab);
  const assignedList=assignedForTab(tab);
  return (
    <div className="ap-tab-content">
      {showImp&&<ImportarDePlanos projectId={projectId} onClose={()=>setShowImp(false)} onHecho={(r)=>{setShowImp(false);recargarAsignados();toast.success(`${r.anadidos||0} añadido${(r.anadidos||0)===1?'':'s'}${r.actualizados?` · ${r.actualizados} actualizado${r.actualizados===1?'':'s'}`:''}`);}}/>}
      {categoryId==null&&(<div style={{marginBottom:'1rem'}}><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setShowImp(true)}><Ruler size={13}/> Traer desde los planos</button><span style={{marginLeft:10,fontSize:'0.74rem',color:'rgba(255,255,255,0.45)'}}>Vuelca el equipamiento y los materiales medidos en Planos; luego los editas.</span></div>)}
      {categoryId==null&&(
        <div className="ap-field" style={{marginBottom:'1.25rem'}}>
          <label>Título de la sección <span className="ap-optional">(opcional — por defecto "Listados"; en un anteproyecto puedes poner "Selección orientativa")</span></label>
          <input className="ap-field-input" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Listados" style={{marginBottom:'0.75rem'}}/>
          <label>Introducción para el cliente <span className="ap-optional">(opcional — si la dejas vacía, se usa un texto genérico)</span></label>
          <textarea className="ap-diag-textarea" rows={3} value={intro} onChange={e=>setIntro(e.target.value)} placeholder="Aquí tienes el listado completo de materiales y equipamiento..."/>
          <div className="ap-diag-save-row" style={{marginTop:'0.5rem'}}>
            <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleSaveIntro} disabled={savingIntro}>{savingIntro?'Guardando…':'Guardar'}</button>
          </div>
        </div>
      )}
      <div className="ap-cat-tabs" style={{marginBottom:'1.25rem'}}>
        {types.map(t=>(<button key={t.id} className={`ap-cat-tab${tab===t.slug?' active':''}`} onClick={()=>setTab(t.slug)}>{t.name}</button>))}
      </div>
      {assignedList.length>0&&(<div style={{marginBottom:'1.25rem'}}><p style={{fontSize:'0.7rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.08em',color:'rgba(255,255,255,0.3)',marginBottom:'0.5rem'}}>{categoryId!=null?'Asignados a esta categoría':'Asignados a este proyecto'}</p><DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleAssignedDragEnd}><SortableContext items={assignedList.map(a=>a.id)} strategy={rectSortingStrategy}><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(210px,1fr))',gap:'0.8rem',padding:0}}>{assignedList.map(a=>(<SortableAssignedItem key={a.id} item={{...a,project_id:projectId}} type={tab==='material'?'material':'mobiliario'} onUnassign={unassign} onUpdate={handleItemUpdate} productos={products}/>))}</div></SortableContext></DndContext></div>)}
      {assignedList.length>0&&(<div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginBottom:'1rem'}}>
        <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" onClick={()=>descargarPdf(tab)}>📄 PDF para pedir presupuestos (esta sección)</button>
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>descargarPdf('todo')}>PDF de todo el listado</button>
        <span style={{fontSize:'0.72rem',color:'rgba(255,255,255,0.45)'}}>Con foto, color, especificaciones, enlace y huecos para precio y plazo.</span>
      </div>)}
      {assignedList.length>0&&<ExportarPorProveedor key={tab} projectId={projectId} tipo={tab} categoryId={categoryId} lineas={assigned}/>}
      {tab!=='material'&&<ProductoSuelto projectId={projectId} categoryType={tab} categoryId={categoryId} onCreado={(eq)=>setAssigned(prev=>({...prev,equipment:[eq,...prev.equipment]}))}/>}
      <p style={{fontSize:'0.7rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.08em',color:'rgba(255,255,255,0.3)',marginBottom:'0.75rem'}}>Tu catálogo</p>
      {filteredCats.length===0&&<p className="ap-empty-sm">No hay categorías en el catálogo todavía.</p>}
      <div className="ap-catalog-categories">{filteredCats.map(cat=>{const catProducts=products.filter(p=>p.category_id===cat.id);const isOpen=expandedCat===cat.id;return(<div key={cat.id} className="ap-catalog-cat"><div className="ap-catalog-cat-header"><button className="ap-catalog-cat-toggle" onClick={()=>setExpandedCat(isOpen?null:cat.id)}><span className="ap-catalog-cat-arrow">{isOpen?'▾':'▸'}</span><span className="ap-catalog-cat-name">{cat.name}</span><span className="ap-catalog-cat-count">{catProducts.length}</span></button></div>{isOpen&&(<div className="ap-catalog-products">{catProducts.length===0&&<p className="ap-empty-sm" style={{paddingLeft:'1rem'}}>Sin productos.</p>}{catProducts.map(p=>{const already=isAssigned(p.id,tab);return(<div key={p.id} className="ap-catalog-product">{p.photo_url&&<img src={p.photo_url} alt={p.name} className="ap-catalog-product-img"/>}<div className="ap-catalog-product-info"><span className="ap-catalog-product-name">{p.name}</span>{p.price!=null&&<span className="ap-catalog-product-price">{Number(p.price).toLocaleString('es-ES',{style:'currency',currency:'EUR'})}</span>}{p.link&&<a href={p.link} target="_blank" rel="noopener noreferrer" className="ap-catalog-product-link">Ver producto ↗</a>}</div><button className={`ap-btn ap-btn-sm ${already?'ap-btn-ghost':'ap-btn-primary'}`} onClick={()=>!already&&assign(p)} disabled={already} style={{flexShrink:0}}>{already?'✓':<Plus size={13}/>}</button></div>);})}</div>)}</div>);})}</div>
    </div>
  );
}

function TabTrabajosWeb({ project }) {
  const [published, setPublished] = useState(!!project.portfolio_published);
  const [slug, setSlug] = useState(project.portfolio_slug || '');
  const [category, setCategory] = useState(project.portfolio_category || '');
  const [beforeText, setBeforeText] = useState(project.portfolio_before_text || '');
  const [concept, setConcept] = useState(project.portfolio_concept || '');
  const [resultNotes, setResultNotes] = useState(project.portfolio_result_notes || '');
  const [resultText, setResultText] = useState(project.portfolio_result_text || '');
  const [videoUrl, setVideoUrl] = useState(project.testimonial_video_url || '');
  const [saving, setSaving] = useState(false);
  const [generatingBefore, setGeneratingBefore] = useState(false);
  const [generatingConcept, setGeneratingConcept] = useState(false);
  const [generatingResult, setGeneratingResult] = useState(false);
  const { toast } = useToast();

  const handleSave = async (extra = {}) => {
    setSaving(true);
    try {
      const payload = {
        portfolio_published: published,
        portfolio_category: category,
        portfolio_slug: slug || slugify(project.project_name),
        portfolio_before_text: beforeText,
        portfolio_concept: concept,
        portfolio_result_notes: resultNotes,
        portfolio_result_text: resultText,
        testimonial_video_url: videoUrl,
        ...extra,
      };
      const { data } = await api.put(`/client-projects/${project.id}`, payload);
      Object.assign(project, data.project);
      setSlug(data.project.portfolio_slug || '');
      toast.success('Guardado');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateBefore = async () => {
    setGeneratingBefore(true);
    try {
      const { data } = await api.post(`/client-projects/${project.id}/portfolio-before-ai`);
      setBeforeText(data.text || '');
      toast.success('Texto generado — revísalo antes de guardar');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al generar el texto');
    } finally {
      setGeneratingBefore(false);
    }
  };

  const handleGenerateConcept = async () => {
    setGeneratingConcept(true);
    try {
      const { data } = await api.post(`/client-projects/${project.id}/portfolio-concept-ai`);
      setConcept(data.concept || '');
      toast.success('Concepto generado — revísalo antes de guardar');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al generar el concepto');
    } finally {
      setGeneratingConcept(false);
    }
  };

  const handleGenerateResult = async () => {
    setGeneratingResult(true);
    try {
      await api.put(`/client-projects/${project.id}`, { portfolio_result_notes: resultNotes });
      const { data } = await api.post(`/client-projects/${project.id}/portfolio-result-ai`);
      setResultText(data.text || '');
      toast.success('Texto generado — revísalo antes de guardar');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al generar el texto');
    } finally {
      setGeneratingResult(false);
    }
  };

  const publicUrl = slug ? `https://www.ranusedesign.com/proyecto/${slug}` : '';

  return (
    <div className="ap-tab-content">
      <p className="ap-tab-desc">Publica este proyecto en la web pública de Trabajos, conectado con sus datos reales. La página cuenta la historia en tres partes — el antes, el moodboard/solución y el resultado — muy parecida a la del proyecto del cliente, pero sin presupuesto, archivos descargables ni listados de materiales y equipamientos. Nunca se muestran datos confidenciales del cliente.</p>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '1.25rem', cursor: 'pointer' }}>
        <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} />
        <span style={{ fontSize: '0.85rem', color: '#fff' }}>Publicar en Trabajos</span>
      </label>

      <div className="ap-field">
        <label>Categoría en la web</label>
        <select className="ap-select" value={category} onChange={e => setCategory(e.target.value)}><option value="">Automática (por el título)</option><option value="home">Home gym</option><option value="comercial">Gimnasio comercial</option><option value="otros">Otro proyecto</option></select>
      </div>

      <MetrosWeb id={project.id} />
      <PlanoWeb id={project.id} />

      <div className="ap-field">
        <label>URL del proyecto <span className="ap-optional">(se autogenera del nombre si lo dejas vacío)</span></label>
        <input className="ap-field-input" value={slug} onChange={e => setSlug(slugify(e.target.value))} placeholder={slugify(project.project_name)} />
        {publicUrl && <p style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>{publicUrl}</p>}
      </div>

      <div className="ap-field">
        <label>1. El antes <span className="ap-optional">(qué problema u objetivo había — la IA la escribe a partir de la descripción y notas del Programa de Necesidades)</span></label>
        <textarea className="ap-field-input" rows={4} value={beforeText} onChange={e => setBeforeText(e.target.value)} placeholder="Ej. Un garaje sin uso, con poca luz y ningún equipamiento, que el cliente quería convertir en una zona de entrenamiento funcional..." />
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleGenerateBefore} disabled={generatingBefore} style={{ marginTop: '0.4rem' }}>{generatingBefore ? 'Generando…' : '✨ Generar con IA'}</button>
      </div>

      <div className="ap-field">
        <label>2. Moodboard / Solución <span className="ap-optional">(la idea de diseño frente al antes — la IA tiene en cuenta la descripción del moodboard y su paleta de colores)</span></label>
        <textarea className="ap-field-input" rows={4} value={concept} onChange={e => setConcept(e.target.value)} placeholder="Ej. Un home gym pensado para entrenar fuerza sin renunciar al diseño..." />
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleGenerateConcept} disabled={generatingConcept} style={{ marginTop: '0.4rem' }}>{generatingConcept ? 'Generando…' : '✨ Generar con IA'}</button>
      </div>

      <div className="ap-field">
        <label>3. El resultado <span className="ap-optional">(qué se consiguió — escribe tus indicaciones y la IA redacta el texto a partir de ellas)</span></label>
        <textarea className="ap-field-input" rows={2} value={resultNotes} onChange={e => setResultNotes(e.target.value)} placeholder="Tus indicaciones para la IA, ej: Se ganó mucha luz natural, el cliente ahora entrena a diario sin salir de casa, quedó un acabado muy limpio..." />
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleGenerateResult} disabled={generatingResult || !resultNotes.trim()} style={{ marginTop: '0.4rem' }}>{generatingResult ? 'Generando…' : '✨ Generar con IA a partir de mis indicaciones'}</button>
        <textarea className="ap-field-input" rows={4} value={resultText} onChange={e => setResultText(e.target.value)} placeholder="Aquí aparecerá el texto generado — puedes editarlo a mano." style={{ marginTop: '0.5rem' }} />
      </div>

      <div className="ap-field">
        <label>Vídeo testimonio del cliente <span className="ap-optional">(URL de YouTube/Vimeo o enlace directo a un .mp4, opcional)</span></label>
        <input className="ap-field-input" value={videoUrl} onChange={e => setVideoUrl(e.target.value)} placeholder="https://..." />
      </div>

      <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={() => handleSave()} disabled={saving} style={{ marginTop: '0.5rem' }}>{saving ? 'Guardando…' : 'Guardar'}</button>
      {publicUrl && published && <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="ap-btn ap-btn-ghost ap-btn-sm" style={{ marginTop: '0.5rem', marginLeft: '0.5rem' }}>Ver en la web ↗</a>}

      <p className="ap-tab-desc" style={{ marginTop: '1.5rem' }}>Las fotos del "antes" son las del Programa de Necesidades. Las de "El resultado" son las que subas en la pestaña Resultado del proyecto — de renders al principio, a las fotos reales cuando esté ejecutado.</p>
    </div>
  );
}

function TabCategoriaTareas({ projectId, categoryId }) {
  const [tasks, setTasks] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [adding, setAdding] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    setLoading(true);
    Promise.all([api.get(`/tasks?project_id=${projectId}`), api.get('/employees')])
      .then(([t, emp]) => { setTasks(t.data.tasks || []); setEmployees(emp.data.employees || []); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectId]);

  const catTasks = tasks.filter(t => t.category_id === categoryId);

  const handleAdd = async () => {
    if (!title.trim()) return;
    setAdding(true);
    try {
      const { data } = await api.post('/tasks', { title, project_id: projectId, category_id: categoryId, assigned_to: assignedTo || null });
      setTasks(prev => [data.task, ...prev]);
      setTitle(''); setAssignedTo('');
    } catch { toast.error('Error al crear tarea'); } finally { setAdding(false); }
  };

  const toggleDone = async (task) => {
    try {
      const { data } = await api.put(`/tasks/${task.id}`, { done: !task.done });
      setTasks(prev => prev.map(t => t.id === task.id ? data.task : t));
    } catch {}
  };

  const reassign = async (task, employeeId) => {
    try {
      const { data } = await api.put(`/tasks/${task.id}`, { assigned_to: employeeId || null });
      setTasks(prev => prev.map(t => t.id === task.id ? data.task : t));
    } catch {}
  };

  const handleDelete = async (id) => {
    try { await api.delete(`/tasks/${id}`); setTasks(prev => prev.filter(t => t.id !== id)); } catch {}
  };

  if (loading) return <div className="ap-loading">Cargando…</div>;

  return (
    <div style={{ marginBottom: '1.5rem' }}>
      <p style={{ fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'rgba(255,255,255,0.3)', marginBottom: '0.5rem' }}>Tareas de esta categoría</p>
      <div className="ap-upload-row" style={{ marginBottom: '0.75rem' }}>
        <input className="ap-field-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Nueva tarea…" onKeyDown={e => e.key === 'Enter' && handleAdd()} />
        <select className="ap-select ap-select-sm" value={assignedTo} onChange={e => setAssignedTo(e.target.value)}>
          <option value="">Sin asignar</option>
          {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
        </select>
        <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAdd} disabled={adding || !title.trim()}><Plus size={13}/> Añadir</button>
      </div>
      {catTasks.length === 0 ? <p className="ap-empty-sm">Sin tareas en esta categoría todavía.</p> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          {catTasks.map(t => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 8, padding: '0.5rem 0.75rem' }}>
              <button onClick={() => toggleDone(t)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.done ? '#8bae8f' : 'rgba(255,255,255,0.3)', flexShrink: 0 }}>
                {t.done ? <CheckCircle size={15}/> : <Circle size={15}/>}
              </button>
              <span style={{ flex: 1, fontSize: '0.82rem', color: t.done ? 'rgba(255,255,255,0.35)' : '#fff', textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</span>
              <select className="ap-select ap-select-sm" style={{ maxWidth: 140 }} value={t.assigned_to || ''} onChange={e => reassign(t, e.target.value)}>
                <option value="">Sin asignar</option>
                {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
              </select>
              <button className="ap-btn-icon" onClick={() => handleDelete(t.id)}><Trash2 size={12}/></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SortableCategoryImage({ img, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: img.url });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, zIndex: isDragging ? 10 : undefined, position: 'relative' };
  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <img src={img.url} alt={img.name} style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 6, cursor: 'grab' }} />
      <button onClick={(e) => { e.stopPropagation(); onRemove(img.url); }} style={{ position: 'absolute', top: -4, right: -4, background: '#1a1a1a', border: 'none', borderRadius: '50%', width: 16, height: 16, color: '#fff', cursor: 'pointer', fontSize: 10, lineHeight: 1 }}>✕</button>
    </div>
  );
}

function CategoryItemEditor({ item, onUpdated, onDeleted }) {
  const [title, setTitle] = useState(item.title);
  const [bodyText, setBodyText] = useState(item.body_text || '');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const fileRef = useRef();
  const imgRef = useRef();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const patch = async (fields) => {
    try {
      const { data } = await api.put(`/categories/items/${item.id}`, fields);
      onUpdated(data.item);
    } catch {}
  };

  const addLink = () => {
    if (!linkUrl.trim()) return;
    patch({ links: [...(item.links || []), { url: linkUrl.trim(), label: linkLabel.trim() || linkUrl.trim() }] });
    setLinkUrl(''); setLinkLabel('');
  };
  const removeLink = (i) => patch({ links: (item.links || []).filter((_, idx) => idx !== i) });

  const uploadDocFile = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const form = new FormData(); form.append('file', file);
    try {
      const { data } = await api.post(`/categories/items/${item.id}/file`, form);
      onUpdated(data.item);
    } catch {}
  };

  const uploadImages = async (e) => {
    const files = e.target.files; if (!files?.length) return;
    const form = new FormData(); Array.from(files).forEach(f => form.append('images', f));
    try {
      const { data } = await api.post(`/categories/items/${item.id}/images`, form);
      onUpdated(data.item);
      if (imgRef.current) imgRef.current.value = '';
    } catch {}
  };

  const removeImage = (url) => patch({ remove_image_url: url });
  const handleImagesDragEnd = (event) => {
    const { active, over } = event; if (!active || !over || active.id === over.id) return;
    const images = item.images || [];
    const oldIndex = images.findIndex(i => i.url === active.id);
    const newIndex = images.findIndex(i => i.url === over.id);
    const newImages = arrayMove(images, oldIndex, newIndex);
    onUpdated({ ...item, images: newImages });
    patch({ images: newImages });
  };

  const handleDelete = async () => {
    try { await api.delete(`/categories/items/${item.id}`); onDeleted(item.id); } catch {}
  };

  return (
    <div className="ap-doc-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '0.5rem', padding: '0.75rem' }}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <span className="ap-doc-type" style={{ background: 'rgba(186,175,165,0.12)', color: '#baafa5' }}>{item.type === 'documento' ? 'Documento' : 'Bloque'}</span>
        <input className="ap-field-input" value={title} onChange={e => setTitle(e.target.value)} onBlur={() => title !== item.title && title.trim() && patch({ title })} style={{ flex: 1, fontWeight: 600 }} />
        <button className="ap-btn-icon" onClick={handleDelete}><Trash2 size={13} /></button>
      </div>

      {item.type === 'documento' ? (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {item.file_url ? <a href={item.file_url} target="_blank" rel="noopener noreferrer" className="ap-doc-name">Ver archivo</a> : <span className="ap-empty-sm">Sin archivo</span>}
          <label className="ap-btn ap-btn-ghost ap-btn-sm ap-upload-label">{item.file_url ? 'Reemplazar' : 'Subir archivo'}<input ref={fileRef} type="file" accept="image/*,application/pdf" onChange={uploadDocFile} style={{ display: 'none' }} /></label>
        </div>
      ) : (
        <>
          <textarea className="ap-field-input" value={bodyText} onChange={e => setBodyText(e.target.value)} onBlur={() => bodyText !== (item.body_text || '') && patch({ body_text: bodyText })} rows={2} placeholder="Explicación para el cliente..." />

          {item.images?.length > 0 && (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleImagesDragEnd}>
              <SortableContext items={item.images.map(img => img.url)} strategy={rectSortingStrategy}>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {item.images.map((img) => (
                    <SortableCategoryImage key={img.url} img={img} onRemove={removeImage} />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
          <label className="ap-btn ap-btn-ghost ap-btn-sm ap-upload-label" style={{ alignSelf: 'flex-start' }}>+ Imágenes<input ref={imgRef} type="file" accept="image/*" multiple onChange={uploadImages} style={{ display: 'none' }} /></label>

          {item.links?.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              {item.links.map((l, i) => (
                <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.78rem' }}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" style={{ color: '#baafa5', flex: 1 }}>{l.label}</a>
                  <button className="ap-btn-icon" onClick={() => removeLink(i)}><X size={11} /></button>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <input className="ap-field-input" style={{ flex: 1 }} value={linkLabel} onChange={e => setLinkLabel(e.target.value)} placeholder="Texto del enlace" />
            <input className="ap-field-input" style={{ flex: 1 }} value={linkUrl} onChange={e => setLinkUrl(e.target.value)} placeholder="https://..." />
            <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={addLink}>+ Enlace</button>
          </div>
        </>
      )}
    </div>
  );
}

function TabCategorias({ projectId }) {
  const [categories, setCategories] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplate, setNewTemplate] = useState('');
  const [addingItemType, setAddingItemType] = useState(null);
  const [itemTitle, setItemTitle] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileRef = useRef();

  const load = () => {
    Promise.all([
      api.get(`/categories/project/${projectId}`),
      api.get('/categories/templates'),
    ]).then(([catsRes, tplRes]) => {
      const cats = catsRes.data.categories || [];
      setCategories(cats);
      setTemplates(tplRes.data.templates || []);
      setActiveId(prev => (prev && cats.some(c => c.id === prev)) ? prev : (cats[0]?.id ?? null));
    }).catch(() => {}).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [projectId]);

  const active = categories.find(c => c.id === activeId);

  const handleAddCategory = async () => {
    if (!newName.trim()) return;
    try {
      const { data } = await api.post('/categories', { project_id: projectId, name: newName.trim(), template_id: newTemplate || undefined });
      setCategories(prev => [...prev, { ...data.category, items: [] }]);
      setActiveId(data.category.id);
      setNewName(''); setNewTemplate(''); setAdding(false);
    } catch {}
  };

  const handleRename = async (name) => {
    if (!active || !name.trim() || name === active.name) return;
    try {
      const { data } = await api.put(`/categories/${active.id}`, { name: name.trim() });
      setCategories(prev => prev.map(c => c.id === active.id ? { ...c, name: data.category.name } : c));
    } catch {}
  };

  const handleLabelChange = async (field, value) => {
    if (!active) return;
    try {
      const { data } = await api.put(`/categories/${active.id}`, { [field]: value });
      setCategories(prev => prev.map(c => c.id === active.id ? { ...c, [field]: data.category[field] } : c));
    } catch {}
  };

  const handleDeleteCategory = async () => {
    if (!active) return;
    try {
      await api.delete(`/categories/${active.id}`);
      const remaining = categories.filter(c => c.id !== active.id);
      setCategories(remaining);
      setActiveId(remaining[0]?.id ?? null);
    } catch {} finally { setConfirmDelete(false); }
  };

  const move = async (dir) => {
    const idx = categories.findIndex(c => c.id === activeId);
    const swap = idx + dir;
    if (swap < 0 || swap >= categories.length) return;
    const reordered = [...categories];
    [reordered[idx], reordered[swap]] = [reordered[swap], reordered[idx]];
    setCategories(reordered);
    try { await api.put('/categories/reorder', { project_id: projectId, ids: reordered.map(c => c.id) }); } catch {}
  };

  const handleAddItem = async () => {
    if (!active || !itemTitle.trim()) return;
    try {
      const form = new FormData();
      form.append('type', addingItemType);
      form.append('title', itemTitle.trim());
      if (addingItemType === 'documento') {
        form.append('code', itemCode.trim());
        if (fileRef.current?.files?.[0]) form.append('file', fileRef.current.files[0]);
      } else {
        form.append('body_text', '');
        form.append('links', '[]');
      }
      const { data } = await api.post(`/categories/${active.id}/items`, form);
      setCategories(prev => prev.map(c => c.id === active.id ? { ...c, items: [...c.items, data.item] } : c));
      setItemTitle(''); setItemCode(''); setAddingItemType(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch {}
  };

  const updateItemInState = (item) => {
    setCategories(prev => prev.map(c => c.id === active.id ? { ...c, items: c.items.map(i => i.id === item.id ? item : i) } : c));
  };
  const removeItemFromState = (itemId) => {
    setCategories(prev => prev.map(c => c.id === active.id ? { ...c, items: c.items.filter(i => i.id !== itemId) } : c));
  };

  if (loading) return <div className="ap-loading">Cargando…</div>;

  return (
    <div className="ap-tab-content">
      <div className="ap-cat-tabs" style={{ marginBottom: '1rem', flexWrap: 'wrap' }}>
        {categories.map(c => (
          <button key={c.id} className={`ap-cat-tab${activeId === c.id ? ' active' : ''}`} onClick={() => setActiveId(c.id)}>{c.name}</button>
        ))}
        <button className="ap-cat-tab" onClick={() => setAdding(v => !v)} style={{ color: '#8bae8f' }}>+ Categoría</button>
      </div>

      {adding && (
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="ap-select" value={newTemplate} onChange={e => { const id = e.target.value; setNewTemplate(id); const t = templates.find(tp => tp.id === id); if (t) setNewName(t.name); }} style={{ maxWidth: 220 }}>
            <option value="">Nombre libre…</option>
            {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <input className="ap-field-input" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nombre de la categoría" />
          <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAddCategory} disabled={!newName.trim()}>Crear</button>
        </div>
      )}

      {!active ? (
        <div className="ap-empty"><p>Este proyecto no tiene categorías todavía. Añade la primera.</p></div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem' }}>
            <input className="ap-field-input" defaultValue={active.name} key={active.id} onBlur={e => handleRename(e.target.value)} style={{ fontWeight: 600, maxWidth: 280 }} />
            <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => move(-1)}><ChevronUp size={13} /></button>
            <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => move(1)}><ChevronDown size={13} /></button>
            <button className="ap-btn ap-btn-danger ap-btn-sm" onClick={() => setConfirmDelete(true)}><Trash2 size={13} /> Borrar categoría</button>
          </div>

          <div className="ap-field" style={{ marginBottom: '1.25rem' }}>
            <label>Descripción para el cliente <span className="ap-optional">(opcional)</span></label>
            <textarea className="ap-field-input" rows={2} defaultValue={active.intro_text || ''} key={`intro-${active.id}`} placeholder="Explica en un par de líneas qué encontrará el cliente en esta categoría..." onBlur={e => handleLabelChange('intro_text', e.target.value)} />
          </div>

          <TabCategoriaTareas projectId={projectId} categoryId={active.id} />

          <p className="ap-tab-desc">Apartados de esta categoría: documentos descargables o bloques con texto, imágenes y enlaces.</p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1rem' }}>
            {active.items.length === 0 && <p className="ap-empty-sm">Sin apartados todavía.</p>}
            {active.items.map(item => (
              <CategoryItemEditor key={item.id} item={item} onUpdated={updateItemInState} onDeleted={removeItemFromState} />
            ))}
          </div>

          {addingItemType ? (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', background: 'rgba(255,255,255,0.03)', padding: '0.75rem', borderRadius: 8 }}>
              {addingItemType === 'documento' && <input className="ap-field-input" style={{ maxWidth: 110 }} value={itemCode} onChange={e => setItemCode(e.target.value)} placeholder="Código (opc.)" />}
              <input className="ap-field-input" value={itemTitle} onChange={e => setItemTitle(e.target.value)} placeholder="Título del apartado" style={{ flex: 1, minWidth: 160 }} />
              {addingItemType === 'documento' && <input ref={fileRef} type="file" accept="image/*,application/pdf" />}
              <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAddItem} disabled={!itemTitle.trim()}>Guardar</button>
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setAddingItemType(null)}>Cancelar</button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setAddingItemType('documento')}><Plus size={13} /> Subir documento</button>
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setAddingItemType('bloque')}><Plus size={13} /> Crear bloque</button>
            </div>
          )}

          <p className="ap-tab-desc" style={{ marginTop: '1.5rem' }}>Catálogo de materiales y mobiliario de esta categoría. El título de cada listado es el que verá el cliente — ponle el nombre que quieras.</p>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
            <div className="ap-field" style={{ flex: 1, minWidth: 200 }}>
              <label>Título del listado de materiales</label>
              <input className="ap-field-input" defaultValue={active.materials_label || ''} key={`ml-${active.id}`} placeholder="Materiales" onBlur={e => handleLabelChange('materials_label', e.target.value)} />
            </div>
            <div className="ap-field" style={{ flex: 1, minWidth: 200 }}>
              <label>Título del listado de mobiliario/equipamiento</label>
              <input className="ap-field-input" defaultValue={active.equipment_label || ''} key={`el-${active.id}`} placeholder="Mobiliario y equipamiento" onBlur={e => handleLabelChange('equipment_label', e.target.value)} />
            </div>
          </div>
          <TabAsignaciones projectId={projectId} categoryId={active.id} />
        </>
      )}

      {confirmDelete && <ConfirmDialog message={`¿Borrar la categoría "${active?.name}" y todo su contenido? Esta acción no se puede deshacer.`} onConfirm={handleDeleteCategory} onCancel={() => setConfirmDelete(false)} />}
    </div>
  );
}

function TabPortada({ project, onUpdated }) {
  const [uploading, setUploading] = useState(false);
  const [coverUrl, setCoverUrl] = useState(project.cover_image_url || null);
  const [memoriaIntro, setMemoriaIntro] = useState(project.memoria_intro || '');
  const [savingMemoria, setSavingMemoria] = useState(false);
  const fileRef = useRef();
  const { toast } = useToast();

  const handleSaveMemoria = async () => {
    setSavingMemoria(true);
    try {
      await api.put(`/client-projects/${project.id}`, { memoria_intro: memoriaIntro });
      project.memoria_intro = memoriaIntro;
      toast.success('Planteamiento guardado');
    } catch { toast.error('Error al guardar'); } finally { setSavingMemoria(false); }
  };

  const handleUpload = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.post(`/client-projects/${project.id}/cover`, form);
      setCoverUrl(data.cover_image_url);
      onUpdated?.(data.cover_image_url);
      toast.success('Portada guardada');
    } catch {
      toast.error('Error al subir la portada');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRemove = async () => {
    try {
      await api.put(`/client-projects/${project.id}`, { cover_image_url: '' });
      setCoverUrl(null);
      onUpdated?.(null);
      toast.success('Portada eliminada');
    } catch { toast.error('Error al eliminar la portada'); }
  };

  return (
    <div className="ap-tab-content">
      <p className="ap-tab-desc">Imagen grande que verá el cliente arriba de todo en su página de proyecto.</p>
      {coverUrl ? (
        <div style={{ marginBottom: '1rem' }}>
          <img src={coverUrl} alt="Portada" style={{ width: '100%', maxWidth: 480, borderRadius: 10, display: 'block' }} />
        </div>
      ) : (
        <div className="ap-empty" style={{ marginBottom: '1rem' }}><p>Este proyecto no tiene portada todavía.</p></div>
      )}
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <label className="ap-btn ap-btn-primary ap-btn-sm ap-upload-label">{uploading ? 'Subiendo…' : <><Plus size={13} /> {coverUrl ? 'Reemplazar portada' : 'Subir portada'}</>}<input ref={fileRef} type="file" accept="image/*" onChange={handleUpload} disabled={uploading} style={{ display: 'none' }} /></label>
        {coverUrl && <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleRemove}><Trash2 size={13} /> Quitar</button>}
      </div>

      <div className="ap-field" style={{ marginTop: '1.75rem' }}>
        <label>Planteamiento y justificación del proyecto <span className="ap-optional">(sale en la Memoria PDF — explica por qué se plantea cada solución; solo interno, el cliente no lo ve en su página)</span></label>
        <textarea className="ap-field-input" rows={6} value={memoriaIntro} onChange={e => setMemoriaIntro(e.target.value)} placeholder="Ej. El cliente parte de un garaje de 6×4 m que quiere convertir en zona de fuerza sin perder el uso del portón. Se plantea un rack a pared para liberar suelo, suelo técnico de 20 mm por el impacto de las cargas, e iluminación cenital en dos líneas para trabajar sin sombras..." />
        <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleSaveMemoria} disabled={savingMemoria} style={{ marginTop: '0.5rem' }}>{savingMemoria ? 'Guardando…' : 'Guardar planteamiento'}</button>
      </div>
    </div>
  );
}

function QuestionField({ question, value, onChange, catalogProducts, references }) {
  switch (question.question_type) {
    case 'si_no':
      return (
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {['Sí', 'No'].map(opt => (
            <button key={opt} type="button" className={`ap-btn ap-btn-sm ${value === opt ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => onChange(opt)}>{opt}</button>
          ))}
        </div>
      );
    case 'opcion_unica':
      return (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {(question.options || []).map(opt => (
            <button key={opt} type="button" className={`ap-btn ap-btn-sm ${value === opt ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => onChange(opt)}>{opt}</button>
          ))}
        </div>
      );
    case 'opcion_multiple': {
      const arr = Array.isArray(value) ? value : [];
      const toggle = (opt) => onChange(arr.includes(opt) ? arr.filter(o => o !== opt) : [...arr, opt]);
      return (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {(question.options || []).map(opt => (
            <button key={opt} type="button" className={`ap-btn ap-btn-sm ${arr.includes(opt) ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => toggle(opt)}>{opt}</button>
          ))}
        </div>
      );
    }
    case 'numero':
      return <input type="number" className="ap-field-input" style={{ maxWidth: 160 }} value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : parseFloat(e.target.value))} />;
    case 'texto_largo':
      return <textarea className="ap-field-input" rows={3} value={value || ''} onChange={e => onChange(e.target.value)} />;
    case 'catalogo_productos': {
      const arr = Array.isArray(value) ? value : [];
      const toggle = (id) => onChange(arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id]);
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', maxHeight: 260, overflowY: 'auto', padding: '0.5rem', background: 'rgba(255,255,255,0.03)', borderRadius: 8 }}>
          {catalogProducts.length === 0 && <p className="ap-empty-sm">Sin productos en el catálogo todavía.</p>}
          {catalogProducts.map(p => {
            const selected = arr.includes(p.id);
            return (
              <button key={p.id} type="button" onClick={() => toggle(p.id)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 84, border: selected ? '2px solid #baafa5' : '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: 4, background: selected ? 'rgba(186,175,165,0.12)' : 'transparent', cursor: 'pointer' }}>
                {p.photo_url ? <img src={p.photo_url} alt={p.name} style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 6 }} /> : <div style={{ width: 60, height: 60, borderRadius: 6, background: 'rgba(255,255,255,0.06)' }} />}
                <span style={{ fontSize: '0.62rem', color: '#fff', textAlign: 'center', marginTop: 4, lineHeight: 1.2 }}>{p.name}</span>
              </button>
            );
          })}
        </div>
      );
    }
    case 'estilo_imagenes': {
      const arr = Array.isArray(value) ? value : [];
      const toggle = (id) => onChange(arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id]);
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', maxHeight: 260, overflowY: 'auto', padding: '0.5rem', background: 'rgba(255,255,255,0.03)', borderRadius: 8 }}>
          {references.length === 0 && <p className="ap-empty-sm">Sin referencias todavía (añádelas en la sección Referencias).</p>}
          {references.map(r => {
            const selected = arr.includes(r.id);
            return (
              <button key={r.id} type="button" onClick={() => toggle(r.id)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 84, border: selected ? '2px solid #baafa5' : '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: 4, background: selected ? 'rgba(186,175,165,0.12)' : 'transparent', cursor: 'pointer' }}>
                {r.image_url ? <img src={r.image_url} alt={r.title} style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 6 }} /> : <div style={{ width: 60, height: 60, borderRadius: 6, background: 'rgba(255,255,255,0.06)' }} />}
                <span style={{ fontSize: '0.62rem', color: '#fff', textAlign: 'center', marginTop: 4, lineHeight: 1.2 }}>{r.title}</span>
              </button>
            );
          })}
        </div>
      );
    }
    default:
      return <input className="ap-field-input" value={value || ''} onChange={e => onChange(e.target.value)} />;
  }
}

function TabNecesidades({ projectId }) {
  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [answersDraft, setAnswersDraft] = useState({});
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [references, setReferences] = useState([]);
  const [saving, setSaving] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [filledByName, setFilledByName] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [clientSummary, setClientSummary] = useState('');
  const [brief, setBrief] = useState('');
  const [newSpace, setNewSpace] = useState({ space_name: '', largo: '', ancho: '', alto: '', notes: '' });
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingPlano, setUploadingPlano] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [generatingFill, setGeneratingFill] = useState(false);
  const [photoZoom, setPhotoZoom] = useState(null);
  const photoRef = useRef();
  const planoRef = useRef();
  const { toast } = useToast();

  const load = () => {
    Promise.all([
      api.get(`/needs-form/project/${projectId}`),
      api.get('/catalog/products'),
      api.get('/references'),
    ]).then(([bundleRes, prodRes, refRes]) => {
      setBundle(bundleRes.data);
      setCatalogProducts(prodRes.data.products || []);
      setReferences(refRes.data.references || []);
      const draft = {};
      (bundleRes.data.answers || []).forEach(a => { draft[a.question_id] = a.answer_value; });
      setAnswersDraft(draft);
      setFilledByName(bundleRes.data.form?.filled_by_name || '');
      setAdminNotes(bundleRes.data.form?.admin_notes || '');
      setClientSummary(bundleRes.data.form?.client_summary || '');
      setBrief(bundleRes.data.form?.brief || '');
    }).catch(() => toast.error('Error al cargar el programa de necesidades')).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [projectId]);

  const handleSave = async (asComercial) => {
    setSaving(true);
    try {
      const answers = Object.entries(answersDraft).map(([question_id, answer_value]) => ({ question_id, answer_value }));
      await api.put(`/needs-form/project/${projectId}`, {
        answers,
        filled_by_role: asComercial ? 'comercial' : bundle.form.filled_by_role,
        filled_by_name: asComercial ? (filledByName || 'Comercial') : bundle.form.filled_by_name,
        status: asComercial ? 'enviado' : bundle.form.status,
      });
      toast.success('Guardado');
      load();
    } catch { toast.error('Error al guardar'); } finally { setSaving(false); }
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await api.put(`/needs-form/project/${projectId}`, { admin_notes: adminNotes, client_summary: clientSummary, brief });
      toast.success('Guardado');
    } catch { toast.error('Error al guardar notas'); } finally { setSavingNotes(false); }
  };

  const handleAddMeasurement = async () => {
    if (!newSpace.space_name.trim()) return;
    try {
      const { data } = await api.post(`/needs-form/project/${projectId}/measurements`, newSpace);
      setBundle(prev => ({ ...prev, measurements: [...prev.measurements, data.measurement] }));
      setNewSpace({ space_name: '', largo: '', ancho: '', alto: '', notes: '' });
    } catch { toast.error('Error al añadir medición'); }
  };

  const handleDeleteMeasurement = async (id) => {
    try {
      await api.delete(`/needs-form/project/${projectId}/measurements/${id}`);
      setBundle(prev => ({ ...prev, measurements: prev.measurements.filter(m => m.id !== id) }));
    } catch {}
  };

  const uploadPhotoFile = async (file) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.post(`/needs-form/project/${projectId}/photos`, form);
      setBundle(prev => ({ ...prev, photos: [...prev.photos, data.photo] }));
    } catch (err) { toast.error(err.response?.data?.error || 'Error al subir foto'); } finally { setUploadingPhoto(false); }
  };

  // Varias fotos a la vez: se suben una detrás de otra (sin pisarse)
  const handleUploadPhoto = async (e) => {
    const files = [...(e.target.files || [])]; if (!files.length) return;
    for (const f of files) await uploadPhotoFile(f);
    if (photoRef.current) photoRef.current.value = '';
  };

  useEffect(() => {
    const onPaste = (e) => {
      const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      uploadPhotoFile(item.getAsFile());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [projectId]);

  const handleDeletePhoto = async (id) => {
    try {
      await api.delete(`/needs-form/project/${projectId}/photos/${id}`);
      setBundle(prev => ({ ...prev, photos: prev.photos.filter(p => p.id !== id) }));
    } catch {}
  };

  const handleUploadPlano = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploadingPlano(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.post(`/needs-form/project/${projectId}/measurement-plan`, form);
      setBundle(prev => ({ ...prev, form: data.form }));
    } catch { toast.error('Error al subir el plano'); } finally { setUploadingPlano(false); if (planoRef.current) planoRef.current.value = ''; }
  };

  const handleDeletePlano = async () => {
    try {
      const { data } = await api.delete(`/needs-form/project/${projectId}/measurement-plan`);
      setBundle(prev => ({ ...prev, form: data.form }));
    } catch { toast.error('Error al eliminar el plano'); }
  };

  const handleGenerateSummary = async () => {
    setGeneratingSummary(true);
    try {
      const { data } = await api.post(`/needs-form/project/${projectId}/ai-summary`);
      setClientSummary(data.client_summary || '');
      setBundle(prev => ({ ...prev, form: data.form }));
      toast.success('Resumen generado — revísalo antes de que lo vea el cliente');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al generar el resumen');
    } finally { setGeneratingSummary(false); }
  };

  const handleGenerateFill = async () => {
    setGeneratingFill(true);
    try {
      await api.put(`/needs-form/project/${projectId}`, { admin_notes: adminNotes, client_summary: clientSummary, brief });
      const { data } = await api.post(`/needs-form/project/${projectId}/ai-fill`);
      setBundle(data);
      const draft = {};
      (data.answers || []).forEach(a => { draft[a.question_id] = a.answer_value; });
      setAnswersDraft(draft);
      toast.success(data.filled_count ? `IA rellenó ${data.filled_count} pregunta${data.filled_count === 1 ? '' : 's'} — revísalas antes de guardar` : 'La IA no encontró nada nuevo que rellenar con la descripción actual');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al rellenar con IA');
    } finally { setGeneratingFill(false); }
  };

  if (loading || !bundle) return <div className="ap-loading">Cargando…</div>;

  const sections = [];
  bundle.questions.forEach(q => {
    let sec = sections.find(s => s.name === (q.section || 'General'));
    if (!sec) { sec = { name: q.section || 'General', qs: [] }; sections.push(sec); }
    sec.qs.push(q);
  });

  return (
    <div className="ap-tab-content">
      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
        <span className="ap-doc-type" style={{ background: bundle.form.status === 'enviado' ? 'rgba(139,174,143,0.15)' : 'rgba(255,255,255,0.08)', color: bundle.form.status === 'enviado' ? '#8bae8f' : '#aaa' }}>
          {bundle.form.status === 'enviado' ? 'Enviado' : 'Borrador'}
        </span>
        {bundle.form.filled_by_name && <span style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)' }}>Rellenado por {bundle.form.filled_by_name} ({bundle.form.filled_by_role})</span>}
        <a href={`${import.meta.env.VITE_API_URL || 'http://localhost:3001/api'}/needs-form/project/${projectId}/pdf?token=`} onClick={async (e) => {
          e.preventDefault();
          try {
            const base = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
            const token = localStorage.getItem('admin_token');
            const res = await fetch(`${base}/needs-form/project/${projectId}/pdf`, { headers: { Authorization: `Bearer ${token}` } });
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = url; a.download = 'programa-necesidades.pdf'; a.click(); URL.revokeObjectURL(url);
          } catch {}
        }} className="ap-btn ap-btn-ghost ap-btn-sm"><Download size={13} /> PDF</a>
      </div>

      <div className="ap-field" style={{ marginBottom: '1.25rem' }}>
        <label>Descripción libre del proyecto <span className="ap-optional">(si no rellenas el formulario de abajo, escribe aquí directamente lo que sepas del proyecto — la IA usa esto también para el resumen)</span></label>
        <textarea className="ap-field-input" rows={5} value={brief} onChange={e => setBrief(e.target.value)} placeholder="Ej. Garaje de 6×4 m, quiere zona de fuerza con rack y suelo técnico, presupuesto ajustado, mantener el portón operativo. Le gusta el estilo negro industrial. Va con prisa para tenerlo en 2 meses..." />
        <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleGenerateFill} disabled={generatingFill || !brief.trim()} style={{ marginTop: '0.4rem' }}>
          {generatingFill ? 'Rellenando…' : '✨ Rellenar/mejorar formulario con IA'}
        </button>
        {!brief.trim() && <span className="ap-field-hint" style={{ marginLeft: '0.5rem' }}>Escribe antes la descripción de arriba</span>}
      </div>

      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
        <div className="ap-field" style={{ flex: 1, minWidth: 260 }}>
          <label>Notas internas <span className="ap-optional">(solo tú las ves, nunca el cliente)</span></label>
          <textarea className="ap-field-input" rows={3} value={adminNotes} onChange={e => setAdminNotes(e.target.value)} placeholder="Ej. Solo quiere redistribuir para meter un tatami y cambiar la iluminación, el resto se mantiene..." />
        </div>
        <div className="ap-field" style={{ flex: 1, minWidth: 260 }}>
          <label>Resumen para el cliente <span className="ap-optional">(esto es lo único que verá el cliente, en vez de todas las respuestas)</span></label>
          <textarea className="ap-field-input" rows={3} value={clientSummary} onChange={e => setClientSummary(e.target.value)} placeholder="Ej. Hemos entendido que quieres transformar el espacio en una zona de tatami, con nueva iluminación..." />
          <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleGenerateSummary} disabled={generatingSummary} style={{ marginTop: '0.4rem' }}>
            {generatingSummary ? 'Generando…' : '✨ Generar resumen con IA'}
          </button>
        </div>
      </div>
      <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleSaveNotes} disabled={savingNotes} style={{ marginBottom: '1.5rem' }}>{savingNotes ? 'Guardando…' : 'Guardar notas y resumen'}</button>

      <p className="ap-tab-desc">Mediciones y fotos del estado actual — puedes subirlas tú o el cliente desde su página.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '0.75rem' }}>
        {bundle.measurements.map(m => (
          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(255,255,255,0.03)', borderRadius: 8, padding: '0.5rem 0.75rem' }}>
            <span style={{ flex: 1, fontSize: '0.82rem', color: '#fff' }}>{m.space_name}</span>
            <span style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)' }}>{[m.largo, m.ancho, m.alto].filter(v => v != null).length ? `${m.largo ?? '—'} × ${m.ancho ?? '—'} × ${m.alto ?? '—'} m` : ''}</span>
            <button className="ap-btn-icon" onClick={() => handleDeleteMeasurement(m.id)}><Trash2 size={12} /></button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
        <input className="ap-field-input" style={{ flex: 1, minWidth: 120 }} placeholder="Espacio (ej. Garaje)" value={newSpace.space_name} onChange={e => setNewSpace(s => ({ ...s, space_name: e.target.value }))} />
        <input className="ap-field-input" style={{ width: 70 }} placeholder="Largo" value={newSpace.largo} onChange={e => setNewSpace(s => ({ ...s, largo: e.target.value }))} />
        <input className="ap-field-input" style={{ width: 70 }} placeholder="Ancho" value={newSpace.ancho} onChange={e => setNewSpace(s => ({ ...s, ancho: e.target.value }))} />
        <input className="ap-field-input" style={{ width: 70 }} placeholder="Alto" value={newSpace.alto} onChange={e => setNewSpace(s => ({ ...s, alto: e.target.value }))} />
        <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAddMeasurement}><Plus size={13} /> Añadir</button>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        {bundle.photos.map(p => (
          <div key={p.id} style={{ position: 'relative' }}>
            <img src={p.url} alt="" onClick={() => setPhotoZoom(p.url)} style={{ width: 70, height: 70, objectFit: 'cover', borderRadius: 6, cursor: 'zoom-in' }} />
            <button onClick={() => handleDeletePhoto(p.id)} style={{ position: 'absolute', top: -4, right: -4, background: '#1a1a1a', border: 'none', borderRadius: '50%', width: 16, height: 16, color: '#fff', cursor: 'pointer', fontSize: 10 }}>✕</button>
          </div>
        ))}
      </div>
      {photoZoom && (
        <div onClick={() => setPhotoZoom(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem', cursor: 'zoom-out' }}>
          <button onClick={() => setPhotoZoom(null)} style={{ position: 'absolute', top: 20, right: 24, background: 'none', border: 'none', color: '#fff', fontSize: 24, cursor: 'pointer' }}>✕</button>
          <img src={photoZoom} alt="" onClick={e => e.stopPropagation()} style={{ maxWidth: '92vw', maxHeight: '88vh', objectFit: 'contain', borderRadius: 8 }} />
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1.5rem' }}>
        <label className="ap-btn ap-btn-ghost ap-btn-sm ap-upload-label" style={{ display: 'inline-flex' }}>{uploadingPhoto ? 'Subiendo…' : <><Plus size={13} /> Añadir fotos</>}<input ref={photoRef} type="file" accept="image/*,.heic,.heif" multiple onChange={handleUploadPhoto} disabled={uploadingPhoto} style={{ display: 'none' }} /></label>
        <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.3)' }}>o pega con Ctrl+V</span>
      </div>

      <p className="ap-tab-desc" style={{ marginTop: '0.5rem' }}>Plano de medición <span className="ap-optional">(PDF o imagen del plano acotado del espacio — lo ve también el cliente)</span></p>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
        {bundle.form.measurement_plan_url ? (
          <>
            <a href={bundle.form.measurement_plan_url} target="_blank" rel="noopener noreferrer" className="ap-btn ap-btn-ghost ap-btn-sm"><Download size={13} /> Ver plano</a>
            <button className="ap-btn-icon" onClick={handleDeletePlano}><Trash2 size={12} /></button>
          </>
        ) : (
          <label className="ap-btn ap-btn-ghost ap-btn-sm ap-upload-label" style={{ display: 'inline-flex' }}>{uploadingPlano ? 'Subiendo…' : <><Plus size={13} /> Subir plano</>}<input ref={planoRef} type="file" accept="image/*,application/pdf" onChange={handleUploadPlano} disabled={uploadingPlano} style={{ display: 'none' }} /></label>
        )}
      </div>

      <p className="ap-tab-desc" style={{ marginTop: '0.5rem' }}>Formulario del programa de necesidades — rellénalo tú como comercial, o pide al cliente que lo haga desde su página.</p>

      {sections.map(sec => (
        <div key={sec.name} style={{ marginBottom: '1.5rem' }}>
          <p style={{ fontSize: '0.72rem', fontWeight: 600, color: '#baafa5', marginBottom: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{sec.name}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {sec.qs.map(q => (
              <div key={q.id}>
                <p style={{ fontSize: '0.82rem', color: '#fff', marginBottom: '0.4rem' }}>{q.question_text}</p>
                <QuestionField question={q} value={answersDraft[q.id]} onChange={(v) => setAnswersDraft(prev => ({ ...prev, [q.id]: v }))} catalogProducts={catalogProducts} references={references} />
              </div>
            ))}
          </div>
        </div>
      ))}

      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="ap-field-input" style={{ maxWidth: 200 }} placeholder="Tu nombre (comercial)" value={filledByName} onChange={e => setFilledByName(e.target.value)} />
        <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => handleSave(false)} disabled={saving}>Guardar borrador</button>
        <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={() => handleSave(true)} disabled={saving}>Guardar y marcar enviado</button>
      </div>
    </div>
  );
}

function ProjectManagerModal({ project, onClose }) {
  const [tab, setTab] = useState('resumen');
  const [descargandoMemoria, setDescargandoMemoria] = useState(false);

  const handleMemoria = async () => {
    setDescargandoMemoria(true);
    try {
      const base = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
      const token = localStorage.getItem('admin_token');
      const res = await fetch(`${base}/memoria/${project.id}/pdf`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `memoria-${(project.project_name || 'proyecto').replace(/\s+/g, '-')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {} finally { setDescargandoMemoria(false); }
  };

  const handlePdfMateriales = async () => {
    try {
      const base = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
      const token = localStorage.getItem('admin_token');
      const res = await fetch(`${base}/client-projects/${project.id}/pdf-materiales`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `materiales-${project.client_name}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {}
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-mgr-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-mgr-head">
          <div className="ap-mgr-id">
            {project.cover_image_url
              ? <img className="ap-mgr-cover" src={project.cover_image_url} alt="" />
              : <div className="ap-mgr-cover ap-mgr-cover-ph">{String(project.client_name || '?').slice(0, 1).toUpperCase()}</div>}
            <div>
              <h2 className="ap-mgr-title">{project.client_name}</h2>
              <p className="ap-mgr-sub">{project.project_name} · <span className="ap-code-val" style={{fontSize:'0.85rem'}}>{project.access_code}</span></p>
            </div>
          </div>
          <div style={{display:'flex', gap:'0.5rem', alignItems:'center'}}>
            <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleMemoria} disabled={descargandoMemoria}>
              <Download size={13}/> {descargandoMemoria ? 'Generando…' : 'Memoria PDF'}
            </button>
            <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handlePdfMateriales}>
              <Download size={13}/> PDF materiales
            </button>
            <button className="ap-modal-close" onClick={onClose}><X size={16}/></button>
          </div>
        </div>
        <div className="ap-mgr-tabs">{MGR_TABS.map(t=>(<button key={t.id} className={`ap-mgr-tab${tab===t.id?' active':''}`} title={t.soloSinHistoria?'Solo se muestra al cliente en proyectos SIN historia':undefined} style={t.soloSinHistoria&&project.tipo_proyecto?{opacity:0.5}:undefined} onClick={()=>setTab(t.id)}>{t.label}</button>))}</div>
        <div className="ap-mgr-body">
          {tab==='resumen'&&<ResumenProyecto project={project} onIr={setTab}/>}
          {tab==='resumen'&&<div style={{marginTop:'1rem'}}><CobrosPanel proyectoId={project.id}/></div>}
          {tab!=='resumen'&&<GuiaProyecto/>}
          {tab==='portada'&&<TabPortada project={project} onUpdated={(url)=>{project.cover_image_url=url;}}/>}
          {tab==='fases'&&<TabCategorias projectId={project.id}/>}
          {tab==='necesidades'&&<TabNecesidades projectId={project.id}/>}
          {tab==='moodboard'&&<><TabMoodboard projectId={project.id}/><EstiloMoodboard projectId={project.id}/></>}
          {tab==='renders'&&<TabRenders projectId={project.id}/>}
          {tab==='documentos'&&<TabDocumentos projectId={project.id}/>}
          {tab==='facturas'&&<TabFacturas projectId={project.id}/>}
          {tab==='tours'&&<TabTour projectId={project.id}/>}
          {tab==='notas'&&<TabNotas projectId={project.id}/>}
          {tab==='catalogo'&&<TabAsignaciones projectId={project.id} listadosIntro={project.listados_intro_text} listadosTitle={project.listados_title} onIntroUpdated={(v,t)=>{project.listados_intro_text=v;project.listados_title=t;}}/>}
          {tab==='historia'&&<TabHistoria project={project} irATab={setTab}/>}
          {tab==='agente'&&<AgenteProyecto project={project}/>}
          {tab==='promptsrender'&&<RenderPrompts project={project}/>}
          {tab==='medicion'&&<MedicionProyecto project={project}/>}
          {tab==='trabajos'&&<TabTrabajosWeb project={project}/>}
        </div>
      </div>
    </div>
  );
}

function PublicarTrabajoModal({ project, onClose }) {
  const [cover, setCover] = useState(project.cover_image_url || '');
  const [uploading, setUploading] = useState(false);
  const { toast } = useToast();
  const onFile = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploading(true);
    try {
      const form = new FormData(); form.append('file', file);
      const { data } = await api.post(`/client-projects/${project.id}/cover`, form);
      setCover(data.cover_image_url); project.cover_image_url = data.cover_image_url;
      toast.success('Portada guardada');
    } catch { toast.error('Error al subir la portada'); } finally { setUploading(false); e.target.value = ''; }
  };
  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 720, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="ap-modal-head"><h2>Publicar en la web · {project.project_name}</h2><button className="ap-modal-close" onClick={onClose}><X size={16} /></button></div>
        <div style={{ padding: '0 1.25rem 1.25rem' }}>
          <div className="ap-field">
            <label>Portada <span className="ap-optional">(la foto que sale en la web y en el carrusel)</span></label>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              {cover ? <img src={cover} alt="" style={{ width: 120, height: 150, objectFit: 'cover', borderRadius: 10 }} /> : <div style={{ width: 120, height: 150, borderRadius: 10, background: 'rgba(255,255,255,0.06)', display: 'grid', placeItems: 'center', fontSize: 12, color: 'rgba(255,255,255,0.4)' }}>Sin portada</div>}
              <label className="ap-btn ap-btn-ghost ap-btn-sm" style={{ cursor: 'pointer' }}>{uploading ? 'Subiendo…' : (cover ? 'Cambiar portada' : 'Subir portada')}<input type="file" accept="image/*" onChange={onFile} style={{ display: 'none' }} /></label>
            </div>
          </div>
          <TabTrabajosWeb project={project} />
        </div>
      </div>
    </div>
  );
}

function ElegirProyectoPublicarModal({ projects, onPick, onClose }) {
  const [q, setQ] = useState('');
  const list = projects.filter(p => !p.portfolio_published && (p.project_name || '').toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520, maxHeight: '85vh', overflowY: 'auto' }}>
        <div className="ap-modal-head"><h2>¿Qué proyecto publicas?</h2><button className="ap-modal-close" onClick={onClose}><X size={16} /></button></div>
        <div style={{ padding: '0 1.25rem 1.25rem' }}>
          <input className="ap-field-input" placeholder="Buscar proyecto…" value={q} onChange={e => setQ(e.target.value)} autoFocus />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
            {list.length === 0 && <p className="ap-empty-sm">No hay proyectos sin publicar{q ? ' con ese nombre' : ''}.</p>}
            {list.map(p => (
              <button key={p.id} className="ap-btn ap-btn-ghost" style={{ justifyContent: 'flex-start', gap: 12 }} onClick={() => onPick(p)}>
                {p.cover_image_url ? <img src={p.cover_image_url} alt="" style={{ width: 36, height: 44, objectFit: 'cover', borderRadius: 6 }} /> : <span style={{ width: 36, height: 44, borderRadius: 6, background: 'rgba(255,255,255,0.06)' }} />}
                <span>{p.project_name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionTrabajos() {
  const [projects,setProjects]=useState([]); const [savedProjects,setSavedProjects]=useState([]); const [loading,setLoading]=useState(true); const [saving,setSaving]=useState(false); const [modal,setModal]=useState(null); const [confirmId,setConfirmId]=useState(null); const [brokenCovers,setBrokenCovers]=useState({}); const [candidates,setCandidates]=useState([]); const [picker,setPicker]=useState(false); const [publishing,setPublishing]=useState(null);
  const {toasts,toast,remove}=useToast();
  const loadCandidates=async()=>{try{const{data}=await api.get('/client-projects/portfolio/candidates');setCandidates(data.projects||[]);return data.projects||[];}catch{return [];}};
  const openPublish=async(id)=>{const list=candidates.length?candidates:await loadCandidates();const p=list.find(x=>x.id===id);if(p)setPublishing(p);};
  const unpublish=async(id)=>{try{await api.put(`/client-projects/${id}`,{portfolio_published:false});toast.success('Quitado de la web');loadProjects();loadCandidates();}catch{toast.error('No se pudo quitar');}};
  const loadProjects=async()=>{try{const{data}=await api.get('/client-projects/public/portfolio');const list=data.projects||[];setProjects(list);setSavedProjects(list);}catch{}finally{setLoading(false);}};
  useEffect(()=>{loadProjects();loadCandidates();},[]);
  const isDirty=projects.length===savedProjects.length&&projects.some((p,i)=>savedProjects[i]?.id!==p.id);
  const handleDelete=async()=>{try{await api.delete(`/portfolio/${confirmId}`);setProjects(prev=>prev.filter(p=>p.id!==confirmId));setSavedProjects(prev=>prev.filter(p=>p.id!==confirmId));toast.success('Proyecto eliminado correctamente');}catch{toast.error('Error al eliminar el proyecto');}finally{setConfirmId(null);}};
  const handleMove=(index,direction)=>{const swapIndex=index+direction;if(swapIndex<0||swapIndex>=projects.length)return;const updated=[...projects];[updated[index],updated[swapIndex]]=[updated[swapIndex],updated[index]];setProjects(updated);};
  const handleSaveOrder=async()=>{setSaving(true);try{await api.put('/client-projects/portfolio/reorder',{items:projects.map(p=>({id:p.id,type:p.type}))});setSavedProjects(projects);toast.success('Orden guardado correctamente');}catch{toast.error('Error al guardar el orden');}finally{setSaving(false);}};
  const handleDiscardOrder=()=>{setProjects(savedProjects);toast.success('Cambios descartados');};
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      <div className="ap-section-head"><div><h1>Trabajos</h1><p>Lo que se ve en la web. Pulsa «Publicar un proyecto», elige uno de tus proyectos y rellena su ficha. Ordénalos con las flechas.</p></div><div style={{display:'flex',gap:'0.5rem',alignItems:'center',flexWrap:'wrap'}}>{isDirty&&(<><button className="ap-btn ap-btn-ghost" onClick={handleDiscardOrder} disabled={saving}><X size={14}/> Descartar</button><button className="ap-btn ap-btn-primary" onClick={handleSaveOrder} disabled={saving}><Save size={14}/> {saving?'Guardando...':'Guardar orden'}</button></>)}<button className="ap-btn ap-btn-primary" onClick={async()=>{if(!candidates.length)await loadCandidates();setPicker(true);}}><Plus size={15}/> Publicar un proyecto</button><button className="ap-btn ap-btn-ghost" onClick={()=>setModal('new')}><Plus size={15}/> Trabajo suelto</button></div></div>
      {loading?<div className="ap-loading">Cargando proyectos...</div>:projects.length===0?<div className="ap-empty"><p>No hay proyectos todavía.</p></div>:(
        <><p className="ap-order-hint">Usa ↑↓ para cambiar el orden.{isDirty&&<span style={{color:'#f5b748',marginLeft:'0.5rem'}}>Tienes cambios sin guardar.</span>}</p>
        <div className="ap-projects-grid">{projects.map((p,i)=>{const validCover=p.cover_url&&!p.cover_url.startsWith('blob:')&&!brokenCovers[p.id];const fallback=p.images?.find(u=>u&&!u.startsWith('blob:'));const src=validCover?p.cover_url:fallback;const isLinked=p.type==='linked';return(<div key={p.id} className={`ap-project-card${i<3?' is-featured':''}`}><div className="ap-project-img">{src?<img src={src} alt={p.title} onError={()=>setBrokenCovers(prev=>({...prev,[p.id]:true}))}/>:<div className="ap-project-no-img">Sin imagen</div>}{p.images?.length>0&&<span className="ap-project-count">{p.images.length} fotos</span>}{isLinked&&<span className="ap-featured-badge" style={{background:'rgba(186,175,165,0.25)'}}>Proyecto conectado</span>}{i<3&&<span className="ap-featured-badge">En inicio</span>}</div><div className="ap-project-info"><h3>{p.title}</h3>{p.description&&<p>{p.description}</p>}<span className="ap-project-slug">/{p.slug}</span></div><div className="ap-project-actions"><div className="ap-order-btns"><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>handleMove(i,-1)} disabled={i===0}><ChevronUp size={14}/></button><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>handleMove(i,1)} disabled={i===projects.length-1}><ChevronDown size={14}/></button></div>{isLinked?(<><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>openPublish(p.id)}><Pencil size={13}/> Editar</button><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>unpublish(p.id)}>Quitar de la web</button></>):(<><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setModal(p)}><Pencil size={13}/> Editar</button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={()=>setConfirmId(p.id)}><Trash2 size={13}/></button></>)}</div></div>);})}</div></>
      )}
      {picker&&<ElegirProyectoPublicarModal projects={candidates} onClose={()=>setPicker(false)} onPick={(p)=>{setPicker(false);setPublishing(p);}}/>}
      {publishing&&<PublicarTrabajoModal project={publishing} onClose={()=>{setPublishing(null);loadProjects();loadCandidates();}}/>}
      {modal&&<ProjectModal project={modal==='new'?null:modal} onClose={()=>setModal(null)} onSaved={()=>{setModal(null);loadProjects();toast.success('Proyecto guardado correctamente');}}/>}
      {confirmId&&<ConfirmDialog message="¿Eliminar este proyecto? Esta acción no se puede deshacer." onConfirm={handleDelete} onCancel={()=>setConfirmId(null)}/>}
    </div>
  );
}

const PAGE_SIZE_PROYECTOS=6;

function AccesosPlanoProyecto({ projectId, planos }) {
  const [planoId, setPlanoId] = useState('');
  const plano = planos?.find(p => p.id === planoId) || planos?.[0];
  if (!plano) return null;

  return (
    <div className="ap-cp-planos">
      {planos.length > 1 && (
        <select className="ap-select" aria-label="Plano del proyecto" value={plano.id} onChange={e => setPlanoId(e.target.value)}>
          {planos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
      )}
      <a className="ap-btn ap-btn-ghost ap-btn-sm" href={enlacePlanosEditor({ projectId, abrir: plano.id })} target="_blank" rel="noopener noreferrer"><Ruler size={13} /> Planos</a>
      <a className="ap-btn ap-btn-ghost ap-btn-sm" href={'/planos/3d/' + encodeURIComponent(plano.id)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> 3D</a>
    </div>
  );
}

function SectionProyectos() {
  const [projects,setProjects]=useState([]); const [loading,setLoading]=useState(true); const [modal,setModal]=useState(null); const [confirmId,setConfirmId]=useState(null); const [manageProject,setManageProject]=useState(null); const [page,setPage]=useState(1); const [verProyectoVenta,setVerProyectoVenta]=useState(null); const [statusTab,setStatusTab]=useState('en_marcha'); const [elegirVentas,setElegirVentas]=useState(null);
  const {toasts,toast,remove}=useToast();
  const [planosPorProyecto, setPlanosPorProyecto] = useState({});
  const loadProjects=async()=>{try{const{data}=await api.get('/client-projects');setProjects(data.projects||[]);}catch{}finally{setLoading(false);}};
  useEffect(()=>{loadProjects();},[]);
  useEffect(() => {
    let vigente = 0;
    const cargarPlanos = () => {
      const consulta = ++vigente;
      api.get('/medicion/dashboard').then(({ data }) => {
        if (consulta !== vigente) return;
        const grupos = {};
        for (const plano of data.planos || []) {
          if (plano.project_id) (grupos[plano.project_id] ||= []).push(plano);
        }
        setPlanosPorProyecto(grupos);
      }).catch(() => {});
    };
    cargarPlanos();
    window.addEventListener('focus', cargarPlanos);
    return () => { vigente++; window.removeEventListener('focus', cargarPlanos); };
  }, []);
  const abrirRelacion=async(p)=>{
    try{
      const{data}=await api.get('/ventas',{params:{client_project_id:p.id}});
      const ventas=data.ventas||[];
      if(ventas.length===0)toast.error('Este proyecto todavía no tiene ninguna venta enlazada');
      else if(ventas.length===1)setVerProyectoVenta(ventas[0].id);
      else setElegirVentas({proyecto:p,ventas});
    }catch{toast.error('Error al buscar las ventas del proyecto');}
  };
  const handleDelete=async()=>{try{await api.delete(`/client-projects/${confirmId}`);setProjects(prev=>prev.filter(p=>p.id!==confirmId));toast.success('Proyecto eliminado');}catch{toast.error('Error al eliminar el proyecto');}finally{setConfirmId(null);}};
  const copyCode=(code)=>{navigator.clipboard.writeText(code);toast.success('Código copiado');};
  const copyLink=(code)=>{const url=`${window.location.origin}/mi-proyecto?code=${code}`;navigator.clipboard.writeText(url);toast.success('Enlace copiado');};
  const filteredProjects=statusTab==='todos'?projects:projects.filter(p=>(p.status||'en_marcha')===statusTab);
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      <div className="ap-section-head"><div><h1>Proyectos</h1><p>Genera proyectos con códigos de acceso para tus clientes.</p></div><button className="ap-btn ap-btn-primary" onClick={()=>setModal('new')}><Plus size={15}/> Generar proyecto</button></div>
      <div className="ap-cat-tabs" style={{marginBottom:'1.25rem'}}>
        {['en_marcha','finalizado','archivado','todos'].map(t=>(<button key={t} className={`ap-cat-tab${statusTab===t?' active':''}`} onClick={()=>{setStatusTab(t);setPage(1);}}>{t==='todos'?'Todos':PROJECT_STATUS_LABELS[t]} <span style={{opacity:0.5,fontSize:'0.75em'}}>({t==='todos'?projects.length:projects.filter(p=>(p.status||'en_marcha')===t).length})</span></button>))}
      </div>
      {loading?<div className="ap-loading">Cargando proyectos...</div>:filteredProjects.length===0?<div className="ap-empty"><p>No hay proyectos en este estado.</p></div>:(
        <><div className="ap-cp-grid">{filteredProjects.slice((page-1)*PAGE_SIZE_PROYECTOS,page*PAGE_SIZE_PROYECTOS).map(p=>(<div key={p.id} className="ap-cp-card"><div className="ap-cp-header"><div className="ap-cp-names"><h3 className="ap-cp-client">{p.client_name}</h3><p className="ap-cp-name">{p.project_name}</p></div><div style={{display:'flex',gap:4,flexDirection:'column',alignItems:'flex-end'}}><span className={`ap-urgency-badge ap-urgency--${p.urgency}`}>{p.urgency}</span>{(p.status||'en_marcha')!=='en_marcha'&&<span className="ap-urgency-badge ap-urgency--baja">{PROJECT_STATUS_LABELS[p.status]}</span>}</div></div><div className="ap-cp-phase-row"><div className="ap-cp-dots">{[0,1,2,3,4,5,6].map(n=>(<div key={n} className={`ap-phase-dot${n<=p.phase?' active':''}`} title={PHASE_LABELS[n]}/>))}</div><span className="ap-phase-label">{PHASE_LABELS[p.phase]}</span></div><div className="ap-cp-code-row"><span className="ap-code-val">{p.access_code}</span><button className="ap-btn-icon" onClick={()=>copyCode(p.access_code)}><Copy size={13}/></button></div><div className="ap-cp-link-row"><span className="ap-cp-link-text">/mi-proyecto?code={p.access_code}</span><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>copyLink(p.access_code)}><Copy size={12}/> Copiar enlace</button></div>{p.client_email&&<p className="ap-cp-email">{p.client_email}</p>}<AccesosPlanoProyecto projectId={p.id} planos={planosPorProyecto[p.id]}/><div className="ap-project-actions">{<button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>abrirRelacion(p)}>Ver relación completa</button>}<button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setManageProject(p)}><Settings size={13}/> Gestionar</button><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setModal(p)}><Pencil size={13}/> Editar</button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={()=>setConfirmId(p.id)}><Trash2 size={13}/></button></div></div>))}</div><Pagination page={page} total={filteredProjects.length} pageSize={PAGE_SIZE_PROYECTOS} onPage={setPage}/></>
      )}
      {modal&&<ClientProjectModal project={modal==='new'?null:modal} onClose={()=>setModal(null)} onSaved={(saved)=>{if(modal==='new')setProjects(prev=>[saved,...prev]);else setProjects(prev=>prev.map(p=>p.id===saved.id?saved:p));setModal(null);toast.success('Proyecto guardado correctamente');}}/>}
      {confirmId&&<ConfirmDialog message="¿Eliminar este proyecto? El código de acceso quedará inválido." onConfirm={handleDelete} onCancel={()=>setConfirmId(null)}/>}
      {manageProject&&<ProjectManagerModal project={manageProject} onClose={()=>setManageProject(null)}/>}
      {verProyectoVenta&&<ProyectoCompletoModal ventaId={verProyectoVenta} onClose={()=>setVerProyectoVenta(null)}/>}
      {elegirVentas&&(
        <div className="ap-modal-overlay" onClick={()=>setElegirVentas(null)}>
          <div className="ap-modal" onClick={e=>e.stopPropagation()} style={{maxWidth:420}}>
            <div className="ap-modal-head"><h2>Elige una venta</h2><button className="ap-modal-close" onClick={()=>setElegirVentas(null)}><X size={16}/></button></div>
            <div style={{padding:'0 1.25rem 1.25rem',display:'flex',flexDirection:'column',gap:6}}>
              <p style={{fontSize:12,color:'rgba(255,255,255,0.5)',margin:0}}>{elegirVentas.proyecto.project_name} tiene {elegirVentas.ventas.length} ventas enlazadas:</p>
              {elegirVentas.ventas.map(v=>(
                <button key={v.id} className="ap-btn ap-btn-ghost ap-btn-sm" style={{justifyContent:'flex-start'}} onClick={()=>{setVerProyectoVenta(v.id);setElegirVentas(null);}}>{v.nombre}</button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const ETIQUETAS_PERMISOS = {
  dashboard: 'Dashboard', trabajos: 'Trabajos', leads: 'Leads', resumen_anual: 'Resumen del año (dinero y comisiones)',
  proyectos: 'Proyectos', clientes: 'Clientes',
  catalogo: 'Catálogo', referencias: 'Referencias', recursos: 'Recursos', contactos: 'Proveedores',
  ventas: 'Ventas', finanzas: 'Finanzas', asistente: 'Asistente IA', presupuestos: 'Presupuestos (solo los suyos)',
  estudio_video: 'Estudio de vídeo', redes: 'Departamento de redes', imagenes_ia: 'Chat de imágenes IA',
};
const PERMISOS_CONFIGURABLES = Object.keys(ETIQUETAS_PERMISOS);
// Qué secciones del menú abre cada casilla (se muestra en el editor de roles)
const PERMISOS_ABRE = {
  dashboard: 'Dashboard (ahora el menú solo se lo enseña al administrador superior)',
  trabajos: 'Trabajos',
  leads: 'Métricas, Asistente Setter, Mi Agenda',
  resumen_anual: 'Resumen del año: beneficio, márgenes y lo que se lleva cada uno (solo dirección)',
  proyectos: 'Proyectos y Planos',
  clientes: 'Clientes',
  catalogo: 'Catálogo',
  referencias: 'Referencias',
  recursos: 'Recursos',
  contactos: 'Proveedores',
  ventas: 'Ventas, Asistente IA, Relación de obra',
  finanzas: 'Finanzas, Asistente Finanzas, Relación de obra',
  asistente: 'Solo el Asistente IA (presupuestos y crear productos del catálogo), sin abrir Ventas',
  estudio_video: 'Estudio de vídeo: subir voces o brutos, elegir recursos de Drive y música, y editar vídeos con IA',
  redes: 'Departamento de redes: guiones, ideas, análisis de Instagram, nicho y plan de contenido',
  imagenes_ia: 'Chat de imágenes IA: crear y retocar imágenes con la IA, guardarlas en la galería y enviarlas a un proyecto (sin abrir Proyectos)',
  presupuestos: 'Presupuestos: solo ve y edita los que crea esa persona (la numeración es la misma). Para trabajar bien también necesita Proyectos y Catálogo',
};
// Roles listos para usar: rellenan el nombre y las casillas, que luego se pueden cambiar
const PLANTILLAS_ROL = [
  { n: 'Redes sociales', p: ['redes', 'estudio_video', 'imagenes_ia'] },
  { n: 'Diseñador', p: ['proyectos', 'catalogo', 'referencias', 'recursos', 'imagenes_ia', 'clientes'] },
  { n: 'Comercial', p: ['leads', 'clientes', 'proyectos', 'presupuestos', 'catalogo', 'ventas'] },
];
const SIEMPRE_ABIERTAS = 'Todos los roles ven siempre: Inicio, Mi día y Mis Comisiones. Solo el administrador superior ve: Pedidos, Tareas, Empleados, Roles y Ajustes (no se pueden dar a un rol).';

function useRoles() {
  const [roles,setRoles]=useState([]); const [loadingRoles,setLoadingRoles]=useState(true);
  useEffect(()=>{api.get('/roles').then(r=>setRoles(r.data.roles||[])).catch(()=>{}).finally(()=>setLoadingRoles(false));},[]);
  return {roles,setRoles,loadingRoles};
}

function EmpleadoModal({ employee, onClose, onSaved }) {
  const isEdit = !!employee;
  const {roles,loadingRoles}=useRoles();
  const [name,setName]=useState(employee?.name||''); const [email,setEmail]=useState(employee?.email||''); const [password,setPassword]=useState(''); const [roleId,setRoleId]=useState(employee?.role_id||''); const [loading,setLoading]=useState(false); const [error,setError]=useState('');
  const handleSubmit=async(e)=>{e.preventDefault();setError('');setLoading(true);try{if(isEdit){const{data}=await api.put(`/employees/${employee.id}`,{name,role_id:roleId||null});onSaved(data.employee,true);}else{const{data}=await api.post('/employees',{name,email,password,role_id:roleId||null});onSaved(data.employee,false);}}catch(err){setError(err.response?.data?.error||`Error al ${isEdit?'guardar':'crear'} el empleado`);}finally{setLoading(false);}};
  return (<div className="ap-modal-overlay" onClick={onClose}><div className="ap-modal" onClick={e=>e.stopPropagation()}><div className="ap-modal-head"><h2>{isEdit?'Editar empleado':'Nuevo empleado'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div><form onSubmit={handleSubmit} className="ap-modal-form"><div className="ap-field"><label>Nombre *</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Carlos Rodríguez" required/></div><div className="ap-field"><label>Email *</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="carlos@ranusedesign.com" required disabled={isEdit}/></div>{!isEdit&&<div className="ap-field"><label>Contraseña *</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mínimo 6 caracteres" required minLength={6}/></div>}<div className="ap-field"><label>Categoría / rol</label><select className="ap-select" value={roleId} onChange={e=>setRoleId(e.target.value)} disabled={loadingRoles}><option value="">Sin categoría (sin acceso extra)</option>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><span className="ap-field-hint">Define qué puede ver este empleado. Gestiona las categorías desde "Roles".</span></div>{error&&<p className="ap-error">{error}</p>}<div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={loading}>{loading?'Guardando...':isEdit?'Guardar cambios':'Crear empleado'}</button></div></form></div></div>);
}

const PAGE_SIZE_EMPLEADOS=8;

function SectionEmpleados() {
  const {user}=useAdminAuth(); const isSuper=user?.role==='admin_superior'; const [employees,setEmployees]=useState([]); const [loading,setLoading]=useState(true); const [modal,setModal]=useState(null); const [confirmId,setConfirmId]=useState(null); const [page,setPage]=useState(1); const [visiblePass,setVisiblePass]=useState({});
  const {toasts,toast,remove}=useToast();
  const loadEmployees=async()=>{try{const{data}=await api.get('/employees');setEmployees(data.employees||[]);}catch{}finally{setLoading(false);}};
  useEffect(()=>{loadEmployees();},[]);
  const handleDelete=async()=>{const emp=employees.find(e=>e.id===confirmId);if(emp?.is_admin_profile){toast.error('No puedes eliminar tu propio perfil');setConfirmId(null);return;}try{await api.delete(`/employees/${confirmId}`);setEmployees(prev=>prev.filter(e=>e.id!==confirmId));toast.success('Empleado eliminado');}catch{toast.error('Error al eliminar el empleado');}finally{setConfirmId(null);}};
  const togglePass=(id)=>setVisiblePass(prev=>({...prev,[id]:!prev[id]}));
  const handleSaved=(emp,isEdit)=>{if(isEdit){setEmployees(prev=>prev.map(e=>e.id===emp.id?emp:e));toast.success('Empleado actualizado');}else{setEmployees(prev=>[emp,...prev]);toast.success('Empleado creado correctamente');}setModal(null);};
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      <div className="ap-section-head"><div><h1>Empleados</h1><p>Gestiona el equipo y la categoría de cada uno.</p></div><button className="ap-btn ap-btn-primary" onClick={()=>setModal('new')}><Plus size={15}/> Añadir empleado</button></div>
      {loading?<div className="ap-loading">Cargando empleados…</div>:employees.length===0?<div className="ap-empty"><p>No hay empleados todavía.</p></div>:(
        <><div className="ap-emp-list">{employees.slice((page-1)*PAGE_SIZE_EMPLEADOS,page*PAGE_SIZE_EMPLEADOS).map(e=>(<div key={e.id} className={`ap-emp-row${e.is_admin_profile?' ap-emp-row--admin':''}`}><div className="ap-emp-avatar" style={e.is_admin_profile?{background:'rgba(186,175,165,0.2)',color:'#baafa5'}:{}}>{e.name.charAt(0).toUpperCase()}</div><div className="ap-emp-info"><span className="ap-emp-name">{e.name}{e.is_admin_profile&&<span className="ap-emp-badge">Admin</span>}</span><span className="ap-emp-email">{e.email}</span>{!e.is_admin_profile&&(<span className="ap-emp-perms-row">{e.employee_roles?.name?<span className="ap-perm-tag">{e.employee_roles.name}</span>:<span className="ap-perm-tag ap-perm-tag--none">Sin categoría</span>}</span>)}{isSuper&&!e.is_admin_profile&&e.plain_password&&(<span className="ap-emp-pass-row"><span className="ap-emp-pass-val">{visiblePass[e.id]?e.plain_password:'••••••••'}</span><button className="ap-btn-icon ap-emp-pass-eye" onClick={()=>togglePass(e.id)}>{visiblePass[e.id]?<EyeOff size={12}/>:<Eye size={12}/>}</button></span>)}</div><span className={`ap-emp-status${e.active?' active':''}`}>{e.active?'Activo':'Inactivo'}</span>{!e.is_admin_profile&&(<div className="ap-emp-actions"><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setModal(e)}><Pencil size={13}/></button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={()=>setConfirmId(e.id)}><Trash2 size={13}/></button></div>)}</div>))}</div><Pagination page={page} total={employees.length} pageSize={PAGE_SIZE_EMPLEADOS} onPage={setPage}/></>
      )}
      {modal&&<EmpleadoModal employee={modal==='new'?null:modal} onClose={()=>setModal(null)} onSaved={handleSaved}/>}
      {confirmId&&<ConfirmDialog message="¿Eliminar este empleado? Perderá el acceso al panel." onConfirm={handleDelete} onCancel={()=>setConfirmId(null)}/>}
    </div>
  );
}

function RoleModal({ role, onClose, onSaved }) {
  const isEdit = !!role;
  const [name,setName]=useState(role?.name||''); const [permissions,setPermissions]=useState(()=>{const base={};PERMISOS_CONFIGURABLES.forEach(k=>{base[k]=role?.permissions?.[k]===true;});return base;}); const [loading,setLoading]=useState(false); const [error,setError]=useState('');
  const togglePerm=(key)=>setPermissions(prev=>({...prev,[key]:!prev[key]}));
  const handleSubmit=async(e)=>{e.preventDefault();if(!name.trim())return;setError('');setLoading(true);try{let data;if(isEdit){({data}=await api.put(`/roles/${role.id}`,{name,permissions}));onSaved(data.role,true);}else{({data}=await api.post('/roles',{name,permissions}));onSaved(data.role,false);}}catch(err){setError(err.response?.data?.error||`Error al ${isEdit?'guardar':'crear'} el rol`);}finally{setLoading(false);}};
  return (<div className="ap-modal-overlay" onClick={onClose}><div className="ap-modal" onClick={e=>e.stopPropagation()}><div className="ap-modal-head"><h2>{isEdit?'Editar rol':'Nuevo rol'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div><form onSubmit={handleSubmit} className="ap-modal-form">{!isEdit&&<div className="ap-field"><label>Empezar desde una plantilla</label><div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{PLANTILLAS_ROL.map(p=>(<button type="button" key={p.n} className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>{setName(p.n);setPermissions(()=>{const b={};PERMISOS_CONFIGURABLES.forEach(k=>{b[k]=p.p.includes(k);});return b;});}}>{p.n}</button>))}</div></div>}<div className="ap-field"><label>Nombre del rol *</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Comercial, Diseñador, Marketing..." required autoFocus/></div><div className="ap-field"><label>Secciones visibles</label><div className="ap-perms-list">{PERMISOS_CONFIGURABLES.map(key=>(<label key={key} className="ap-perm-item"><input type="checkbox" checked={permissions[key]} onChange={()=>togglePerm(key)}/><span><strong>{ETIQUETAS_PERMISOS[key]}</strong>{PERMISOS_ABRE[key]&&<small style={{display:'block',opacity:0.55,fontSize:'0.72rem',marginTop:2}}>Abre: {PERMISOS_ABRE[key]}</small>}</span></label>))}</div><p style={{fontSize:'0.72rem',opacity:0.55,marginTop:8}}>{SIEMPRE_ABIERTAS}</p></div>{error&&<p className="ap-error">{error}</p>}<div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={loading||!name.trim()}>{loading?'Guardando...':isEdit?'Guardar cambios':'Crear rol'}</button></div></form></div></div>);
}

function SectionRoles() {
  const [roles,setRoles]=useState([]); const [loading,setLoading]=useState(true); const [modal,setModal]=useState(null); const [confirm,setConfirm]=useState(null);
  const {toasts,toast,remove}=useToast();
  const loadRoles=async()=>{try{const{data}=await api.get('/roles');setRoles(data.roles||[]);}catch{}finally{setLoading(false);}};
  useEffect(()=>{loadRoles();},[]);
  const handleSaved=(role,isEdit)=>{setRoles(prev=>isEdit?prev.map(r=>r.id===role.id?role:r):[...prev,role]);toast.success(isEdit?'Rol actualizado':'Rol creado');setModal(null);};
  const handleDelete=(id)=>{setConfirm({message:'¿Eliminar este rol? Los empleados que lo tengan asignado se quedarán sin categoría (no se borran).',onConfirm:async()=>{try{await api.delete(`/roles/${id}`);setRoles(prev=>prev.filter(r=>r.id!==id));toast.success('Rol eliminado');}catch{toast.error('Error al eliminar');}setConfirm(null);},onCancel:()=>setConfirm(null)});};
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      {confirm&&<ConfirmDialog {...confirm}/>}
      {modal&&<RoleModal role={modal==='new'?null:modal} onClose={()=>setModal(null)} onSaved={handleSaved}/>}
      <div className="ap-section-head"><div><h1>Roles</h1><p>Crea categorías (Comercial, Diseñador...) y decide qué secciones ve cada una.</p></div><button className="ap-btn ap-btn-primary" onClick={()=>setModal('new')}><Plus size={15}/> Nuevo rol</button></div>
      {loading?<div className="ap-loading">Cargando roles…</div>:roles.length===0?<div className="ap-empty"><p>No hay roles todavía. Crea el primero (por ejemplo, "Comercial").</p></div>:(
        <div className="ap-role-grid">{roles.map(role=>{const active=PERMISOS_CONFIGURABLES.filter(k=>role.permissions?.[k]);return(<div key={role.id} className="ap-role-card"><div className="ap-role-card-head"><h3>{role.name}</h3><div className="ap-role-card-actions"><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setModal(role)}><Pencil size={12}/></button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={()=>handleDelete(role.id)}><Trash2 size={12}/></button></div></div>{active.length===0?<p className="ap-role-empty">Sin secciones activadas.</p>:(<div className="ap-role-perms">{active.map(k=><span key={k} className="ap-perm-tag">{ETIQUETAS_PERMISOS[k]}</span>)}</div>)}</div>);})}</div>
      )}
    </div>
  );
}

function EditClientModal({client,onClose,onSaved}){
  const [name,setName]=useState(client.name||'');
  const [email,setEmail]=useState(client.email||'');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const handleSubmit=async(e)=>{
    e.preventDefault();
    setError('');setSaving(true);
    try{
      const{data}=await api.put(`/users/${client.id}`,{name,email});
      onSaved(data.user);
    }catch(err){
      setError(err.response?.data?.error||'Error al guardar los cambios');
    }finally{setSaving(false);}
  };
  return(
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e=>e.stopPropagation()}>
        <div className="ap-modal-head"><h2>Editar cliente</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div>
        <form onSubmit={handleSubmit} className="ap-modal-form">
          <div className="ap-field"><label>Nombre <span className="ap-optional">(opcional)</span></label><input type="text" value={name} onChange={e=>setName(e.target.value)} placeholder="Nombre del cliente" autoFocus/></div>
          <div className="ap-field"><label>Email *</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></div>
          {error&&<p className="ap-error">{error}</p>}
          <div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={saving}>{saving?'Guardando...':'Guardar cambios'}</button></div>
        </form>
      </div>
    </div>
  );
}

function SectionClientes() {
  const {toasts,toast,remove}=useToast(); const [clients,setClients]=useState([]); const [loading,setLoading]=useState(true); const [showModal,setShowModal]=useState(false); const [expandedId,setExpandedId]=useState(null); const [clientProjects,setClientProjects]=useState({}); const [allProjects,setAllProjects]=useState([]); const [confirmDelete,setConfirmDelete]=useState(null); const [nombreCliente,setNombreCliente]=useState(''); const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [creating,setCreating]=useState(false); const [formError,setFormError]=useState(''); const [editClient,setEditClient]=useState(null);
  const loadClients=async()=>{try{const{data}=await api.get('/users?role=cliente');setClients(data.users||[]);}catch{}finally{setLoading(false);}};
  useEffect(()=>{loadClients();api.get('/client-projects').then(r=>setAllProjects(r.data.projects||[])).catch(()=>{});},[]);
  const loadClientProjects=async(clientId)=>{if(clientProjects[clientId]!==undefined)return;try{const{data}=await api.get(`/users/${clientId}/client-projects`);setClientProjects(prev=>({...prev,[clientId]:data.projects||[]}));}catch{setClientProjects(prev=>({...prev,[clientId]:[]}));}};
  const toggleExpand=(id)=>{if(expandedId===id){setExpandedId(null);return;}setExpandedId(id);loadClientProjects(id);};
  const handleCreate=async(e)=>{e.preventDefault();setFormError('');setCreating(true);try{const{data}=await api.post('/users/cliente',{email,password,name:nombreCliente});setClients(prev=>[data.user,...prev]);setNombreCliente('');setEmail('');setPassword('');setShowModal(false);toast.success('Cliente creado');}catch(err){setFormError(err.response?.data?.error||'Error al crear el cliente');}finally{setCreating(false);}};
  const handleDeleteClient=async(clientId)=>{try{await api.delete(`/users/${clientId}`);setClients(prev=>prev.filter(c=>c.id!==clientId));toast.success('Cliente eliminado');}catch(err){toast.error(err.response?.data?.error||'Error al eliminar el cliente');}finally{setConfirmDelete(null);}};
  const handleAssign=async(clientId,projectId)=>{try{await api.post(`/users/${clientId}/client-projects`,{client_project_id:projectId});const project=allProjects.find(p=>p.id===projectId);if(project)setClientProjects(prev=>({...prev,[clientId]:[...(prev[clientId]||[]),project]}));toast.success('Proyecto asignado');}catch(err){toast.error(err.response?.data?.error||'Error al asignar proyecto');}};
  const handleUnassign=async(clientId,projectId)=>{try{await api.delete(`/users/${clientId}/client-projects/${projectId}`);setClientProjects(prev=>({...prev,[clientId]:prev[clientId].filter(p=>p.id!==projectId)}));toast.success('Proyecto desasignado');}catch(err){toast.error(err.response?.data?.error||'Error al desasignar proyecto');}};
  const assignableProjects=(clientId)=>{const assigned=(clientProjects[clientId]||[]).map(p=>p.id);return allProjects.filter(p=>!assigned.includes(p.id));};
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      {confirmDelete&&<ConfirmDialog message="¿Eliminar este cliente?" onConfirm={()=>handleDeleteClient(confirmDelete)} onCancel={()=>setConfirmDelete(null)}/>}
      {editClient&&<EditClientModal client={editClient} onClose={()=>setEditClient(null)} onSaved={(updated)=>{setClients(prev=>prev.map(c=>c.id===updated.id?updated:c));setEditClient(null);toast.success('Cliente actualizado');}}/>}
      <div className="ap-section-head"><div><h1>Clientes</h1><p>Crea cuentas para tus clientes y asígnales sus proyectos.</p></div><button className="ap-btn ap-btn-primary" onClick={()=>setShowModal(true)}><Plus size={15}/> Nuevo cliente</button></div>
      {showModal&&(<div className="ap-modal-overlay" onClick={()=>setShowModal(false)}><div className="ap-modal" onClick={e=>e.stopPropagation()}><div className="ap-modal-head"><h2>Nuevo cliente</h2><button className="ap-modal-close" onClick={()=>setShowModal(false)}><X size={16}/></button></div><form onSubmit={handleCreate} className="ap-modal-form"><div className="ap-field"><label>Nombre <span className="ap-optional">(opcional)</span></label><input type="text" value={nombreCliente} onChange={e=>setNombreCliente(e.target.value)} placeholder="Nombre del cliente" autoFocus/></div><div className="ap-field"><label>Email *</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="cliente@email.com" required/></div><div className="ap-field"><label>Contraseña *</label><input type="text" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Contraseña que le darás al cliente" required/><span className="ap-field-hint">El cliente usará estas credenciales para iniciar sesión.</span></div>{formError&&<p className="ap-error">{formError}</p>}<div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={()=>setShowModal(false)}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={creating}>{creating?'Creando...':'Crear cliente'}</button></div></form></div></div>)}
      {loading?<div className="ap-loading">Cargando clientes…</div>:clients.length===0?<div className="ap-empty"><p>No hay clientes todavía.</p></div>:(
        <div className="ap-cl-list">{clients.map(client=>{const isExpanded=expandedId===client.id;const assigned=clientProjects[client.id]||[];const available=assignableProjects(client.id);return(<div key={client.id} className={`ap-cl-row${isExpanded?' expanded':''}`}><div className="ap-cl-main" onClick={()=>toggleExpand(client.id)}><div className="ap-cl-avatar">{(client.name||client.email).charAt(0).toUpperCase()}</div><div className="ap-cl-info"><span className="ap-cl-email">{client.name?`${client.name} · ${client.email}`:client.email}</span><span className="ap-cl-meta">{new Date(client.created_at).toLocaleDateString('es-ES',{day:'2-digit',month:'short',year:'numeric'})}</span></div><div className="ap-cl-actions"><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={e=>{e.stopPropagation();setEditClient(client);}}><Pencil size={13}/></button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={e=>{e.stopPropagation();setConfirmDelete(client.id);}}><Trash2 size={13}/></button><span className="ap-cl-chevron">{isExpanded?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</span></div></div>{isExpanded&&(<div className="ap-cl-projects"><p className="ap-cl-projects-title">Proyectos asignados</p>{assigned.length===0?<p className="ap-cl-projects-empty">Sin proyectos asignados.</p>:(<div className="ap-cl-proj-list">{assigned.map(p=>(<div key={p.id} className="ap-cl-proj-item"><span className="ap-cl-proj-name">{p.project_name}</span><span className="ap-cl-proj-client">{p.client_name}</span><button className="ap-btn ap-btn-danger ap-btn-xs" onClick={()=>handleUnassign(client.id,p.id)}><X size={12}/></button></div>))}</div>)}{available.length>0&&(<div className="ap-cl-assign"><select className="ap-select ap-cl-proj-select" defaultValue="" onChange={e=>{if(e.target.value){handleAssign(client.id,e.target.value);e.target.value='';} }}><option value="" disabled>+ Asignar proyecto…</option>{available.map(p=>(<option key={p.id} value={p.id}>{p.project_name} — {p.client_name}</option>))}</select></div>)}</div>)}</div>);})}</div>
      )}
    </div>
  );
}

function SectionReferencias() {
  const [references,setReferences]=useState([]); const [loading,setLoading]=useState(true); const [modal,setModal]=useState(null); const [confirm,setConfirm]=useState(null); const [activeCategory,setActiveCategory]=useState('all');
  const {toasts,toast,remove}=useToast();
  useEffect(()=>{api.get('/references').then(r=>setReferences(r.data.references||[])).catch(()=>toast.error('Error al cargar referencias')).finally(()=>setLoading(false));},[]);
  const categories=[...new Set(references.map(r=>r.category).filter(Boolean))].sort();
  const visible=activeCategory==='all'?references:references.filter(r=>r.category===activeCategory);
  const handleSaved=(ref,isEdit)=>{setReferences(prev=>isEdit?prev.map(r=>r.id===ref.id?ref:r):[ref,...prev]);toast.success(isEdit?'Referencia actualizada':'Referencia añadida');};
  const handleDelete=(id)=>{setConfirm({message:'¿Eliminar esta referencia?',onConfirm:async()=>{try{await api.delete(`/references/${id}`);setReferences(prev=>prev.filter(r=>r.id!==id));toast.success('Referencia eliminada');}catch{toast.error('Error al eliminar');}setConfirm(null);},onCancel:()=>setConfirm(null)});};
  const getDomain=(url)=>{try{return new URL(url).hostname.replace('www.','');}catch{return url;}};
  const ReferenceModal=({reference,onClose,onSaved})=>{const isEdit=!!reference;const [title,setTitle]=useState(reference?.title||'');const [url,setUrl]=useState(reference?.url||'');const [description,setDescription]=useState(reference?.description||'');const [category,setCategory]=useState(reference?.category||'');const [imageUrl,setImageUrl]=useState(reference?.image_url||'');const [saving,setSaving]=useState(false);const [uploadingImg,setUploadingImg]=useState(false);const [error,setError]=useState('');const imgFileRef=useRef();const [pinUrl,setPinUrl]=useState('');const [resolvingPin,setResolvingPin]=useState(false);const handleUploadImg=async(e)=>{const file=e.target.files?.[0];if(!file)return;setUploadingImg(true);setError('');try{const form=new FormData();form.append('file',file);const{data}=await api.post('/references/upload-image',form);setImageUrl(data.image_url);if(!title.trim())setTitle(file.name.replace(/\.[^.]+$/,''));}catch{setError('Error al subir la imagen');}finally{setUploadingImg(false);if(imgFileRef.current)imgFileRef.current.value='';}};const handleResolvePin=async()=>{if(!pinUrl.trim())return;setResolvingPin(true);setError('');try{const{data}=await api.post('/references/resolve-pin',{url:pinUrl.trim()});setImageUrl(data.image_url);if(!title.trim()&&data.title)setTitle(data.title);if(!url.trim())setUrl(pinUrl.trim());setPinUrl('');}catch(err){setError(err.response?.data?.error||'No se pudo leer ese enlace de Pinterest');}finally{setResolvingPin(false);}};const handleSubmit=async(e)=>{e.preventDefault();if(!title.trim())return;setSaving(true);setError('');try{const payload={title:title.trim(),url:url.trim()||null,description:description.trim()||null,category:category.trim()||null,image_url:imageUrl.trim()||null};let data;if(isEdit){({data}=await api.put(`/references/${reference.id}`,payload));onSaved(data.reference,true);}else{({data}=await api.post('/references',payload));onSaved(data.reference,false);}onClose();}catch{setError('Error al guardar');}finally{setSaving(false);}};return(<div className="ap-modal-overlay" onClick={onClose}><div className="ap-modal" onClick={e=>e.stopPropagation()}><div className="ap-modal-head"><h2>{isEdit?'Editar referencia':'Nueva referencia'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div><form onSubmit={handleSubmit} className="ap-modal-form"><div className="ap-field"><label>Título *</label><input value={title} onChange={e=>setTitle(e.target.value)} required autoFocus/></div><div className="ap-field"><label>Pegar enlace de Pinterest <span className="ap-optional">(trae la imagen directamente, sin descargarla ni subirla)</span></label><div style={{display:'flex',gap:8}}><input value={pinUrl} onChange={e=>setPinUrl(e.target.value)} placeholder="https://www.pinterest.com/pin/..." style={{flex:1}}/><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleResolvePin} disabled={resolvingPin||!pinUrl.trim()} style={{flexShrink:0}}>{resolvingPin?'Leyendo…':'Traer imagen'}</button></div></div><div className="ap-field"><label>Imagen</label><div style={{display:'flex',gap:8,alignItems:'center'}}><input value={imageUrl} onChange={e=>setImageUrl(e.target.value)} placeholder="Pega una URL o sube una imagen" style={{flex:1}}/><label className="ap-btn ap-btn-ghost ap-btn-sm ap-upload-label" style={{flexShrink:0}}>{uploadingImg?'Subiendo…':<><Plus size={13}/> Subir</>}<input ref={imgFileRef} type="file" accept="image/*" onChange={handleUploadImg} disabled={uploadingImg} style={{display:'none'}}/></label></div>{imageUrl&&<img src={imageUrl} alt="" style={{marginTop:'0.5rem',width:'100%',maxHeight:160,objectFit:'cover',borderRadius:8}} onError={e=>e.target.style.display='none'}/>}</div><div className="ap-field"><label>URL <span className="ap-optional">(opcional, si es un enlace a una web)</span></label><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://..."/></div><div className="ap-field"><label>Categoría</label><input list="ref-cats" value={category} onChange={e=>setCategory(e.target.value)}/><datalist id="ref-cats">{categories.map(c=><option key={c} value={c}/>)}</datalist></div><div className="ap-field"><label>Descripción</label><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3}/></div>{error&&<p className="ap-error">{error}</p>}<div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={saving||!title.trim()}>{saving?'Guardando…':isEdit?'Guardar cambios':'Añadir'}</button></div></form></div></div>);};
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      {confirm&&<ConfirmDialog {...confirm}/>}
      {modal&&<ReferenceModal reference={modal==='new'?null:modal} onClose={()=>setModal(null)} onSaved={handleSaved}/>}
      <div className="ap-section-head"><div><h1>Referencias</h1><p>Tu tablero de inspiración.</p></div><button className="ap-btn ap-btn-primary" onClick={()=>setModal('new')}><Plus size={15}/> Añadir referencia</button></div>
      {categories.length>0&&(<div className="ap-ref-filters"><button className={`ap-catalog-pill${activeCategory==='all'?' active':''}`} onClick={()=>setActiveCategory('all')}>Todas ({references.length})</button>{categories.map(cat=>(<button key={cat} className={`ap-catalog-pill${activeCategory===cat?' active':''}`} onClick={()=>setActiveCategory(cat)}>{cat}<span className="ap-catalog-pill-count">{references.filter(r=>r.category===cat).length}</span></button>))}</div>)}
      {loading?<div className="ap-loading">Cargando…</div>:references.length===0?<div className="ap-empty"><p>No hay referencias todavía.</p></div>:(<div className="ap-ref-grid">{visible.map(ref=>(<div key={ref.id} className="ap-ref-card"><div className="ap-ref-card-img">{ref.image_url?(<img src={ref.image_url} alt={ref.title} onError={e=>{e.target.onerror=null;e.target.style.display='none';}}/>):ref.url?(<img src={`https://www.google.com/s2/favicons?domain=${getDomain(ref.url)}&sz=64`} alt={ref.title} className="ap-ref-favicon"/>):(<Bookmark size={24} style={{opacity:0.3}}/>)}</div><div className="ap-ref-card-body">{ref.category&&<span className="ap-ref-category">{ref.category}</span>}<h3 className="ap-ref-title">{ref.title}</h3>{ref.description&&<p className="ap-ref-desc">{ref.description}</p>}{ref.url&&<span className="ap-ref-domain">{getDomain(ref.url)}</span>}</div><div className="ap-ref-card-actions">{ref.url&&(<a href={ref.url} target="_blank" rel="noopener noreferrer" className="ap-btn ap-btn-primary ap-btn-sm"><ExternalLink size={12}/> Abrir</a>)}<button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setModal(ref)}><Pencil size={12}/></button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={()=>handleDelete(ref.id)}><Trash2 size={12}/></button></div></div>))}</div>)}
    </div>
  );
}

function SectionContactos() {
  const [contacts,setContacts]=useState([]); const [loading,setLoading]=useState(true); const [modal,setModal]=useState(null); const [confirm,setConfirm]=useState(null); const [activeSector,setActiveSector]=useState('all');
  const {toasts,toast,remove}=useToast();
  useEffect(()=>{api.get('/contacts').then(r=>setContacts(r.data.contacts||[])).catch(()=>toast.error('Error al cargar contactos')).finally(()=>setLoading(false));},[]);
  const sectors=[...new Set(contacts.map(c=>c.sector).filter(Boolean))].sort();
  const visible=activeSector==='all'?contacts:contacts.filter(c=>c.sector===activeSector);
  const handleSaved=(contact,isEdit)=>{setContacts(prev=>{const updated=isEdit?prev.map(c=>c.id===contact.id?contact:c):[contact,...prev];return updated.sort((a,b)=>a.name.localeCompare(b.name));});toast.success(isEdit?'Proveedor actualizado':'Proveedor añadido');};
  const handleDelete=(id)=>{setConfirm({message:'¿Eliminar este proveedor?',onConfirm:async()=>{try{await api.delete(`/contacts/${id}`);setContacts(prev=>prev.filter(c=>c.id!==id));toast.success('Proveedor eliminado');}catch{toast.error('Error al eliminar');}setConfirm(null);},onCancel:()=>setConfirm(null)});};
  const ContactModal=({contact,onClose,onSaved})=>{const isEdit=!!contact;const [name,setName]=useState(contact?.name||'');const [phone,setPhone]=useState(contact?.phone||'');const [email,setEmail]=useState(contact?.email||'');const [sector,setSector]=useState(contact?.sector||'');const [companyUrl,setCompanyUrl]=useState(contact?.company_url||'');const [description,setDescription]=useState(contact?.description||'');const [saving,setSaving]=useState(false);const [error,setError]=useState('');const handleSubmit=async(e)=>{e.preventDefault();if(!name.trim())return;setSaving(true);setError('');try{const payload={name:name.trim(),phone:phone.trim()||null,email:email.trim()||null,sector:sector.trim()||null,company_url:companyUrl.trim()||null,description:description.trim()||null};let data;if(isEdit){({data}=await api.put(`/contacts/${contact.id}`,payload));onSaved(data.contact,true);}else{({data}=await api.post('/contacts',payload));onSaved(data.contact,false);}onClose();}catch{setError('Error al guardar');}finally{setSaving(false);}};return(<div className="ap-modal-overlay" onClick={onClose}><div className="ap-modal" onClick={e=>e.stopPropagation()}><div className="ap-modal-head"><h2>{isEdit?'Editar proveedor':'Nuevo proveedor'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div><form onSubmit={handleSubmit} className="ap-modal-form"><div className="ap-field"><label>Nombre *</label><input value={name} onChange={e=>setName(e.target.value)} required autoFocus/></div><div className="ap-field"><label>Sector</label><input list="contact-sectors" value={sector} onChange={e=>setSector(e.target.value)}/><datalist id="contact-sectors">{sectors.map(s=><option key={s} value={s}/>)}</datalist></div><div className="ap-field"><label>Teléfono</label><input value={phone} onChange={e=>setPhone(e.target.value)}/></div><div className="ap-field"><label>Correo</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></div><div className="ap-field"><label>Web</label><input value={companyUrl} onChange={e=>setCompanyUrl(e.target.value)} placeholder="https://..."/></div><div className="ap-field"><label>Descripción</label><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3}/></div>{error&&<p className="ap-error">{error}</p>}<div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={saving||!name.trim()}>{saving?'Guardando…':isEdit?'Guardar cambios':'Añadir proveedor'}</button></div></form></div></div>);};
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      {confirm&&<ConfirmDialog {...confirm}/>}
      {modal&&<ContactModal contact={modal==='new'?null:modal} onClose={()=>setModal(null)} onSaved={handleSaved}/>}
      <div className="ap-section-head"><div><h1>Proveedores</h1><p>Tus proveedores y contactos de confianza — se usan como marca en el catálogo.</p></div><button className="ap-btn ap-btn-primary" onClick={()=>setModal('new')}><Plus size={15}/> Nuevo proveedor</button></div>
      {sectors.length>0&&(<div className="ap-ref-filters"><button className={`ap-catalog-pill${activeSector==='all'?' active':''}`} onClick={()=>setActiveSector('all')}>Todos ({contacts.length})</button>{sectors.map(s=>(<button key={s} className={`ap-catalog-pill${activeSector===s?' active':''}`} onClick={()=>setActiveSector(s)}>{s}<span className="ap-catalog-pill-count">{contacts.filter(c=>c.sector===s).length}</span></button>))}</div>)}
      {loading?<div className="ap-loading">Cargando…</div>:contacts.length===0?<div className="ap-empty"><p>No hay proveedores todavía.</p></div>:(<div className="ap-contacts-list">{visible.map(c=>(<div key={c.id} className="ap-contact-row"><div className="ap-contact-avatar">{c.name.charAt(0).toUpperCase()}</div><div className="ap-contact-info"><div className="ap-contact-header"><span className="ap-contact-name">{c.name}</span>{c.sector&&<span className="ap-contact-sector">{c.sector}</span>}</div><div className="ap-contact-details">{c.phone&&(<a href={`tel:${c.phone}`} className="ap-contact-detail"><Phone size={11}/> {c.phone}</a>)}{c.email&&(<a href={`mailto:${c.email}`} className="ap-contact-detail">{c.email}</a>)}{c.company_url&&(<a href={c.company_url} target="_blank" rel="noopener noreferrer" className="ap-contact-detail ap-contact-web"><ExternalLink size={11}/> Web</a>)}</div>{c.description&&<p className="ap-contact-desc">{c.description}</p>}</div><div className="ap-contact-actions"><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setModal(c)}><Pencil size={12}/> Editar</button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={()=>handleDelete(c.id)}><Trash2 size={12}/></button></div></div>))}</div>)}
    </div>
  );
}

function SectionRecursos() {
  const {user}=useAdminAuth(); const canEdit=user?.role==='admin_superior';
  const [resources,setResources]=useState([]); const [loading,setLoading]=useState(true); const [modal,setModal]=useState(null); const [confirm,setConfirm]=useState(null); const [activeCategory,setActiveCategory]=useState('all');
  const {toasts,toast,remove}=useToast();
  useEffect(()=>{api.get('/resources').then(r=>setResources(r.data.resources||[])).catch(()=>toast.error('Error al cargar recursos')).finally(()=>setLoading(false));},[]);
  const categories=[...new Set(resources.map(r=>r.category).filter(Boolean))].sort();
  const visible=activeCategory==='all'?resources:resources.filter(r=>r.category===activeCategory);
  const handleSaved=(res,isEdit)=>{setResources(prev=>isEdit?prev.map(r=>r.id===res.id?res:r):[res,...prev]);toast.success(isEdit?'Recurso actualizado':'Recurso añadido');};
  const handleDelete=(id)=>{setConfirm({message:'¿Eliminar este recurso?',onConfirm:async()=>{try{await api.delete(`/resources/${id}`);setResources(prev=>prev.filter(r=>r.id!==id));toast.success('Recurso eliminado');}catch{toast.error('Error al eliminar');}setConfirm(null);},onCancel:()=>setConfirm(null)});};
  const ResourceModal=({resource,onClose,onSaved})=>{const isEdit=!!resource;const [title,setTitle]=useState(resource?.title||'');const [category,setCategory]=useState(resource?.category||'');const [description,setDescription]=useState(resource?.description||'');const [url,setUrl]=useState(resource?.url||'');const [fileUrl,setFileUrl]=useState(resource?.file_url||'');const [saving,setSaving]=useState(false);const [error,setError]=useState('');const handleSubmit=async(e)=>{e.preventDefault();if(!title.trim())return;setSaving(true);setError('');try{const payload={title:title.trim(),category:category.trim()||null,description:description.trim()||null,url:url.trim()||null,file_url:fileUrl.trim()||null};let data;if(isEdit){({data}=await api.put(`/resources/${resource.id}`,payload));onSaved(data.resource,true);}else{({data}=await api.post('/resources',payload));onSaved(data.resource,false);}onClose();}catch(err){setError(err.response?.data?.error||(err.response?'Error al guardar (el servidor respondió '+err.response.status+')':'No se pudo conectar con el servidor: espera un momento y vuelve a intentarlo'));}finally{setSaving(false);}};return(<div className="ap-modal-overlay" onClick={onClose}><div className="ap-modal" onClick={e=>e.stopPropagation()}><div className="ap-modal-head"><h2>{isEdit?'Editar recurso':'Nuevo recurso'}</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div><form onSubmit={handleSubmit} className="ap-modal-form"><div className="ap-field"><label>Título *</label><input value={title} onChange={e=>setTitle(e.target.value)} required autoFocus/></div><div className="ap-field"><label>Categoría</label><input list="resource-categories" value={category} onChange={e=>setCategory(e.target.value)} placeholder="Manuales, Guiones, Marca..."/><datalist id="resource-categories">{categories.map(c=><option key={c} value={c}/>)}</datalist></div><div className="ap-field"><label>Descripción</label><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3}/></div><div className="ap-field"><label>Enlace</label><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://..."/></div><div className="ap-field"><label>Archivo (URL)</label><input value={fileUrl} onChange={e=>setFileUrl(e.target.value)} placeholder="https://... (PDF, doc, etc.)"/></div>{error&&<p className="ap-error">{error}</p>}<div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" className="ap-btn ap-btn-primary" disabled={saving||!title.trim()}>{saving?'Guardando…':isEdit?'Guardar cambios':'Añadir recurso'}</button></div></form></div></div>);};
  return (
    <div className="ap-section">
      <ToastContainer toasts={toasts} onRemove={remove}/>
      {confirm&&<ConfirmDialog {...confirm}/>}
      {modal&&<ResourceModal resource={modal==='new'?null:modal} onClose={()=>setModal(null)} onSaved={handleSaved}/>}
      <div className="ap-section-head"><div><h1>Recursos</h1><p>Manuales, guías y documentación interna del equipo.</p></div>{canEdit&&<button className="ap-btn ap-btn-primary" onClick={()=>setModal('new')}><Plus size={15}/> Añadir recurso</button>}</div>
      {categories.length>0&&(<div className="ap-ref-filters"><button className={`ap-catalog-pill${activeCategory==='all'?' active':''}`} onClick={()=>setActiveCategory('all')}>Todas ({resources.length})</button>{categories.map(cat=>(<button key={cat} className={`ap-catalog-pill${activeCategory===cat?' active':''}`} onClick={()=>setActiveCategory(cat)}>{cat}<span className="ap-catalog-pill-count">{resources.filter(r=>r.category===cat).length}</span></button>))}</div>)}
      {loading?<div className="ap-loading">Cargando…</div>:resources.length===0?<div className="ap-empty"><p>No hay recursos todavía.</p></div>:(<div className="ap-ref-grid">{visible.map(res=>(<div key={res.id} className="ap-ref-card"><div className="ap-ref-card-body">{res.category&&<span className="ap-ref-category">{res.category}</span>}<h3 className="ap-ref-title">{res.title}</h3>{res.description&&<p className="ap-ref-desc">{res.description}</p>}</div><div className="ap-ref-card-actions">{res.url&&(<a href={res.url} target="_blank" rel="noopener noreferrer" className="ap-btn ap-btn-primary ap-btn-sm"><ExternalLink size={12}/> Abrir</a>)}{res.file_url&&(<a href={res.file_url} target="_blank" rel="noopener noreferrer" className="ap-btn ap-btn-ghost ap-btn-sm"><Download size={12}/> Descargar</a>)}{canEdit&&(<><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setModal(res)}><Pencil size={12}/></button><button className="ap-btn ap-btn-danger ap-btn-sm" onClick={()=>handleDelete(res.id)}><Trash2 size={12}/></button></>)}</div></div>))}</div>)}
    </div>
  );
}

const NAV_ITEMS = [
  { id:'inicio', label:'Inicio', Icon:Home },
  { id:'mi-dia', label:'Mi día', Icon:CalendarDays, hideForAdmin:true },
  { id:'oficinas', label:'Oficinas', Icon:Building2, adminOnly:true },
  { id:'dashboard', label:'Dashboard', Icon:BarChart2, adminOnly:true },
  { id:'trabajos', label:'Trabajos', Icon:LayoutGrid, permission:'trabajos' },
  { id:'resumen-anual', label:'Resumen del año', Icon:BarChart2, permission:'resumen_anual', oculto:true }, // ahora vive dentro de Métricas (pestaña «Resumen del año»)
  { id:'setting', label:'Métricas', Icon:PhoneCall, permission:'leads' },
  { id:'asistente-setter', label:'Asistente Setter', Icon:MessageCircle, permission:'leads' },
  { id:'mi-agenda', label:'Mi Agenda', Icon:CalendarDays, permission:'leads' },
  { id:'homegym', label:'Home Gym', Icon:Package, permission:'leads' },
  { id:'ventas', label:'Ventas', Icon:TrendingUp, permission:'ventas' },
  { id:'mis-comisiones', label:'Mis Comisiones', Icon:Wallet },
  { id:'proyectos', label:'Proyectos', Icon:FolderOpen, permission:'proyectos' },
  { id:'planos', label:'Planos', Icon:Ruler, permission:'proyectos' },
  { id:'asistente-diseno', label:'Asistente de diseño', Icon:Ruler, permission:'proyectos' },
  { id:'generador-imagenes', label:'Chat de imágenes IA', Icon:Sparkles, permissions:['imagenes_ia','proyectos'] },
  { id:'hojas', label:'Hojas', Icon:Table2 },
  { id:'clientes', label:'Clientes', Icon:UserCheck, permission:'clientes' },
  { id:'empleados', label:'Empleados', Icon:Users, adminOnly:true },
  { id:'roles', label:'Roles', Icon:Shield, adminOnly:true },
  { id:'presupuestos', label:'Presupuestos', Icon:Calculator, permission:'presupuestos' },
  { id:'asistente', label:'Asistente IA', Icon:MessageSquare, permissions:['ventas','asistente'] },
  { id:'pedidos', label:'Pedidos', Icon:Package, adminOnly:true },
  { id:'finanzas', label:'Finanzas', Icon:Wallet, permission:'finanzas' },
  { id:'asistente-finanzas', label:'Asistente Finanzas', Icon:Wallet, permission:'finanzas' },
  { id:'asistente-personal', label:'Asistente personal', Icon:MessageSquare, adminOnly:true },
  { id:'estudio-video', label:'Estudio de vídeo', Icon:Film, permission:'estudio_video', oculto:true }, // escondido del menú: el código y la ruta siguen; quita 'oculto' para volver a mostrarlo
  { id:'redes', label:'Departamento de redes', Icon:TrendingUp, permissions:['redes','estudio_video'] },
  { id:'obra', label:'Relación de obra', Icon:Hammer, permissions:['ventas','finanzas'] },
  { id:'tareas', label:'Tareas', Icon:CheckCircle, adminOnly:true },
  { id:'catalogo', label:'Catálogo', Icon:BookOpen, permission:'catalogo' },
  { id:'mobiliario', label:'Mobiliario y ambientes', Icon:Sparkles, permission:'referencias' },
  { id:'referencias', label:'Referencias', Icon:Bookmark, permission:'referencias' },
  { id:'recursos', label:'Recursos', Icon:Download, permission:'recursos' },
  { id:'manuales', label:'Manuales', Icon:BookOpen, permission:'recursos' },
  { id:'contactos', label:'Proveedores', Icon:Phone, permission:'contactos' },
  { id:'ajustes', label:'Ajustes', Icon:Settings, adminOnly:true },
];

function canAccessNav(item, user) {
  if (item.hideForAdmin && user?.role === 'admin_superior') return false;
  if (user?.role === 'admin_superior') return true;
  if (item.adminOnly) return false;
  if (item.permissions) return item.permissions.some(p => user?.permissions?.[p] === true);
  if (item.permission) return user?.permissions?.[item.permission] === true;
  return true;
}

export function AdminPanel() {
  const {user,logout}=useAdminAuth();
  const navigate=useNavigate();
  const accessibleItems=NAV_ITEMS.filter(item=>!item.oculto&&canAccessNav(item,user));
  const defaultSection='inicio';
  const [section,setSection]=useState(defaultSection);
  const [mobileNavOpen,setMobileNavOpen]=useState(false);
  const [asistEmpAbierto,setAsistEmpAbierto]=useState(false);
  const [chatImgAbierto,setChatImgAbierto]=useState(false);
  const puedeChatImg=accessibleItems.some(i=>i.id==='generador-imagenes')&&section!=='generador-imagenes';
  const navPrefs=useNavPrefs(user?.id||'x',section);
  const handleLogout=()=>{logout();navigate('/admin');};
  const currentLabel=accessibleItems.find(i=>i.id===section)?.label||'';
  const pickSection=(id)=>{setSection(id);setMobileNavOpen(false);};
  const seccion=(id)=>{
    switch(id){
      case 'inicio': return <SectionInicio items={accessibleItems} ir={pickSection} prefs={navPrefs} user={user}/>;
      case 'mi-dia': return <SectionMiDashboard ir={pickSection}/>;
      case 'dashboard': return <SectionDashboard/>;
      case 'trabajos': return <SectionTrabajos/>;
      case 'leads': return <SectionLeads/>;
      case 'setting': return <SectionSetting resumen={canAccessNav(NAV_ITEMS.find(i=>i.id==='resumen-anual'),user)?<SectionResumenAnual/>:null}/>;
      case 'resumen-anual': return <SectionResumenAnual/>;
      case 'homegym': return <SectionHomeGym/>;
      case 'ventas': return <SectionVentas/>;
      case 'mis-comisiones': return <SectionMisComisiones/>;
      case 'proyectos': return <SectionProyectos/>;
      case 'planos': return <SectionPlanos/>;
      case 'generador-imagenes': return <div style={{height:'calc(100vh - 100px)',minHeight:560}}><ChatImagenes/></div>;
      case 'hojas': return <SectionHojas/>;
      case 'clientes': return <SectionClientes/>;
      case 'empleados': return <SectionEmpleados/>;
      case 'roles': return <SectionRoles/>;
      case 'presupuestos': return <SectionPresupuestos/>;
      case 'asistente': return <SectionAsistenteIA/>;
      case 'asistente-empresa': return <SectionAsistenteEmpresa/>;
      case 'asistente-finanzas': return <SectionAsistenteFinanzas/>;
      case 'asistente-personal': return <SectionAsistentePersonal/>;
      case 'estudio-video': return <SectionEstudioVideo/>;
      case 'redes': return <SectionRedes/>;
      case 'asistente-diseno': return <SectionAsistenteDiseno/>;
      case 'asistente-setter': return <SectionAsistenteSetter/>;
      case 'mi-agenda': return <SectionAgenda/>;
      case 'pedidos': return <SectionPedidos/>;
      case 'finanzas': return <SectionFinanzas/>;
      case 'obra': return <SectionRelacionObra/>;
      case 'tareas': return <SectionTareas/>;
      case 'ajustes': return <SectionAjustes/>;
      case 'catalogo': return <SectionCatalogo/>;
      case 'mobiliario': return <SectionMobiliario/>;
      case 'manuales': return <SectionManuales/>;
      case 'referencias': return <SectionReferencias/>;
      case 'recursos': return <SectionRecursos/>;
      case 'contactos': return <SectionContactos/>;
      default: return null;
    }
  };
  const etiquetas=Object.fromEntries(accessibleItems.map(i=>[i.id,i.label]));
  return (
    <div className="ap">
      <button className="ap-mobile-topbar-menu" onClick={()=>setMobileNavOpen(true)} aria-label="Abrir menú"><Menu size={20}/></button>
      <span className="ap-mobile-topbar-title">{currentLabel}</span>
      {mobileNavOpen&&<div className="ap-mobile-nav-overlay" onClick={()=>setMobileNavOpen(false)}/>}
      <aside className={`ap-sidebar${mobileNavOpen?' ap-sidebar--open':''}`}>
        <div className="ap-sidebar-logo"><img src="/iconoRanuse.ico" alt="Ranuse"/><span>Ranuse Design</span><button className="ap-mobile-nav-close" onClick={()=>setMobileNavOpen(false)} aria-label="Cerrar menú"><X size={18}/></button></div>
        <NavLateral items={accessibleItems} section={section} onPick={pickSection} prefs={navPrefs}/>
        <div className="ap-sidebar-footer"><p className="ap-user">{user?.name||user?.email}{user?.puesto&&<span className="ap-user-puesto">{user.puesto}</span>}</p><button className="ap-logout" onClick={handleLogout}><LogOut size={13}/> Cerrar sesión</button></div>
      </aside>
      <main className="ap-main">
        {!section&&(<div className="ap-empty-access"><Shield size={32} style={{opacity:0.25,marginBottom:'0.75rem'}}/><h2>Sin acceso asignado</h2><p>Todavía no tienes ninguna sección disponible. Pide al administrador que te asigne una categoría en "Empleados".</p></div>)}
        {section==='oficinas'?<SectionOficinas ir={pickSection} renderSeccion={seccion} etiquetas={etiquetas}/>:seccion(section)}
      </main>
      {asistEmpAbierto&&(<div style={{position:'fixed',right:20,bottom:150,width:'min(460px,calc(100vw - 24px))',height:'min(680px,calc(100vh - 176px))',overflow:'auto',background:'#141210',border:'1px solid rgba(255,255,255,.14)',borderRadius:16,boxShadow:'0 12px 40px rgba(0,0,0,.55)',zIndex:900,padding:12}}><SectionAsistenteEmpresa/></div>)}
      {chatImgAbierto&&puedeChatImg&&(<div style={{position:'fixed',right:20,bottom:150,width:'min(560px,calc(100vw - 24px))',height:'min(720px,calc(100vh - 176px))',background:'#141210',border:'1px solid rgba(255,255,255,.14)',borderRadius:16,boxShadow:'0 12px 40px rgba(0,0,0,.55)',zIndex:900,overflow:'hidden'}}><ChatImagenes compacto onCerrar={()=>setChatImgAbierto(false)}/></div>)}
      {puedeChatImg&&<button type="button" onClick={()=>{setChatImgAbierto(v=>!v);setAsistEmpAbierto(false);}} title="Chat de imágenes IA" aria-label="Chat de imágenes IA" style={{position:'fixed',right:20,bottom:84,width:56,height:56,borderRadius:'50%',border:'1px solid rgba(201,164,108,.6)',background:chatImgAbierto?'#c9a46c':'#1e1b18',color:chatImgAbierto?'#1e1b18':'#e8d3b0',display:'flex',alignItems:'center',justifyContent:'center',cursor:'pointer',zIndex:901,boxShadow:'0 6px 20px rgba(0,0,0,.5)'}}>{chatImgAbierto?<X size={24}/>:<Sparkles size={24}/>}</button>}
      <button type="button" onClick={()=>{setAsistEmpAbierto(v=>!v);setChatImgAbierto(false);}} title="Asistente de la empresa" aria-label="Asistente de la empresa" style={{position:'fixed',right:20,bottom:20,width:56,height:56,borderRadius:'50%',border:'1px solid rgba(201,164,108,.6)',background:asistEmpAbierto?'#c9a46c':'#1e1b18',color:asistEmpAbierto?'#1e1b18':'#e8d3b0',display:'flex',alignItems:'center',justifyContent:'center',cursor:'pointer',zIndex:901,boxShadow:'0 6px 20px rgba(0,0,0,.5)'}}>{asistEmpAbierto?<X size={24}/>:<Building2 size={24}/>}</button>
    </div>
  );
}
