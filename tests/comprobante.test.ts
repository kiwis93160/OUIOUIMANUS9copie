import { describe, it, expect } from 'vitest';
import { comprobanteComoImagen } from '../utils/comprobante';

const nube = 'https://res.cloudinary.com/prueba/image/upload/v1/receipts/order-1/abc';

describe('comprobanteComoImagen', () => {
  it('deja igual una foto normal', () => {
    expect(comprobanteComoImagen(`${nube}.jpg`)).toBe(`${nube}.jpg`);
    expect(comprobanteComoImagen('blob:http://127.0.0.1/1')).toBe('blob:http://127.0.0.1/1');
  });

  it('pide la primera página de un PDF y una foto HEIC en JPG', () => {
    expect(comprobanteComoImagen(`${nube}.pdf`)).toBe(`${nube}.jpg`);
    expect(comprobanteComoImagen(`${nube}.HEIC`)).toBe(`${nube}.jpg`);
  });

  it('no promete una imagen cuando nadie la puede convertir', () => {
    expect(comprobanteComoImagen('https://res.cloudinary.com/prueba/raw/upload/v1/abc.pdf')).toBeNull();
    expect(comprobanteComoImagen('https://ejemplo.test/abc.pdf')).toBeNull();
  });
});
