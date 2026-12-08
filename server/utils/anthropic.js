// Cliente mínimo para la API de mensajes de Anthropic (Claude), vía fetch
// directo — sin SDK nueva, igual que ya hicimos con Resend.
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = process.env.CLAUDE_MODELO || 'claude-sonnet-5-5';

/**
 * Llama a Claude con un historial de mensajes y (opcionalmente) tools.
 * Devuelve la respuesta completa de la API (content puede incluir bloques
 * de texto y/o tool_use).
 */
export async function callClaude({ system, messages, tools, maxTokens = 2000, model, _reintento }) {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error('ANTHROPIC_API_KEY no configurada');
  }
  const res = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model || MODEL,
      max_tokens: maxTokens,
      system,
      messages,
      ...(tools ? { tools } : {}),
    }),
  });
  if (res.status === 401) {
    throw new Error('La clave de la IA (ANTHROPIC_API_KEY) no es válida o ha caducado. Hay que poner una clave nueva en Railway (Variables) y reiniciar el servidor.');
  }
  if (!res.ok) {
    const detalle = await res.text().catch(() => '');
    throw new Error(`Error de la API de Claude (${res.status}): ${detalle}`);
  }
  const j = await res.json();
  // Los modelos nuevos piensan antes de contestar: si ese pensamiento se come todos los tokens no llega texto. Se repite una vez con más margen.
  const sinTexto = !(j.content || []).some(b => b.type === 'text' && String(b.text || '').trim());
  if (sinTexto && j.stop_reason === 'max_tokens' && !_reintento) {
    return callClaude({ system, messages, tools, maxTokens: Math.min(maxTokens * 3, 16000), model, _reintento: true });
  }
  return j;
}
