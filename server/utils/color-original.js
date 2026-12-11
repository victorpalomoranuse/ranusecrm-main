import sharp from 'sharp';
// Nano Banana tiende a teñir de rosa/magenta. Se devuelve al resultado el equilibrio de color de la foto de partida,
// mirando solo los grises y negros (así las luces cálidas o los objetos de color no cuentan).
async function tono(buf) {
  const px = await sharp(buf).resize(256, 256, { fit: 'inside' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 3) { const R = px[i], G = px[i + 1], B = px[i + 2]; if (Math.max(R, G, B) - Math.min(R, G, B) < 40) { r += R; g += G; b += B; n++; } }
  return n > 500 && g > 0 ? { r: r / g, b: b / g } : null;
}
export async function colorDelOriginal(original, resultado) {
  const [o, s] = await Promise.all([tono(original), tono(resultado)]);
  if (!o || !s) return resultado;
  const lim = x => Math.max(0.88, Math.min(1.12, x)), gr = lim(o.r / s.r), gb = lim(o.b / s.b);
  if (Math.abs(gr - 1) < 0.015 && Math.abs(gb - 1) < 0.015) return resultado;
  return sharp(resultado).removeAlpha().toColourspace('srgb').linear([gr, 1, gb], [0, 0, 0]).png().toBuffer();
}
