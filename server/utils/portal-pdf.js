import PDFDocument from 'pdfkit';
import { descargarImagen, cubrir } from './historia-pdf.js';

// Moodboard y guía de estilo del proyecto, cada uno en su PDF apaisado (descargables del portal).
const W = 841.89, H = 595.28, M = 40;
const INK = '#1b1815', ORO = '#c9a46c', CLARO = '#f4f0ea', TENUE = '#a89d91';

const rotulo = (doc, t, y) => doc.font('Helvetica-Bold').fontSize(9).fillColor(ORO).text(String(t).toUpperCase(), M, y, { characterSpacing: 3, lineBreak: false });
const nueva = doc => { doc.addPage({ size: [W, H], margin: 0 }); doc.rect(0, 0, W, H).fill(INK); };
const documento = res => { const doc = new PDFDocument({ autoFirstPage: false }); doc.pipe(res); return doc; };

function paletaEn(doc, paleta, y, alto) {
  const cols = paleta.slice(0, 6).map(c => (typeof c === 'string' ? c : c?.hex || c?.color)).filter(c => /^#[0-9a-f]{6}$/i.test(c || ''));
  if (!cols.length) return;
  const ancho = (W - 2 * M - (cols.length - 1) * 10) / cols.length;
  cols.forEach((c, i) => {
    const x = M + i * (ancho + 10);
    doc.roundedRect(x, y, ancho, alto, 6).fillAndStroke(c, '#4a443f');
    doc.font('Helvetica').fontSize(9).fillColor(TENUE).text(c.toUpperCase(), x, y + alto + 8, { width: ancho, align: 'center', lineBreak: false });
  });
}

export async function generarMoodboardPdf(res, { proyecto, imagenes, paleta }) {
  const fotos = (await Promise.all(imagenes.slice(0, 18).map(descargarImagen))).filter(Boolean);
  const doc = documento(res);
  for (let k = 0; k < fotos.length || k === 0; k += 6) {
    nueva(doc);
    rotulo(doc, 'Moodboard', 30);
    doc.font('Helvetica').fontSize(20).fillColor(CLARO).text(proyecto, M, 46, { width: W - 2 * M, lineBreak: false });
    const g = 8, w = (W - 2 * M - 2 * g) / 3, h = (H - 92 - M - g) / 2;
    fotos.slice(k, k + 6).forEach((f, i) => cubrir(doc, f, M + (i % 3) * (w + g), 92 + Math.floor(i / 3) * (h + g), w, h));
  }
  if (paleta.length) { nueva(doc); rotulo(doc, 'Paleta', 180); paletaEn(doc, paleta, 205, 180); }
  doc.end();
}

export async function generarGuiaEstiloPdf(res, { proyecto, nombre, texto, paleta, imagenes, materiales }) {
  const [portada, ...resto] = (await Promise.all(imagenes.slice(0, 3).map(descargarImagen))).filter(Boolean);
  const mats = await Promise.all(materiales.slice(0, 8).map(async m => ({ ...m, img: await descargarImagen(m.image_url) })));
  const doc = documento(res);
  nueva(doc);
  if (portada) cubrir(doc, portada, W / 2, 0, W / 2, H);
  const ancho = W / 2 - 2 * M;
  rotulo(doc, 'Guía de estilo', 60);
  doc.font('Helvetica').fontSize(30).fillColor(CLARO).text(nombre || proyecto, M, 82, { width: ancho });
  doc.moveDown(0.3).fontSize(10).fillColor(TENUE).text(proyecto, { width: ancho });
  if (texto) doc.moveDown(1.4).fontSize(11).fillColor(CLARO).text(texto, { width: ancho, lineGap: 4, height: H - doc.y - M, ellipsis: true });
  if (paleta.length || resto.length) {
    nueva(doc);
    rotulo(doc, 'Color y atmósfera', 40);
    paletaEn(doc, paleta, 64, 130);
    const w = (W - 2 * M - 10) / 2;
    resto.forEach((f, i) => cubrir(doc, f, M + i * (w + 10), 240, resto.length > 1 ? w : W - 2 * M, H - 240 - M));
  }
  if (mats.length) {
    nueva(doc);
    rotulo(doc, 'Materiales', 40);
    const g = 12, w = (W - 2 * M - 3 * g) / 4, h = 200;
    mats.forEach((m, i) => {
      const x = M + (i % 4) * (w + g), y = 70 + Math.floor(i / 4) * (h + 50);
      cubrir(doc, m.img, x, y, w, h);
      doc.font('Helvetica').fontSize(10).fillColor(CLARO).text([m.name, m.brand].filter(Boolean).join(' · '), x, y + h + 8, { width: w, height: 28, ellipsis: true });
    });
  }
  doc.end();
}
