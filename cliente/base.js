/* Todo lo que sale a internet pasa por aquí: base de datos (REST) y comprobantes (Cloudinary).
   La página nunca escribe ni lee las tablas de pedidos: todo pasa por las funciones de la base (rpc). */
import { DE_RESPALDO } from './horario.js';

const limpio = v => (typeof v === 'string' ? v.trim() : '');
const CLAVE = limpio(import.meta.env.VITE_SUPABASE_ANON_KEY), ORIGEN = (() => { try { return new URL(limpio(import.meta.env.VITE_SUPABASE_URL)).origin; } catch { return ''; } })();

/* tipo 'red': no se sabe si llegó; tipo 'base': la base respondió que no */
export class Falla extends Error { constructor(tipo, mensaje, x = {}) { super(mensaje); this.tipo = tipo; Object.assign(this, x); } }

async function pide(url, op = {}, ms = 12000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...op, signal: c.signal }), txt = await r.text(); let d = null; try { d = txt ? JSON.parse(txt) : null; } catch { throw new Falla('red', 'respuesta ilegible', { status: r.status }); }
    if (!r.ok) throw new Falla(r.status >= 500 || r.status === 408 || r.status === 429 ? 'red' : 'base', d?.message || d?.error?.message || 'error ' + r.status, { status: r.status, code: d?.code });
    return d;
  } catch (e) { if (e instanceof Falla) throw e; throw new Falla('red', e?.name === 'AbortError' ? 'sin respuesta' : 'sin conexión'); } finally { clearTimeout(t); }
}
/* la clave pública va solo en « apikey »: las claves sb_publishable_ no son un token, así que nunca en Authorization */
const rest = (ruta, op = {}, ms) => { if (!ORIGEN || !CLAVE) return Promise.reject(new Falla('red', 'base sin configurar')); return pide(`${ORIGEN}/rest/v1/${ruta}`, { ...op, headers: { apikey: CLAVE, ...(op.body ? { 'Content-Type': 'application/json' } : {}), ...op.headers } }, ms); };
const rpc = (funcion, datos, ms) => rest('rpc/' + funcion, { method: 'POST', body: JSON.stringify(datos) }, ms);

/* ---------- lectura ---------- */
export const leerProductos = ms => rest('products?select=id,nom_produit,prix_vente,estado,categoria_id', {}, ms);
export async function leerAjustes() {
  const [a, h] = await Promise.allSettled([rest('site_content?select=content&id=eq.default&limit=1'), rest('online_ordering_schedules?select=day_of_week,start_time,end_time,closed')]);
  let o = a.status === 'fulfilled' ? a.value?.[0]?.content : null; if (typeof o === 'string') try { o = JSON.parse(o); } catch { o = null; } o = o?.onlineOrdering || {};
  return { llave: limpio(o.paymentKey), titular: limpio(o.paymentHolder), efectivo: o.cashEnabled === true, whatsapp: numeroWa(o.confirmationWhatsappNumber), horarios: h.status === 'fulfilled' && Array.isArray(h.value) ? h.value : DE_RESPALDO };
}

export const nuevoId = () => { if (crypto.randomUUID) return crypto.randomUUID(); const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const h = [...b].map(x => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };

/* ---------- promociones y pedidos: solo por las funciones de la base ---------- */
/* Un rechazo de la base ({ ok: false, motivo, mensaje }) llega como respuesta normal (HTTP 200), no como error. */
const respuesta = r => { if (typeof r?.ok !== 'boolean') throw new Falla('red', 'respuesta ilegible'); return r; };
export const leerPromociones = async ms => { const f = await rpc('promociones_publicas', {}, ms); return Array.isArray(f) ? f : []; };
export const validarCodigo = async (codigo, telefono, contexto) => respuesta(await rpc('validar_codigo', { codigo, telefono: telefono || null, contexto }));
/* Se puede repetir con el mismo pedido sin crear otro: el id lo pone el teléfono. */
export const crearPedido = async pedido => respuesta(await rpc('crear_pedido', { pedido }, 15000));
/* null = no existe */
export const leerPedido = async id => (await rpc('leer_pedido', { p_id: id })) || null;

/* ---------- WhatsApp ---------- */
export const WA = '573238090562';
export function numeroWa(v) { let d = String(v ?? '').replace(/\D/g, '').replace(/^00/, ''); if (/^(33|06|07)/.test(d)) return WA; if (/^3\d{9}$/.test(d)) d = '57' + d; return /^57\d{10}$/.test(d) ? d : WA; }

/* ---------- comprobante ---------- */
export const TOPE_MB = 10;
export const sirve = f => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(f.name || '');
/* la foto se achica en el teléfono: un comprobante se lee bien a 1600 px */
async function achica(f) {
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) return f; const u = URL.createObjectURL(f);
  try { const i = new Image(); await new Promise((ok, no) => { i.onload = ok; i.onerror = no; i.src = u; }); const k = Math.min(1, 1600 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height);
    const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .82)); return b && b.size < f.size ? b : f; } catch { return f; } finally { URL.revokeObjectURL(u); }
}
const carpeta = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
export async function subirComprobante(archivo, idPedido) {
  const nube = limpio(import.meta.env.VITE_CLOUDINARY_CLOUD_NAME), ajuste = limpio(import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET_RECEIPTS) || limpio(import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET), api = limpio(import.meta.env.VITE_CLOUDINARY_API_BASE) || 'https://api.cloudinary.com/v1_1';
  if (!nube || !ajuste) throw new Falla('base', 'comprobantes sin configurar');
  const b = await achica(archivo); if (b.size > TOPE_MB * 1048576) throw new Falla('base', 'archivo muy pesado');
  const d = new FormData(); d.append('file', b, b === archivo ? archivo.name || 'comprobante' : 'comprobante.jpg'); d.append('upload_preset', ajuste); d.append('folder', `${carpeta(limpio(import.meta.env.VITE_CLOUDINARY_RECEIPTS_FOLDER) || 'receipts') || 'receipts'}/order-${idPedido}`); d.append('tags', 'payment,receipt');
  const r = await pide(`${api}/${nube}/auto/upload`, { method: 'POST', body: d }, 45000), url = r?.secure_url || r?.url; if (!url) throw new Falla('red', 'sin dirección del comprobante'); return url;
}
