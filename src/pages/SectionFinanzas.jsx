import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../services/api';
import { Wallet, TrendingUp, TrendingDown, Plus, X, Trash2, BarChart2, PieChart, Users, Check, Pencil, ChevronDown, ChevronUp } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { SearchableSelect } from '../components/SearchableSelect';
import { SectionMisComisiones } from './SectionMisComisiones';
import { PlanEditor } from '../components/PlanObjetivos';
import { GastosClasificados } from '../components/GastosClasificados';
import { ResultadoSimple } from '../components/ResultadoSimple';
import './SectionFinanzas.css';

function fmt(n) {
  return Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
}

function fmtMesCorto(mes) {
  const [y, m] = mes.split('-');
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('es-ES', { month: 'short' }).replace('.', '');
}

function explicacionComision(v) {
  const pctCobrado = v.presupuesto > 0 ? Math.round((v.montoCobrado / v.presupuesto) * 100) : 0;
  if (v.tipo === 'fijo') {
    return `Cobró ${fmt(v.montoCobrado)} este periodo (${pctCobrado}% del presupuesto). Su comisión en este proyecto es fija — ${fmt(v.valorConfig)} en total — así que le corresponde esa parte: ${fmt(v.devengado)}.`;
  }
  return `Cobró ${fmt(v.montoCobrado)} este periodo, que a su margen previsto (beneficio ${fmt(v.beneficioPrevisto)} sobre ${fmt(v.presupuesto)}) es ${fmt(v.montoCobrado * (v.beneficioPrevisto / v.presupuesto))} de beneficio. Su comisión es el ${v.valorConfig}% de eso → ${fmt(v.devengado)}.`;
}

function fmtPeriodoLargo(clave, tipo) {
  if (tipo === 'año') return clave;
  if (tipo === 'trimestre') return clave.replace('-Q', ' · T');
  const [y, m] = clave.split('-');
  const nombre = new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

// Las comisiones se pagan a mes vencido: lo generado en un mes se paga en la
// primera semana del mes siguiente — solo tiene sentido para periodos de
// tipo "mes" (trimestre/año no tienen esta regla de pago tan concreta).
function fechaPagoPrevista(clave, tipo) {
  if (tipo !== 'mes') return null;
  const [y, m] = clave.split('-').map(Number);
  const siguiente = new Date(y, m, 1); // m ya es el índice 0-based del mes SIGUIENTE (m=8 → septiembre)
  const nombre = siguiente.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  const vencimiento = new Date(y, m, 7); // "primera semana" ≈ hasta el día 7
  return { texto: `primera semana de ${nombre}`, vencido: new Date() > vencimiento };
}


const CATEGORIAS_GASTO = ['Nóminas', 'Materiales', 'Marketing', 'Software', 'Alquiler', 'Comisiones', 'Devolución', 'Fiscal', 'Otros'];
const CATEGORIAS_INGRESO = ['Venta proyecto', 'Anticipo', 'Diseño', 'Otros'];
const METODOS_PAGO = ['Transferencia', 'Tarjeta', 'Efectivo', 'Bizum', 'Otro'];

function MovimientoModal({ tipoInicial, movimiento, onClose, onSaved, onSavedContinue }) {
  const isEdit = !!movimiento;
  const [tipo, setTipo] = useState(movimiento?.tipo || tipoInicial);
  const [categoria, setCategoria] = useState(movimiento?.categoria || '');
  const [concepto, setConcepto] = useState(movimiento?.concepto || '');
  const [monto, setMonto] = useState(movimiento?.monto ?? '');
  const [fecha, setFecha] = useState(movimiento?.fecha?.slice(0, 10) || new Date().toISOString().slice(0, 10));
  const [metodoPago, setMetodoPago] = useState(movimiento?.metodo_pago || '');
  const [notas, setNotas] = useState(movimiento?.notas || '');
  const [ventaId, setVentaId] = useState(movimiento?.venta_id || '');
  const [beneficiario, setBeneficiario] = useState(movimiento?.beneficiario || '');
  const [ventas, setVentas] = useState([]);
  const [proyectosPorVenta, setProyectosPorVenta] = useState({});
  const [empleados, setEmpleados] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ultimoGuardado, setUltimoGuardado] = useState(null); // para el aviso "Guardado: X — seguido de otro"
  const conceptoRef = useRef(null);

  const categorias = tipo === 'ingreso' ? CATEGORIAS_INGRESO : CATEGORIAS_GASTO;

  useEffect(() => {
    api.get('/ventas').then(r => setVentas(r.data.ventas || [])).catch(() => {});
    api.get('/client-projects').then(r => {
      const map = {};
      (r.data.projects || []).forEach(p => { if (p.venta_id) map[p.venta_id] = p.project_name; });
      setProyectosPorVenta(map);
    }).catch(() => {});
    api.get('/employees').then(r => setEmpleados(r.data.employees || [])).catch(() => {});
  }, []);

  // seguir=true: "Guardar y añadir otro" — no cierra el modal, solo limpia
  // concepto/importe/notas (lo que cambia entre movimientos) y deja tipo,
  // categoría, fecha, venta y método de pago tal cual (lo que se suele
  // repetir cuando metes varios seguidos, ej. varias facturas del mismo día
  // y la misma categoría) — así no hay que volver a elegirlos cada vez.
  const handleSubmit = async (e, seguir = false) => {
    e.preventDefault();
    setError('');
    if (!categoria || !concepto.trim() || !monto) { setError('Completa categoría, concepto e importe'); return; }
    setLoading(true);
    try {
      const payload = { tipo, categoria, concepto, monto, fecha, metodo_pago: metodoPago || null, notas, venta_id: ventaId || null, beneficiario: beneficiario || null };
      const { data } = isEdit
        ? await api.put(`/finanzas/${movimiento.id}`, payload)
        : await api.post('/finanzas', payload);
      if (seguir && !isEdit) {
        setUltimoGuardado({ concepto, monto });
        setConcepto('');
        setMonto('');
        setNotas('');
        onSavedContinue?.(data.movimiento);
        conceptoRef.current?.focus();
      } else {
        onSaved(data.movimiento);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Error al guardar el movimiento');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-modal-head">
          <h2>{isEdit ? 'Editar movimiento' : 'Nuevo movimiento'}</h2>
          <button className="ap-modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        {/* Al dar a Enter (ej. tras escribir el importe) se guarda y sigue
            listo para el siguiente — no cierra el modal, que es lo que de
            verdad acelera meter varios movimientos seguidos. Para cerrar,
            hay que pulsar "Guardar movimiento"/"Guardar cambios" a propósito. */}
        <form onSubmit={(e) => handleSubmit(e, !isEdit)} className="ap-modal-form">
          <div className="fz-tipo-toggle">
            <button type="button" className={`fz-tipo-btn fz-tipo-btn--ingreso${tipo === 'ingreso' ? ' active' : ''}`} onClick={() => { setTipo('ingreso'); setCategoria(''); }}>Ingreso</button>
            <button type="button" className={`fz-tipo-btn fz-tipo-btn--gasto${tipo === 'gasto' ? ' active' : ''}`} onClick={() => { setTipo('gasto'); setCategoria(''); }}>Gasto</button>
          </div>

          <div className="ap-field">
            <label>Categoría * <span className="ap-optional">(elige una o escribe una nueva)</span></label>
            <SearchableSelect
              value={categoria}
              onChange={setCategoria}
              allowCustom
              placeholder="Elige o escribe una categoría"
              options={categorias.map(c => ({ value: c, label: c }))}
            />
          </div>
          <div className="ap-field">
            <label>Concepto *</label>
            <input ref={conceptoRef} value={concepto} onChange={e => setConcepto(e.target.value)} placeholder="Ej: Pago proveedor renders" required />
          </div>
          <div className="ap-field">
            <label>Venta <span className="ap-optional">(opcional, pero enlázalo si es un cobro o gasto de una venta concreta)</span></label>
            <SearchableSelect
              value={ventaId}
              onChange={setVentaId}
              emptyLabel="— Sin enlazar (gasto/ingreso general de empresa) —"
              placeholder="Busca por nombre de la venta o del proyecto…"
              options={ventas.map(v => ({
                value: v.id,
                label: `${v.nombre} ${v.fecha ? `(${v.fecha.slice(0, 10)})` : ''}${proyectosPorVenta[v.id] ? ` — proyecto: ${proyectosPorVenta[v.id]}` : ''}`,
              }))}
            />
          </div>
          {tipo === 'gasto' && (
            <div className="ap-field">
              <label>Pagado a <span className="ap-optional">(opcional, elige un empleado para poder ver luego todo lo que le has pagado)</span></label>
              <select className="ap-select" value={beneficiario} onChange={e => setBeneficiario(e.target.value)}>
                <option value="">—</option>
                {empleados.map(emp => <option key={emp.id} value={emp.name}>{emp.name}</option>)}
              </select>
            </div>
          )}
          <div className="fz-field-row">
            <div className="ap-field">
              <label>Importe (€) *</label>
              <input type="number" step="0.01" min="0" value={monto} onChange={e => setMonto(e.target.value)} placeholder="0.00" required />
            </div>
            <div className="ap-field">
              <label>Fecha</label>
              <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} />
            </div>
          </div>
          <div className="ap-field">
            <label>Método de pago <span className="ap-optional">(opcional)</span></label>
            <select className="ap-select" value={metodoPago} onChange={e => setMetodoPago(e.target.value)}>
              <option value="">—</option>
              {METODOS_PAGO.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="ap-field">
            <label>Notas <span className="ap-optional">(opcional)</span></label>
            <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={2} />
          </div>

          {ultimoGuardado && (
            <p style={{ fontSize: 11, color: '#22c55e', margin: 0 }}>
              ✓ Guardado "{ultimoGuardado.concepto}" ({fmt(ultimoGuardado.monto)}) — sigue con el siguiente.
            </p>
          )}
          {error && <p className="ap-error">{error}</p>}
          <div className="ap-modal-actions">
            <button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>{isEdit ? 'Cancelar' : 'Cerrar'}</button>
            {!isEdit && (
              <button type="button" className="ap-btn ap-btn-ghost" disabled={loading} onClick={(e) => handleSubmit(e, true)}>
                {loading ? 'Guardando...' : 'Guardar y añadir otro'}
              </button>
            )}
            <button type="button" className="ap-btn ap-btn-primary" disabled={loading} onClick={(e) => handleSubmit(e, false)}>{loading ? 'Guardando...' : isEdit ? 'Guardar cambios' : 'Guardar movimiento'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const ESCENARIOS = ['pesimista', 'realista', 'optimista'];
const ESCENARIO_LABEL = { pesimista: 'Pesimista', realista: 'Realista', optimista: 'Optimista' };
const PERIODO_TABS = [{ tipo: 'mes', label: 'Mes' }, { tipo: 'trimestre', label: 'Trimestre' }, { tipo: 'año', label: 'Año' }];

// Cobros pendientes de clientes (hitos de pago de los presupuestos aprobados)
function PanelCobrosCliente() {
  const [c, setC] = useState(null);
  useEffect(() => { api.get('/cobros/resumen').then(r => setC(r.data)).catch(() => {}); }, []);
  if (!c || (!c.porCobrar && !c.cobradoMes && !(c.avisos || []).length)) return null;
  const caja = [['Cobrado este mes', c.cobradoMes, '#8bae8f'], ['Pendiente de facturar', c.pendienteFacturar, '#baafa5'], ['Vencido' + (c.nVencidos ? ' (' + c.nVencidos + ')' : ''), c.vencido, c.vencido > 0 ? '#e08a82' : '#baafa5'], ['Previsión a 30 días', c.prevision30, '#8b9eae'], ['Previsión a 60 días', c.prevision60, '#8b9eae']];
  return (
    <div className="fz-chart-card" style={{ marginBottom: 16 }}>
      <p className="fz-chart-title">Cobros de clientes</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {caja.map(([t, v, col]) => (
          <div key={t} style={{ flex: '1 1 150px', background: 'rgba(255,255,255,0.04)', borderRadius: 10, padding: '10px 12px', borderLeft: '3px solid ' + col }}>
            <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.5)' }}>{t}</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 600, color: col }}>{fmt(v)}</div>
          </div>
        ))}
      </div>
      {(c.vencidos || []).length > 0 && (
        <div style={{ marginTop: 10, fontSize: '0.78rem' }}>
          {c.vencidos.map(v => <div key={v.id} style={{ color: '#f0b2ab' }}>● {v.proyecto} · {v.concepto} · {fmt(v.importe)} · venció el {String(v.fecha_prevista).split('-').reverse().join('/')}</div>)}
        </div>
      )}
      {(c.avisos || []).length > 0 && (
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: '#f0b2ab' }}>
          {c.avisos.map(a => <div key={a.project_id}>⚠ {a.nombre}: la obra va al {a.avance}% y solo se ha cobrado el {a.cobradoPct}% (faltan {fmt(a.pendiente)}).</div>)}
        </div>
      )}
    </div>
  );
}

function añoActual() { return new Date().getFullYear(); }

function PanelObjetivosFinanzas() {
  // el plan del año (metas mes a mes e incentivos) va delante del editor de siempre
  const [periodoTipo, setPeriodoTipo] = useState('mes');
  const [mes, setMes] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [año, setAño] = useState(añoActual());
  const [trimestre, setTrimestre] = useState(Math.ceil((new Date().getMonth() + 1) / 3));
  const [valores, setValores] = useState({ pesimista: '', realista: '', optimista: '' });
  const [listado, setListado] = useState([]);
  const [progreso, setProgreso] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  const alcance = 'propio'; // los del equipo se editan en «Plan de objetivos del equipo»

  const periodo = periodoTipo === 'mes' ? mes : periodoTipo === 'trimestre' ? `${año}-Q${trimestre}` : String(año);

  const cargarListado = useCallback(() => {
    api.get('/objetivos', { params: { periodo_tipo: periodoTipo, año: periodoTipo !== 'mes' ? año : undefined, alcance } })
      .then(r => setListado(r.data.objetivos || []))
      .catch(() => setListado([]));
  }, [periodoTipo, año, alcance]);

  useEffect(() => { cargarListado(); }, [cargarListado]);

  useEffect(() => {
    api.get('/objetivos/progreso', { params: { periodo_tipo: periodoTipo, periodo, alcance } })
      .then(r => setProgreso(r.data))
      .catch(() => setProgreso(null));
  }, [periodoTipo, periodo, alcance]);

  useEffect(() => {
    const v = { pesimista: '', realista: '', optimista: '' };
    listado.filter(o => o.periodo === periodo).forEach(o => { v[o.escenario] = o.importe; });
    setValores(v);
  }, [periodo, listado]);

  const guardar = async (e) => {
    e.preventDefault();
    setGuardando(true); setMsg('');
    try {
      await Promise.all(
        ESCENARIOS.filter(esc => valores[esc] !== '' && valores[esc] !== null)
          .map(esc => api.put('/objetivos', { periodo_tipo: periodoTipo, periodo, escenario: esc, importe: parseFloat(valores[esc]) || 0, alcance }))
      );
      setMsg('Guardado');
      cargarListado();
      api.get('/objetivos/progreso', { params: { periodo_tipo: periodoTipo, periodo, alcance } }).then(r => setProgreso(r.data)).catch(() => {});
    } catch (err) {
      setMsg(err.response?.data?.detalle || 'Error al guardar');
    } finally {
      setGuardando(false);
      setTimeout(() => setMsg(''), 2500);
    }
  };

  const eliminar = async (id) => {
    try { await api.delete(`/objetivos/${id}`); cargarListado(); } catch {}
  };

  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.5rem' }}>
      <p className="fz-chart-title"><BarChart2 size={15} /> Mis objetivos de facturación (solo tú)</p>

      <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: -6, marginBottom: 12 }}>Solo tú los ves — se comparan contra tu beneficio en caja. Los objetivos del equipo están arriba, en «Plan de objetivos del equipo».</p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {PERIODO_TABS.map(t => (
          <button key={t.tipo} type="button" className={`ap-btn ap-btn-sm ${periodoTipo === t.tipo ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => setPeriodoTipo(t.tipo)}>{t.label}</button>
        ))}
      </div>

      <form onSubmit={guardar} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', marginBottom: 16 }}>
        {periodoTipo === 'mes' && (
          <div className="ap-field" style={{ minWidth: 160 }}><label>Mes</label><input type="month" className="ap-select" value={mes} onChange={e => setMes(e.target.value)} /></div>
        )}
        {periodoTipo === 'trimestre' && (
          <>
            <div className="ap-field" style={{ minWidth: 100 }}><label>Año</label><input type="number" className="ap-select" value={año} onChange={e => setAño(parseInt(e.target.value) || añoActual())} /></div>
            <div className="ap-field" style={{ minWidth: 120 }}><label>Trimestre</label>
              <select className="ap-select" value={trimestre} onChange={e => setTrimestre(parseInt(e.target.value))}>
                {[1, 2, 3, 4].map(q => <option key={q} value={q}>Q{q}</option>)}
              </select>
            </div>
          </>
        )}
        {periodoTipo === 'año' && (
          <div className="ap-field" style={{ minWidth: 100 }}><label>Año</label><input type="number" className="ap-select" value={año} onChange={e => setAño(parseInt(e.target.value) || añoActual())} /></div>
        )}
        {ESCENARIOS.map(esc => (
          <div className="ap-field" key={esc} style={{ minWidth: 130 }}>
            <label>{ESCENARIO_LABEL[esc]} (€)</label>
            <input type="number" step="0.01" min="0" className="ap-select" placeholder="0.00" value={valores[esc]} onChange={e => setValores(v => ({ ...v, [esc]: e.target.value }))} />
          </div>
        ))}
        <button type="submit" className="ap-btn ap-btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar objetivo'}</button>
        {msg && <span style={{ fontSize: 12, color: msg === 'Guardado' ? '#8bae8f' : '#ae6b6b' }}>{msg}</span>}
      </form>

      {progreso && (progreso.porEscenario?.pesimista?.objetivo != null || progreso.porEscenario?.realista?.objetivo != null || progreso.porEscenario?.optimista?.objetivo != null) && (
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
          <div><div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase' }}>Beneficio en caja (cuenta para tu objetivo)</div><strong style={{ fontSize: 15 }}>{fmt(progreso.beneficioLimpioPorProyecto)}</strong>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)' }}>Cobrado − gastos directos ya registrados</div>
          </div>
          <div><div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase' }}>Beneficio previsto (lo que ve el equipo)</div><strong style={{ fontSize: 15, color: 'rgba(255,255,255,0.5)' }}>{fmt(progreso.beneficioPrevistoPeriodo)}</strong>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)' }}>Venta − costes directos previstos</div>
          </div>
          <div><div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase' }}>Cobrado (referencia)</div><strong style={{ fontSize: 15, color: 'rgba(255,255,255,0.5)' }}>{fmt(progreso.facturacionCobrada)}</strong></div>
          <div><div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase' }}>Vendido (referencia)</div><strong style={{ fontSize: 15, color: 'rgba(255,255,255,0.5)' }}>{fmt(progreso.facturacionVendida)}</strong>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)' }}>{fmt(progreso.facturacionVendidaLimpia)} limpio · {fmt(progreso.facturacionVendidaEjecucion)} ejecución</div>
          </div>
          {progreso.facturacionNeta !== undefined && (
            <div><div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase' }}>Neto empresa (cobrado − TODOS los gastos)</div><strong style={{ fontSize: 15, color: progreso.facturacionNeta >= 0 ? '#8bae8f' : '#ae6b6b' }}>{fmt(progreso.facturacionNeta)}</strong></div>
          )}
          {ESCENARIOS.filter(esc => progreso.porEscenario?.[esc]?.objetivo != null).map(esc => {
            const resta = alcance === 'propio' ? progreso.porEscenario[esc].restaBeneficioLimpio : progreso.porEscenario[esc].restaBeneficioPrevisto;
            return (
              <div key={esc}>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase' }}>Falta ({ESCENARIO_LABEL[esc]})</div>
                <strong style={{ fontSize: 15, color: resta > 0 ? '#f5b748' : '#8bae8f' }}>
                  {resta > 0 ? fmt(resta) : '¡Cumplido! 🎉'}
                </strong>
              </div>
            );
          })}
        </div>
      )}

      {listado.length > 0 && (
        <div className="fz-tabla">
          <div className="fz-row fz-row--head"><span>Periodo</span><span>Escenario</span><span>Importe</span><span></span></div>
          {listado.sort((a, b) => a.periodo.localeCompare(b.periodo)).map(o => (
            <div key={o.id} className="fz-row">
              <span>{o.periodo}</span>
              <span>{ESCENARIO_LABEL[o.escenario]}</span>
              <span className="fz-importe fz-importe--ingreso">{fmt(o.importe)}</span>
              <button className="ap-btn-icon" onClick={() => eliminar(o.id)}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EquipoPeriodos() {
  const [tipo, setTipo] = useState('mes');
  const [equipo, setEquipo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [abierto, setAbierto] = useState(null);
  const [periodoAbierto, setPeriodoAbierto] = useState(null);
  const [pagoInputs, setPagoInputs] = useState({});
  const [pagando, setPagando] = useState(null);
  const [verComo, setVerComo] = useState(null); // nombre de la persona cuyo panel se está viendo
  const [verEnVivo, setVerEnVivo] = useState(false);
  const [antiguos, setAntiguos] = useState(false);
  const [hayAntiguos, setHayAntiguos] = useState(false);

  const cargar = useCallback(() => {
    setLoading(true);
    return api.get('/comisiones/equipo/periodos', { params: { tipo, antiguos: antiguos ? 1 : undefined } })
      .then(r => { setEquipo(r.data.equipo || []); setHayAntiguos(!!r.data.hayAntiguos); })
      .catch(() => setEquipo(null))
      .finally(() => setLoading(false));
  }, [tipo, antiguos]);

  useEffect(() => { cargar(); }, [cargar]);

  const pagarPeriodo = async (nombre, periodo, monto) => {
    const importe = parseFloat(monto);
    if (isNaN(importe) || importe < 0) return;
    const clave = `${nombre}|${periodo}`;
    setPagando(clave);
    try {
      await api.put('/comisiones/periodo-pago', { nombre, periodo_tipo: tipo, periodo, monto: importe });
      await cargar();
    } catch {
      // noop
    } finally {
      setPagando(null);
    }
  };

  const conProyectos = (equipo || []).filter(m => m.modelo === 'por_proyecto');
  const sinProyectos = (equipo || []).filter(m => m.modelo !== 'por_proyecto');

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <p style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'rgba(255,255,255,0.4)', margin: 0 }}>Desglose por persona y periodo</p>
        <div style={{ display: 'flex', gap: 6 }}>
          {PERIODO_TABS.map(t => (
            <button key={t.tipo} type="button" className={`ap-btn ap-btn-xs ${tipo === t.tipo ? 'ap-btn-primary' : 'ap-btn-ghost'}`} onClick={() => setTipo(t.tipo)}>{t.label}</button>
          ))}
        </div>
      </div>
      {(hayAntiguos || antiguos) && (
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11, color: 'rgba(255,255,255,0.5)', marginBottom: 8, cursor: 'pointer' }}><input type="checkbox" checked={antiguos} onChange={e => setAntiguos(e.target.checked)} /> Ver también a quien ya no está en el equipo (su historial y pagos se conservan)</label>
      )}
      {(equipo || []).length > 0 && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)' }}>Ver el panel de:</span>
          {(equipo || []).map(m => <button key={m.nombre} type="button" className="ap-btn ap-btn-ghost ap-btn-xs" onClick={() => { setVerComo(m.nombre); setVerEnVivo(false); }}>{m.nombre}</button>)}
        </div>
      )}
      {verComo && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => setVerComo(null)}>
          <div style={{ background: '#0f0f0f', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, width: 'min(1100px, 100%)', maxHeight: '92vh', overflow: 'auto', padding: '1rem 1.2rem' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <strong>Panel de {verComo}</strong>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, cursor: 'pointer', color: 'rgba(255,255,255,0.7)' }}><input type="checkbox" checked={verEnVivo} onChange={e => setVerEnVivo(e.target.checked)} /> Ver también lo que aún no está publicado</label>
              <span style={{ flex: 1 }} />
              <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setVerComo(null)}>Cerrar</button>
            </div>
            <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', margin: '0 0 8px' }}>{verEnVivo ? 'Estás viendo todo en vivo, incluidos los meses que el equipo todavía no ve.' : 'Esto es exactamente lo que ve esa persona en su panel «Mis Comisiones» (solo hasta el mes publicado).'}</p>
            <SectionMisComisiones como={verComo} enVivo={verEnVivo} />
          </div>
        </div>
      )}
      <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: -6, marginBottom: 10 }}>El "Cobrado" de aquí abajo es un apunte tuyo, aparte de Finanzas — no crea ni lee ningún movimiento de Finanzas, para no mezclarlo con pagos antiguos que incluían otras cosas además de la comisión. Se actualiza al momento en el panel de esa persona. El "Pendiente" es un saldo acumulado: si un periodo se paga de más, el sobrante se resta del pendiente del siguiente (y si se paga de menos, el déficit se suma).</p>

      {loading ? <div className="ap-loading">Calculando…</div> : !equipo || conProyectos.length === 0 ? (
        <p className="ap-empty-sm">Todavía nadie tiene proyectos asignados (modelo "por proyecto"). Asígnalos desde "Ver relación completa" de una venta.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {conProyectos.map(m => (
            <div key={m.nombre}>
              <button type="button" className="ap-btn ap-btn-ghost ap-btn-sm" style={{ justifyContent: 'space-between', width: '100%' }} onClick={() => setAbierto(a => a === m.nombre ? null : m.nombre)}>
                <span>{m.nombre}</span>
                <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 400 }}>{abierto === m.nombre ? 'Ocultar' : 'Ver desglose'}</span>
              </button>
              {abierto === m.nombre && (
                m.periodos.length === 0 ? <p className="ap-empty-sm" style={{ padding: '6px 12px' }}>Sin ingresos cobrados todavía.</p> : (
                  <div className="fz-tabla" style={{ marginTop: 4 }}>
                    <div className="fz-row fz-row--head"><span>Periodo</span><span>Generado</span><span>Cobrado</span><span>Pendiente</span></div>
                    {m.periodos.map((p, i) => {
                      const clave = `${m.nombre}|${p.periodo}`;
                      const pendEf = Math.min(...m.periodos.slice(0, i + 1).map(x => x.pendiente)); // lo que sigue sin cubrir hoy de ese mes
                      const expandible = true;
                      const pago = pendEf > 0.5 ? fechaPagoPrevista(p.periodo, tipo) : null;
                      return (
                        <div key={p.periodo}>
                          <div className="fz-row" style={{ cursor: expandible ? 'pointer' : 'default' }} onClick={() => expandible && setPeriodoAbierto(a => a === clave ? null : clave)}>
                            <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                {expandible && (periodoAbierto === clave ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
                                {fmtPeriodoLargo(p.periodo, tipo)}
                              </span>
                              {pago && (
                                <span style={{ fontSize: 10, marginLeft: 17, color: pago.vencido ? '#ef4444' : 'rgba(255,255,255,0.35)' }}>
                                  {pago.vencido ? 'Pago atrasado — ' : 'Se paga: '}{pago.texto}
                                </span>
                              )}
                            </span>
                            <span>{fmt(p.devengado)}</span>
                            <span style={{ color: '#22c55e' }}>{fmt(p.pagado)}</span>
                            <span style={{ color: p.pendiente > 0.01 ? '#f5b748' : 'rgba(255,255,255,0.4)' }}>{fmt(p.pendiente)}</span>
                          </div>
                          {periodoAbierto === clave && (
                            <div style={{ padding: '4px 12px 12px 28px' }}>
                              {p.porVenta?.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: p.pendiente > 0.01 ? 10 : 0 }}>
                                  {p.porVenta.map(v => (
                                    <div key={v.ventaId} style={{ fontSize: 12 }}>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', color: v.esAjuste ? '#a78bfa' : 'rgba(255,255,255,0.75)', fontWeight: 600, marginBottom: 2 }}>
                                        <span>{v.ventaNombre}</span>
                                        <span>{fmt(v.devengado)}</span>
                                      </div>
                                      <p style={{ margin: 0, color: 'rgba(255,255,255,0.4)', lineHeight: 1.4 }}>
                                        {v.esAjuste
                                          ? 'Esta venta cambió después de que ya se viera algún mes suyo (por ejemplo, se actualizó su valor o se marcó como cerrada). Ese mes ya visto no se toca, así que la diferencia se refleja aquí, en el mes actual.'
                                          : explicacionComision(v)}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }} onClick={e => e.stopPropagation()}>
                                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>Cobrado en {fmtPeriodoLargo(p.periodo, tipo)}:</span>
                                <input
                                  type="number" step="0.01" min="0"
                                  value={pagoInputs[clave] ?? p.pagado.toFixed(2)}
                                  onChange={e => setPagoInputs(v => ({ ...v, [clave]: e.target.value }))}
                                  className="ap-select" style={{ width: 100, padding: '4px 8px' }}
                                />
                                <button
                                  className="ap-btn ap-btn-primary ap-btn-xs"
                                  disabled={pagando === clave}
                                  onClick={() => pagarPeriodo(m.nombre, p.periodo, pagoInputs[clave] ?? p.pagado.toFixed(2))}
                                >
                                  {pagando === clave ? '...' : <><Check size={12} /> Guardar</>}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <div className="fz-row" style={{ fontWeight: 600, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                      <span>Total</span>
                      <span>{fmt(m.periodos.reduce((s, p) => s + p.devengado, 0))}</span>
                      <span style={{ color: '#22c55e' }}>{fmt(m.periodos.reduce((s, p) => s + p.pagado, 0))}</span>
                      <span style={{ color: '#f5b748' }}>{fmt(m.periodos.reduce((s, p) => s + p.devengado, 0) - m.periodos.reduce((s, p) => s + p.pagado, 0))}</span>
                    </div>
                  </div>
                )
              )}
            </div>
          ))}
          {sinProyectos.length > 0 && (
            <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: 4 }}>
              {sinProyectos.map(m => m.nombre).join(', ')} {sinProyectos.length === 1 ? 'sigue' : 'siguen'} en el modelo de % global — su desglose por periodo ya se ve arriba, cambiando de pestaña Mes/Trimestre/Año.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function mesActualStr() { return new Date().toISOString().slice(0, 7); }

function PanelComisiones() {
  const [modalConfig, setModalConfig] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [mesPublicado, setMesPublicado] = useState(null);
  const [publicando, setPublicando] = useState(false);
  const mesActual = mesActualStr();
  // Se puede publicar el mes actual o uno anterior (p. ej. a 1 de noviembre, publicar solo octubre sin enseñar noviembre)
  const mesesPosibles = [0, 1, 2, 3].map(k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return d.toISOString().slice(0, 7); });
  const [mesElegido, setMesElegido] = useState(() => { const h = new Date(); return h.getDate() <= 7 ? mesesPosibles[1] : mesActualStr(); });

  const cargarPublicacion = useCallback(() => {
    api.get('/comisiones/publicacion').then(r => setMesPublicado(r.data.mesPublicado)).catch(() => {});
  }, []);
  useEffect(() => { cargarPublicacion(); }, [cargarPublicacion]);

  const publicarMesActual = async () => {
    setPublicando(true);
    try {
      await api.put('/comisiones/publicacion', { mes: mesElegido });
      setMesPublicado(mesElegido);
      setRefreshKey(k => k + 1);
    } catch {
      // noop
    } finally {
      setPublicando(false);
    }
  };

  const yaPublicado = mesPublicado && mesPublicado >= mesElegido;

  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 4 }}>
        <p className="fz-chart-title" style={{ margin: 0 }}><Users size={15} /> Comisiones del equipo</p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select className="ap-select" style={{ width: 'auto', padding: '4px 8px' }} value={mesElegido} onChange={e => setMesElegido(e.target.value)} title="Hasta qué mes verá el equipo sus comisiones">
            {mesesPosibles.map(m => <option key={m} value={m}>{fmtPeriodoLargo(m, 'mes')}</option>)}
          </select>
          {!yaPublicado && (
            <button className="ap-btn ap-btn-primary ap-btn-sm" disabled={publicando} onClick={publicarMesActual}>
              {publicando ? 'Publicando…' : `Cerrar y publicar ${fmtPeriodoLargo(mesElegido, 'mes').toLowerCase()} al equipo`}
            </button>
          )}
          <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setModalConfig(true)}>Configurar equipo</button>
        </div>
      </div>
      <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: 0, marginBottom: 12 }}>
        {yaPublicado
          ? `El equipo ya puede ver ${fmtPeriodoLargo(mesPublicado, 'mes').toLowerCase()} (y los meses anteriores) en su panel de Mis Comisiones.`
          : `El equipo todavía NO ve ${fmtPeriodoLargo(mesElegido, 'mes').toLowerCase()} en su panel — solo ve hasta ${mesPublicado ? fmtPeriodoLargo(mesPublicado, 'mes').toLowerCase() : 'el último mes publicado'}. Tú sí ves todo en vivo aquí abajo. Publícalo cuando hayas revisado que los números están bien.`}
      </p>

      <EquipoPeriodos key={refreshKey} />

      {modalConfig && <ComisionesConfigModal onClose={() => setModalConfig(false)} onSaved={() => { setModalConfig(false); setRefreshKey(k => k + 1); }} />}
    </div>
  );
}

function PanelPorCategoria({ resumen }) {
  const [tipo, setTipo] = useState('gasto');
  const datos = tipo === 'gasto' ? resumen?.porCategoriaGasto : resumen?.porCategoriaIngreso;
  const total = tipo === 'gasto' ? resumen?.gastosTotales : resumen?.ingresosTotales;
  const color = tipo === 'gasto' ? '#ae6b6b' : '#8bae8f';
  const filas = Object.entries(datos || {}).sort((a, b) => b[1] - a[1]);

  if (!resumen) return null;

  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        <p className="fz-chart-title" style={{ margin: 0 }}><PieChart size={15} /> Por categoría</p>
        <div className="fz-tipo-toggle" style={{ margin: 0, width: 'auto' }}>
          <button type="button" className={`fz-tipo-btn fz-tipo-btn--gasto${tipo === 'gasto' ? ' active' : ''}`} onClick={() => setTipo('gasto')}>Gastos</button>
          <button type="button" className={`fz-tipo-btn fz-tipo-btn--ingreso${tipo === 'ingreso' ? ' active' : ''}`} onClick={() => setTipo('ingreso')}>Ingresos</button>
        </div>
      </div>
      {filas.length === 0 ? (
        <div className="ap-empty"><p>No hay {tipo === 'gasto' ? 'gastos' : 'ingresos'} todavía.</p></div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filas.map(([cat, monto]) => {
            const pct = total > 0 ? (monto / total) * 100 : 0;
            return (
              <div key={cat}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                  <span>{cat}</span>
                  <span style={{ fontWeight: 600 }}>{fmt(monto)} <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 400 }}>({pct.toFixed(0)}%)</span></span>
                </div>
                <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 3 }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ComisionesConfigModal({ onClose, onSaved }) {
  const [equipo, setEquipo] = useState([]);
  const [empleados, setEmpleados] = useState([]);
  const [loading, setLoading] = useState(true);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [pctNuevo, setPctNuevo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cargar = () => { api.get('/comisiones/config').then(r => setEquipo(r.data.equipo || [])).catch(() => {}).finally(() => setLoading(false)); };
  useEffect(cargar, []);
  useEffect(() => { api.get('/employees').then(r => setEmpleados(r.data.employees || [])).catch(() => {}); }, []);

  const actualizarPct = async (nombre, porcentaje) => {
    try { await api.put('/comisiones/config', { nombre, porcentaje }); cargar(); } catch {}
  };

  const actualizarEmpleado = async (miembro, employee_id) => {
    try { await api.put('/comisiones/config', { nombre: miembro.nombre, porcentaje: miembro.porcentaje, employee_id: employee_id || null }); cargar(); } catch {}
  };

  const guardarVigencia = async (miembro, campos) => {
    try { await api.put('/comisiones/config', { nombre: miembro.nombre, ...campos }); cargar(); } catch {}
  };

  const eliminar = async (id) => {
    try { await api.delete(`/comisiones/config/${id}`); cargar(); } catch {}
  };

  const añadir = async (e) => {
    e.preventDefault();
    if (!nombreNuevo.trim() || pctNuevo === '') return;
    setGuardando(true);
    try {
      await api.put('/comisiones/config', { nombre: nombreNuevo.trim(), porcentaje: pctNuevo });
      setNombreNuevo(''); setPctNuevo('');
      cargar();
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="ap-modal-overlay" onClick={onClose}>
      <div className="ap-modal" onClick={e => e.stopPropagation()}>
        <div className="ap-modal-head"><h2>Configurar comisiones</h2><button className="ap-modal-close" onClick={onClose}><X size={16} /></button></div>
        <div className="ap-modal-form">
          <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: -4 }}>% sobre el beneficio neto total de cada periodo. Enlaza a una cuenta del CRM para que esa persona pueda ver "Mis Comisiones" ella sola.</p>
          {!loading && equipo.map(m => (
            <div key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
              <span style={{ flex: 1, minWidth: 80, fontSize: 13 }}>{m.nombre}</span>
              <input type="number" step="0.5" min="0" max="100" defaultValue={m.porcentaje} className="ap-select" style={{ width: 70 }}
                onBlur={e => { if (parseFloat(e.target.value) !== m.porcentaje) actualizarPct(m.nombre, e.target.value); }} />
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)' }}>%</span>
              <select className="ap-select" style={{ width: 150 }} defaultValue={m.employee_id || ''} onChange={e => actualizarEmpleado(m, e.target.value)}>
                <option value="">Sin cuenta CRM</option>
                {empleados.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
              <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)' }}>alta <input type="month" className="ap-select" style={{ width: 130 }} defaultValue={m.desde || ''} onBlur={e => { if ((e.target.value || '') !== (m.desde || '')) guardarVigencia(m, { desde: e.target.value }); }} /></label>
              <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)' }}>último mes <input type="month" className="ap-select" style={{ width: 130 }} defaultValue={m.hasta || ''} onBlur={e => { if ((e.target.value || '') !== (m.hasta || '')) guardarVigencia(m, { hasta: e.target.value }); }} /></label>
              <button className="ap-btn-icon" onClick={() => eliminar(m.id)}><Trash2 size={13} /></button>
            </div>
          ))}
          <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)' }}>«Último mes»: a partir del mes siguiente ya no se le reparte beneficio, pero su historial y sus pagos se quedan. «Alta»: desde qué mes cuenta.</p>
          <form onSubmit={añadir} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 12 }}>
            <input value={nombreNuevo} onChange={e => setNombreNuevo(e.target.value)} placeholder="Nombre" className="ap-select" style={{ flex: 1 }} />
            <input type="number" step="0.5" min="0" max="100" value={pctNuevo} onChange={e => setPctNuevo(e.target.value)} placeholder="%" className="ap-select" style={{ width: 80 }} />
            <button type="submit" className="ap-btn ap-btn-primary ap-btn-sm" disabled={guardando}>Añadir</button>
          </form>
          <div className="ap-modal-actions"><button type="button" className="ap-btn ap-btn-ghost" onClick={onClose}>Cerrar</button></div>
        </div>
      </div>
    </div>
  );
}

export function SectionFinanzas() {
  const [resumen, setResumen] = useState(null);
  const [movimientos, setMovimientos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtroTipo, setFiltroTipo] = useState('todos');
  const [filtroMes, setFiltroMes] = useState('');
  const [filtroBeneficiario, setFiltroBeneficiario] = useState('');
  const [empleados, setEmpleados] = useState([]);
  const [modal, setModal] = useState(null);
  const [movimientoEditando, setMovimientoEditando] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [seleccionados, setSeleccionados] = useState(new Set());
  const [confirmBorrarSeleccion, setConfirmBorrarSeleccion] = useState(false);
  const [borrandoSeleccion, setBorrandoSeleccion] = useState(false);

  useEffect(() => { api.get('/employees').then(r => setEmpleados(r.data.employees || [])).catch(() => {}); }, []);

  const loadResumen = useCallback(() => {
    api.get('/finanzas/resumen').then(r => setResumen(r.data)).catch(() => {});
  }, []);

  const loadMovimientos = useCallback(() => {
    const params = {};
    if (filtroTipo !== 'todos') params.tipo = filtroTipo;
    if (filtroMes) params.mes = filtroMes;
    if (filtroBeneficiario) params.beneficiario = filtroBeneficiario;
    api.get('/finanzas', { params }).then(r => setMovimientos(r.data.movimientos || [])).catch(() => {}).finally(() => setLoading(false));
  }, [filtroTipo, filtroMes, filtroBeneficiario]);

  useEffect(() => { loadResumen(); }, [loadResumen]);
  useEffect(() => { setLoading(true); setSeleccionados(new Set()); loadMovimientos(); }, [loadMovimientos]);

  const handleSaved = (mov) => {
    setModal(null);
    setMovimientoEditando(null);
    loadResumen();
    loadMovimientos();
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/finanzas/${confirmId}`);
      loadResumen();
      loadMovimientos();
    } catch {
      // noop
    } finally {
      setConfirmId(null);
    }
  };

  const toggleSeleccionado = (id) => {
    setSeleccionados(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSeleccionarTodos = () => {
    setSeleccionados(prev => prev.size === movimientos.length ? new Set() : new Set(movimientos.map(m => m.id)));
  };

  const handleDeleteSeleccion = async () => {
    setBorrandoSeleccion(true);
    try {
      await Promise.all([...seleccionados].map(id => api.delete(`/finanzas/${id}`).catch(() => {})));
      setSeleccionados(new Set());
      loadResumen();
      loadMovimientos();
    } finally {
      setBorrandoSeleccion(false);
      setConfirmBorrarSeleccion(false);
    }
  };

  const chartData = (resumen?.porMes || []).slice(0, 6).reverse().map(m => ({ mes: fmtMesCorto(m.mes), Ingresos: m.ingresos, Gastos: m.gastos }));

  return (
    <div className="ap-section">
      <div className="ap-section-head">
        <div><h1>Finanzas</h1><p>Ingresos, gastos y caja del negocio.</p></div>
        <button className="ap-btn ap-btn-primary" onClick={() => setModal('new')}><Plus size={15} /> Nuevo movimiento</button>
      </div>

      <div className="fz-stats">
        <div className="fz-stat-card">
          <div className="fz-stat-icon" style={{ background: 'rgba(186,175,165,0.15)', color: '#baafa5' }}><Wallet size={18} /></div>
          <div className="fz-stat-body"><span>Caja actual</span><strong>{fmt(resumen?.caja)}</strong></div>
        </div>
        <div className="fz-stat-card">
          <div className="fz-stat-icon" style={{ background: 'rgba(139,174,143,0.15)', color: '#8bae8f' }}><TrendingUp size={18} /></div>
          <div className="fz-stat-body"><span>Ingresos totales</span><strong>{fmt(resumen?.ingresosTotales)}</strong></div>
        </div>
        <div className="fz-stat-card">
          <div className="fz-stat-icon" style={{ background: 'rgba(174,107,107,0.15)', color: '#ae6b6b' }}><TrendingDown size={18} /></div>
          <div className="fz-stat-body"><span>Gastos totales</span><strong>{fmt(resumen?.gastosTotales)}</strong></div>
        </div>
      </div>

      <ResultadoSimple />

      <PanelComisiones />

      <details style={{ marginBottom: '1.5rem' }}>
        <summary style={{ cursor: 'pointer', fontSize: 13, color: 'rgba(255,255,255,0.55)', padding: '6px 2px' }}>Más detalle: gastos fijos y variables, cobros, objetivos y gráficas</summary>
      <GastosClasificados />

      <PanelCobrosCliente />

      <PlanEditor />
      <PanelObjetivosFinanzas />

      {chartData.length > 0 && (
        <div className="fz-chart-card">
          <p className="fz-chart-title"><BarChart2 size={15} /> Últimos meses</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData} barCategoryGap="30%" barGap={3}>
              <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="mes" tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 11 }} axisLine={false} tickLine={false} width={50} />
              <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }} />
              <Bar dataKey="Ingresos" fill="#8bae8f" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Gastos" fill="#ae6b6b" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <PanelPorCategoria resumen={resumen} />
      </details>

      <div className="fz-filters">
        <select className="ap-select" value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)}>
          <option value="todos">Todos los movimientos</option>
          <option value="ingreso">Solo ingresos</option>
          <option value="gasto">Solo gastos</option>
        </select>
        <input type="month" className="ap-select" value={filtroMes} onChange={e => setFiltroMes(e.target.value)} />
        {filtroMes && <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setFiltroMes('')}>Limpiar mes</button>}
        <select className="ap-select" value={filtroBeneficiario} onChange={e => setFiltroBeneficiario(e.target.value)}>
          <option value="">Todos los empleados</option>
          {empleados.map(emp => <option key={emp.id} value={emp.name}>{emp.name}</option>)}
        </select>
        {filtroBeneficiario && <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setFiltroBeneficiario('')}>Quitar filtro</button>}
      </div>

      {filtroBeneficiario && !loading && (
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: -8, marginBottom: 12 }}>
          Total pagado a <strong style={{ color: '#fff' }}>{filtroBeneficiario}</strong> (con estos filtros): <strong style={{ color: '#ae6b6b' }}>{fmt(movimientos.filter(m => m.tipo === 'gasto').reduce((s, m) => s + Number(m.monto), 0))}</strong>
        </p>
      )}

      {seleccionados.size > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 10px' }}>
          <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>{seleccionados.size} seleccionado{seleccionados.size !== 1 ? 's' : ''}</span>
          <button className="ap-btn ap-btn-danger ap-btn-sm" onClick={() => setConfirmBorrarSeleccion(true)}>
            <Trash2 size={13} /> Eliminar seleccionados ({seleccionados.size})
          </button>
          <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setSeleccionados(new Set())}>Cancelar selección</button>
        </div>
      )}

      {loading ? (
        <div className="ap-loading">Cargando movimientos…</div>
      ) : movimientos.length === 0 ? (
        <div className="ap-empty"><p>No hay movimientos con estos filtros.</p></div>
      ) : (
        <div className="fz-tabla">
          <div className="fz-row fz-row--head fz-row--movs">
            <span>
              <input
                type="checkbox"
                checked={seleccionados.size === movimientos.length}
                onChange={toggleSeleccionarTodos}
                title="Seleccionar todos"
              />
            </span>
            <span>Concepto</span><span>Categoría</span><span>Método</span><span>Fecha</span><span>Importe</span><span></span>
          </div>
          {movimientos.map(m => (
            <div key={m.id} className="fz-row fz-row--movs">
              <span>
                <input
                  type="checkbox"
                  checked={seleccionados.has(m.id)}
                  onChange={() => toggleSeleccionado(m.id)}
                />
              </span>
              <span className="fz-concepto">{m.concepto}{m.ventas?.nombre && <span className="fz-lead-tag">{m.ventas.nombre}</span>}{m.beneficiario && <span className="fz-lead-tag">→ {m.beneficiario}</span>}</span>
              <span>{m.categoria}</span>
              <span>{m.metodo_pago || '—'}</span>
              <span>{new Date(m.fecha).toLocaleDateString('es-ES')}</span>
              <span className={`fz-importe fz-importe--${m.tipo}`}>{m.tipo === 'gasto' ? '-' : '+'}{fmt(m.monto)}</span>
              <span style={{ display: 'flex', gap: 4 }}>
                <button className="ap-btn-icon" onClick={() => setMovimientoEditando(m)}><Pencil size={13} /></button>
                <button className="ap-btn-icon" onClick={() => setConfirmId(m.id)}><Trash2 size={13} /></button>
              </span>
            </div>
          ))}
        </div>
      )}

      {modal && <MovimientoModal tipoInicial="ingreso" onClose={() => setModal(null)} onSaved={handleSaved} onSavedContinue={() => { loadResumen(); loadMovimientos(); }} />}
      {movimientoEditando && <MovimientoModal movimiento={movimientoEditando} onClose={() => setMovimientoEditando(null)} onSaved={handleSaved} />}
      {confirmId && (
        <div className="ap-modal-overlay" onClick={() => setConfirmId(null)}>
          <div className="ap-modal ap-modal--sm" onClick={e => e.stopPropagation()}>
            <p style={{ marginBottom: '1.25rem' }}>¿Eliminar este movimiento? Esta acción no se puede deshacer.</p>
            <div className="ap-modal-actions">
              <button className="ap-btn ap-btn-ghost" onClick={() => setConfirmId(null)}>Cancelar</button>
              <button className="ap-btn ap-btn-danger" onClick={handleDelete}>Eliminar</button>
            </div>
          </div>
        </div>
      )}
      {confirmBorrarSeleccion && (
        <div className="ap-modal-overlay" onClick={() => !borrandoSeleccion && setConfirmBorrarSeleccion(false)}>
          <div className="ap-modal ap-modal--sm" onClick={e => e.stopPropagation()}>
            <p style={{ marginBottom: '1.25rem' }}>¿Eliminar {seleccionados.size} movimiento{seleccionados.size !== 1 ? 's' : ''}? Esta acción no se puede deshacer.</p>
            <div className="ap-modal-actions">
              <button className="ap-btn ap-btn-ghost" onClick={() => setConfirmBorrarSeleccion(false)} disabled={borrandoSeleccion}>Cancelar</button>
              <button className="ap-btn ap-btn-danger" onClick={handleDeleteSeleccion} disabled={borrandoSeleccion}>
                {borrandoSeleccion ? 'Eliminando…' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
