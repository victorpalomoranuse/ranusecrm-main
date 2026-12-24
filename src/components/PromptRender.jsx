import { useState } from 'react';

// El texto con el que se consiguió un render, para leerlo y copiarlo.
export default function PromptRender({ meta }) {
  const [abierto, setAbierto] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const pedido = [meta?.estancia && 'Estancia: ' + meta.estancia, meta?.estilo && 'Estilo: ' + meta.estilo, meta?.extra && 'Añadido: ' + meta.extra].filter(Boolean);
  const retoques = meta?.retoques || [];
  if (!pedido.length && !retoques.length && !meta?.prompt) return null;
  const texto = [
    pedido.length && 'LO QUE PEDISTE\n' + pedido.join('\n'),
    retoques.length && 'RETOQUES\n' + retoques.map((t, i) => (i + 1) + '. ' + t).join('\n'),
    meta?.prompt ? 'PROMPT COMPLETO\n' + meta.prompt : 'El prompt completo de este render no se guardó (solo los nuevos).',
  ].filter(Boolean).join('\n\n');
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 1500); } catch { /* se puede seleccionar y copiar a mano */ } };
  const boton = { border: 0, borderRadius: 6, padding: '3px 8px', background: '#3a3a3a', color: '#fff', cursor: 'pointer', fontSize: 12 };
  return (
    <div style={{ marginTop: 4 }}>
      <button style={boton} onClick={() => setAbierto(a => !a)}>{abierto ? '▾' : '▸'} 📝 Prompt</button>
      {abierto && (
        <>
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 220, overflow: 'auto', background: '#111', borderRadius: 6, padding: 8, margin: '4px 0', fontSize: 11, lineHeight: 1.45, fontFamily: 'inherit', userSelect: 'text' }}>{texto}</pre>
          <button style={boton} onClick={copiar}>{copiado ? 'Copiado ✓' : 'Copiar'}</button>
        </>
      )}
    </div>
  );
}
