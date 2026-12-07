import { useState, useRef, useEffect } from 'react';
import api from '../services/api';
import { Building2, Send } from 'lucide-react';
import { MicButton } from '../components/MicButton';
import './SectionAsistenteIA.css';

const EJEMPLOS = [
  'Dame 10 ideas de reels para esta semana',
  'Escríbeme un gancho para un vídeo sobre home gyms',
  '¿A quién nos dirigimos y qué problema les resolvemos?',
  'Ideas de contenido a partir de los tipos de proyecto que hacemos',
];

// Asistente de la empresa para todo el equipo. No tiene datos de personas ni importes: solo el contexto escrito por la dirección
// (editable aquí por el administrador) y un resumen anónimo de los proyectos.
export function SectionAsistenteEmpresa() {
  const [mensajes, setMensajes] = useState([]);
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [ctx, setCtx] = useState(null); // { texto, puedeEditar }
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState('');
  const [guardado, setGuardado] = useState('');
  const abajo = useRef(null);

  useEffect(() => { api.get('/asistente-empresa/contexto').then(r => setCtx(r.data)).catch(() => {}); }, []);
  useEffect(() => { abajo.current?.scrollIntoView({ behavior: 'smooth' }); }, [mensajes, cargando]);

  const enviar = async (t) => {
    const q = String(t ?? texto).trim(); if (!q || cargando) return;
    const sig = [...mensajes, { role: 'user', content: q }];
    setMensajes(sig); setTexto(''); setError(''); setCargando(true);
    try {
      const { data } = await api.post('/asistente-empresa/chat', { messages: sig }, { timeout: 120000 });
      setMensajes([...sig, { role: 'assistant', content: data.respuesta }]);
      if (data.aprendido) api.get('/asistente-empresa/contexto').then(r => setCtx(r.data)).catch(() => {});
    } catch (e) { setError(e.response?.data?.error || 'El asistente no ha podido responder'); }
    setCargando(false);
  };
  const borraNota = async (id) => { try { await api.delete('/asistente-empresa/notas/' + id); setCtx(c => ({ ...c, notas: (c.notas || []).filter(n => n.id !== id) })); } catch { setError('No se ha podido borrar la nota'); } };
  const guardaContexto = async () => {
    try { await api.put('/asistente-empresa/contexto', { texto: borrador }); setCtx(c => ({ ...c, texto: borrador })); setEditando(false); setGuardado('Guardado ✓'); setTimeout(() => setGuardado(''), 3000); }
    catch { setError('No se ha podido guardar el contexto'); }
  };

  return (
    <div className="ap-section">
      <div className="ap-section-head">
        <div>
          <h1><Building2 size={20} style={{ verticalAlign: -3, marginRight: 6 }} />Asistente de la empresa</h1>
          <p>Conoce qué hacemos, a quién nos dirigimos y qué tipo de proyectos hacemos. Úsalo para sacar ideas de contenido, guiones y textos. No tiene datos de clientes, equipo ni dinero.</p>
        </div>
        {ctx?.puedeEditar && <button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => { setBorrador(ctx.texto || ''); setEditando(e => !e); }}>{editando ? 'Cerrar' : '✏️ Qué sabe de la empresa'}</button>}
      </div>
      {guardado && <p style={{ fontSize: 12, color: '#8bae8f' }}>{guardado}</p>}
      {editando && (
        <div style={{ marginBottom: 14 }}>
          <p style={{ fontSize: 12, opacity: 0.7, margin: '0 0 6px' }}>Esto es lo que el asistente sabe de la empresa. Escribe a qué os dedicáis, a quién os dirigís, servicios, estilo de marca, qué funciona y qué no queréis decir. Sin nombres de personas ni importes.</p>
          <textarea className="ap-field-input" value={borrador} onChange={e => setBorrador(e.target.value)} rows={14} style={{ width: '100%', minHeight: 220, resize: 'vertical' }} />
          {(ctx?.notas || []).length > 0 && <div style={{ marginTop: 10 }}>
            <p style={{ fontSize: 12, opacity: 0.7, margin: '0 0 4px' }}>Notas que le has ido enseñando (dile «recuerda que…» en el chat):</p>
            {ctx.notas.map(n => <div key={n.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}><span style={{ flex: 1 }}><span style={{ opacity: 0.5 }}>{n.fecha} · </span>{n.texto}</span><button className="ap-btn-icon" onClick={() => borraNota(n.id)} title="Borrar esta nota">🗑</button></div>)}
          </div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}><button className="ap-btn ap-btn-primary ap-btn-sm" onClick={guardaContexto}>Guardar</button><button className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => setEditando(false)}>Cancelar</button></div>
        </div>
      )}

      <div className="ai-chat">
        <div className="ai-chat-body">
          {mensajes.length === 0 ? (
            <div className="ai-chat-empty">
              <p>Prueba con algo como:</p>
              <div className="ai-chat-examples">{EJEMPLOS.map(ej => <button key={ej} type="button" className="ap-btn ap-btn-ghost ap-btn-sm" onClick={() => enviar(ej)}>{ej}</button>)}</div>
            </div>
          ) : mensajes.map((m, i) => (
            <div key={i} className={`ai-msg ai-msg--${m.role}`}><div className="ai-msg-bubble" style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div></div>
          ))}
          {cargando && <div className="ai-msg ai-msg--assistant"><div className="ai-msg-bubble ai-msg-bubble--loading">Pensando…</div></div>}
          <div ref={abajo} />
        </div>
        {error && <p className="ap-error" style={{ margin: '0 1rem' }}>{error}</p>}
        <form onSubmit={e => { e.preventDefault(); enviar(); }} className="ai-chat-input-row">
          <MicButton disabled={cargando} onResult={t => setTexto(p => (p ? p + ' ' : '') + t)} />
          <input className="ap-field-input" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Pregunta o pide ideas…" disabled={cargando} />
          <button type="submit" className="ap-btn ap-btn-primary ap-btn-sm" disabled={cargando || !texto.trim()}><Send size={13} /></button>
        </form>
      </div>
    </div>
  );
}
