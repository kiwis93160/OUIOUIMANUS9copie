
import React from 'react';
import { Link } from 'react-router-dom';

const NotFound: React.FC = () => {
  return (
    <div className="flex flex-col items-center justify-center h-screen bg-gray-100 text-center">
      <h1 className="text-9xl font-extrabold text-brand-primary tracking-widest">404</h1>
      <div className="bg-brand-accent px-2 text-sm text-white rounded rotate-12 absolute">
        Página no encontrada
      </div>
      <p className="text-2xl md:text-3xl font-light text-gray-700 mt-4">
        La página que buscas no existe.
      </p>
      <Link
        to="/"
        className="mt-8 px-8 py-3 bg-brand-primary text-white font-semibold rounded-lg hover:bg-brand-primary-dark transition"
      >
        Volver al inicio
      </Link>
    </div>
  );
};

export default NotFound;
