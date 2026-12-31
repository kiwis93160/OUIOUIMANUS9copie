import React from 'react';
import { Promotion } from '../../types/promotions';
import { ArrowRight } from 'lucide-react';

interface PromotionBannerProps {
  promotion: Promotion;
  onClick?: () => void;
  className?: string;
}

/**
 * Anuncio de una promoción en la portada
 */
const PromotionBanner: React.FC<PromotionBannerProps> = ({
  promotion,
  onClick,
  className = '',
}) => {
  const { visuals } = promotion;
  
  // Valores por defecto si no tiene diseño propio
  const bannerText = visuals?.banner_text || promotion.name;
  const bannerCta = visuals?.banner_cta || 'Aprovechar';
  const bannerImage = visuals?.banner_image;
  
  // Etiqueta según el tipo
  let badgeText = visuals?.badge_text || '';
  if (!badgeText) {
    if (promotion.type === 'percentage') {
      badgeText = `-${(promotion.discount as { value?: number }).value} %`;
    } else if (promotion.type === 'fixed_amount') {
      badgeText = `-$${(promotion.discount as { value?: number }).value?.toLocaleString('es-CO')}`;
    } else if (promotion.type === 'buy_x_get_y') {
      const { buy_quantity, get_quantity } = promotion.conditions as { buy_quantity?: number; get_quantity?: number };
      badgeText = buy_quantity && get_quantity && buy_quantity > get_quantity ? `${buy_quantity}x${buy_quantity - get_quantity}` : '2x1';
    } else if (promotion.type === 'promo_code') {
      badgeText = 'CÓDIGO';
    } else {
      badgeText = 'PROMO';
    }
  }
  
  // Color de la etiqueta
  const badgeColor = visuals?.badge_color || '#FF3B30';
  
  return (
    <div 
      className={`relative overflow-hidden rounded-xl shadow-lg mb-6 cursor-pointer ${className}`}
      onClick={onClick}
    >
      {/* Imagen o color de fondo */}
      <div 
        className="w-full h-32 md:h-40 bg-gradient-to-r from-orange-500 to-red-600 flex items-center"
        style={bannerImage ? { backgroundImage: `url(${bannerImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}}
      >
        {/* Contenido */}
        <div className="w-full h-full flex items-center p-4 bg-black/30">
          <div className="flex-1">
            {/* Etiqueta */}
            <span 
              className="inline-block py-1 px-3 rounded-full text-white text-xs font-bold mb-2"
              style={{ backgroundColor: badgeColor }}
            >
              {badgeText}
            </span>
            
            {/* Texto principal */}
            <h3 className="text-white text-xl md:text-2xl font-bold mb-2 drop-shadow-md">
              {bannerText}
            </h3>
            
            {/* Botón */}
            <button className="inline-flex items-center gap-1 bg-white text-orange-600 py-1 px-3 rounded-full text-sm font-semibold transition hover:bg-orange-50">
              {bannerCta} <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PromotionBanner;
