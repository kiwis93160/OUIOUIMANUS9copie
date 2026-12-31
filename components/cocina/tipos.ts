import type { ComponentType } from 'react';
import type { SelectedProductExtraOption } from '../../types';

/** `order_items.preparacion` ; `null` = pas commencé. */
export type Preparacion = 'en_curso' | 'hecho';

export interface FilaPlato {
  id: string;
  produit_id: string | null;
  nom_produit: string;
  quantite: number;
  excluded_ingredients: string[] | null;
  commentaire: string | null;
  /** « listo » est écrit par l'écran cuisine, plat par plat. */
  estado: string;
  date_envoi: string | null;
  preparacion?: Preparacion | null;
  selected_extras?: SelectedProductExtraOption[] | null;
}

export interface FilaPedido {
  id: string;
  numero: number | null;
  type: string;
  table_id: string | null;
  table_nom: string | null;
  estado_cocina: string;
  date_creation: string;
  date_envoi_cuisine: string | null;
  date_listo_cuisine: string | null;
  client_nom: string | null;
  order_items: FilaPlato[] | null;
}

/** Fila de `platos_anulados` : un plat retiré alors que la cuisine l'avait commencé. */
export interface FilaAnulado {
  id: number;
  order_id: string;
  numero: number | null;
  mesa: string | null;
  nom_produit: string;
  cantidad: number;
  /** Vrai si la base savait déjà que la cuisine l'avait commencé. */
  empezado: boolean;
  /** Le plat tel qu'il était : pour ses « SIN » et « CON ». */
  plato: Partial<FilaPlato> | null;
  anulado_en: string;
}

export type Estacion = 'Plancha' | 'Freidora' | 'Bebidas';
export type FiltroEstacion = 'Todo' | Estacion;

export interface Linea {
  clave: string;
  cantidad: number;
  nombre: string;
  estacion: Estacion;
  sin: string[];
  con: string[];
  nota: string;
  /** Plats regroupés sur la ligne. */
  platoIds: string[];
  /** « hecho » si tous ses plats le sont, « en_curso » si au moins un est commencé. */
  preparacion: Preparacion | null;
}

/** Un ticket = un envoi d'une commande. */
export interface Ticket {
  clave: string;
  pedidoId: string;
  envio: number;
  numero: string;
  destino: string;
  adicion: boolean;
  lineas: Linea[];
  platoIds: string[];
  /** Au moins un plat a une préparation. */
  empezado: boolean;
}

/** Les plats anulés d'une même commande, pas encore « vus » sur cet appareil. */
export interface AvisoAnulado {
  clave: string;
  numero: string;
  destino: string;
  /** Heure du dernier retrait. */
  desde: number;
  /** `platoIds` contient ici les identifiants des retraits. */
  lineas: Linea[];
}

export interface TicketReciente extends Ticket {
  /** Heure du « Listo », quand elle est connue. */
  listoEn?: number;
  /** La commande n'est pas encore remise : le ticket peut revenir. */
  puedeVolver: boolean;
}

export interface EnlaceBarra {
  href: string;
  nombre: string;
  Icono: ComponentType<{ className?: string }>;
  cuenta?: number;
}

export type EstadoAgotado = 'agotado_temporal' | 'agotado_indefinido';

export interface PlatoCarta {
  id: string;
  nombre: string;
  estado: string;
  ingredientes: string[];
}

export interface IngredienteCarta {
  id: string;
  nombre: string;
}
