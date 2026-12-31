import React, { useState, useEffect } from 'react';
import { Promotion } from '../../types/promotions';
import PromotionBanner from './PromotionBanner';
import useActiveBannerPromotions from '../../hooks/useActiveBannerPromotions';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PromotionBannerCarouselProps {
  onPromotionClick?: (promotion: Promotion) => void;
  className?: string;
  maxBanners?: number;
}

/**
 * Carrusel de anuncios de promociones
 */
const PromotionBannerCarousel: React.FC<PromotionBannerCarouselProps> = ({
  onPromotionClick,
  className = '',
  maxBanners = 3,
}) => {
  const { promotions = [], loading, error } = useActiveBannerPromotions();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [autoplay, setAutoplay] = useState(true);
  
  // Máximo de anuncios
  const displayedPromotions = promotions?.slice(0, maxBanners) || [];
  
  // Siguiente
  const nextBanner = () => {
    if (displayedPromotions.length <= 1) return;
    setCurrentIndex((prevIndex) => (prevIndex + 1) % displayedPromotions.length);
  };
  
  // Anterior
  const prevBanner = () => {
    if (displayedPromotions.length <= 1) return;
    setCurrentIndex((prevIndex) => (prevIndex - 1 + displayedPromotions.length) % displayedPromotions.length);
  };
  
  // Autoplay
  useEffect(() => {
    if (!autoplay || displayedPromotions.length <= 1) return;
    
    const interval = setInterval(() => {
      nextBanner();
    }, 5000);
    
    return () => clearInterval(interval);
  }, [autoplay, displayedPromotions.length, currentIndex]);
  
  // Se detiene al pasar por encima
  const handleMouseEnter = () => setAutoplay(false);
  const handleMouseLeave = () => setAutoplay(true);
  
  // Sin promociones no se muestra nada
  if (!loading && (displayedPromotions.length === 0 || error)) {
    return null;
  }
  
  return (
    <div 
      className={`relative ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Hueco mientras carga */}
      {loading ? (
        <div className="w-full h-32 md:h-40 bg-gray-200 animate-pulse rounded-xl"></div>
      ) : (
        <>
          {/* Anuncio actual */}
          {displayedPromotions.length > 0 && currentIndex < displayedPromotions.length && (
            <PromotionBanner 
              promotion={displayedPromotions[currentIndex]} 
              onClick={() => onPromotionClick?.(displayedPromotions[currentIndex])}
            />
          )}
          
          {/* Flechas, solo con más de un anuncio */}
          {displayedPromotions.length > 1 && (
            <>
              <button 
                className="absolute left-2 top-1/2 -translate-y-1/2 bg-white/80 p-1 rounded-full shadow-md hover:bg-white transition"
                onClick={(e) => { e.stopPropagation(); prevBanner(); }}
                aria-label="Anuncio anterior"
              >
                <ChevronLeft size={20} />
              </button>
              
              <button 
                className="absolute right-2 top-1/2 -translate-y-1/2 bg-white/80 p-1 rounded-full shadow-md hover:bg-white transition"
                onClick={(e) => { e.stopPropagation(); nextBanner(); }}
                aria-label="Anuncio siguiente"
              >
                <ChevronRight size={20} />
              </button>
              
              {/* Puntos */}
              <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1">
                {displayedPromotions.map((_, index) => (
                  <button
                    key={index}
                    className={`w-2 h-2 rounded-full ${index === currentIndex ? 'bg-white' : 'bg-white/50'}`}
                    onClick={(e) => { e.stopPropagation(); setCurrentIndex(index); }}
                    aria-label={`Ir al anuncio ${index + 1}`}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default PromotionBannerCarousel;
