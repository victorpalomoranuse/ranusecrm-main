// Nombre de una vista tal como lo ve el cliente en el tour: sin las etiquetas técnicas de la galería
// («· 360° 8K · v2 · Gemini»). Si no queda un nombre propio, «Vista N».
const TECNICO = /360|\b[48]\s?K\b|full ?hd|\bHD\b|^v\d+$|gemini|chat ?gpt|\bfiel\b|ajustes/i;
export const nombreVista = (nombre, titulo, i) => {
  const limpio = String(nombre || '').split('·').map(t => t.trim()).filter(t => t && !TECNICO.test(t) && t.toLowerCase() !== String(titulo || '').trim().toLowerCase()).join(' · ');
  return limpio || 'Vista ' + (i + 1);
};
