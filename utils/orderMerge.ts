import type { OrderItem } from '../types';

/**
 * Dos tabletas en la misma mesa: cada una solo aplica lo que ella misma cambió desde su última lectura.
 *
 * - `base`: los platos que la tableta leyó la última vez.
 * - `local`: los platos que muestra ahora.
 * - `server`: los platos que están guardados en este momento.
 */
export type OrderItemChange = {
  tipo: 'agregar' | 'cambiar' | 'quitar';
  /** Plato de la tableta que originó el cambio. */
  origen: string;
  /** Plato que se escribe (o se borra) en la base. */
  item: OrderItem;
  /** Plato guardado antes del cambio. */
  antes?: OrderItem;
};

export interface OrderItemPlan {
  cambios: OrderItemChange[];
  /** Platos que no se retiraron porque se enviaron a cocina entretanto. */
  ignorados: string[];
  /** Lista que queda: primero en el orden de la tableta, luego lo que agregó la otra. */
  resultado: OrderItem[];
}

const isPending = (item: OrderItem): boolean => (item.estado ?? 'en_attente') === 'en_attente';

const extrasKey = (item: OrderItem): string =>
  (item.selected_extras ?? [])
    .map(extra => `${extra.extraName}:::${extra.optionName}:::${extra.price}`)
    .sort()
    .join('|');

const excludedKey = (item: OrderItem): string => [...(item.excluded_ingredients ?? [])].sort().join('|');

const sameContent = (a: OrderItem, b: OrderItem): boolean =>
  a.quantite === b.quantite &&
  (a.commentaire ?? '') === (b.commentaire ?? '') &&
  (a.estado ?? 'en_attente') === (b.estado ?? 'en_attente') &&
  a.produitRef === b.produitRef &&
  a.nom_produit === b.nom_produit &&
  a.prix_unitaire === b.prix_unitaire &&
  excludedKey(a) === excludedKey(b) &&
  extrasKey(a) === extrasKey(b);

/** Aplica sobre el plato guardado los campos (sin la cantidad) que la tableta cambió. */
const applyFieldChanges = (base: OrderItem, local: OrderItem, server: OrderItem): OrderItem => {
  const next = { ...server };
  if ((local.commentaire ?? '') !== (base.commentaire ?? '')) next.commentaire = local.commentaire;
  if (excludedKey(local) !== excludedKey(base)) next.excluded_ingredients = local.excluded_ingredients;
  if (extrasKey(local) !== extrasKey(base)) next.selected_extras = local.selected_extras;
  if (local.prix_unitaire !== base.prix_unitaire) next.prix_unitaire = local.prix_unitaire;
  if (local.nom_produit !== base.nom_produit) next.nom_produit = local.nom_produit;
  if (local.produitRef !== base.produitRef) next.produitRef = local.produitRef;
  // Una tableta atrasada no devuelve a "pendiente" un plato que la cocina ya recibió.
  if (local.estado !== base.estado && (isPending(server) || local.estado === 'annule')) {
    next.estado = local.estado;
    next.date_envoi = local.date_envoi;
  }
  return next;
};

export const planOrderItemChanges = (
  base: OrderItem[],
  local: OrderItem[],
  server: OrderItem[],
  newId: () => string,
): OrderItemPlan => {
  const baseById = new Map(base.map(item => [item.id, item]));
  const serverById = new Map(server.map(item => [item.id, item]));
  const localIds = new Set(local.map(item => item.id));
  const cambios: OrderItemChange[] = [];
  const ignorados: string[] = [];
  const resultado: OrderItem[] = [];

  const addExtraUnits = (item: OrderItem, quantite: number) => {
    const extra: OrderItem = { ...item, id: newId(), quantite, estado: 'en_attente', preparacion: undefined, date_envoi: undefined };
    cambios.push({ tipo: 'agregar', origen: item.id, item: extra });
    resultado.push(extra);
  };

  for (const item of local) {
    const known = baseById.get(item.id);
    const saved = serverById.get(item.id);

    if (!known && !saved) {
      cambios.push({ tipo: 'agregar', origen: item.id, item });
      resultado.push(item);
      continue;
    }

    if (!saved) {
      // La otra tableta lo retiró: solo queda lo que esta agregó después.
      const added = item.quantite - known!.quantite;
      if (added > 0) addExtraUnits(item, added);
      continue;
    }

    // Sin base, el plato es de esta tableta y ya se guardó en un intento anterior.
    const reference = known ?? { ...saved, estado: item.estado };
    const delta = item.quantite - reference.quantite;
    const next = applyFieldChanges(reference, item, saved);
    const sentMeanwhile = isPending(reference) && !isPending(saved);
    // Lo que la cocina ya recibió no crece: las unidades de más salen en una línea nueva.
    const addedAfterSending = delta > 0 && !isPending(saved);

    if (sentMeanwhile) {
      if (delta < 0) ignorados.push(item.id);
      if (saved.estado === 'listo') next.commentaire = saved.commentaire;
    } else if (!addedAfterSending) {
      next.quantite = saved.quantite + delta;
    }

    if (next.quantite <= 0) {
      cambios.push({ tipo: 'quitar', origen: item.id, item: saved, antes: saved });
      continue;
    }

    if (!sameContent(next, saved)) {
      cambios.push({ tipo: 'cambiar', origen: item.id, item: next, antes: saved });
    }
    resultado.push(next);
    if (addedAfterSending) addExtraUnits(item, delta);
  }

  for (const saved of server) {
    if (localIds.has(saved.id)) continue;

    const known = baseById.get(saved.id);
    if (!known) {
      resultado.push(saved);
      continue;
    }

    if (isPending(known) && !isPending(saved)) {
      ignorados.push(saved.id);
      resultado.push(saved);
      continue;
    }

    // Si la otra tableta sumó unidades, esas unidades se quedan.
    const remaining = saved.quantite - known.quantite;
    if (remaining > 0) {
      const next = { ...saved, quantite: remaining };
      cambios.push({ tipo: 'cambiar', origen: saved.id, item: next, antes: saved });
      resultado.push(next);
    } else {
      cambios.push({ tipo: 'quitar', origen: saved.id, item: saved, antes: saved });
    }
  }

  return { cambios, ignorados, resultado };
};

/** Un cambio ya aplicado (o descartado) pasa a ser parte de lo conocido: no se vuelve a aplicar. */
export const absorbChange = (
  base: OrderItem[],
  local: OrderItem[],
  origen: string,
  change?: OrderItemChange,
): OrderItem[] => {
  const current = local.find(item => item.id === origen);
  const known = base.find(item => item.id === origen);
  const others = base.filter(item => item.id !== origen);
  if (!current) return others;
  // Unidades de más para un plato ya enviado: el resto de sus cambios va en otra escritura.
  if (known && change && change.item.id !== origen) return [...others, { ...known, quantite: current.quantite }];
  if (known && change?.antes && change.antes.quantite === change.item.quantite) {
    return [...others, { ...current, quantite: known.quantite }];
  }
  return [...others, { ...current }];
};
