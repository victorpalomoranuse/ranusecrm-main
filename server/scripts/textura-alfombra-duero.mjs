// Crea la textura continua de la alfombra Duero (Sklum, beige crema, tuftada de pelo suave) y la añade a la biblioteca 3D.
// Uso (desde /server):  node scripts/textura-alfombra-duero.mjs --dry   → solo genera la imagen en scripts/alfombra-duero.jpg
//                       node scripts/textura-alfombra-duero.mjs         → la sube a «Tejidos» de la biblioteca
import 'dotenv/config';
import sharp from 'sharp';

const N = 1024, ID = 'rd-alfombra-duero-crema', NOMBRE = 'Alfombra Duero beige crema', CAT = 'Tejidos', TAM = 50;
const BUCKET = 'project-documents', RUTA = 'biblioteca3d/indice.json';
const dry = process.argv.includes('--dry');

// ruido de valor que se repite sin cortes (rejilla periódica)
let semilla = 7; const rnd = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
function capa(cel) {
  const g = Float32Array.from({ length: cel * cel }, rnd), s = t => t * t * (3 - 2 * t), out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / N * cel, fy = y / N * cel, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = s(fx - x0), ty = s(fy - y0);
    const v = (i, j) => g[((j % cel) * cel) + (i % cel)];
    const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx, b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx;
    out[y * N + x] = a + (b - a) * ty;
  }
  return out;
}
const manchas = capa(6), mechones = capa(48), mechones2 = capa(96), pelo = capa(256), fibra = capa(512);
const px = Buffer.alloc(N * N * 3);
const base = [232, 225, 212], claro = [247, 243, 235], oscuro = [205, 194, 176];
for (let k = 0; k < N * N; k++) {
  // mechones de pelo con brillos y sombras suaves, más un barrido de luz amplio como en la foto
  let t = 0.08 * (manchas[k] - 0.5) + 0.16 * (mechones[k] - 0.5) + 0.24 * (mechones2[k] - 0.5) + 0.26 * (pelo[k] - 0.5) + 0.22 * (fibra[k] - 0.5) + 0.16 * (rnd() - 0.5);
  t = Math.tanh(t * 1.7);
  const c = t >= 0 ? claro : oscuro, a = Math.abs(t);
  for (let i = 0; i < 3; i++) px[k * 3 + i] = Math.round(base[i] + (c[i] - base[i]) * a);
}
const jpg = await sharp(px, { raw: { width: N, height: N, channels: 3 } }).jpeg({ quality: 88 }).toBuffer();
if (dry) { await sharp(jpg).toFile(new URL('./alfombra-duero.jpg', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')); console.log('Imagen guardada'); process.exit(0); }

const { supabase } = await import('../config/supabase.js');
const ruta = 'biblioteca3d/texturas/' + ID + '.jpg';
const { error } = await supabase.storage.from(BUCKET).upload(ruta, jpg, { contentType: 'image/jpeg', upsert: true });
if (error) throw error;
const url = supabase.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
const ind = await (await fetch(supabase.storage.from(BUCKET).getPublicUrl(RUTA).data.publicUrl + '?t=' + Date.now())).json();
await supabase.storage.from(BUCKET).upload('biblioteca3d/indice.copia-duero-' + new Date().toISOString().slice(0, 10) + '.json', Buffer.from(JSON.stringify(ind)), { contentType: 'application/json', upsert: true, cacheControl: '0' });
const texturas = (ind.texturas || []).filter(t => t.id !== ID);
texturas.push({ id: ID, nombre: NOMBRE, categoria: CAT, url, tam: TAM });
const { error: e2 } = await supabase.storage.from(BUCKET).upload(RUTA, Buffer.from(JSON.stringify({ ...ind, texturas, generado: new Date().toISOString() })), { contentType: 'application/json', upsert: true, cacheControl: '0' });
if (e2) throw e2;
console.log('Añadida:', NOMBRE, url);
