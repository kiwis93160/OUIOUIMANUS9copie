// Las cuatro funciones públicas y rechazar_pedido (aquí sin revisar el rol) de migrations/v3_seguridad.sql, en memoria, para la base simulada.
// Mismas respuestas y mismos motivos de rechazo; probar-sql.mjs compara las dos versiones con los mismos pedidos.
// Diferencias a propósito: los frenos son por servidor (no por origen) y no hay existencias por extra sin receta.
import { buscaCodigo, calcula, normaliza, publicas } from '../utils/promociones.js';
import { REGLAS } from '../cliente/cuentas.js';
import { NOMBRES, normal } from '../cliente/carta-base.js';
import { estado as horario } from '../cliente/horario.js';

const MENSAJES = {
  maximo: 'Este código no aplica para un pedido tan grande.', cantidad: 'Este código no aplica para esta cantidad de platos.', productos: 'Este código es para otros platos.',
  entrega: 'Este código no aplica para esta forma de entrega.', sin_efecto: 'Tu pedido ya tiene ese beneficio.', no_valido: 'Este código no es válido o ya lo usaste.',
};
const pesos = n => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const mensajeCodigo = (motivo, falta) => (motivo === 'minimo' ? `Te faltan ${pesos(falta)} para usar este código.` : MENSAJES[motivo] ?? MENSAJES.no_valido);
const celular = t => /^(?:57)?(\d{10})$/.exec(String(t ?? '').replace(/\D/g, ''))?.[1] ?? null;
const limpiaCodigo = t => String(t ?? '').trim().replace(/[a-z]/g, l => l.toUpperCase());
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const plato = nombre => { const n = normal(nombre); return Object.keys(NOMBRES).find(k => NOMBRES[k].includes(n)) ?? null; };
const FORMULAS = [['parche', REGLAS.packs.parche], ['duo', REGLAS.packs.duo], ['combo', { n: 'Combo', ...REGLAS.combo }]];
class Rechazo extends Error { constructor(motivo, mensaje, mas = {}) { super(mensaje); this.dato = { ok: false, motivo, mensaje, ...mas }; } }
const alto = (...a) => { throw new Rechazo(...a); };

export function crearFunciones({ tablas, inserta, reloj = () => Date.now() }) {
  let intentos = [], ultimo = {};
  const salidas = new Map(); // lo que cada pedido sacó de verdad de las existencias
  const cliente = tel => {
    const t = tablas(), usos = {};
    for (const u of t.promotion_usages) if (u.customer_phone === tel) usos[u.promotion_id] = (usos[u.promotion_id] ?? 0) + 1;
    return { usos, anteriores: t.orders.filter(o => o.statut !== 'rechazado' && String(o.client_telephone ?? '').replace(/\D/g, '').slice(-10) === tel).length };
  };
  const frenado = () => { intentos = intentos.filter(i => i > reloj() - 15 * 60e3); return intentos.length >= 10; };
  const texto = (v, tope, que) => { const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : ''; if (s.length > tope) alto('datos', `${que} es demasiado largo. Escríbelo más corto.`); return s; };
  const lista = v => (v == null ? [] : Array.isArray(v) ? v : alto('datos', 'No pudimos leer el pedido. Recarga la página.'));
  const efectivo = () => { let c = tablas().site_content.find(s => s.id === 'default')?.content; if (typeof c === 'string') try { c = JSON.parse(c); } catch { return false; } return c?.onlineOrdering?.cashEnabled === true; };

  function crea(p) {
    const t = tablas(), ahora = reloj(), nombre = texto(p.nombre, 120, 'El nombre'), dir = texto(p.direccion, 500, 'La dirección'), tel = celular(p.telefono), pago = p.pago ?? 'transferencia', dom = p.entrega === 'domicilio';
    if (!nombre) alto('datos', 'Falta tu nombre.'); if (!tel) alto('datos', 'Escribe un celular de 10 números.');
    if (!['domicilio', 'recoger'].includes(p.entrega)) alto('datos', 'Elige domicilio o recoger en el local.'); if (dom && !dir) alto('datos', 'Falta la dirección.');
    if (!['transferencia', 'efectivo'].includes(pago)) alto('pago', 'Elige una forma de pago.'); if (!UUID.test(p.id ?? '')) alto('datos', 'No pudimos leer el pedido. Recarga la página.');
    const recibo = texto(p.comprobante_url, 500, 'El comprobante') || null; if (recibo && !/^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_./%-]+$/.test(recibo)) alto('datos', 'No pudimos leer el comprobante.');
    const id = p.id.toLowerCase(), ya = t.orders.find(o => o.id === id);
    if (ya) { if (celular(ya.client_telephone) !== tel) alto('datos', 'No pudimos leer el pedido. Recarga la página.'); return { ok: true, repetido: true, id, numero: ya.numero, total: ya.total, descuento: ya.total_discount, domicilio: ya.domicilio, promociones: JSON.parse(ya.applied_promotions ?? '[]'), regalo: null }; }
    if (!horario(t.online_ordering_schedules, ahora).abierto) alto('cerrado', 'Estamos cerrados en este momento. Vuelve en nuestro horario.');
    if (pago === 'efectivo' && !efectivo()) alto('pago', 'Por ahora solo recibimos transferencia.');
    if (t.orders.filter(o => celular(o.client_telephone) === tel && o.statut === 'pendiente_validacion' && Date.parse(o.date_creation) > ahora - 600e3).length >= 5) alto('freno', 'Recibimos varios pedidos seguidos. Escríbenos por WhatsApp.');

    const lineas = Array.isArray(p.lineas) ? p.lineas : [], items = [], sueltos = new Map(); let unidades = 0;
    if (!lineas.length) alto('datos', 'El pedido está vacío.'); if (lineas.length > 250) alto('datos', 'El pedido es muy grande. Escríbenos por WhatsApp.');
    for (const l of lineas) {
      const q = /^\d{1,3}$/.test(String(l?.quantite)) ? Number(l.quantite) : 0; if (!q) alto('datos', 'Revisa las cantidades del pedido.');
      unidades += q; if (q > 200 || unidades > 500) alto('datos', 'El pedido es muy grande. Escríbenos por WhatsApp.');
      const pr = t.products.find(x => x.id === String(l.produit_id).toLowerCase()); if (!pr) alto('producto', 'Un plato del pedido ya no está en la carta. Recarga la página.', { producto: l.produit_id ?? null });
      if (pr.estado !== 'disponible' || !(pr.prix_vente > 0)) alto('producto', `Se acaba de agotar: ${pr.nom_produit}. Quítalo para seguir.`, { producto: pr.id });
      if (lista(l.extras).length > 12) alto('datos', 'Un plato tiene demasiados extras.');
      const extras = lista(l.extras).map(e => {
        const fijo = e?.extraName === 'Presentación' && e.optionName === 'En bowl' ? REGLAS.bowl : e?.extraName === 'Extra' ? REGLAS.extras[e.optionName] : undefined;
        const o = fijo === undefined ? (pr.extras ?? []).find(g => g.name === e?.extraName)?.options?.find(x => x.name === e.optionName) : { price: fijo };
        if (!o) alto('producto', 'Un extra del pedido ya no está disponible. Recarga la página.');
        return { extraName: e.extraName, optionName: e.optionName, price: o.price, ingredient_id: o.ingredient_id ?? null, ingredient_usage: o.ingredient_usage ?? null };
      });
      if (lista(l.excluded_ingredients).length > 30) alto('datos', 'Un plato tiene demasiados cambios. Escríbenos por WhatsApp.');
      const receta = t.product_recipes.filter(r => r.product_id === pr.id).map(r => t.ingredients.find(i => i.id === r.ingredient_id)).filter(Boolean);
      const sin = [...new Set(lista(l.excluded_ingredients).map(x => { const s = texto(x, 80, 'Un ingrediente retirado'); if (!s) alto('datos', 'No pudimos leer un ingrediente retirado. Revisa el pedido.'); return receta.find(i => i.id === s.toLowerCase() || normal(i.nom) === normal(s))?.id ?? s; }))];
      const precio = Math.round(pr.prix_vente), unidad = precio + extras.reduce((a, e) => a + e.price, 0);
      items.push({ produit_id: pr.id, nom_produit: pr.nom_produit, prix_unitaire: unidad, quantite: q, excluded_ingredients: sin, commentaire: texto(l.commentaire, 300, 'Un comentario') || null, selected_extras: extras });
      const s = sueltos.get(pr.id) ?? { producto: pr.id, categoria: pr.categoria_id, precio, cantidad: 0, valor: 0, plato: plato(pr.nom_produit) }; s.cantidad += q; s.valor += unidad * q; sueltos.set(pr.id, s);
    }

    const pedidas = lista(p.formulas), promos = [], productos = [...sueltos.values()]; let formulas = 0, fijas = 0, packs = 0;
    if (pedidas.length > 200) alto('datos', 'El pedido es muy grande. Escríbenos por WhatsApp.'); if (pedidas.some(f => !FORMULAS.some(([k]) => k === f))) alto('formula', 'Una promoción de la carta cambió. Recarga la página.');
    for (const [clave, f] of FORMULAS) {
      const veces = pedidas.filter(x => x === clave).length; if (!veces) continue; let ahorro = 0;
      if (clave === 'combo' && veces > productos.filter(s => ['costeno', 'crispy', 'bacon', 'chiqui', 'europeo', 'porky', 'sugar', 'veggie'].includes(s.plato)).reduce((a, s) => a + s.cantidad, 0)) alto('formula', 'Falta el taco de un combo. Revisa el pedido.');
      for (let n = 0; n < veces; n++) {
        let antes = 0;
        for (const [id, cuantos] of f.trae) { let falta = cuantos;
          for (const cual of id === 'coca' ? ['coca', 'coca-zero'] : [id]) for (const s of productos.filter(x => x.plato === cual)) { const toma = Math.min(falta, s.cantidad); s.cantidad -= toma; s.valor -= toma * s.precio; antes += toma * s.precio; falta -= toma; }
          if (falta) alto('formula', `${f.n} no está completo. Revisa el pedido.`); }
        formulas += Math.min(f.p, antes); ahorro += Math.max(antes - f.p, 0);
      }
      if (clave !== 'combo') packs += veces; fijas += ahorro;
      if (ahorro) promos.push({ promotion_id: 'web-' + clave, name: f.n + (veces > 1 ? ` x${veces}` : ''), discount_amount: ahorro, type: clave === 'combo' ? 'combo' : 'pack' });
    }

    const r = calcula({ ahora, entrega: p.entrega, domicilio: REGLAS.envio.valor, formulas, articulos: packs + productos.reduce((a, s) => a + s.cantidad, 0), codigo: p.codigo ?? '', cliente: cliente(tel),
      productos: productos.filter(s => s.cantidad > 0 || s.valor > 0).map(({ plato: _, ...s }) => s), regalos: t.products.filter(x => x.estado === 'disponible' && x.prix_vente > 0).map(x => ({ producto: x.id, nombre: x.nom_produit, precio: Math.round(x.prix_vente) })), promociones: t.promotions });
    if (r.codigo && !r.codigo.ok) alto('codigo', mensajeCodigo(r.codigo.motivo, r.codigo.falta), { causa: r.codigo.motivo, falta: r.codigo.falta });
    for (const a of r.aplicadas) promos.push({ promotion_id: a.id, name: a.tipo === 'promo_code' ? 'Código ' + limpiaCodigo(p.codigo) : a.nombre, discount_amount: a.monto, type: a.sobre === 'envio' ? 'FREE_SHIPPING' : a.tipo });
    const descuento = fijas + r.total_descuento;
    if (typeof p.total_visto === 'number' && p.total_visto !== r.total) alto('total', `El valor cambió: ahora es ${pesos(r.total)}. Revísalo y envía otra vez.`, { total: r.total, descuento, domicilio: r.envio, promociones: promos, regalo: r.regalo });
    const billete = pago === 'efectivo' && typeof p.paga_con === 'number' && p.paga_con > 0 ? Math.round(p.paga_con) : null; if (billete && (billete < r.total || billete > 1e7)) alto('pago', 'El billete no alcanza para el total.');
    if (r.regalo) items.push({ produit_id: r.regalo.producto, nom_produit: r.regalo.nombre, prix_unitaire: r.regalo.precio, quantite: 1, excluded_ingredients: [], commentaire: 'Regalo', selected_extras: [] });

    const dia = new Date(ahora - 5 * 3600e3).toISOString().slice(0, 10); ultimo = { [dia]: (ultimo[dia] ?? 0) + 1 };
    const nota = [dom ? dir : 'Recoge en el local', dom ? (r.envio ? `Domicilio ${pesos(r.envio)} incluido en el total` : 'Domicilio gratis') : '', pago === 'efectivo' ? (billete > r.total ? `Paga en efectivo con ${pesos(billete)}, cambio ${pesos(billete - r.total)}` : 'Paga en efectivo, valor justo') : ''].filter(Boolean).join('. ');
    const o = inserta('orders', { id, type: dom ? 'pedir_en_linea' : 'a_emporter', statut: 'pendiente_validacion', estado_cocina: 'no_enviado', payment_status: 'unpaid', payment_method: pago, receipt_url: recibo, payment_receipt_url: recibo, client_nom: nombre, client_telephone: tel, client_adresse: nota,
      subtotal: items.reduce((a, i) => a + i.prix_unitaire * i.quantite, 0) + r.envio, total_discount: descuento, total: r.total, domicilio: r.envio, paga_con: billete, promo_code: limpiaCodigo(p.codigo) || null, applied_promotions: promos.length ? JSON.stringify(promos) : null, date_creation: new Date(ahora).toISOString(), numero: ultimo[dia] });
    for (const i of items) {
      inserta('order_items', { order_id: id, ...i, estado: 'en_attente' });
      const gasta = (ing, uso) => { const g = t.ingredients.find(x => x.id === ing); if (!g) return; const habia = g.stock_actuel; g.stock_actuel = Math.max(habia - uso * i.quantite / (['kg', 'L'].includes(g.unite) ? 1000 : 1), 0); salidas.set(id, [...(salidas.get(id) ?? []), [ing, habia - g.stock_actuel]]); };
      for (const q of t.product_recipes) if (q.product_id === i.produit_id && !i.excluded_ingredients.includes(q.ingredient_id)) gasta(q.ingredient_id, q.qte_utilisee);
      for (const e of i.selected_extras) if (e.ingredient_id) gasta(e.ingredient_id, e.ingredient_usage || 1);
    }
    for (const a of r.aplicadas) { t.promotions.find(x => x.id === a.id).usage_count += 1; inserta('promotion_usages', { promotion_id: a.id, order_id: id, customer_phone: tel, discount_amount: a.monto }); }
    return { ok: true, repetido: false, id, numero: o.numero, total: o.total, descuento, domicilio: r.envio, promociones: promos, regalo: r.regalo };
  }

  return {
    crear_pedido({ pedido }) {
      if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) return { ok: false, motivo: 'datos', mensaje: 'No pudimos leer el pedido. Recarga la página.' };
      if (pedido.codigo && frenado()) return { ok: false, motivo: 'freno', mensaje: 'Demasiados intentos con códigos. Espera unos minutos o envía el pedido sin código.' };
      try { return crea(pedido); } catch (e) { if (!(e instanceof Rechazo)) throw e; if (e.dato.causa === 'no_valido') intentos.push(reloj()); return e.dato; }
    },
    validar_codigo({ codigo, telefono = null, contexto = {} }) {
      if (frenado()) return { ok: false, motivo: 'freno', mensaje: 'Demasiados intentos. Espera unos minutos.' };
      const tel = celular(telefono), b = String(codigo ?? '').length <= 60 ? buscaCodigo(tablas().promotions, String(codigo ?? ''), reloj(), tel ? cliente(tel) : null) : { ok: false };
      if (!b.ok) { intentos.push(reloj()); return { ok: false, motivo: 'no_valido', mensaje: MENSAJES.no_valido }; }
      const p = normaliza(tablas().promotions.find(x => x.id === b.promocion.id)), neto = typeof contexto?.neto === 'number' ? contexto.neto : null, e = contexto?.entrega; let motivo = null, falta = null;
      if (['domicilio', 'recoger'].includes(e) && ((p.entregas.length && !p.entregas.includes(e)) || (p.aplica === 'envio' && e === 'recoger'))) motivo = 'entrega';
      else if (neto !== null && p.min !== null && neto < p.min) { motivo = 'minimo'; falta = p.min - neto; } else if (neto !== null && p.max !== null && neto > p.max) motivo = 'maximo';
      return { ok: true, aplica: !motivo, motivo, falta, mensaje: motivo ? mensajeCodigo(motivo, falta) : 'Código aplicado.', promocion: b.promocion };
    },
    promociones_publicas: () => publicas(tablas().promotions, reloj()),
    rechazar_pedido({ p_id }) {
      const t = tablas(), id = String(p_id).toLowerCase(), o = t.orders.find(x => x.id === id); if (!o) throw new Error('No se encontró el pedido'); if (o.statut === 'rechazado') return 'rechazado';
      if (o.type === 'sur_place' || o.statut !== 'pendiente_validacion' || o.payment_status === 'paid') throw new Error('Este pedido ya se confirmó: no se puede rechazar');
      o.statut = 'rechazado'; for (const [ing, cuanto] of salidas.get(id) ?? []) { const g = t.ingredients.find(x => x.id === ing); if (g) g.stock_actuel += cuanto; } salidas.delete(id);
      for (const u of t.promotion_usages.filter(x => x.order_id === id)) { const p = t.promotions.find(x => x.id === u.promotion_id); if (p) p.usage_count -= 1; t.promotion_usages.splice(t.promotion_usages.indexOf(u), 1); }
      return 'rechazado';
    },
    leer_pedido({ p_id }) {
      const t = tablas(), o = t.orders.find(x => x.id === String(p_id).toLowerCase() && Date.parse(x.date_creation) > reloj() - 2 * 864e5); if (!o) return null;
      return { ...Object.fromEntries(['id', 'numero', 'type', 'statut', 'estado_cocina', 'date_creation', 'date_envoi_cuisine', 'date_listo_cuisine', 'date_servido', 'total', 'domicilio'].map(k => [k, o[k] ?? null])), items: t.order_items.filter(i => i.order_id === o.id).map(i => ({ nom_produit: i.nom_produit, quantite: i.quantite })) };
    },
  };
}
