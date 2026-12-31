/* Abierto o cerrado, con los horarios de la base. Módulo puro. Horarios: [{ day_of_week: 'monday', start_time: 'HH:MM', end_time: 'HH:MM', closed }] */
import { bogota } from './cuentas.js';
const DIAS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], NOMBRE = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'], D = 1440;
/* los del pie de página, por si la base no responde */
export const DE_RESPALDO = DIAS.map(d => ({ day_of_week: d, start_time: '11:30', end_time: '23:00', closed: d === 'monday' }));
const min = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? (+m[1] * 60 + +m[2]) : null; };
export const hora = m => { m = ((m % D) + D) % D; const h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'a' : 'p'}. m.`; };
/* mismas reglas que la aplicación: tabla vacía = siempre abierto; inicio igual a fin = todo el día; fin antes que inicio = pasa la medianoche */
function tramo(filas, dia) { const f = filas.find(x => String(x.day_of_week).toLowerCase() === DIAS[(dia + 7) % 7]); if (!f || f.closed) return null; const a = min(f.start_time), b = min(f.end_time); if (a === null || b === null) return null; return [a, b <= a ? b + D : b]; }
export function estado(filas, ms) {
  if (!filas?.length) return { abierto: true, corto: 'Abierto' };
  const { dia, min: m } = bogota(ms);
  for (const [k, t] of [[0, m], [-1, m + D]]) { const r = tramo(filas, dia + k); if (r && t >= r[0] && t < r[1]) return r[1] - r[0] >= D ? { abierto: true, corto: 'Abierto' } : { abierto: true, corto: `Abierto hasta las ${hora(r[1])}`, cierra: hora(r[1]) }; }
  for (let k = 0; k < 8; k++) { const r = tramo(filas, dia + k), falta = r && r[0] + k * D - m; if (!r || falta <= 0) continue; const h = hora(r[0]), cual = k === 0 ? `hoy a las ${h}` : k === 1 ? `mañana a las ${h}` : `el ${NOMBRE[(dia + k) % 7]} a las ${h}`;
    return { abierto: false, abre: cual, corto: k === 0 || falta < 14 * 60 ? `Cerrado, abre a las ${h}` : `Cerrado, abre el ${NOMBRE[(dia + k) % 7]}` }; }
  return { abierto: false, abre: '', corto: 'Cerrado por ahora' };
}
