/**
 * Dirección para ver un comprobante como imagen, o null si no se puede.
 * Un <img> no muestra un PDF ni una foto HEIC: Cloudinary entrega su primera página en JPG.
 */
export const comprobanteComoImagen = (url: string): string | null => {
  const especial = /\.(pdf|heic|heif)$/i;
  const [direccion = ''] = url.split(/[?#]/);
  if (!especial.test(direccion)) {
    return url;
  }
  return /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(direccion) ? direccion.replace(especial, '.jpg') : null;
};
