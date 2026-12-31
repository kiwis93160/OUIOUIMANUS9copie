import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as cliente } from './supabaseClient';
import { claveMemoria, enviosPendientes, type Memoria } from '../components/cocina/logica';
import type { FilaAnulado, FilaPedido, Preparacion, Ticket } from '../components/cocina/tipos';

/**
 * Appels propres à l'écran cuisine.
 *
 * `order_items.preparacion` dit où en est chaque plat ; la salle le lit sans rien changer.
 * `order_items.estado` est un texte libre : la cuisine y écrit « listo » plat par plat.
 * `orders.estado_cocina` ne passe à « listo » que lorsque plus aucun envoi n'attend, donc la
 * salle, les commandes à emporter, le tableau de bord et le suivi client lisent la même chose qu'avant.
 */

/* La base n'a pas de types générés : sans cela, TypeScript refuse toute écriture. */
const supabase = cliente as unknown as SupabaseClient<any, 'public', any>;

const LIMITE = 8000;

export class ErrorCocina extends Error {}

type Respuesta<T> = { data: T | null; error: { message: string } | null };

const pedir = async <T>(consulta: PromiseLike<unknown>): Promise<T> => {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('Tiempo de espera agotado')), LIMITE);
  });
  try {
    const { data, error } = (await Promise.race([consulta, limite])) as Respuesta<T>;
    if (error) throw new Error(error.message);
    return data as T;
  } finally {
    clearTimeout(reloj);
  }
};

/** Écriture secondaire : son échec ne doit pas annuler un « Listo » déjà enregistré. */
const intentar = async (consulta: PromiseLike<unknown>, contexto: string) => {
  try {
    await pedir(consulta);
  } catch (error) {
    console.warn(`[cocina] ${contexto}`, error);
  }
};

const COLUMNAS = `
  id, numero, type, table_id, table_nom, estado_cocina, date_creation, date_envoi_cuisine, date_listo_cuisine, client_nom,
  order_items (
    id, order_id, produit_id, nom_produit, quantite, excluded_ingredients, commentaire, selected_extras, estado, date_envoi, preparacion
  )
`;

const leerPedido = async (id: string): Promise<FilaPedido> => {
  const filas = await pedir<FilaPedido[]>(supabase.from('orders').select(COLUMNAS).eq('id', id).limit(1));
  const pedido = filas?.[0];
  if (!pedido) throw new ErrorCocina('Ese pedido ya no existe.');
  return pedido;
};

const marcarPlatos = async (
  ids: string[],
  cambio: { estado?: 'listo' | 'enviado'; preparacion?: Preparacion | null },
) => {
  const filas = await pedir<{ id: string }[]>(
    supabase.from('order_items').update(cambio).in('id', ids).select('id'),
  );
  if (!filas?.length) throw new ErrorCocina('La base no guardó el cambio.');
};

const marcarMesa = (pedido: FilaPedido, statut: 'para_entregar' | 'en_cuisine') =>
  pedido.table_id
    ? intentar(
        /* La table a pu être libérée ou reprise par une autre commande : on vérifie. */
        supabase.from('restaurant_tables').update({ statut }).eq('id', pedido.table_id).eq('commande_id', pedido.id),
        'mesa sin actualizar',
      )
    : Promise.resolve();

export interface ResultadoListo {
  pedidoCompleto: boolean;
  /** Valeur à remettre si l'on annule. */
  listoAnterior: string | null;
}

export const cocinaApi = {
  leerPendientes: (): Promise<FilaPedido[]> =>
    pedir(supabase.from('orders').select(COLUMNAS).eq('estado_cocina', 'recibido')),

  /** Plats retirés après leur envoi. `avisosAnulados` ne garde que ceux que la cuisine avait commencés. */
  leerAnulados: (desde: Date): Promise<FilaAnulado[]> =>
    pedir(
      supabase
        .from('platos_anulados')
        .select('id, order_id, numero, mesa, nom_produit, cantidad, empezado, plato, anulado_en')
        .gte('anulado_en', desde.toISOString()),
    ),

  leerDelDia: (desde: Date): Promise<FilaPedido[]> =>
    pedir(
      supabase
        .from('orders')
        .select(COLUMNAS)
        .in('estado_cocina', ['recibido', 'listo', 'servido', 'entregada'])
        .gte('date_creation', desde.toISOString()),
    ),

  leerPorValidar: async (): Promise<string[]> => {
    const filas = await pedir<{ id: string }[]>(
      supabase
        .from('orders')
        .select('id')
        .in('type', ['a_emporter', 'pedir_en_linea'])
        .eq('statut', 'pendiente_validacion')
        .eq('estado_cocina', 'no_enviado'),
    );
    return (filas ?? []).map(fila => fila.id);
  },

  /** Termine un seul envoi ; la commande suit quand c'était le dernier en attente. */
  marcarListo: async (ticket: Ticket, memoria: Memoria): Promise<ResultadoListo> => {
    let guardado = false;
    for (let intento = 0; intento < 4; intento += 1) {
      const pedido = await leerPedido(ticket.pedidoId);
      const listoAnterior = pedido.date_listo_cuisine;
      if (pedido.estado_cocina !== 'recibido') {
        return { pedidoCompleto: true, listoAnterior: null };
      }

      const quedan = enviosPendientes(pedido, memoria).some(e => e.envio !== ticket.envio);
      if (quedan) {
        if (guardado) return { pedidoCompleto: false, listoAnterior };
        await marcarPlatos(ticket.platoIds, { estado: 'listo' });
        guardado = true;
        /* Relecture : une autre tablette a pu terminer l'autre envoi au même moment. */
        continue;
      }

      let cambio = supabase
        .from('orders')
        .update({ estado_cocina: 'listo', date_listo_cuisine: new Date().toISOString() })
        .eq('id', pedido.id)
        .eq('estado_cocina', 'recibido');
      /* Si la salle envoie une adición entre la lecture et l'écriture, rien n'est écrit et on recommence. */
      if (pedido.date_envoi_cuisine) cambio = cambio.eq('date_envoi_cuisine', pedido.date_envoi_cuisine);
      const filas = await pedir<{ id: string }[]>(cambio.select('id'));
      if (!filas?.length) continue;

      await Promise.all([
        marcarMesa(pedido, 'para_entregar'),
        guardado
          ? Promise.resolve()
          : intentar(supabase.from('order_items').update({ estado: 'listo' }).in('id', ticket.platoIds), 'platos sin marcar'),
      ]);
      return { pedidoCompleto: true, listoAnterior };
    }
    if (guardado) return { pedidoCompleto: false, listoAnterior: null };
    throw new ErrorCocina('El pedido cambió mientras se guardaba.');
  },

  marcarPreparacion: (ids: string[], preparacion: Preparacion): Promise<void> => marcarPlatos(ids, { preparacion }),

  /** « Deshacer » et « Volver a cocina » : seul cet envoi revient. « Volver » remet l'avancement à zéro. */
  devolver: async (ticket: Ticket, listoAnterior: string | null, reiniciar: boolean): Promise<void> => {
    const pedido = await leerPedido(ticket.pedidoId);
    if (pedido.estado_cocina !== 'recibido' && pedido.estado_cocina !== 'listo') {
      throw new ErrorCocina('Ese pedido ya se entregó, no puede volver a cocina.');
    }
    await marcarPlatos(ticket.platoIds, { estado: 'enviado', ...(reiniciar && { preparacion: null }) });
    const filas = await pedir<{ id: string }[]>(
      supabase
        .from('orders')
        .update({ estado_cocina: 'recibido', date_listo_cuisine: listoAnterior })
        .eq('id', pedido.id)
        .in('estado_cocina', ['recibido', 'listo'])
        .select('id'),
    );
    if (!filas?.length) {
      await intentar(supabase.from('order_items').update({ estado: 'listo' }).in('id', ticket.platoIds), 'platos sin restaurar');
      throw new ErrorCocina('Ese pedido ya se entregó, no puede volver a cocina.');
    }
    await marcarMesa(pedido, 'en_cuisine');
  },
};

export const recordarListo = (memoria: Memoria, ticket: Ticket, ahora: number): Memoria => ({
  ...memoria,
  ...Object.fromEntries(ticket.platoIds.map(id => [claveMemoria(id, ticket.envio), ahora])),
});

export const olvidarListo = (memoria: Memoria, ticket: Ticket): Memoria => {
  const copia = { ...memoria };
  ticket.platoIds.forEach(id => delete copia[claveMemoria(id, ticket.envio)]);
  return copia;
};
