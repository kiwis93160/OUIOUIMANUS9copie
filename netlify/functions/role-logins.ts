import type { Handler } from '@netlify/functions';

// Función retirada: usaba la clave de servicio sin comprobar quién llamaba.
// El registro de ingresos ya no pasa por aquí. Responde 410 sin clave ni base de datos.
export const handler: Handler = async () => ({
  statusCode: 410,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'Esta función ya no está disponible.' }),
});
