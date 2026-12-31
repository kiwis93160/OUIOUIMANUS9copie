import React from 'react';
import { Promotion } from '../../types/promotions';
import { getAccessibleTextColor } from '../../utils/color';
import { describeRow } from './promotionForm';

interface PromotionBadgeProps {
  promotion: Promotion;
  className?: string;
}

/**
 * Composant qui affiche un badge de promotion sur une carte produit
 */
const PromotionBadge: React.FC<PromotionBadgeProps> = ({ promotion, className = '' }) => {
  // `config` la arma useProductPromotions; sin ella se lee la fila tal cual.
  const row = promotion as Promotion & { config?: Record<string, any> };
  const config: Record<string, any> = row.config ?? { ...(row.conditions as object), ...(row.discount as object) };
  const visuals: Record<string, any> = config.visuals ?? row.visuals ?? {};
  const kind = config.discount_type ?? config.type;
  const value = Number(config.discount_value ?? config.value ?? 0);

  let badgeText: string = visuals.badge_text || '';
  const badgeDescription: string = visuals.description || describeRow(row) || row.name;

  if (!badgeText) {
    if (row.type === 'buy_x_get_y') {
      const buy = Number(config.buy_quantity), free = Number(config.get_quantity);
      badgeText = buy > free ? `${buy}x${buy - free}` : '2x1';
    } else if (row.type === 'free_shipping' || config.applies_to === 'shipping') {
      badgeText = 'DOMICILIO GRATIS';
    } else if (kind === 'percentage') {
      badgeText = `-${value} %`;
    } else if (kind === 'fixed_amount') {
      badgeText = `-$${value.toLocaleString('es-CO')}`;
    } else {
      badgeText = row.name || 'PROMO';
    }
  }

  const bgColor = visuals.badge_bg_color || '#E63946';

  // Imagen de fondo, si la hay
  const backgroundImage = visuals.badge_bg_image;
  const textColor = backgroundImage ? '#000000' : getAccessibleTextColor(bgColor);

  return (
    <div
      className={`px-2 py-0.5 rounded-full font-bold text-xs shadow-sm border border-white/50 ${className}`}
      style={{
        backgroundColor: backgroundImage ? 'transparent' : bgColor,
        backgroundImage: backgroundImage ? `url(${backgroundImage})` : 'none',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        color: textColor,
        textShadow: backgroundImage ? '0 1px 3px rgba(0,0,0,0.8)' : 'none'
      }}
      title={badgeDescription}
    >
      {badgeText}
    </div>
  );
};

export default PromotionBadge;
