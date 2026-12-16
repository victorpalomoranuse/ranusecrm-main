import { useState, useEffect } from 'react';
import api from '../services/api';
import { ArrowLeft, Plus, Pencil, Trash2, RotateCcw, CheckCircle, AlertCircle, BookOpen, Ruler, X, Link, ChevronUp, ChevronDown, FolderPlus, GripVertical, Copy } from 'lucide-react';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CantidadesPlanos } from '../components/CantidadesPlanos';
import CobrosPanel, { BarraCobro } from '../components/CobrosPanel';
import { GananciaObra } from '../components/GananciaObra';
import './SectionPresupuestos.css';

const CATEGORIES = [
  { value: 'material',    label: 'Material',      color: '#baafa5' },
  { value: 'mobiliario',  label: 'Mobiliario',     color: '#8b9eae' },
  { value: 'equipamiento', label: 'Equipamiento',  color: '#a58bae' },
  { value: 'instalacion', label: 'Instalación',    color: '#ae9e8b' },
  { value: 'reformas',    label: 'Reformas',       color: '#ae8b8b' },
  { value: 'iluminacion', label: 'Iluminación',    color: '#c9b98a' },
  { value: 'proyectos-diseno', label: 'Diseño',    color: '#9e8bae' },
  { value: 'transporte',  label: 'Transporte',     color: '#8bae8f' },
  { value: 'otro',        label: 'Otro',           color: '#7d7d7d' },
];

const UNITS = ['ud', 'm²', 'm', 'ml', 'h', 'kg', 'l', 'lote', 'paquete'];

const STATUS_CFG = {
  borrador: { label: 'Borrador', color: 'rgba(255,255,255,0.35)' },
  enviado:  { label: 'Enviado',  color: '#8b9eae' },
  aprobado: { label: 'Aprobado', color: '#8bae8f' },
};

const FEE_TYPES = [
  { value: 'flat',       label: 'Honorario fijo (€)' },
  { value: 'percentage', label: '% del subtotal PVP' },
  { value: 'hourly',     label: 'Por hora (€/h × horas)' },
];

function fmt(n) {
  return Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
}

// FIX #1: computeSummary ahora resta el Dto. Global (global_discount_pct) al calcular
// totalRev/profit/margin, igual que hace computeTotals() en el backend (routes/budgets.js).
// Antes: totalRev = itemRev + fee  → ignoraba por completo el descuento global, así que
// "Total cliente" y "Beneficio bruto" salían inflados (idénticos a los del PVP sin descontar).
function computeSummary(items, b) {
  const realItems = items.filter(i => !i.is_chapter_header);
  const itemCost = realItems.reduce((s, i) => {
    const qty = parseFloat(i.quantity)||1;
    if ((i.pricing_mode||'margin') === 'pvp') {
      const pvp = parseFloat(i.pvp_ref)||0, dtoC = parseFloat(i.purchase_dto)||0;
      return s + pvp*(1-dtoC/100)*qty;
    }
    return s + (parseFloat(i.unit_cost)||0)*qty;
  }, 0);
  const itemRev = realItems.reduce((s, i) => {
    const qty = parseFloat(i.quantity)||1;
    if ((i.pricing_mode||'margin') === 'pvp') {
      const pvp = parseFloat(i.pvp_ref)||0, dtoK = parseFloat(i.discount_pct)||0;
      return s + pvp*qty*(1-dtoK/100);
    }
    return s + (parseFloat(i.unit_price)||0)*qty;
  }, 0);
  const fv = parseFloat(b.design_fee_value) || 0;
  let fee = 0;
  if (b.design_fee_type === 'flat') fee = fv;
  else if (b.design_fee_type === 'percentage') fee = itemRev * fv / 100;
  else if (b.design_fee_type === 'hourly') fee = (parseFloat(b.design_hours)||0) * fv;

  // Subtotal antes del descuento global (partidas + honorarios), luego se le aplica el % global.
  const subtotalAfterLines = itemRev + fee;
  const globalDto = parseFloat(b.global_discount_pct) || 0;
  // El Dto. global no se aplica sobre las partidas que ya tienen su propio dto (modo PVP+Dto con dto > 0); los honorarios sí entran.
  const baseGlobal = realItems.reduce((s, i) => {
    const qty = parseFloat(i.quantity)||1;
    if ((i.pricing_mode||'margin') === 'pvp') return (parseFloat(i.discount_pct)||0) > 0 ? s : s + (parseFloat(i.pvp_ref)||0)*qty;
    return s + (parseFloat(i.unit_price)||0)*qty;
  }, 0);
  const globalDiscountAmount = (baseGlobal + fee) * globalDto / 100;
  const totalRev = subtotalAfterLines - globalDiscountAmount;

  const profit = totalRev - itemCost;
  return {
    itemCost, itemRev, fee, totalRev, profit,
    globalDiscountAmount,
    margin: totalRev > 0 ? (profit / totalRev) * 100 : 0,
  };
}

// Lo que suman los capítulos de primer nivel que son reservas (pendientes de definir, imprevistos): no entran en los hitos de pago si así se elige
function ingresosReserva(items) {
  let cap = '', t = 0;
  for (const i of items) {
    if (i.is_chapter_header) { if ((parseInt(i.nivel_capitulo, 10) || 1) === 1) cap = String(i.name || ''); continue; }
    if (!/reserva|imprevist|pendientes? de definir/i.test(cap)) continue;
    const qty = parseFloat(i.quantity) || 1;
    t += (i.pricing_mode || 'margin') === 'pvp' ? (parseFloat(i.pvp_ref) || 0) * qty * (1 - (parseFloat(i.discount_pct) || 0) / 100) : (parseFloat(i.unit_price) || 0) * qty;
  }
  return t;
}

function MsgBanner({ msg }) {
  if (!msg) return null;
  return (
    <span className={`pres-msg pres-msg--${msg.type}`}>
      {msg.type === 'success' ? <CheckCircle size={12}/> : <AlertCircle size={12}/>}
      {msg.text}
    </span>
  );
}

function CatalogLibraryPanel({ onInsert, onClose }) {
  const [products, setProducts] = useState([]);
  const [types, setTypes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [activeType, setActiveType] = useState('all');
  const [collapsed, setCollapsed] = useState({});

  useEffect(() => {
    Promise.all([api.get('/catalog/products'), api.get('/catalog/types'), api.get('/catalog/categories')])
      .then(([p, t, c]) => { setProducts(p.data.products || []); setTypes(t.data.types || []); setCategories(c.data.categories || []); })
      .finally(() => setLoading(false));
  }, []);

  const s = filter.trim().toLowerCase();
  const matches = p => !s || p.name.toLowerCase().includes(s) || (p.brand || '').toLowerCase().includes(s) || (p.search_keywords || '').toLowerCase().includes(s);
  const typeOf = p => p.category?.type;

  // Con búsqueda se ignora la pestaña de tipo, para encontrar el producto estés donde estés.
  const inScope = products.filter(p => matches(p) && (s || activeType === 'all' || typeOf(p) === activeType));

  const groups = [];
  const catOrder = [...categories].sort((a, b) => (types.findIndex(t => t.slug === a.type) - types.findIndex(t => t.slug === b.type)) || ((a.display_order ?? 999) - (b.display_order ?? 999)) || a.name.localeCompare(b.name, 'es', { numeric: true }));
  catOrder.forEach(c => {
    const items = inScope.filter(p => p.category?.id === c.id);
    if (items.length) groups.push({ id: c.id, name: c.name, type: types.find(t => t.slug === c.type)?.name || '', items });
  });

  const countByType = slug => products.filter(p => typeOf(p) === slug).length;

  return (
    <div style={{ position: 'fixed', top: 0, right: 0, width: 340, maxWidth: '100vw', height: '100vh', background: '#111', borderLeft: '1px solid rgba(255,255,255,0.08)', zIndex: 200, display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '1rem', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 600, fontSize: '0.9rem', color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}><BookOpen size={14}/>Biblioteca (catálogo)</span>
        <button className="ap-btn-icon" onClick={onClose}><X size={15}/></button>
      </div>
      <div style={{ padding: '0.75rem 1rem 0.5rem' }}>
        <input className="ap-field-input" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Buscar en todo el catálogo…" style={{ width: '100%' }} />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, padding: '0 1rem 0.75rem', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        {[{ slug: 'all', name: 'Todo' }, ...types].map(t => {
          const active = !s && activeType === t.slug;
          return (
            <button key={t.slug} type="button" onClick={() => setActiveType(t.slug)} style={{ fontSize: '0.68rem', padding: '3px 9px', borderRadius: 14, cursor: 'pointer', border: `1px solid ${active ? '#baafa5' : 'rgba(255,255,255,0.12)'}`, background: active ? 'rgba(186,175,165,0.15)' : 'transparent', color: active ? '#baafa5' : 'rgba(255,255,255,0.5)', opacity: s ? 0.4 : 1 }}>
              {t.name}{t.slug !== 'all' && ` (${countByType(t.slug)})`}
            </button>
          );
        })}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '0.25rem 0.5rem 1rem' }}>
        {loading ? <div className="ap-loading">Cargando…</div> : groups.length === 0 ? (
          <p style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.3)', padding: '1rem', textAlign: 'center' }}>
            {products.length === 0 ? 'Aún no hay productos en el catálogo. Añádelos desde Admin › Catálogo.' : 'Sin resultados.'}
          </p>
        ) : groups.map(g => {
          const isCollapsed = !s && collapsed[g.id];
          return (
            <div key={g.id} style={{ marginBottom: '0.4rem' }}>
              <button type="button" onClick={() => setCollapsed(prev => ({ ...prev, [g.id]: !prev[g.id] }))} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 6, textAlign: 'left', background: 'rgba(255,255,255,0.04)', border: 'none', borderRadius: 6, padding: '0.45rem 0.6rem', cursor: 'pointer', position: 'sticky', top: 0, zIndex: 1 }}>
                <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.7rem' }}>{isCollapsed ? '▸' : '▾'}</span>
                <span style={{ flex: 1, fontSize: '0.74rem', fontWeight: 600, color: '#baafa5' }}>{g.name}</span>
                <span style={{ fontSize: '0.66rem', color: 'rgba(255,255,255,0.3)' }}>{g.items.length}</span>
              </button>
              {!isCollapsed && g.items.map(p => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.4rem', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  {p.photo_url ? (
                    <img src={p.photo_url} alt="" style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: 32, height: 32, borderRadius: 4, background: 'rgba(255,255,255,0.06)', flexShrink: 0 }} />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p title={p.name} style={{ margin: 0, fontSize: '0.8rem', color: '#fff', fontWeight: 500, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{p.name}</p>
                    <p style={{ margin: 0, fontSize: '0.68rem', color: 'rgba(255,255,255,0.4)' }}>
                      {p.brand ? p.brand + ' · ' : ''}{p.price != null ? fmt(p.price) : 'sin precio'}{p.pricing_unit && p.pricing_unit !== 'ud' ? ` / ${p.pricing_unit}` : ''}
                    </p>
                  </div>
                  <button className="ap-btn ap-btn-primary ap-btn-sm" style={{ fontSize: '0.7rem', padding: '3px 8px' }} onClick={() => onInsert(p)}>Insertar</button>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function NewBudgetModal({ projects, onClose, onCreate }) {
  const [mode, setMode] = useState('independiente');
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [creating, setCreating] = useState(false);

  const handleCreate = async () => {
    setCreating(true);
    try {
      if (mode === 'proyecto') await onCreate({ project_id: projectId });
      else { if (!name.trim()) return; await onCreate({ budget_name: name.trim() }); }
      onClose();
    } catch {} finally { setCreating(false); }
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-modal-head"><h2>Nuevo presupuesto</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div>
        <div className="ap-modal-form">
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem' }}>
            <button type="button" className={`ap-btn ap-btn-sm ${mode === 'independiente' ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => setMode('independiente')}>Independiente</button>
            <button type="button" className={`ap-btn ap-btn-sm ${mode === 'proyecto' ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => setMode('proyecto')} disabled={projects.length === 0}>Vincular a proyecto</button>
          </div>
          {mode === 'independiente' ? (
            <div className="ap-field"><label>Nombre del presupuesto *</label><input value={name} onChange={e => setName(e.target.value)} placeholder="Ej: Residencia Torres - Gym" autoFocus /></div>
          ) : (
            <div className="ap-field"><label>Proyecto</label><select className="ap-select" value={projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.client_name} — {p.project_name}</option>)}</select></div>
          )}
          <div className="ap-modal-actions">
            <button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button>
            <button type="button" className="ap-btn ap-btn-primary" onClick={handleCreate} disabled={creating || (mode === 'independiente' && !name.trim())}>{creating ? 'Creando…' : 'Crear presupuesto'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function LinkProjectModal({ projects, budgetId, onClose, onLinked }) {
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [saving, setSaving] = useState(false);

  const handleLink = async () => {
    setSaving(true);
    try { await api.put(`/budgets/${budgetId}`, { project_id: projectId }); onLinked(projectId); onClose(); }
    catch {} finally { setSaving(false); }
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-modal-head"><h2>Vincular a proyecto</h2><button className="ap-modal-close" onClick={onClose}><X size={16}/></button></div>
        <div className="ap-modal-form">
          <div className="ap-field"><label>Proyecto</label><select className="ap-select" value={projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.client_name} — {p.project_name}</option>)}</select></div>
          <div className="ap-modal-actions">
            <button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cancelar</button>
            <button type="button" className="ap-btn ap-btn-primary" onClick={handleLink} disabled={saving || !projectId}>{saving ? 'Vinculando…' : 'Vincular'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function BudgetList({ onOpen }) {
  const [projects, setProjects] = useState([]);
  const [budgets, setBudgets]   = useState([]);
  const [loading, setLoading]   = useState(true);
  const [showNewModal, setShowNewModal] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [tab, setTab] = useState('todos');

  useEffect(() => {
    Promise.all([api.get('/client-projects'), api.get('/budgets')])
      .then(([p, b]) => { setProjects(p.data.projects || []); setBudgets(b.data.budgets || []); })
      .finally(() => setLoading(false));
  }, []);

  const handleCreate = async (payload) => {
    const { data } = await api.post('/budgets', payload);
    setBudgets(prev => [data.budget, ...prev]);
    onOpen(data.budget.id);
  };

  const handleDelete = async (budgetId, e) => {
    e.stopPropagation();
    if (!window.confirm('¿Eliminar este presupuesto y todas sus partidas?')) return;
    setDeletingId(budgetId);
    try { await api.delete(`/budgets/${budgetId}`); setBudgets(prev => prev.filter(b => b.id !== budgetId)); }
    finally { setDeletingId(null); }
  };

  const [duplicatingId, setDuplicatingId] = useState(null);
  const handleDuplicate = async (budgetId, e) => {
    e.stopPropagation();
    setDuplicatingId(budgetId);
    try {
      const { data } = await api.post(`/budgets/${budgetId}/duplicate`);
      setBudgets(prev => [data.budget, ...prev]);
    } finally { setDuplicatingId(null); }
  };

  const [vista, setVistaState] = useState(() => { try { return localStorage.getItem('pres_vista') || 'lista'; } catch { return 'lista'; } });
  const setVista = v => { setVistaState(v); try { localStorage.setItem('pres_vista', v); } catch {} };
  // Orden y filtro por estado de la lista (se recuerdan). Orden de estados al ordenar: aprobados, enviados, borradores
  const [orden, setOrdenState] = useState(() => { try { return JSON.parse(localStorage.getItem('pres_orden') || 'null') || { col: 'fecha', dir: 'desc' }; } catch { return { col: 'fecha', dir: 'desc' }; } });
  const [filtroEstado, setFiltroEstadoState] = useState(() => { try { return localStorage.getItem('pres_estado') || ''; } catch { return ''; } });
  const setOrden = col => setOrdenState(o => { const n = o.col === col ? { col, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: col === 'cliente' || col === 'nombre' ? 'asc' : 'desc' }; try { localStorage.setItem('pres_orden', JSON.stringify(n)); } catch {} return n; });
  const setFiltroEstado = v => { setFiltroEstadoState(v); try { localStorage.setItem('pres_estado', v); } catch {} };
  const RANGO_ESTADO = { aprobado: 0, enviado: 1, borrador: 2 };
  const pasaEstado = b => !filtroEstado || b.status === filtroEstado;
  const compara = (x, y) => { // x e y: { b, cliente, nombre }
    const d = orden.dir === 'asc' ? 1 : -1, nn = v => Number(v || 0);
    const v = orden.col === 'cliente' ? String(x.cliente).localeCompare(String(y.cliente), 'es', { numeric: true })
      : orden.col === 'nombre' ? String(x.nombre).localeCompare(String(y.nombre), 'es', { numeric: true })
      : orden.col === 'estado' ? (RANGO_ESTADO[x.b.status] ?? 9) - (RANGO_ESTADO[y.b.status] ?? 9)
      : orden.col === 'coste' ? nn(x.b.itemCost) - nn(y.b.itemCost)
      : orden.col === 'pvp' ? nn(x.b.totalRevenue) - nn(y.b.totalRevenue)
      : orden.col === 'beneficio' ? nn(x.b.totalProfit) - nn(y.b.totalProfit)
      : orden.col === 'margen' ? nn(x.b.margin) - nn(y.b.margin)
      : String(x.b.created_at || '').localeCompare(String(y.b.created_at || ''));
    return d * v;
  };
  const budgetByProject = Object.fromEntries(budgets.filter(b => b.project_id).map(b => [b.project_id, b]));
  const independienteBudgets = budgets.filter(b => !b.project_id);
  // Todos los presupuestos con proyecto (uno por presupuesto: un proyecto puede tener varios, y el proyecto puede no estar en la lista de activos)
  const visibleProjects = budgets.filter(b => b.project_id).map(b => ({
    id: b.id,
    client_name: b.project?.client_name || projects.find(p => p.id === b.project_id)?.client_name || '—',
    project_name: b.project?.project_name || projects.find(p => p.id === b.project_id)?.project_name || b.budget_name || 'Sin nombre',
    _b: b,
  }));
  const activeProjects = projects.filter(p => (p.status || 'en_marcha') === 'en_marcha');
  const projectsWithoutBudget = activeProjects.filter(p => !budgetByProject[p.id]);

  if (loading) return <div className="ap-loading">Cargando presupuestos…</div>;

  return (
    <div className="pres-list">
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: 3 }}>
          {['todos', 'independientes', 'proyectos'].map(t => (
            <button key={t} onClick={() => setTab(t)} style={{ padding: '4px 12px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: '0.78rem', background: tab === t ? '#baafa5' : 'transparent', color: tab === t ? '#0a0a0a' : 'rgba(255,255,255,0.5)', fontWeight: tab === t ? 600 : 400 }}>
              {t === 'todos' ? 'Todos' : t === 'independientes' ? 'Independientes' : 'Con proyecto'}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: 3 }}>
          {[['', 'Todos los estados'], ['aprobado', 'Aprobados'], ['enviado', 'Enviados'], ['borrador', 'Borradores']].map(([k, l]) => (
            <button key={k || 'todos'} onClick={() => setFiltroEstado(k)} style={{ padding: '4px 12px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: '0.78rem', background: filtroEstado === k ? '#baafa5' : 'transparent', color: filtroEstado === k ? '#0a0a0a' : 'rgba(255,255,255,0.6)' }}>{l}{k ? ' (' + budgets.filter(b => b.status === k).length + ')' : ''}</button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ display: 'flex', background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: 3 }}>
            {[['lista', 'Lista'], ['tarjetas', 'Tarjetas']].map(([v, l]) => (
              <button key={v} onClick={() => setVista(v)} style={{ padding: '4px 12px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: '0.78rem', background: vista === v ? '#baafa5' : 'transparent', color: vista === v ? '#0a0a0a' : 'rgba(255,255,255,0.5)', fontWeight: vista === v ? 600 : 400 }}>{l}</button>
            ))}
          </div>
          <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={() => setShowNewModal(true)}><Plus size={13}/> Nuevo presupuesto</button>
        </div>
      </div>

      {showNewModal && <NewBudgetModal projects={activeProjects} onClose={() => setShowNewModal(false)} onCreate={handleCreate} />}

      {vista === 'lista' && (() => {
        const filas = [
          ...((tab === 'todos' || tab === 'independientes') ? independienteBudgets.map(b => ({ key: b.id, b, cliente: b.budget_number, nombre: b.budget_name || 'Sin nombre' })) : []),
          ...((tab === 'todos' || tab === 'proyectos') ? visibleProjects.map(p => ({ key: p.id, b: p._b, cliente: p.client_name, nombre: p.project_name })) : []),
        ];
        const filasFiltradas = filas.filter(x => pasaEstado(x.b)); filas.length = 0; filas.push(...filasFiltradas);
        filas.sort(compara);
        const sin = (tab === 'todos' || tab === 'proyectos') && !filtroEstado ? projectsWithoutBudget : [];
        const flecha = col => (orden.col === col ? (orden.dir === 'asc' ? ' ▲' : ' ▼') : '');
        const thO = (col, texto, extra = {}) => <th style={{ ...th, ...extra, cursor: 'pointer', userSelect: 'none', color: orden.col === col ? '#baafa5' : th.color }} onClick={() => setOrden(col)} title="Pulsa para ordenar">{texto}{flecha(col)}</th>;
        const th = { textAlign: 'left', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'rgba(255,255,255,0.4)', fontWeight: 500, padding: '6px 10px', borderBottom: '1px solid rgba(255,255,255,0.1)' };
        const td = { padding: '9px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)', fontSize: '0.84rem', whiteSpace: 'nowrap' };
        const num = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };
        return (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                {thO('cliente', 'Cliente')}{thO('nombre', 'Proyecto')}{thO('estado', 'Estado')}
                {thO('coste', 'Coste', { textAlign: 'right' })}{thO('pvp', 'PVP total', { textAlign: 'right' })}{thO('beneficio', 'Beneficio', { textAlign: 'right' })}{thO('margen', 'Margen', { textAlign: 'right' })}<th style={{ ...th, textAlign: 'right' }}>Cobrado</th><th style={{ ...th, textAlign: 'right' }}>Pendiente</th><th style={th}>% cobrado</th><th style={th}></th>
              </tr></thead>
              <tbody>
                {filas.map(({ key, b, cliente, nombre }) => {
                  const st = STATUS_CFG[b.status];
                  return (
                    <tr key={key} onClick={() => onOpen(b.id)} style={{ cursor: 'pointer' }} className="pres-lista-fila">
                      <td style={{ ...td, color: 'rgba(255,255,255,0.55)' }}>{cliente}</td>
                      <td style={{ ...td, color: '#fff', fontWeight: 500, whiteSpace: 'normal' }}>{nombre}</td>
                      <td style={td}>{st && <span className="pres-badge" style={{ color: st.color, borderColor: st.color }}>{st.label}</span>}</td>
                      <td style={num}>{fmt(b.itemCost)}</td>
                      <td style={num}>{fmt(b.totalRevenue)}</td>
                      <td style={{ ...num, color: b.totalProfit >= 0 ? '#8bae8f' : '#ae8b8b' }}>{fmt(b.totalProfit)}</td>
                      <td style={{ ...num, color: b.margin >= 20 ? '#8bae8f' : b.margin >= 10 ? '#baafa5' : '#ae8b8b' }}>{Number(b.margin || 0).toFixed(1)}%</td>
                      <td style={{ ...num, color: '#8bae8f' }}>{b.cobros ? fmt(b.cobros.cobrado) : '—'}</td>
                      <td style={num}>{b.cobros ? fmt(b.cobros.total - b.cobros.cobrado) : '—'}</td>
                      <td style={td}>{b.cobros ? <BarraCobro cobrado={b.cobros.cobrado} total={b.cobros.total} /> : '—'}</td>
                      <td style={{ ...td, textAlign: 'right' }}>
                        <button className="ap-btn-icon" onClick={e => handleDuplicate(b.id, e)} disabled={duplicatingId === b.id} title="Duplicar presupuesto"><Copy size={13}/></button>
                        <button className="ap-btn-icon" onClick={e => handleDelete(b.id, e)} disabled={deletingId === b.id} title="Eliminar"><Trash2 size={13}/></button>
                      </td>
                    </tr>
                  );
                })}
                {sin.map(p => (
                  <tr key={p.id}>
                    <td style={{ ...td, color: 'rgba(255,255,255,0.55)' }}>{p.client_name}</td>
                    <td style={{ ...td, color: 'rgba(255,255,255,0.7)', whiteSpace: 'normal' }}>{p.project_name}</td>
                    <td style={{ ...td, color: 'rgba(255,255,255,0.35)' }} colSpan={5}>Sin presupuesto</td>
                    <td style={{ ...td, textAlign: 'right' }}><button className="ap-btn ap-btn-primary ap-btn-sm" onClick={() => handleCreate({ project_id: p.id })}><Plus size={12}/> Crear</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })()}

      {vista === 'tarjetas' && <div className="pres-grid">
        {(tab === 'todos' || tab === 'independientes') && independienteBudgets.filter(pasaEstado).map(b => ({ b, cliente: b.budget_number, nombre: b.budget_name || '' })).sort(compara).map(({ b }) => {
          const st = STATUS_CFG[b.status];
          return (
            <div key={b.id} className="pres-card pres-card--has-budget" onClick={() => onOpen(b.id)}>
              <div className="pres-card-head">
                <div className="pres-card-names"><p className="pres-card-client" style={{ color: '#baafa5' }}>{b.budget_number}{b.creador_nombre && b.creador_nombre !== 'Víctor' ? ' · de ' + b.creador_nombre : ''}</p><p className="pres-card-project">{b.budget_name || 'Sin nombre'}</p></div>
                {st && <span className="pres-badge" style={{ color: st.color, borderColor: st.color }}>{st.label}</span>}
              </div>
              <div className="pres-card-stats">
                <div className="pres-cs"><span>Coste</span><strong>{fmt(b.itemCost)}</strong></div>
                <div className="pres-cs"><span>PVP total</span><strong>{fmt(b.totalRevenue)}</strong></div>
                <div className="pres-cs"><span>Beneficio</span><strong style={{ color: b.totalProfit >= 0 ? '#8bae8f' : '#ae8b8b' }}>{fmt(b.totalProfit)}</strong></div>
                <div className="pres-cs"><span>Margen</span><strong style={{ color: b.margin >= 20 ? '#8bae8f' : b.margin >= 10 ? '#baafa5' : '#ae8b8b' }}>{Number(b.margin||0).toFixed(1)}%</strong></div>
              </div>
              <div className="pres-card-foot">
                <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={e => { e.stopPropagation(); onOpen(b.id); }}>Abrir →</button>
                <button className="ap-btn-icon" onClick={e => handleDuplicate(b.id, e)} disabled={duplicatingId === b.id} title="Duplicar presupuesto"><Copy size={13}/></button>
                <button className="ap-btn-icon" onClick={e => handleDelete(b.id, e)} disabled={deletingId === b.id}><Trash2 size={13}/></button>
              </div>
            </div>
          );
        })}

        {(tab === 'todos' || tab === 'proyectos') && visibleProjects.filter(p => pasaEstado(p._b)).map(p => ({ p, b: p._b, cliente: p.client_name, nombre: p.project_name })).sort(compara).map(({ p }) => {
          const b = p._b;
          const st = STATUS_CFG[b.status];
          return (
            <div key={p.id} className="pres-card pres-card--has-budget" onClick={() => onOpen(b.id)}>
              <div className="pres-card-head">
                <div className="pres-card-names"><p className="pres-card-client">{p.client_name}{b.creador_nombre && b.creador_nombre !== 'Víctor' ? ' · de ' + b.creador_nombre : ''}</p><p className="pres-card-project">{p.project_name}</p></div>
                {st && <span className="pres-badge" style={{ color: st.color, borderColor: st.color }}>{st.label}</span>}
              </div>
              <div className="pres-card-stats">
                <div className="pres-cs"><span>Coste</span><strong>{fmt(b.itemCost)}</strong></div>
                <div className="pres-cs"><span>PVP total</span><strong>{fmt(b.totalRevenue)}</strong></div>
                <div className="pres-cs"><span>Beneficio</span><strong style={{ color: b.totalProfit >= 0 ? '#8bae8f' : '#ae8b8b' }}>{fmt(b.totalProfit)}</strong></div>
                <div className="pres-cs"><span>Margen</span><strong style={{ color: b.margin >= 20 ? '#8bae8f' : b.margin >= 10 ? '#baafa5' : '#ae8b8b' }}>{Number(b.margin||0).toFixed(1)}%</strong></div>
              </div>
              <div className="pres-card-foot">
                <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={e => { e.stopPropagation(); onOpen(b.id); }}>Abrir →</button>
                <button className="ap-btn-icon" onClick={e => handleDuplicate(b.id, e)} disabled={duplicatingId === b.id} title="Duplicar presupuesto"><Copy size={13}/></button>
                <button className="ap-btn-icon" onClick={e => handleDelete(b.id, e)} disabled={deletingId === b.id}><Trash2 size={13}/></button>
              </div>
            </div>
          );
        })}

        {(tab === 'todos' || tab === 'proyectos') && projectsWithoutBudget.map(p => (
          <div key={p.id} className="pres-card">
            <div className="pres-card-head"><div className="pres-card-names"><p className="pres-card-client">{p.client_name}</p><p className="pres-card-project">{p.project_name}</p></div></div>
            <div className="pres-card-empty">
              <p>Sin presupuesto</p>
              <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={e => { e.stopPropagation(); handleCreate({ project_id: p.id }); }}><Plus size={12}/> Crear presupuesto</button>
            </div>
          </div>
        ))}
      </div>}
    </div>
  );
}

// Total de una partida para el cliente y su margen (misma cuenta que la fila de la tabla)
function calcLinea(item) {
  const qty = parseFloat(item.quantity) || 1;
  if ((item.pricing_mode || 'margin') === 'pvp') {
    const pvp = parseFloat(item.pvp_ref) || 0, dtoC = parseFloat(item.purchase_dto) || 0, dtoK = parseFloat(item.discount_pct) || 0, tot = pvp * qty * (1 - dtoK / 100);
    return { total: tot, margen: tot - pvp * (1 - dtoC / 100) * qty };
  }
  const tot = (parseFloat(item.unit_price) || 0) * qty;
  return { total: tot, margen: tot - (parseFloat(item.unit_cost) || 0) * qty };
}
// Para cada capítulo: lo que suman sus partidas hasta el siguiente capítulo de su mismo nivel o superior (una zona incluye sus oficios)
function sumasPorCapitulo(items) {
  const nv = i => (Number(i.nivel_capitulo) === 2 ? 2 : 1), mapa = {};
  items.forEach((it, i) => {
    if (!it.is_chapter_header) return;
    let total = 0, margen = 0, n = 0;
    for (let j = i + 1; j < items.length; j++) { const o = items[j]; if (o.is_chapter_header) { if (nv(o) <= nv(it)) break; continue; } const l = calcLinea(o); total += l.total; margen += l.margen; n++; }
    mapa[it.id] = { total, margen, n };
  });
  return mapa;
}
const fmtSuma = n => Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ChapterRow({ item, onEdit, onDelete, suma, onNivel }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 };
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const nivel2 = Number(item.nivel_capitulo) === 2;

  const handleSave = async () => {
    await onEdit(item.id, { name });
    setEditing(false);
  };

  return (
    <tr ref={setNodeRef} style={style} className={'pres-row pres-chapter-row' + (nivel2 ? ' pres-chapter-row--n2' : '')}>
      <td style={{ padding: '0.4rem 0.5rem', width: 24 }}>
        <button {...attributes} {...listeners} style={{ background: 'none', border: 'none', cursor: 'grab', color: 'rgba(255,255,255,0.3)', display: 'flex', alignItems: 'center' }}><GripVertical size={13}/></button>
      </td>
      <td colSpan={suma ? 10 : 12} style={{ padding: '0.55rem 0.5rem', paddingLeft: nivel2 ? '1.6rem' : '0.5rem' }}>
        {editing ? (
          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <input className="pres-cell-input" value={name} onChange={e => setName(e.target.value)} autoFocus onKeyDown={e => e.key === 'Enter' && handleSave()} style={{ flex: 1, fontWeight: 700 }} />
            <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleSave}>✓</button>
            <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => { setEditing(false); setName(item.name); }}>✕</button>
          </div>
        ) : (
          <span style={{ fontWeight: nivel2 ? 700 : 800, fontSize: nivel2 ? '0.82rem' : '0.95rem', color: nivel2 ? '#d4c9bb' : '#baafa5', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            {nivel2 ? '↳ ' : '📁 '}{item.name}
            <button type="button" onClick={() => onNivel?.(item, nivel2 ? 1 : 2)} title={nivel2 ? 'Es un oficio dentro de una zona. Pulsa para convertirlo en zona' : 'Es una zona. Pulsa para convertirlo en un oficio dentro de la zona de arriba'} style={{ marginLeft: 10, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.7)', borderRadius: 10, fontSize: '0.62rem', padding: '1px 8px', cursor: 'pointer', textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>{nivel2 ? 'Oficio' : 'Zona'}</button>
          </span>
        )}
      </td>
      {suma && <><td style={{ textAlign: 'left', fontWeight: 800, fontSize: nivel2 ? '0.82rem' : '0.92rem', color: '#fff', whiteSpace: 'nowrap' }} title="Suma de las partidas de este capítulo">{suma.n ? fmtSuma(suma.total) : <span style={{ opacity: 0.35, fontWeight: 400 }}>—</span>}</td><td style={{ textAlign: 'left', fontSize: '0.78rem', color: '#8bae8f', whiteSpace: 'nowrap' }}>{suma.n ? fmtSuma(suma.margen) : ''}</td></>}
      <td className="pres-actions-cell">
        <button className="ap-btn-icon" onClick={() => setEditing(true)}><Pencil size={12}/></button>
        <button className="ap-btn-icon pres-del" onClick={() => onDelete(item.id)}><Trash2 size={12}/></button>
      </td>
    </tr>
  );
}

function IaDescBtn({ d, setD }) {
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const run = async () => {
    setLoading(true); setErr('');
    try {
      const { data } = await api.post('/budgets/ia-descripcion', { name: d.name, category: d.category, unit: d.unit, brand: d.brand, texto: d.descripcion_cliente });
      setD(p => ({ ...p, descripcion_cliente: data.descripcion }));
    } catch (e) { setErr(e.response?.data?.error || 'Error con la IA'); }
    finally { setLoading(false); }
  };
  return (
    <>
      {d.id && <label style={{marginLeft:10,display:'inline-flex',alignItems:'center',gap:4,textTransform:'none',letterSpacing:0,cursor:'pointer'}} title="Se descuenta del total, pero no se cuenta como ahorro en el PDF del cliente (p. ej. un diseño que ya pagó)"><input type="checkbox" checked={d.ya_abonado === true} onChange={e => setD(p => ({ ...p, ya_abonado: e.target.checked }))} style={{accentColor:'#baafa5'}}/> Ya abonado (no cuenta como ahorro)</label>}
      <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={run} disabled={loading || !(d.name || '').trim()} style={{marginLeft:6,fontSize:'0.68rem',padding:'2px 8px',textTransform:'none',letterSpacing:0}}>{loading ? 'Escribiendo…' : (d.descripcion_cliente ? '✨ Mejorar con IA' : '✨ Desarrollar con IA')}</button>
      {err && <span style={{color:'#e08a82',marginLeft:6,textTransform:'none',letterSpacing:0}}>{err}</span>}
    </>
  );
}

function ItemRowEdit({ item, onSave, onCancel }) {
  const initMode = item.pricing_mode || 'margin';
  const [d, setD] = useState({
    ...item,
    pricing_mode: initMode,
    pvp_ref:      item.pvp_ref      ?? '',
    purchase_dto: item.purchase_dto ?? '',
    discount_pct: item.discount_pct ?? 0,
    unit_cost:    item.unit_cost    ?? 0,
    markup_pct:   item.markup_pct   ?? 20,
    unit_price:   item.unit_price   ?? 0,
  });
  const [showSpecs, setShowSpecs] = useState(
    !!(item.brand || item.longitud || item.ancho || item.altura || item.color_bastidor || item.color_acolchado || item.tipo_acolchado)
  );

  const mode = d.pricing_mode || 'margin';
  const isPvp = mode === 'pvp';

  // Modo PVP: handlers
  const handlePvpChange = v => {
    const pvp  = parseFloat(v) || 0;
    const dtoC = parseFloat(d.purchase_dto) || 0;
    const cost = parseFloat((pvp * (1 - dtoC/100)).toFixed(2));
    setD(p => ({ ...p, pvp_ref: v, unit_cost: cost }));
  };
  const handlePurchaseDtoChange = v => {
    const dtoC = parseFloat(v) || 0;
    const pvp  = parseFloat(d.pvp_ref) || 0;
    const cost = parseFloat((pvp * (1 - dtoC/100)).toFixed(2));
    setD(p => ({ ...p, purchase_dto: v, unit_cost: cost }));
  };

  // Modo Margen: handlers
  const handleCostChange = v => {
    const cost   = parseFloat(v) || 0;
    const markup = parseFloat(d.markup_pct) || 0;
    setD(p => ({ ...p, unit_cost: v, unit_price: (cost*(1+markup/100)).toFixed(2) }));
  };
  const handleMarkupChange = v => {
    const cost   = parseFloat(d.unit_cost) || 0;
    const markup = parseFloat(v) || 0;
    setD(p => ({ ...p, markup_pct: v, unit_price: (cost*(1+markup/100)).toFixed(2) }));
  };

  // Cálculos según modo
  const qty  = parseFloat(d.quantity) || 1;
  let totalCliente, margenEur, costUnit;
  if (isPvp) {
    const pvp   = parseFloat(d.pvp_ref) || 0;
    const dtoC  = parseFloat(d.purchase_dto) || 0;
    costUnit    = parseFloat((pvp * (1 - dtoC/100)).toFixed(2));
    const dtoK  = parseFloat(d.discount_pct) || 0;
    totalCliente = pvp * qty * (1 - dtoK/100);
    margenEur    = totalCliente - costUnit * qty;
  } else {
    costUnit     = parseFloat(d.unit_cost) || 0;
    const price  = parseFloat(d.unit_price) || 0;
    totalCliente = price * qty;
    margenEur    = totalCliente - costUnit * qty;
  }

  const sm = { width: 58 };
  const dimmed = { color: 'rgba(255,255,255,0.25)', fontSize: '0.65rem' };

  return (
    <>
      <tr className="pres-row pres-row--edit">
        <td><input className="pres-cell-input" value={d.name} onChange={e=>setD(p=>({...p,name:e.target.value}))} autoFocus /></td>
        <td><select className="pres-cell-select" value={d.category} onChange={e=>setD(p=>({...p,category:e.target.value}))}>{CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></td>
        <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.quantity} onChange={e=>setD(p=>({...p,quantity:e.target.value}))} /></td>
        <td><select className="pres-cell-select" value={d.unit} onChange={e=>setD(p=>({...p,unit:e.target.value}))}>{UNITS.map(u=><option key={u}>{u}</option>)}</select></td>

        {/* TOGGLE MODO */}
        <td>
          <button
            type="button"
            onClick={()=>setD(p=>({...p, pricing_mode: isPvp ? 'margin' : 'pvp'}))}
            style={{fontSize:'0.62rem',padding:'2px 6px',borderRadius:4,border:'1px solid',cursor:'pointer',fontWeight:700,whiteSpace:'nowrap',
              background: isPvp ? 'rgba(186,175,165,0.15)' : 'rgba(139,174,143,0.15)',
              borderColor: isPvp ? '#baafa5' : '#8bae8f',
              color: isPvp ? '#baafa5' : '#8bae8f'}}
            title="Alternar modo de precio"
          >
            {isPvp ? 'PVP+Dto' : 'Coste+%'}
          </button>
        </td>

        {isPvp ? (<>
          {/* MODO A: PVP cat. + Dto compra + Dto cliente */}
          <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.pvp_ref} onChange={e=>handlePvpChange(e.target.value)} placeholder="PVP cat." title="PVP catálogo proveedor" /></td>
          <td><div style={{display:'flex',alignItems:'center',gap:2}}>
            <input className="pres-cell-input pres-cell-num" type="number" min="0" max="100" step="0.5" value={d.purchase_dto} onChange={e=>handlePurchaseDtoChange(e.target.value)} placeholder="—" style={sm} title="Tu dto de compra al proveedor"/>
            <span style={dimmed}>%</span>
          </div></td>
          <td className="pres-mono" style={{color:'rgba(255,255,255,0.5)',fontSize:'0.8rem'}}>{fmt(costUnit)}</td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center',fontSize:'0.7rem'}}>—</td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center',fontSize:'0.7rem'}}>—</td>
          <td><div style={{display:'flex',alignItems:'center',gap:2}}>
            <input className="pres-cell-input pres-cell-num" type="number" min="0" max="100" step="0.5" value={d.discount_pct} onChange={e=>setD(p=>({...p,discount_pct:e.target.value}))} placeholder="—" style={sm} title="Dto visible al cliente en PDF"/>
            <span style={dimmed}>%</span>
          </div></td>
        </>) : (<>
          {/* MODO B: Coste + Margen % */}
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center',fontSize:'0.7rem'}}>—</td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center',fontSize:'0.7rem'}}>—</td>
          <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.unit_cost} onChange={e=>handleCostChange(e.target.value)} title="Coste unitario"/></td>
          <td><div style={{display:'flex',alignItems:'center',gap:2}}>
            <input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.1" value={d.markup_pct} onChange={e=>handleMarkupChange(e.target.value)} style={sm}/>
            <span style={dimmed}>%</span>
          </div></td>
          <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.unit_price} onChange={e=>setD(p=>({...p,unit_price:e.target.value}))} title="Precio venta"/></td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center',fontSize:'0.7rem'}}>—</td>
        </>)}

        {/* SIEMPRE VISIBLES */}
        <td className="pres-mono pres-col-pvp">{fmt(totalCliente)}</td>
        <td className="pres-mono" style={{color: margenEur >= 0 ? '#8bae8f' : '#ae8b8b', fontWeight:700}}>{fmt(margenEur)}</td>

        <td className="pres-actions-cell">
          <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" onClick={() => {
            // FIX #2: en modo PVP, unit_price debe guardar el PVP de catálogo (d.pvp_ref),
            // no el coste (costUnit). Antes: unit_price = costUnit, lo que hacía que el
            // subtotal del PDF cliente (que usa unit_price) saliera más bajo de lo real,
            // sin cuadrar con las líneas individuales de la tabla (que sí usan pvp_ref).
            const toSave = isPvp
              ? { ...d, unit_cost: costUnit, unit_price: parseFloat(d.pvp_ref) || 0 }
              : d;
            onSave(toSave);
          }} disabled={!d.name?.trim()}>✓</button>
          <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setShowSpecs(v=>!v)} style={{fontSize:'0.65rem',padding:'2px 5px'}}>esp.</button>
          <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={onCancel}>✕</button>
        </td>
      </tr>
      <tr className="pres-row" style={{background:'rgba(186,175,165,0.04)'}}>
        <td colSpan={10} style={{padding:'0.4rem 0.75rem'}}>
          <div style={{display:'flex',flexDirection:'column',gap:2}}>
            <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>{d.category === 'equipamiento' ? 'Qué incluye' : 'Descripción para el cliente'} <span style={{textTransform:'none',letterSpacing:0}}>{d.category === 'equipamiento' ? '(en el PDF sale el nombre de título y debajo esto; una cosa por línea)' : '(sale en el PDF del cliente; si está vacía sale el nombre)'}</span> <IaDescBtn d={d} setD={setD}/></label>
            <textarea className="pres-cell-input" rows={d.category === 'equipamiento' ? 4 : 2} value={d.descripcion_cliente||''} onChange={e=>setD(p=>({...p,descripcion_cliente:e.target.value}))} placeholder={d.category === 'equipamiento' ? '• Estructura de acero\n• Juego de agarres\n• Montaje' : 'Texto largo y bien escrito para el presupuesto del cliente'} style={{width:'100%',resize:'vertical'}}/>
          </div>
        </td>
      </tr>
      {showSpecs && (
        <tr className="pres-row" style={{background:'rgba(186,175,165,0.04)'}}>
          <td colSpan={13} style={{padding:'0.5rem 0.75rem'}}>
            <div style={{display:'flex',gap:'0.5rem',flexWrap:'wrap',alignItems:'flex-end'}}>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:120}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Marca</label>
                <input className="pres-cell-input" value={d.brand||''} onChange={e=>setD(p=>({...p,brand:e.target.value}))} placeholder="ej: Eleiko"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,width:70}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Long. cm</label>
                <input className="pres-cell-input pres-cell-num" type="number" step="0.1" min="0" value={d.longitud||''} onChange={e=>setD(p=>({...p,longitud:e.target.value}))} placeholder="—"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,width:70}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Ancho cm</label>
                <input className="pres-cell-input pres-cell-num" type="number" step="0.1" min="0" value={d.ancho||''} onChange={e=>setD(p=>({...p,ancho:e.target.value}))} placeholder="—"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,width:70}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Altura cm</label>
                <input className="pres-cell-input pres-cell-num" type="number" step="0.1" min="0" value={d.altura||''} onChange={e=>setD(p=>({...p,altura:e.target.value}))} placeholder="—"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:130}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Color bastidor</label>
                <input className="pres-cell-input" value={d.color_bastidor||''} onChange={e=>setD(p=>({...p,color_bastidor:e.target.value}))} placeholder="ej: Negro mate"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:130}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Color acolchados</label>
                <input className="pres-cell-input" value={d.color_acolchado||''} onChange={e=>setD(p=>({...p,color_acolchado:e.target.value}))} placeholder="ej: Negro"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:130}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Tipo acolchados</label>
                <input className="pres-cell-input" value={d.tipo_acolchado||''} onChange={e=>setD(p=>({...p,tipo_acolchado:e.target.value}))} placeholder="ej: Vinilo"/>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function ItemRowDisplay({ item, onEdit, onDelete, onDuplicate, onChapter }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 };
  const cat = CATEGORIES.find(c=>c.value===item.category)||CATEGORIES[0];
  const hasSpecs = item.brand || item.longitud || item.ancho || item.altura || item.color_bastidor || item.color_acolchado || item.tipo_acolchado;
  const dims = [item.longitud && `L:${item.longitud}`, item.ancho && `A:${item.ancho}`, item.altura && `H:${item.altura}`].filter(Boolean).join(' ');

  const qty  = parseFloat(item.quantity) || 1;
  const mode = item.pricing_mode || 'margin';
  const isPvp = mode === 'pvp';

  let totalCliente, margenEur, costUnit;
  if (isPvp) {
    const pvp  = parseFloat(item.pvp_ref) || 0;
    const dtoC = parseFloat(item.purchase_dto) || 0;
    costUnit   = pvp * (1 - dtoC/100);
    const dtoK = parseFloat(item.discount_pct) || 0;
    totalCliente = pvp * qty * (1 - dtoK/100);
    margenEur    = totalCliente - costUnit * qty;
  } else {
    costUnit     = parseFloat(item.unit_cost) || 0;
    const price  = parseFloat(item.unit_price) || 0;
    totalCliente = price * qty;
    margenEur    = totalCliente - costUnit * qty;
  }

  const dimmed = { color: 'rgba(255,255,255,0.2)', fontSize: '0.75rem' };

  return (
    <>
      <tr ref={setNodeRef} style={style} className="pres-row">
        <td>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button {...attributes} {...listeners} style={{ background: 'none', border: 'none', cursor: 'grab', color: 'rgba(255,255,255,0.25)', padding: 0, display: 'flex', alignItems: 'center' }}><GripVertical size={12}/></button>
            <span className="pres-cat-dot" style={{background:cat.color}}/>{item.name}
            {item.brand && <span style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.3)',marginLeft:4}}>{item.brand}</span>}
          </span>
        </td>
        <td><span className="pres-cat-chip" style={{borderColor:cat.color,color:cat.color}}>{cat.label}</span></td>
        <td className="pres-mono">{item.quantity}</td>
        <td className="pres-mono">{item.unit}</td>

        {/* MODO badge */}
        <td>
          <span style={{fontSize:'0.6rem',padding:'1px 5px',borderRadius:3,border:'1px solid',fontWeight:700,
            borderColor: isPvp ? '#baafa5' : '#8bae8f',
            color: isPvp ? '#baafa5' : '#8bae8f',
            background: isPvp ? 'rgba(186,175,165,0.1)' : 'rgba(139,174,143,0.1)'}}>
            {isPvp ? 'PVP' : 'Margen'}
          </span>
        </td>

        {isPvp ? (<>
          <td className="pres-mono" style={{color:'#baafa5',fontSize:'0.8rem'}}>{fmt(item.pvp_ref)}</td>
          <td className="pres-mono" style={{color:'#ae9e8b',fontSize:'0.78rem'}}>{parseFloat(item.purchase_dto)>0 ? `-${item.purchase_dto}%` : '—'}</td>
          <td className="pres-mono" style={{color:'rgba(255,255,255,0.45)',fontSize:'0.78rem'}}>{fmt(costUnit)}</td>
          <td style={dimmed}>—</td>
          <td style={dimmed}>—</td>
          <td className="pres-mono" style={{color:'#e74c3c',fontSize:'0.78rem'}}>{parseFloat(item.discount_pct)>0 ? `-${item.discount_pct}%` : '—'}</td>
        </>) : (<>
          <td style={dimmed}>—</td>
          <td style={dimmed}>—</td>
          <td className="pres-mono">{fmt(item.unit_cost)}</td>
          <td className="pres-mono">{Number(item.markup_pct||0).toFixed(1)}%</td>
          <td className="pres-mono">{fmt(item.unit_price)}</td>
          <td style={dimmed}>—</td>
        </>)}

        <td className="pres-mono pres-col-pvp">{fmt(totalCliente)}</td>
        <td className="pres-mono" style={{color: margenEur >= 0 ? '#8bae8f' : '#ae8b8b', fontWeight:700}}>{fmt(margenEur)}</td>
        <td className="pres-actions-cell">
          <button className="ap-btn-icon" onClick={onEdit}><Pencil size={12}/></button>
          <button className="ap-btn-icon" onClick={onDuplicate} title="Duplicar partida"><Copy size={12}/></button>
          {onChapter && <button className="ap-btn-icon" onClick={onChapter} title="Convertir esta partida en un capítulo (franja de título)"><FolderPlus size={12}/></button>}
          <button className="ap-btn-icon pres-del" onClick={onDelete}><Trash2 size={12}/></button>
        </td>
      </tr>
      {hasSpecs && (
        <tr style={{background:'rgba(186,175,165,0.03)'}}>
          <td colSpan={13} style={{padding:'0.25rem 0.75rem 0.4rem 2.5rem'}}>
            <span style={{fontSize:'0.68rem',color:'rgba(255,255,255,0.3)',display:'flex',gap:'1rem',flexWrap:'wrap'}}>
              {dims && <span>📐 {dims} cm</span>}
              {item.color_bastidor && <span>🔩 Bastidor: <strong style={{color:'rgba(255,255,255,0.5)'}}>{item.color_bastidor}</strong></span>}
              {item.color_acolchado && <span>🪑 Acolchado: <strong style={{color:'rgba(255,255,255,0.5)'}}>{item.color_acolchado}</strong></span>}
              {item.tipo_acolchado && <span>Tipo: <strong style={{color:'rgba(255,255,255,0.5)'}}>{item.tipo_acolchado}</strong></span>}
            </span>
          </td>
        </tr>
      )}
    </>
  );
}

function NewItemRow({ onAdd, onAddChapter, categories = [] }) {
  const [guardarCat, setGuardarCat] = useState(''); // '' = no guardar en la biblioteca
  const [foto, setFoto] = useState(null);
  const [fotoUrl, setFotoUrl] = useState('');
  const [fotoPrev, setFotoPrev] = useState('');
  useEffect(() => { if (!foto) { setFotoPrev(/^https?:/i.test(fotoUrl) ? fotoUrl : ''); return; } const u = URL.createObjectURL(foto); setFotoPrev(u); return () => URL.revokeObjectURL(u); }, [foto, fotoUrl]);
  const pegarFoto = (e) => { const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/')); if (it) { e.preventDefault(); setFoto(it.getAsFile()); setFotoUrl(''); } };
  const blank = { name:'', category:'material', quantity:'1', unit:'ud', pricing_mode:'margin', pvp_ref:'', purchase_dto:'', unit_cost:'0', markup_pct:'20', unit_price:'0', discount_pct:'0', brand:'', longitud:'', ancho:'', altura:'', color_bastidor:'', color_acolchado:'', tipo_acolchado:'', descripcion_cliente:'' };
  const [d, setD] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [chapterName, setChapterName] = useState('');
  const [showChapter, setShowChapter] = useState(false);
  const [showSpecs, setShowSpecs] = useState(false);
  const [capNivel, setCapNivel] = useState(1); // 1 = zona, 2 = oficio dentro de una zona
  const [capGuardados, setCapGuardados] = useState(null); // capítulos guardados para elegir con un clic
  useEffect(() => { if (showChapter && capGuardados === null) api.get('/budgets/capitulos').then(r => setCapGuardados(r.data?.capitulos || [])).catch(() => setCapGuardados([])); }, [showChapter, capGuardados]);
  const guardarLista = async (lista) => { setCapGuardados(lista); try { await api.put('/budgets/capitulos', { capitulos: lista }); } catch { /* si falla, se vuelve a cargar al reabrir */ } };

  const isPvp = d.pricing_mode === 'pvp';

  const handlePvpChange = v => {
    const pvp = parseFloat(v)||0, dtoC = parseFloat(d.purchase_dto)||0;
    setD(p => ({ ...p, pvp_ref: v, unit_cost: String(parseFloat((pvp*(1-dtoC/100)).toFixed(2))) }));
  };
  const handlePurchaseDtoChange = v => {
    const dtoC = parseFloat(v)||0, pvp = parseFloat(d.pvp_ref)||0;
    setD(p => ({ ...p, purchase_dto: v, unit_cost: String(parseFloat((pvp*(1-dtoC/100)).toFixed(2))) }));
  };
  const handleCostChange = v => { const cost=parseFloat(v)||0, markup=parseFloat(d.markup_pct)||0; setD(p=>({...p,unit_cost:v,unit_price:(cost*(1+markup/100)).toFixed(2)})); };
  const handleMarkupChange = v => { const cost=parseFloat(d.unit_cost)||0, markup=parseFloat(v)||0; setD(p=>({...p,markup_pct:v,unit_price:(cost*(1+markup/100)).toFixed(2)})); };
  const handleAdd = async () => { if(!d.name.trim()) return; setSaving(true); try { await onAdd({ ...d, guardar_cat: guardarCat || undefined, foto_file: foto || undefined, foto_url: fotoUrl.trim() || undefined }); setD(blank); setFoto(null); setFotoUrl(''); setShowSpecs(false); } finally { setSaving(false); } };
  const handleAddChapter = async () => { if(!chapterName.trim()) return; setSaving(true); try { await onAddChapter(chapterName.trim(), capNivel); setChapterName(''); setShowChapter(false); } finally { setSaving(false); } };

  const qty = parseFloat(d.quantity)||1;
  let totalCliente, margenEur;
  if (isPvp) {
    const pvp = parseFloat(d.pvp_ref)||0, dtoC = parseFloat(d.purchase_dto)||0, dtoK = parseFloat(d.discount_pct)||0;
    const cost = pvp*(1-dtoC/100);
    totalCliente = pvp*qty*(1-dtoK/100);
    margenEur = totalCliente - cost*qty;
  } else {
    const cost = parseFloat(d.unit_cost)||0, price = parseFloat(d.unit_price)||0;
    totalCliente = price*qty;
    margenEur = totalCliente - cost*qty;
  }
  const sm = { width: 58 };
  const dimmed = { color: 'rgba(255,255,255,0.25)', fontSize: '0.65rem' };

  return (
    <>
      {showChapter && (
        <tr className="pres-row pres-row--new">
          <td colSpan={13}>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <span className="pres-zona-etiqueta">Capítulo</span>
              <select className="pres-cell-select" value={capNivel} onChange={e => setCapNivel(Number(e.target.value))} style={{ maxWidth: 190, colorScheme: 'dark' }} title="Zona = un espacio (Sala de máquinas, Vestuarios). Oficio = una parte dentro de la zona de arriba (Electricidad, Pavimentos)"><option value={1}>Zona (espacio)</option><option value={2}>Oficio dentro de una zona</option></select>
              <input className="pres-cell-input" value={chapterName} onChange={e => setChapterName(e.target.value)} placeholder="Nombre del capítulo nuevo…" autoFocus onKeyDown={e => e.key === 'Enter' && handleAddChapter()} style={{ flex: 1 }} />
              <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAddChapter} disabled={saving || !chapterName.trim()}>Añadir capítulo</button>
              {chapterName.trim() && !(capGuardados || []).some(x => x.toLowerCase() === chapterName.trim().toLowerCase()) && <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => guardarLista([...(capGuardados || []), chapterName.trim()])} title="Lo guarda para elegirlo con un clic en cualquier presupuesto">☆ Guardar en mi lista</button>}
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setShowChapter(false)}>✕</button>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
              <span style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.45)' }}>Mis capítulos (clic para añadirlo):</span>
              {capGuardados === null && <span style={{ fontSize: '0.7rem', opacity: 0.5 }}>cargando…</span>}
              {(capGuardados || []).map(n => (
                <span key={n} style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid rgba(186,175,165,0.4)', borderRadius: 14, background: 'rgba(186,175,165,0.1)' }}>
                  <button type="button" disabled={saving} onClick={async () => { setSaving(true); try { await onAddChapter(n, capNivel); } finally { setSaving(false); } }} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: '3px 4px 3px 10px', fontSize: '0.75rem' }}>{n}</button>
                  <button type="button" title="Quitar de mi lista" onClick={() => guardarLista((capGuardados || []).filter(x => x !== n))} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.45)', cursor: 'pointer', padding: '3px 8px 3px 2px', fontSize: '0.7rem' }}>✕</button>
                </span>
              ))}
            </div>
          </td>
          <td/>
        </tr>
      )}
      <tr className="pres-zona-cabecera"><td colSpan={14}><div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><span>＋ Añadir una partida nueva</span><button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setShowChapter(v => !v)} style={{ textTransform: 'none', letterSpacing: 0 }}>📁 Añadir capítulo</button></div></td></tr>
      <tr className="pres-row pres-row--new pres-zona-nueva">
        <td><input className="pres-cell-input" value={d.name} onChange={e=>setD(p=>({...p,name:e.target.value}))} placeholder="Nueva partida…" onKeyDown={e=>e.key==='Enter'&&handleAdd()} /></td>
        <td><select className="pres-cell-select" value={d.category} onChange={e=>setD(p=>({...p,category:e.target.value}))}>{CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></td>
        <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.quantity} onChange={e=>setD(p=>({...p,quantity:e.target.value}))} /></td>
        <td><select className="pres-cell-select" value={d.unit} onChange={e=>setD(p=>({...p,unit:e.target.value}))}>{UNITS.map(u=><option key={u}>{u}</option>)}</select></td>
        <td>
          <button type="button" onClick={()=>setD(p=>({...p,pricing_mode:isPvp?'margin':'pvp'}))}
            style={{fontSize:'0.62rem',padding:'2px 6px',borderRadius:4,border:'1px solid',cursor:'pointer',fontWeight:700,whiteSpace:'nowrap',
              background: isPvp?'rgba(186,175,165,0.15)':'rgba(139,174,143,0.15)',
              borderColor: isPvp?'#baafa5':'#8bae8f', color: isPvp?'#baafa5':'#8bae8f'}}>
            {isPvp ? 'PVP+Dto' : 'Coste+%'}
          </button>
        </td>
        {isPvp ? (<>
          <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.pvp_ref} onChange={e=>handlePvpChange(e.target.value)} placeholder="PVP cat." /></td>
          <td><div style={{display:'flex',alignItems:'center',gap:2}}><input className="pres-cell-input pres-cell-num" type="number" min="0" max="100" step="0.5" value={d.purchase_dto} onChange={e=>handlePurchaseDtoChange(e.target.value)} placeholder="—" style={sm}/><span style={dimmed}>%</span></div></td>
          <td className="pres-mono" style={{color:'rgba(255,255,255,0.4)',fontSize:'0.8rem'}}>{fmt(parseFloat(d.pvp_ref)||0 * (1-(parseFloat(d.purchase_dto)||0)/100))}</td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center'}}>—</td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center'}}>—</td>
          <td><div style={{display:'flex',alignItems:'center',gap:2}}><input className="pres-cell-input pres-cell-num" type="number" min="0" max="100" step="0.5" value={d.discount_pct} onChange={e=>setD(p=>({...p,discount_pct:e.target.value}))} placeholder="—" style={sm}/><span style={dimmed}>%</span></div></td>
        </>) : (<>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center'}}>—</td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center'}}>—</td>
          <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.unit_cost} onChange={e=>handleCostChange(e.target.value)} /></td>
          <td><div style={{display:'flex',alignItems:'center',gap:2}}><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.1" value={d.markup_pct} onChange={e=>handleMarkupChange(e.target.value)} style={sm}/><span style={dimmed}>%</span></div></td>
          <td><input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={d.unit_price} onChange={e=>setD(p=>({...p,unit_price:e.target.value}))} /></td>
          <td style={{color:'rgba(255,255,255,0.15)',textAlign:'center'}}>—</td>
        </>)}
        <td className="pres-mono" style={{color:'rgba(255,255,255,0.4)'}}>{fmt(totalCliente)}</td>
        <td className="pres-mono" style={{color: margenEur>=0?'#8bae8f':'#ae8b8b', fontWeight:700}}>{fmt(margenEur)}</td>
        <td className="pres-actions-cell">
          <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handleAdd} disabled={saving||!d.name.trim()}>{saving?'…':<Plus size={13}/>}</button>
          <button className="ap-btn-icon" onClick={() => setShowChapter(v => !v)} title="Añadir capítulo"><FolderPlus size={13}/></button>
          <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setShowSpecs(v=>!v)} style={{fontSize:'0.65rem',padding:'2px 5px',opacity:showSpecs?1:0.5}}>esp.</button>
        </td>
      </tr>
      {categories.length > 0 && (
        <tr className="pres-row pres-zona-nueva">
          <td colSpan={14} style={{padding:'0.4rem 0.75rem'}}>
            <label style={{display:'flex',alignItems:'center',gap:8,fontSize:'0.75rem',color:'rgba(255,255,255,0.6)'}}>
              <span className="pres-zona-etiqueta">Biblioteca</span><span>Guardar también en la biblioteca:</span>
              <select className="pres-cell-select" value={guardarCat} onChange={e=>setGuardarCat(e.target.value)} style={{maxWidth:260,colorScheme:'dark'}}>
                <option value="" style={{background:'#1a1a1a',color:'#fff'}}>No, solo en este presupuesto</option>
                {categories.map(c=><option key={c.id} value={c.id} style={{background:'#1a1a1a',color:'#fff'}}>{c.name}</option>)}
              </select>
            </label>
          </td>
        </tr>
      )}
      <tr className="pres-row pres-zona-nueva" onPaste={pegarFoto}>
        <td colSpan={14} style={{padding:'0.4rem 0.75rem'}}>
          <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',fontSize:'0.75rem',color:'rgba(255,255,255,0.6)'}}>
            <div style={{width:54,height:54,borderRadius:8,background:'#fff',display:'flex',alignItems:'center',justifyContent:'center',overflow:'hidden',color:'#999',fontSize:'0.62rem',textAlign:'center',flex:'none'}}>{fotoPrev?<img src={fotoPrev} alt="" style={{width:'100%',height:'100%',objectFit:'contain'}}/>:'sin foto'}</div>
            <span className="pres-zona-etiqueta">Foto</span><span>Foto de la partida (aunque no se guarde en el catálogo): pégala con <b>Ctrl+V</b>,</span>
            <label className="ap-btn ap-btn-ghost ap-btn-sm" style={{cursor:'pointer'}}>elegir archivo…<input type="file" accept="image/*" style={{display:'none'}} onChange={e=>{setFoto(e.target.files?.[0]||null);setFotoUrl('');e.target.value='';}}/></label>
            <span>o enlace:</span>
            <input className="pres-cell-input" placeholder="https://…" value={fotoUrl} onChange={e=>{setFotoUrl(e.target.value);setFoto(null);}} style={{maxWidth:240}}/>
            {(foto||fotoUrl)&&<button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>{setFoto(null);setFotoUrl('');}}>quitar</button>}
          </div>
        </td>
      </tr>
      <tr className="pres-row pres-zona-nueva">
        <td colSpan={14} style={{padding:'0.4rem 0.75rem'}}>
          <div style={{display:'flex',flexDirection:'column',gap:2}}>
            <label className="pres-zona-etiqueta" style={{alignSelf:'flex-start'}}>{d.category === 'equipamiento' ? 'Qué incluye' : 'Descripción para el cliente'} <span style={{textTransform:'none',letterSpacing:0}}>{d.category === 'equipamiento' ? '(en el PDF sale el nombre de título y debajo esto; una cosa por línea)' : '(sale en el PDF del cliente; si está vacía sale el nombre)'}</span> <IaDescBtn d={d} setD={setD}/></label>
            <textarea className="pres-cell-input" rows={d.category === 'equipamiento' ? 4 : 2} value={d.descripcion_cliente||''} onChange={e=>setD(p=>({...p,descripcion_cliente:e.target.value}))} placeholder={d.category === 'equipamiento' ? '• Estructura de acero\n• Juego de agarres\n• Montaje' : 'Texto largo y bien escrito para el presupuesto del cliente'} style={{width:'100%',resize:'vertical'}}/>
          </div>
        </td>
      </tr>
      {showSpecs && (
        <tr className="pres-row pres-zona-nueva">
          <td colSpan={14} style={{padding:'0.5rem 0.75rem'}}>
            <div style={{display:'flex',gap:'0.5rem',flexWrap:'wrap',alignItems:'flex-end'}}>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:120}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Marca</label>
                <input className="pres-cell-input" value={d.brand} onChange={e=>setD(p=>({...p,brand:e.target.value}))} placeholder="ej: Eleiko"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,width:70}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Long. cm</label>
                <input className="pres-cell-input pres-cell-num" type="number" step="0.1" min="0" value={d.longitud} onChange={e=>setD(p=>({...p,longitud:e.target.value}))} placeholder="—"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,width:70}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Ancho cm</label>
                <input className="pres-cell-input pres-cell-num" type="number" step="0.1" min="0" value={d.ancho} onChange={e=>setD(p=>({...p,ancho:e.target.value}))} placeholder="—"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,width:70}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Altura cm</label>
                <input className="pres-cell-input pres-cell-num" type="number" step="0.1" min="0" value={d.altura} onChange={e=>setD(p=>({...p,altura:e.target.value}))} placeholder="—"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:130}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Color bastidor</label>
                <input className="pres-cell-input" value={d.color_bastidor} onChange={e=>setD(p=>({...p,color_bastidor:e.target.value}))} placeholder="ej: Negro mate"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:130}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Color acolchados</label>
                <input className="pres-cell-input" value={d.color_acolchado} onChange={e=>setD(p=>({...p,color_acolchado:e.target.value}))} placeholder="ej: Negro"/>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:2,minWidth:130}}>
                <label style={{fontSize:'0.65rem',color:'rgba(255,255,255,0.35)',textTransform:'uppercase',letterSpacing:'0.06em'}}>Tipo acolchados</label>
                <input className="pres-cell-input" value={d.tipo_acolchado} onChange={e=>setD(p=>({...p,tipo_acolchado:e.target.value}))} placeholder="ej: Vinilo"/>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function BudgetEditor({ id, onBack, onOpen }) {
  const [budget, setBudget]   = useState(null);
  const [items, setItems]     = useState([]);
  const [verSumas, setVerSumas] = useState(() => { try { return localStorage.getItem('pres_sumas') !== '0'; } catch { return true; } });
  const [pdfSubtotales, setPdfSubtotales] = useState(true);
  const sumasCap = verSumas ? sumasPorCapitulo(items) : {};
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [importing, setImporting] = useState(false);
  const [duplicando, setDuplicando] = useState(false);
  const [editandoNombre, setEditandoNombre] = useState(false);
  const [nombreInput, setNombreInput] = useState('');

  const guardarNombre = async () => {
    const nombre = nombreInput.trim();
    setEditandoNombre(false);
    if (!nombre || nombre === budget.budget_name) return;
    try {
      const { data } = await api.put(`/budgets/${id}`, { budget_name: nombre });
      setBudget(b => ({ ...b, budget_name: data.budget.budget_name }));
      flash('Nombre actualizado');
    } catch { flash('Error al renombrar', 'error'); }
  };
  const [savingFee, setSavingFee] = useState(false);
  const [msg, setMsg]         = useState(null);
  const [pdfIva, setPdfIva]   = useState('21');
  const [pdfIrpf, setPdfIrpf] = useState('0');
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [showPdfOptions, setShowPdfOptions] = useState(false);
  const [pdfShowUnitPrice, setPdfShowUnitPrice] = useState(true);
  const [pdfShowDiscount, setPdfShowDiscount]   = useState(true);
  const [pdfShowTotalCol, setPdfShowTotalCol]   = useState(true);
  const [pdfShowSavings, setPdfShowSavings]     = useState(true);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showPlanos, setShowPlanos] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [projects, setProjects] = useState([]);
  const [paymentOptions, setPaymentOptions] = useState([]);
  const [savingPaymentOption, setSavingPaymentOption] = useState(false);

  const flash = (text, type='success') => { setMsg({text,type}); setTimeout(()=>setMsg(null), 2500); };

  const handlePaymentOptionChange = async (value) => {
    const payment_option_id = value || null;
    setSavingPaymentOption(true);
    try {
      const { data } = await api.put(`/budgets/${id}`, { payment_option_id });
      setBudget(b => ({ ...b, payment_option_id: data.budget.payment_option_id, payment_option_text: data.budget.payment_option_text }));
      flash('Forma de pago actualizada');
    } catch { flash('Error al guardar la forma de pago', 'error'); }
    finally { setSavingPaymentOption(false); }
  };

  const [packVal, setPackVal] = useState('');
  const [packMode, setPackMode] = useState('eur'); // 'eur' (importe que ahorra) o 'pct'
  const [savingPack, setSavingPack] = useState(false);
  useEffect(() => {
    if (parseFloat(budget?.pack_discount_eur) > 0) { setPackMode('eur'); setPackVal(String(budget.pack_discount_eur)); }
    else if (parseFloat(budget?.pack_discount_pct) > 0) { setPackMode('pct'); setPackVal(String(budget.pack_discount_pct)); }
    else setPackVal('');
  }, [budget?.id]);
  // Lo que se ahorra el cliente con la oferta: en euros es sobre el total final (con IVA); aquí se pasa a sin IVA para calcular el beneficio.
  const packAhorroSinIva = (totalSinIva) => { const v = parseFloat(packVal) || 0; return packMode === 'eur' ? v / (1 + (parseFloat(pdfIva) || 0) / 100) : totalSinIva * v / 100; };
  const guardaPack = async () => {
    setSavingPack(true);
    try {
      const { data } = await api.put(`/budgets/${id}`, packMode === 'eur' ? { pack_discount_eur: packVal, pack_discount_pct: '' } : { pack_discount_pct: packVal, pack_discount_eur: '' });
      setBudget(b => ({ ...b, pack_discount_pct: data.budget.pack_discount_pct, pack_discount_eur: data.budget.pack_discount_eur }));
      flash(packVal && parseFloat(packVal) > 0 ? 'Oferta guardada' : 'Oferta quitada');
    } catch { flash('Error al guardar la oferta (¿falta el SQL v85?)', 'error'); }
    finally { setSavingPack(false); }
  };
  const [calendario, setCalendario] = useState([]);
  const [savingCal, setSavingCal] = useState(false);
  useEffect(() => { setCalendario(Array.isArray(budget?.payment_schedule) ? budget.payment_schedule : []); }, [budget?.id]);
  const guardaCalendario = async (lista) => {
    setSavingCal(true);
    try {
      const { data } = await api.put(`/budgets/${id}`, { payment_schedule: lista });
      setBudget(b => ({ ...b, payment_schedule: data.budget.payment_schedule }));
      flash('Calendario de pagos guardado');
    } catch { flash('Error al guardar el calendario de pagos (¿falta el SQL v83?)', 'error'); }
    finally { setSavingCal(false); }
  };
  const PRESETS_PAGO = [
    ['100% por adelantado', [{ concepto: 'Pago íntegro al firmar', pct: 100 }]],
    ['50% / 50%', [{ concepto: 'Al firmar / inicio', pct: 50 }, { concepto: 'Al finalizar', pct: 50 }]],
    ['50 / 40 / 10', [{ concepto: 'Al inicio (firma)', pct: 50 }, { concepto: 'A mitad de obra', pct: 40 }, { concepto: 'Al finalizar y entregar', pct: 10 }]],
    ['40 / 30 / 30', [{ concepto: 'Al firmar / inicio', pct: 40 }, { concepto: 'A mitad de obra', pct: 30 }, { concepto: 'Al finalizar', pct: 30 }]],
    // Reformas: los pagos van ligados a lo que se termina en obra, así el cliente paga por avance real y tú financias menos tiempo
    ['Reforma · 4 hitos', [{ concepto: 'Firma del presupuesto y reserva de fecha', pct: 30 }, { concepto: 'Demoliciones e instalaciones terminadas', pct: 30 }, { concepto: 'Albañilería y revestimientos terminados', pct: 30 }, { concepto: 'Entrega final y repaso de remates', pct: 10 }]],
    ['Reforma · 5 hitos', [{ concepto: 'Firma y reserva (acopio de materiales)', pct: 30 }, { concepto: 'Inicio de obra y demoliciones', pct: 20 }, { concepto: 'Instalaciones y albañilería terminadas', pct: 25 }, { concepto: 'Acabados y carpinterías colocados', pct: 20 }, { concepto: 'Entrega final y repaso de remates', pct: 5 }]],
    ['Reforma + equipamiento', [{ concepto: 'Firma y pedido del equipamiento (anticipo a proveedores)', pct: 40 }, { concepto: 'Inicio de obra', pct: 15 }, { concepto: 'Instalaciones y obra terminadas', pct: 20 }, { concepto: 'Llegada y montaje del equipamiento', pct: 20 }, { concepto: 'Entrega final y recepción', pct: 5 }]],
  ];
  const sumaCal = calendario.reduce((s, h) => s + (parseFloat(h.pct) || 0), 0);

  const [installNote, setInstallNote] = useState('');
  const [savingInstallNote, setSavingInstallNote] = useState(false);
  useEffect(() => { setInstallNote(budget?.install_shipping_note || ''); }, [budget?.id]);
  const handleSaveInstallNote = async () => {
    setSavingInstallNote(true);
    try {
      const { data } = await api.put(`/budgets/${id}`, { install_shipping_note: installNote });
      setBudget(b => ({ ...b, install_shipping_note: data.budget.install_shipping_note }));
      flash('Nota guardada');
    } catch { flash('Error al guardar la nota', 'error'); }
    finally { setSavingInstallNote(false); }
  };

  // Condiciones del contrato (texto que sale al final del PDF)
  const [condAbierto, setCondAbierto] = useState(false), [cond, setCond] = useState(null), [condOriginal, setCondOriginal] = useState(''), [condGuardando, setCondGuardando] = useState(false);
  const [hitosFirme, setHitosFirme] = useState(false);
  useEffect(() => { let vivo = true; api.get('/budgets/' + id + '/condiciones').then(r => { if (vivo) setHitosFirme(!!r.data.hitosSoloFirme); }).catch(() => {}); return () => { vivo = false; }; }, [id]);
  const abreCond = async () => {
    setCondAbierto(true); setCond(null);
    try { const [a, b] = await Promise.all([api.get('/budgets/' + id + '/condiciones'), api.get('/budgets/condiciones-base')]); setCond(a.data); setCondOriginal(b.data.original || ''); }
    catch { flash('No se pudieron cargar las condiciones', 'error'); setCondAbierto(false); }
  };
  const guardaCond = async (cuerpo, msg) => {
    setCondGuardando(true);
    try { const { data } = await api.put('/budgets/' + id + '/condiciones', cuerpo); setCond(data); setHitosFirme(!!data.hitosSoloFirme); flash(msg || 'Condiciones guardadas'); }
    catch { flash('No se pudieron guardar las condiciones', 'error'); }
    finally { setCondGuardando(false); }
  };
  const guardaPlantilla = async () => {
    if (!window.confirm('¿Guardar este texto como plantilla para todos los presupuestos nuevos?')) return;
    try { await api.put('/budgets/condiciones-base', { texto: cond.texto }); flash('Plantilla general guardada'); } catch (e) { flash(e.response?.data?.error || 'No se pudo guardar la plantilla', 'error'); }
  };
  const handlePdf = async () => {
    setGeneratingPdf(true);
    try {
      const base = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
      const token = localStorage.getItem('admin_token');
      const params = new URLSearchParams({
        iva: pdfIva, irpf: pdfIrpf,
        show_unit_price: pdfShowUnitPrice,
        show_discount: pdfShowDiscount,
        show_total_col: pdfShowTotalCol,
        show_savings: pdfShowSavings,
        show_subtotals: pdfSubtotales,
      });
      const res = await fetch(`${base}/budgets/${id}/pdf-cliente?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `presupuesto-${budget?.budget_number || 'cliente'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch { flash('Error al generar PDF', 'error'); }
    finally { setGeneratingPdf(false); }
  };

  // Excel para pedir precio a un proveedor (lo genera el servidor): solo las
  // partidas, sin costes/PVP/márgenes nuestros, con la columna Total ya con
  // fórmula para que él solo ponga su precio unitario.
  const [generandoExcel, setGenerandoExcel] = useState(false);
  const handleExcelProveedor = async () => {
    setGenerandoExcel(true);
    try {
      const base = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
      const token = localStorage.getItem('admin_token');
      const res = await fetch(`${base}/budgets/${id}/excel-proveedor`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `solicitud-precios-${budget?.budget_number || 'presupuesto'}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch { flash('Error al generar el Excel', 'error'); }
    finally { setGenerandoExcel(false); }
  };

  useEffect(() => {
    Promise.all([api.get(`/budgets/${id}`), api.get('/client-projects'), api.get('/budgets/payment-options')])
      .then(([b, p, po]) => {
        setBudget(b.data.budget);
        setItems(b.data.budget.items || []);
        setProjects(p.data.projects || []);
        setPaymentOptions(po.data.options || []);
      })
      .catch(() => flash('Error al cargar', 'error'))
      .finally(() => setLoading(false));
  }, [id]);

  const saveFee = async (patch = {}) => {
    setSavingFee(true);
    try {
      const b = { ...budget, ...patch };
      const { data } = await api.put(`/budgets/${id}`, { status: b.status, design_fee_type: b.design_fee_type, design_fee_value: b.design_fee_value, design_hours: b.design_hours });
      setBudget(prev => ({ ...prev, ...data.budget, ...patch }));
      flash('Guardado');
    } catch { flash('Error al guardar', 'error'); }
    finally { setSavingFee(false); }
  };

  const [catCats, setCatCats] = useState([]);
  const [libKey, setLibKey] = useState(0);
  useEffect(() => { api.get('/catalog/categories').then(r => setCatCats(r.data.categories || [])).catch(() => {}); }, []);

  const handleAddItem = async (form) => {
    form = { ...form };
    const guardarCat = form.guardar_cat; delete form.guardar_cat;
    const fotoFile = form.foto_file; delete form.foto_file;
    const fotoUrl = form.foto_url; delete form.foto_url;
    if (!guardarCat && fotoFile) {
      try { const fd = new FormData(); fd.append('file', fotoFile, fotoFile.name || 'foto.png'); const r = await api.post(`/budgets/${id}/items/foto`, fd); form.image_url = r.data?.url; }
      catch { flash('No se pudo subir la foto; la partida se añade sin ella', 'error'); }
    } else if (!guardarCat && fotoUrl) form.image_url = fotoUrl;
    if (guardarCat) {
      // Se guarda también como producto del catálogo (queda en la Biblioteca para futuros presupuestos)
      try {
        const isPvp = form.pricing_mode === 'pvp';
        const body = {
          category_id: guardarCat, name: form.name, brand: (form.brand || '').trim() || 'Genérico', pricing_unit: form.unit || 'ud',
          price: isPvp ? form.pvp_ref : form.unit_cost,
          purchase_dto: isPvp ? form.purchase_dto : '',
          default_margin_pct: isPvp ? '' : form.markup_pct,
          descripcion_cliente: form.descripcion_cliente,
          longitud: form.longitud, ancho: form.ancho, altura: form.altura,
          color_bastidor: form.color_bastidor, color_acolchado: form.color_acolchado, tipo_acolchado: form.tipo_acolchado,
        };
        const fd = new FormData();
        Object.entries(body).forEach(([k, v]) => { if (v != null && v !== '') fd.append(k, v); });
        if (fotoFile) fd.append('file', fotoFile);
        const r = await api.post('/catalog/products', fd);
        const pid = r.data?.product?.id;
        if (pid) form.catalog_product_id = pid;
        setLibKey(k => k + 1);
        flash('Guardada en la biblioteca');
      } catch { flash('La partida se añade, pero no se pudo guardar en la biblioteca', 'error'); }
    }
    const { data } = await api.post(`/budgets/${id}/items`, { ...form, unit_cost: parseFloat(form.unit_cost)||0, unit_price: parseFloat(form.unit_price)||0, markup_pct: parseFloat(form.markup_pct)||20, quantity: parseFloat(form.quantity)||1, pvp_ref: parseFloat(form.pvp_ref)||null, purchase_dto: parseFloat(form.purchase_dto)||null, pricing_mode: form.pricing_mode||'margin' });
    setItems(prev => [...prev, data.item]);
    if (data.aviso) flash(data.aviso, 'error');
  };

  const handleAddChapter = async (name, nivel = 1) => {
    const { data } = await api.post(`/budgets/${id}/items`, { name, is_chapter_header: true, nivel_capitulo: nivel, category: 'otro', quantity: 0, unit: 'ud', unit_cost: 0, markup_pct: 0, unit_price: 0 });
    setItems(prev => [...prev, data.item]);
    if (data.aviso) flash(data.aviso, 'error');
  };
  const handleNivelCapitulo = async (item, nivel) => {
    try {
      const { data } = await api.put(`/budgets/${id}/items/${item.id}`, { nivel_capitulo: nivel });
      if (Number(data.item?.nivel_capitulo) !== nivel) { flash('No se pudo cambiar: falta ejecutar la migración v92 en Supabase.', 'error'); return; }
      setItems(prev => prev.map(i => (i.id === item.id ? data.item : i)));
    } catch { flash('No se pudo cambiar el nivel', 'error'); }
  };
  // Convierte una partida ya creada en capítulo (para las que se hicieron sin la columna de capítulos)
  const handleConvertirCapitulo = async (item) => {
    try {
      const { data } = await api.put(`/budgets/${id}/items/${item.id}`, { is_chapter_header: true });
      if (!data.item?.is_chapter_header) { flash('No se pudo convertir: falta ejecutar la migración v91 en Supabase.', 'error'); return; }
      setItems(prev => prev.map(i => (i.id === item.id ? data.item : i)));
    } catch { flash('No se pudo convertir en capítulo', 'error'); }
  };

  const handleUpdateItem = async (itemId, d) => {
    try {
      const { data } = await api.put(`/budgets/${id}/items/${itemId}`, {
        name: d.name, category: d.category, quantity: parseFloat(d.quantity)||1, unit: d.unit,
        unit_cost: parseFloat(d.unit_cost)||0, markup_pct: parseFloat(d.markup_pct)||0,
        unit_price: parseFloat(d.unit_price)||0, discount_pct: parseFloat(d.discount_pct)||0,
        pvp_ref: parseFloat(d.pvp_ref)||null, purchase_dto: parseFloat(d.purchase_dto)||null,
        pricing_mode: d.pricing_mode||'margin',
        brand: d.brand||null, longitud: d.longitud||null, ancho: d.ancho||null, altura: d.altura||null,
        color_bastidor: d.color_bastidor||null, color_acolchado: d.color_acolchado||null, tipo_acolchado: d.tipo_acolchado||null,
        ...(d.descripcion_cliente != null ? { descripcion_cliente: d.descripcion_cliente || null } : {}),
        ...(d.ya_abonado !== undefined && d.ya_abonado !== null ? { ya_abonado: d.ya_abonado === true } : {}),
      });
      setItems(prev => prev.map(i => i.id === itemId ? data.item : i));
      setEditingId(null);
      flash('Partida guardada');
    } catch (err) {
      flash('Error al guardar partida', 'error');
      console.error('handleUpdateItem error:', err);
    }
  };

  const handleDeleteItem = async (itemId) => {
    await api.delete(`/budgets/${id}/items/${itemId}`);
    setItems(prev => prev.filter(i => i.id !== itemId));
  };

  const handleDuplicateItem = async (item) => {
    try {
      const { data } = await api.post(`/budgets/${id}/items`, {
        name: item.name, category: item.category, quantity: item.quantity, unit: item.unit,
        unit_cost: item.unit_cost, markup_pct: item.markup_pct, unit_price: item.unit_price,
        discount_pct: item.discount_pct, pvp_ref: item.pvp_ref, purchase_dto: item.purchase_dto,
        pricing_mode: item.pricing_mode, catalog_product_id: item.catalog_product_id,
        brand: item.brand, longitud: item.longitud, ancho: item.ancho, altura: item.altura,
        color_bastidor: item.color_bastidor, color_acolchado: item.color_acolchado, tipo_acolchado: item.tipo_acolchado,
        descripcion_cliente: item.descripcion_cliente || null,
        ya_abonado: item.ya_abonado === true ? true : undefined,
      });
      setItems(prev => [...prev, data.item]);
      flash('Partida duplicada');
    } catch { flash('Error al duplicar', 'error'); }
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    if (!active || !over || active.id === over.id) return;
    const oldIndex = items.findIndex(i => i.id === active.id);
    const newIndex = items.findIndex(i => i.id === over.id);
    const newItems = arrayMove(items, oldIndex, newIndex);
    setItems(newItems);
    try { await api.put(`/budgets/${id}/items/reorder`, { ids: newItems.map(i => i.id) }); }
    catch { flash('Error al reordenar', 'error'); }
  };

  const handleImport = async () => {
    setImporting(true);
    try { const { data } = await api.post(`/budgets/${id}/import`); setItems(prev => [...prev, ...(data.items||[])]); flash(data.message || 'Importado'); }
    catch { flash('Error al importar', 'error'); }
    finally { setImporting(false); }
  };

  const handleDuplicar = async () => {
    setDuplicando(true);
    try {
      const { data } = await api.post(`/budgets/${id}/duplicate`);
      flash('Presupuesto duplicado');
      onOpen?.(data.budget.id);
    } catch { flash('Error al duplicar', 'error'); }
    finally { setDuplicando(false); }
  };

  const handleInsertFromLibrary = async (product, quantity = 1) => {
    // Mismo criterio que usa el Asistente IA (server/utils/pricing.js): si el
    // producto tiene un dto. de compra configurado, el precio de catálogo es
    // el PVP (modo pvp); si no, es su coste y se le suma el margen por
    // defecto del producto (o 20% si no tiene ninguno).
    const price = parseFloat(product.price) || 0;
    const dto = parseFloat(product.purchase_dto) || 0;
    const isPvp = dto > 0;
    const margin = product.default_margin_pct != null && product.default_margin_pct !== '' ? parseFloat(product.default_margin_pct) : 20;
    await handleAddItem({
      name: product.name,
      category: product.category?.type || 'material',
      unit: product.pricing_unit || 'ud',
      unit_cost: isPvp ? parseFloat((price * (1 - dto / 100)).toFixed(2)) : price,
      markup_pct: isPvp ? 0 : margin,
      unit_price: isPvp ? price : parseFloat((price * (1 + margin / 100)).toFixed(2)),
      pricing_mode: isPvp ? 'pvp' : 'margin',
      pvp_ref: isPvp ? price : null,
      purchase_dto: isPvp ? dto : null,
      catalog_product_id: product.id,
      brand: product.brand || null,
      longitud: product.longitud || null,
      ancho: product.ancho || null,
      altura: product.altura || null,
      color_bastidor: product.color_bastidor || null,
      color_acolchado: product.color_acolchado || null,
      tipo_acolchado: product.tipo_acolchado || null,
      accessories_note: product.included_accessories || null,
      descripcion_cliente: product.descripcion_cliente || null,
      quantity,
    });
    flash('Partida insertada desde catálogo');
  };

  const handleAddFromPlanos = async (filas) => {
    for (const f of filas) {
      if (f.tipo === 'catalogo') await handleInsertFromLibrary(f.producto, f.cantidad);
      else await handleAddItem({ name: f.nombre, category: f.categoria || 'reformas', unit: f.unidad || 'ud', unit_cost: 0, markup_pct: 20, unit_price: 0, quantity: f.cantidad });
    }
    flash(`${filas.length} partida${filas.length === 1 ? '' : 's'} añadida${filas.length === 1 ? '' : 's'} desde los planos`);
  };

  const handleLinked = async (projectId) => {
    const project = projects.find(p => p.id === projectId);
    setBudget(prev => ({ ...prev, project_id: projectId, project }));
    flash('Proyecto vinculado');
  };

  if (loading) return <div className="ap-loading">Cargando…</div>;
  if (!budget) return null;

  const sum = computeSummary(items, budget);
  const reservaRev = ingresosReserva(items), subtotalLineas = sum.itemRev + sum.fee;
  const baseHitos = (hitosFirme && reservaRev > 0 && subtotalLineas > 0) ? sum.totalRev * Math.max(0, 1 - reservaRev / subtotalLineas) : sum.totalRev;
  const realItems = items.filter(i => !i.is_chapter_header);
  const totalItemCost = realItems.reduce((s,i)=>(parseFloat(i.unit_cost)||0)*(parseFloat(i.quantity)||1)+s, 0);
  const totalItemPvp  = realItems.reduce((s,i)=>(parseFloat(i.unit_price)||0)*(parseFloat(i.quantity)||1)+s, 0);
  const unlinkedProjects = projects.filter(p => p.id !== budget.project_id);

  return (
    <div className="pres-editor" style={{ paddingRight: showLibrary ? 330 : 0 }}>
      {showPlanos && budget.project_id && <CantidadesPlanos projectId={budget.project_id} onClose={() => setShowPlanos(false)} onAdd={handleAddFromPlanos} />}
      {showLibrary && <CatalogLibraryPanel key={libKey} onInsert={handleInsertFromLibrary} onClose={() => setShowLibrary(false)} />}
      {showLinkModal && <LinkProjectModal projects={unlinkedProjects.length > 0 ? unlinkedProjects : projects} budgetId={id} onClose={() => setShowLinkModal(false)} onLinked={handleLinked} />}

      <div className="pres-editor-head">
        <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={onBack}><ArrowLeft size={14}/> Volver</button>
        <div className="pres-editor-title">
          {budget.project ? (
            <><span className="pres-editor-client">{budget.project.client_name}</span><h2>{budget.project.project_name} <span style={{ fontSize: '0.75rem', color: '#baafa5', fontWeight: 400, marginLeft: 8 }}>{budget.budget_number}</span></h2></>
          ) : (
            <>
              <span className="pres-editor-client" style={{ color: '#baafa5' }}>{budget.budget_number}</span>
              {editandoNombre ? (
                <input
                  autoFocus value={nombreInput} onChange={e => setNombreInput(e.target.value)}
                  onBlur={guardarNombre} onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditandoNombre(false); }}
                  style={{ fontSize: '1.3rem', fontWeight: 600, background: 'transparent', border: 'none', borderBottom: '1px solid #baafa5', color: '#fff', outline: 'none', padding: '2px 0', width: '100%' }}
                />
              ) : (
                <h2 onClick={() => { setNombreInput(budget.budget_name || ''); setEditandoNombre(true); }} style={{ cursor: 'pointer' }} title="Clic para renombrar">
                  {budget.budget_name || 'Sin nombre'} <Pencil size={12} style={{ opacity: 0.4, marginLeft: 4 }}/>
                </h2>
              )}
            </>
          )}
        </div>
        <div className="pres-editor-right">
          <MsgBanner msg={msg}/>
          {!budget.project_id && <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setShowLinkModal(true)}><Link size={13}/> Vincular proyecto</button>}
          <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleDuplicar} disabled={duplicando}><Copy size={13}/> {duplicando ? 'Duplicando…' : 'Duplicar'}</button>
          {budget.project_id && <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setShowPlanos(true)}><Ruler size={13}/> Desde planos</button>}
          <button className={`ap-btn ap-btn-sm ${showLibrary ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => setShowLibrary(v => !v)}><BookOpen size={13}/> Biblioteca</button>
          <select className="pres-cell-select" value={budget.status} onChange={e => { const s=e.target.value; setBudget(b=>({...b,status:s})); saveFee({status:s}); }}>
            {Object.entries(STATUS_CFG).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>
      </div>

      <div className="pres-summary">
        {[
          { label: 'Coste total',     val: fmt(sum.itemCost) },
          { label: 'PVP artículos',   val: fmt(sum.itemRev) },
          { label: 'Honorarios',      val: fmt(sum.fee) },
          { label: 'Total cliente',   val: fmt(sum.totalRev), color: '#baafa5', accent: true },
          { label: 'Beneficio bruto', val: fmt(sum.profit),   color: sum.profit >= 0 ? '#8bae8f' : '#ae8b8b' },
          { label: 'Margen',          val: `${sum.margin.toFixed(1)}%`, color: sum.margin >= 20 ? '#8bae8f' : sum.margin >= 10 ? '#baafa5' : '#ae8b8b' },
        ].map(c => (
          <div key={c.label} className={`pres-sum-card${c.accent?' pres-sum-card--accent':''}`}>
            <span>{c.label}</span>
            <strong style={c.color?{color:c.color}:{}}>{c.val}</strong>
          </div>
        ))}
      </div>

      {parseFloat(packVal) > 0 && (() => {
        const ahorro = packAhorroSinIva(sum.totalRev);
        const totalPack = sum.totalRev - ahorro;
        const benPack = totalPack - sum.itemCost;
        const margPack = totalPack > 0 ? (benPack / totalPack) * 100 : 0;
        const dif = benPack - sum.profit;
        return (
          <div style={{display:'flex',alignItems:'center',gap:'1.5rem',flexWrap:'wrap',padding:'0.7rem 1rem',margin:'0 0 0.75rem',background:'rgba(139,174,143,0.07)',border:'1px dashed rgba(139,174,143,0.55)',borderRadius:8}}>
            <span style={{fontSize:'0.72rem',color:'#a9cdad',fontWeight:600}}>Si el cliente acepta la oferta (ahorra {fmt(ahorro)}{packMode === 'eur' ? ' con IVA' : ''})</span>
            <span style={{fontSize:'0.78rem',color:'rgba(255,255,255,0.7)'}}>Total cliente <strong style={{color:'#fff'}}>{fmt(totalPack)}</strong></span>
            <span style={{fontSize:'0.78rem',color:'rgba(255,255,255,0.7)'}}>Beneficio <strong style={{color: benPack >= 0 ? '#8bae8f' : '#ae8b8b'}}>{fmt(benPack)}</strong> <span style={{color:'rgba(255,255,255,0.4)'}}>({dif >= 0 ? '+' : ''}{fmt(dif)} vs. sin oferta)</span></span>
            <span style={{fontSize:'0.78rem',color:'rgba(255,255,255,0.7)'}}>Margen <strong style={{color: margPack >= 20 ? '#8bae8f' : margPack >= 10 ? '#baafa5' : '#ae8b8b'}}>{margPack.toFixed(1)}%</strong> <span style={{color:'rgba(255,255,255,0.4)'}}>(antes {sum.margin.toFixed(1)}%)</span></span>
          </div>
        );
      })()}

      <div className="pres-fee-box">
        <span className="pres-fee-label">Honorarios</span>
        <select className="pres-cell-select" value={budget.design_fee_type} onChange={e=>setBudget(b=>({...b,design_fee_type:e.target.value}))} onBlur={()=>saveFee()}>
          {FEE_TYPES.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
        <div className="pres-fee-field">
          <span>{budget.design_fee_type==='percentage'?'%':'€'}</span>
          <input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.01" value={budget.design_fee_value||0} onChange={e=>setBudget(b=>({...b,design_fee_value:e.target.value}))} onBlur={()=>saveFee()} />
        </div>
        {budget.design_fee_type==='hourly' && (
          <div className="pres-fee-field">
            <span>h</span>
            <input className="pres-cell-input pres-cell-num" type="number" min="0" step="0.5" value={budget.design_hours||0} onChange={e=>setBudget(b=>({...b,design_hours:e.target.value}))} onBlur={()=>saveFee()} />
          </div>
        )}
        <div style={{width:'1px',background:'rgba(255,255,255,0.08)',margin:'0 4px',alignSelf:'stretch'}}/>
        <span className="pres-fee-label" style={{color:'#e74c3c'}}>Dto. global</span>
        <div className="pres-fee-field">
          <span>%</span>
          <input className="pres-cell-input pres-cell-num" type="number" min="0" max="100" step="0.5"
            value={budget.global_discount_pct||0}
            onChange={e=>setBudget(b=>({...b,global_discount_pct:e.target.value}))}
            onBlur={async()=>{
              try { await api.put(`/budgets/${id}`, { global_discount_pct: parseFloat(budget.global_discount_pct)||0 }); flash('Descuento guardado'); }
              catch { flash('Error al guardar', 'error'); }
            }}
            style={{width:52}}
          />
        </div>
        <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>saveFee()} disabled={savingFee}>{savingFee?'…':'Guardar'}</button>
      </div>

      <div className="pres-items-wrap">
        <div className="pres-items-toolbar">
          <span className="pres-items-title">Partidas <span className="pres-items-count">{realItems.length}</span></span>
          <div style={{display:'flex',alignItems:'center',gap:'0.5rem',flexWrap:'wrap'}}>
          <div style={{display:'flex',alignItems:'center',gap:'0.4rem',flexWrap:'wrap'}}>
              <label style={{display:'flex',alignItems:'center',gap:4,fontSize:'0.7rem',color: verSumas ? '#baafa5' : 'rgba(255,255,255,0.4)',cursor:'pointer',userSelect:'none'}} title="Enseña en cada capítulo la suma de sus partidas (una zona suma también sus oficios)"><input type="checkbox" checked={verSumas} onChange={e=>{setVerSumas(e.target.checked);try{localStorage.setItem('pres_sumas',e.target.checked?'1':'0');}catch{}}} style={{accentColor:'#baafa5'}}/>Sumas por capítulo</label>
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={()=>setShowPdfOptions(v=>!v)} style={{fontSize:'0.7rem'}}>⚙ PDF opciones</button>
              {showPdfOptions && (
                <div style={{display:'flex',alignItems:'center',gap:'0.5rem',flexWrap:'wrap',padding:'0.4rem 0.6rem',background:'rgba(255,255,255,0.04)',borderRadius:6,border:'1px solid rgba(255,255,255,0.08)'}}>
                  <span style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)'}}>IVA%</span>
                  <input className="ap-field-input" type="number" min="0" max="100" value={pdfIva} onChange={e=>setPdfIva(e.target.value)} style={{width:45}} />
                  <span style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)'}}>IRPF%</span>
                  <input className="ap-field-input" type="number" min="0" max="100" value={pdfIrpf} onChange={e=>setPdfIrpf(e.target.value)} style={{width:45}} />
                  <span style={{width:'1px',background:'rgba(255,255,255,0.1)',alignSelf:'stretch'}}/>
                  {[
                    ['P. unitario', pdfShowUnitPrice, setPdfShowUnitPrice],
                    ['Dto%', pdfShowDiscount, setPdfShowDiscount],
                    ['Total línea', pdfShowTotalCol, setPdfShowTotalCol],
                    ['Bloque ahorro', pdfShowSavings, setPdfShowSavings],
                    ['Sumas por capítulo', pdfSubtotales, setPdfSubtotales],
                  ].map(([label, val, setter]) => (
                    <label key={label} style={{display:'flex',alignItems:'center',gap:4,fontSize:'0.7rem',color: val ? '#baafa5' : 'rgba(255,255,255,0.3)',cursor:'pointer',userSelect:'none'}}>
                      <input type="checkbox" checked={val} onChange={e=>setter(e.target.checked)} style={{accentColor:'#baafa5'}} />
                      {label}
                    </label>
                  ))}
                  <span style={{width:'1px',background:'rgba(255,255,255,0.1)',alignSelf:'stretch'}}/>
                  <span style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)'}}>Forma de pago</span>
                  <select className="ap-select" value={budget.payment_option_id||''} onChange={e=>handlePaymentOptionChange(e.target.value)} disabled={savingPaymentOption} style={{fontSize:'0.72rem',maxWidth:220}}>
                    <option value="">(ninguna / texto genérico)</option>
                    {paymentOptions.map(o=><option key={o.id} value={o.id}>{o.text.length>50?o.text.slice(0,50)+'…':o.text}</option>)}
                  </select>
                </div>
              )}
              {showPdfOptions && (
                <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',padding:'0.5rem 0.6rem',background:'rgba(255,255,255,0.04)',borderRadius:6,border:'1px solid rgba(255,255,255,0.08)',width:'100%'}}>
                  <span style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)'}}>Oferta «si contratas todo junto»:</span>
                  <input className="ap-field-input" type="number" min="0" step={packMode === 'eur' ? 50 : 0.5} value={packVal} onChange={e=>setPackVal(e.target.value)} placeholder="0" style={{width:90,flex:'none',minWidth:0,fontSize:'0.72rem'}} />
                  <select className="ap-select" value={packMode} onChange={e=>setPackMode(e.target.value)} style={{fontSize:'0.72rem',width:'auto',flex:'none',minWidth:0}}>
                    <option value="eur">€ (el cliente ve «Ahorras X €»)</option>
                    <option value="pct">% de descuento</option>
                  </select>
                  {parseFloat(packVal) > 0 && <span className="pres-mono" style={{fontSize:'0.72rem',color:'#8bae8f'}}>→ el cliente ahorra {packMode === 'eur' ? fmt(parseFloat(packVal)) : fmt(sum.totalRev * parseFloat(packVal) / 100) + ' (sin IVA)'}</span>}
                  {parseFloat(packVal) > 0 && (() => {
                    const tp = sum.totalRev - packAhorroSinIva(sum.totalRev);
                    const bp = tp - sum.itemCost;
                    const mp = tp > 0 ? (bp / tp) * 100 : 0;
                    return <span className="pres-mono" style={{fontSize:'0.72rem',color: bp >= 0 ? '#8bae8f' : '#ae8b8b',fontWeight:700}}>Tu beneficio: {fmt(bp)} · margen {mp.toFixed(1)}%</span>;
                  })()}
                  <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" style={{marginLeft:'auto',fontSize:'0.7rem'}} disabled={savingPack} onClick={guardaPack}>{savingPack ? '…' : 'Guardar oferta'}</button>
                </div>
              )}
              {showPdfOptions && (
                <div style={{display:'flex',flexDirection:'column',gap:6,padding:'0.5rem 0.6rem',background:'rgba(255,255,255,0.04)',borderRadius:6,border:'1px solid rgba(255,255,255,0.08)',width:'100%'}}>
                  <div style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
                    <span style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)'}}>Calendario de pagos del cliente:</span>
                    {PRESETS_PAGO.map(([n, l]) => <button key={n} type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{fontSize:'0.68rem'}} onClick={() => setCalendario(l.map(h => ({ ...h })))}>{n}</button>)}
                    <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{fontSize:'0.68rem'}} onClick={() => setCalendario(c => [...c, { concepto: '', pct: 0 }])}>+ Hito</button>
                  </div>
                  {calendario.map((h, i) => (
                    <div key={i} style={{display:'flex',alignItems:'center',gap:6}}>
                      <input className="ap-field-input" value={h.concepto} onChange={e => setCalendario(c => c.map((x, j) => j === i ? { ...x, concepto: e.target.value } : x))} placeholder="Ej: Al firmar el contrato" style={{flex:1,fontSize:'0.72rem',minWidth:140}} />
                      <input className="ap-field-input" type="number" min="0" max="100" step="1" value={h.pct} onChange={e => setCalendario(c => c.map((x, j) => j === i ? { ...x, pct: e.target.value } : x))} style={{width:64,flex:'none',minWidth:0,fontSize:'0.72rem'}} />
                      <span style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)'}}>%</span>
                      <span className="pres-mono" style={{fontSize:'0.72rem',minWidth:90,textAlign:'right',color:'#baafa5'}}>{fmt(baseHitos * (parseFloat(h.pct) || 0) / 100)}</span>
                      <button type="button" className="ap-btn-icon" onClick={() => setCalendario(c => c.filter((_, j) => j !== i))} title="Quitar hito"><X size={12}/></button>
                    </div>
                  ))}
                  {reservaRev > 0 && (
                    <label style={{display:'flex',alignItems:'flex-start',gap:8,cursor:'pointer',fontSize:'0.72rem',color:'rgba(255,255,255,0.75)',padding:'2px 0'}}>
                      <input type="checkbox" checked={hitosFirme} onChange={e => guardaCond({ hitosSoloFirme: e.target.checked }, e.target.checked ? 'Hitos calculados sobre lo firme' : 'Hitos calculados sobre el total')} style={{marginTop:2}} />
                      <span><b>Calcular los hitos solo sobre lo firme</b> (sin las reservas por pendientes e imprevistos). Base de los hitos: <b>{fmt(baseHitos)}</b>{hitosFirme && <> · reservas fuera de los hitos: <b>{fmt(sum.totalRev - baseHitos)}</b></>}. {hitosFirme ? 'Las reservas se facturan aparte, al aprobarse.' : 'Ahora los hitos incluyen las reservas.'}</span>
                    </label>
                  )}
                  {(calendario.length > 0 || (budget.payment_schedule || []).length > 0) && (
                    <div style={{display:'flex',alignItems:'center',gap:8}}>
                      <span style={{fontSize:'0.7rem',color: Math.abs(sumaCal - 100) < 0.01 ? '#8bae8f' : '#e08a82'}}>Suma: {sumaCal}% {Math.abs(sumaCal - 100) < 0.01 ? '✓' : '(debería sumar 100%)'}</span>
                      <span style={{fontSize:'0.66rem',color:'rgba(255,255,255,0.35)'}}>Importes sin IVA aquí; en el PDF salen con el IVA que elijas.</span>
                      <button type="button" className="ap-btn ap-btn-primary ap-btn-sm" style={{marginLeft:'auto',fontSize:'0.7rem'}} disabled={savingCal} onClick={() => guardaCalendario(calendario)}>{savingCal ? '…' : 'Guardar calendario'}</button>
                    </div>
                  )}
                </div>
              )}
              {budget.status === 'aprobado' && <GananciaObra presupuestoId={budget.id} />}
              {budget.status === 'aprobado' && budget.project_id && <CobrosPanel presupuestoId={budget.id} />}
              {showPdfOptions && (
                <div style={{display:'flex',alignItems:'center',gap:'0.5rem',flexWrap:'wrap',padding:'0.4rem 0.6rem',background:'rgba(255,255,255,0.04)',borderRadius:6,border:'1px solid rgba(255,255,255,0.08)',width:'100%'}}>
                  <span style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.4)',flexShrink:0}}>Nota instalación/envío</span>
                  <input className="ap-field-input" value={installNote} onChange={e=>setInstallNote(e.target.value)} placeholder="Ej: Instalación, montaje y envío: pendientes de valorar (varían según ciudad, acceso y planta)." style={{flex:1,fontSize:'0.72rem',minWidth:200}} />
                  <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleSaveInstallNote} disabled={savingInstallNote} style={{fontSize:'0.7rem'}}>{savingInstallNote?'…':'Guardar'}</button>
                </div>
              )}
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={abreCond} title="Texto del contrato que sale al final del PDF: partidas pendientes, imprevistos, hitos de pago, plazos y garantía" style={{fontSize:'0.7rem'}}>Condiciones del contrato</button>
              {condAbierto && (
                <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',zIndex:1000,display:'grid',placeItems:'center'}} onClick={() => setCondAbierto(false)}>
                  <div onClick={e => e.stopPropagation()} style={{width:'min(860px,94vw)',maxHeight:'90vh',overflowY:'auto',background:'#161616',color:'#fff',borderRadius:12,padding:20,border:'1px solid rgba(255,255,255,0.12)'}}>
                    <div style={{display:'flex',alignItems:'center',marginBottom:8}}><b style={{flex:1,fontSize:'1rem'}}>Condiciones del contrato</b><span onClick={() => setCondAbierto(false)} style={{cursor:'pointer',opacity:0.7}}>✕</span></div>
                    {!cond ? <div style={{opacity:0.6}}>Cargando…</div> : (<>
                      <div style={{fontSize:'0.75rem',opacity:0.65,marginBottom:8,lineHeight:1.5}}>Este texto sale al final del PDF del cliente, con un espacio para las firmas. Completa los huecos <b>[___]</b> (días, % e importes). Es una propuesta de redacción: que la revise un abogado o tu gestoría antes de usarla como contrato.</div>
                      <textarea value={cond.texto} onChange={e => setCond(c => ({ ...c, texto: e.target.value }))} rows={18} style={{width:'100%',boxSizing:'border-box',background:'#0f0f0f',color:'#fff',border:'1px solid rgba(255,255,255,0.15)',borderRadius:8,padding:10,fontSize:'0.8rem',lineHeight:1.5,fontFamily:'inherit'}} />
                      <label style={{display:'flex',alignItems:'center',gap:8,marginTop:10,cursor:'pointer',fontSize:'0.8rem'}}><input type="checkbox" checked={cond.incluir} onChange={e => setCond(c => ({ ...c, incluir: e.target.checked }))} />Incluir las condiciones en el PDF de este presupuesto</label>
                      <label style={{display:'flex',alignItems:'flex-start',gap:8,marginTop:8,cursor:'pointer',fontSize:'0.8rem'}}><input type="checkbox" checked={cond.hitosSoloFirme} onChange={e => setCond(c => ({ ...c, hitosSoloFirme: e.target.checked }))} style={{marginTop:3}} /><span><b>Calcular los hitos de pago solo sobre lo firme</b><br /><span style={{opacity:0.65,fontSize:'0.72rem'}}>Los capítulos «Reserva…» (pendientes de definir e imprevistos) no entran en los hitos: se facturan aparte, cuando se aprueban y por su importe real. El PDF lo deja escrito con las dos cantidades.</span></span></label>
                      <div style={{display:'flex',gap:8,marginTop:14,flexWrap:'wrap'}}>
                        <button className="ap-btn ap-btn-primary ap-btn-sm" disabled={condGuardando} onClick={() => guardaCond({ texto: cond.texto, incluir: cond.incluir, hitosSoloFirme: cond.hitosSoloFirme })}>{condGuardando ? 'Guardando…' : 'Guardar en este presupuesto'}</button>
                        <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={guardaPlantilla}>Guardar como plantilla general</button>
                        <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setCond(c => ({ ...c, texto: condOriginal }))} title="Vuelve al texto original propuesto">Restaurar el texto original</button>
                        <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setCondAbierto(false)}>Cerrar</button>
                      </div>
                    </>)}
                  </div>
                </div>
              )}
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleExcelProveedor} disabled={generandoExcel} title="Excel con las partidas sin precios nuestros y el total con fórmula, para que el proveedor ponga el suyo" style={{fontSize:'0.7rem'}}>{generandoExcel ? 'Generando…' : 'Excel proveedor'}</button>
              <button className="ap-btn ap-btn-primary ap-btn-sm" onClick={handlePdf} disabled={generatingPdf}>{generatingPdf ? 'Generando…' : 'PDF cliente'}</button>
              {budget.pdf_url && (
                <a
                  href={budget.pdf_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ap-btn ap-btn-ghost ap-btn-sm"
                  style={{ fontSize: '0.7rem' }}
                  title={budget.pdf_generated_at ? `Generado el ${new Date(budget.pdf_generated_at).toLocaleString('es-ES')}` : undefined}
                >
                  📄 PDF guardado
                </a>
              )}
            </div>
            {budget.project_id && (
              <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={handleImport} disabled={importing}>
                <RotateCcw size={13}/> {importing?'Importando…':'Importar del proyecto'}
              </button>
            )}
          </div>
        </div>

        <div className="pres-table-scroll">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map(i => i.id)} strategy={verticalListSortingStrategy}>
          <table className="pres-table">
            <colgroup><col/><col/><col/><col/><col/><col/><col/><col/><col/><col/><col/><col/><col/></colgroup>
            <thead>
              <tr>
                <th>Descripción</th><th>Categoría</th><th>Cant</th><th>Ud</th>
                <th>Modo</th>
                <th title="PVP catálogo proveedor">PVP cat.</th>
                <th style={{color:'#ae9e8b'}} title="Tu dto de compra">Dto compra</th>
                <th>Coste ud.</th>
                <th>Margen %</th>
                <th>Precio venta</th>
                <th style={{color:'#e74c3c'}} title="Dto visible al cliente en PDF">Dto cliente</th>
                <th className="pres-col-pvp">Total cliente</th>
                <th style={{color:'#8bae8f'}}>Margen €</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) =>
                item.is_chapter_header ? (
                  <ChapterRow key={item.id} item={item} onEdit={handleUpdateItem} onDelete={handleDeleteItem} suma={verSumas ? sumasCap[item.id] : null} onNivel={handleNivelCapitulo} />
                ) : editingId === item.id ? (
                  <ItemRowEdit key={item.id} item={item} onSave={d=>handleUpdateItem(item.id,d)} onCancel={()=>setEditingId(null)} />
                ) : (
                  <ItemRowDisplay key={item.id} item={item} onChapter={()=>handleConvertirCapitulo(item)} onEdit={()=>setEditingId(item.id)} onDelete={()=>handleDeleteItem(item.id)} onDuplicate={()=>handleDuplicateItem(item)} />
                )
              )}
              <NewItemRow categories={catCats} onAdd={handleAddItem} onAddChapter={handleAddChapter} />
            </tbody>
            {realItems.length > 0 && (
              <tfoot>
                <tr className="pres-tfoot-row">
                  <td colSpan={10} style={{textAlign:'right',paddingRight:'0.75rem',color:'rgba(255,255,255,0.4)',fontSize:'0.72rem',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.06em'}}>TOTAL CLIENTE (con honorarios)</td>
                  <td className="pres-mono pres-col-pvp">{fmt(sum.totalRev)}</td>
                  <td className="pres-mono" style={{color: sum.profit >= 0 ? '#8bae8f' : '#ae8b8b', fontSize:'0.78rem'}}>{fmt(sum.profit)}</td>
                  <td/>
                </tr>
              </tfoot>
            )}
          </table>
            </SortableContext>
          </DndContext>
        </div>
      </div>
    </div>
  );
}

export function SectionPresupuestos({ initialBudgetId } = {}) {
  const [view, setView]         = useState(initialBudgetId ? 'editor' : 'list');
  const [budgetId, setBudgetId] = useState(initialBudgetId || null);

  return (
    <div className="ap-section">
      {view === 'list' ? (
        <>
          <div className="ap-section-head"><div><h1>Presupuestos</h1><p>Calcula costes, márgenes y honorarios.</p></div></div>
          <BudgetList onOpen={id => { setBudgetId(id); setView('editor'); }} />
        </>
      ) : (
        <>
          <div className="ap-section-head" style={{marginBottom:0}}><h1>Presupuestos</h1></div>
          <BudgetEditor id={budgetId} onBack={() => { setBudgetId(null); setView('list'); }} onOpen={setBudgetId} />
        </>
      )}
    </div>
  );
}
