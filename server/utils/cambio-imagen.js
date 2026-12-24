import sharp from 'sharp';

// Cuánto ha cambiado de verdad una edición: diferencia media (0-255) del 5 % de la imagen que más cambia.
// Mirar solo lo que más cambia distingue «ha quitado una planta» de «ha devuelto la misma imagen con algo de ruido».
const reja = b => sharp(b).resize(96, 54, { fit: 'fill' }).removeAlpha().blur(1).raw().toBuffer();
export async function cuantoCambia(antes, despues) {
  const [a, b] = await Promise.all([reja(antes), reja(despues)]), n = a.length / 3, media = [0, 0, 0];
  for (let i = 0; i < a.length; i++) media[i % 3] += (b[i] - a[i]) / n; // un cambio general de tono no cuenta como cambio de contenido
  const d = [];
  for (let p = 0; p < n; p++) { let s = 0; for (let c = 0; c < 3; c++) s += Math.abs(b[p * 3 + c] - a[p * 3 + c] - media[c]); d.push(s / 3); }
  d.sort((x, y) => y - x); const k = Math.max(1, Math.round(n * 0.05));
  return d.slice(0, k).reduce((s, v) => s + v, 0) / k;
}
