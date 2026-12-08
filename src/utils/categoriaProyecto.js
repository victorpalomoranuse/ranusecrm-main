// Categoría de cada proyecto: primero por su enlace (slug) y, si es nuevo, por palabras del título.
const CATEGORIA_POR_SLUG = {
  'a-raillo-home-gym': 'home',
  'np-19-home-gym': 'home',
  'rl-home-gym': 'home',
  'diseno-de-home-gym-familiar-con-jacuzzi': 'home',
  'javier-entrenamiento-y-recuperacion': 'comercial',
  'f11-futbol': 'comercial',
  'gym-xthor': 'comercial',
  'golf-park': 'otros',
  'vivienda-valdetorres': 'otros',
  'rehab-by-angel-juan': 'otros',
};

export function categoriaDe(p) {
  if (['home', 'comercial', 'otros'].includes(p.category)) return p.category;
  if (CATEGORIA_POR_SLUG[p.slug]) return CATEGORIA_POR_SLUG[p.slug];
  const t = (p.title || '').toLowerCase();
  if (/home\s*gym|jacuzzi|privado/.test(t)) return 'home';
  if (/gym|gimnasio|centro|fitness|box/.test(t)) return 'comercial';
  return 'otros';
}

