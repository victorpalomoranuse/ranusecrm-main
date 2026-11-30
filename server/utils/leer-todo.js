import { supabase } from '../config/supabase.js';

// Supabase devuelve como mucho 1000 filas por consulta: esto las lee todas, por páginas.
// `prepara` recibe la consulta ya con el select, para añadir filtros u orden.
export async function leerTodo(tabla, columnas, prepara = (q) => q) {
  let filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await prepara(supabase.from(tabla).select(columnas)).range(desde, desde + 999);
    if (error) return { data: null, error };
    filas = filas.concat(data || []);
    if (!data || data.length < 1000) return { data: filas, error: null };
  }
}
