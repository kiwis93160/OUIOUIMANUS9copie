import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AvisoPedidosProvider } from './contexts/AvisoPedidosContext';
import ProtectedLayout from './pages/ProtectedLayout';
import Acceso from './pages/Acceso';
import Dashboard from './pages/Dashboard';
import Ventes from './pages/Ventes';
import Commande from './pages/Commande';
import Cuisine from './pages/Cuisine';
import ParaLlevar from './pages/ParaLlevar';
import Ingredients from './pages/Ingredients';
import Produits from './pages/Produits';
import Promotions from './pages/Promotions';
import NotFound from './pages/NotFound';
import ResumeVentes from './pages/ResumeVentes';
import SiteCustomization from './pages/SiteCustomization';
import { SITE_CUSTOMIZER_PERMISSION_KEY } from './constants';
import { getHomeRedirectPath, isPermissionGranted } from './utils/navigation';
import NoAccess from './components/NoAccess';

type ProtectedRouteConfig = {
  path: string;
  permissionKey: string;
  Component: React.ComponentType;
};

const PROTECTED_ROUTES: ProtectedRouteConfig[] = [
  { path: '/dashboard', permissionKey: '/dashboard', Component: Dashboard },
  { path: '/para-llevar', permissionKey: '/para-llevar', Component: ParaLlevar },
  { path: '/ventes', permissionKey: '/ventes', Component: Ventes },
  { path: '/commande/:tableId', permissionKey: '/ventes', Component: Commande },
  { path: '/resume-ventes', permissionKey: '/resume-ventes', Component: ResumeVentes },
  { path: '/ingredients', permissionKey: '/ingredients', Component: Ingredients },
  { path: '/produits', permissionKey: '/produits', Component: Produits },
  { path: '/promotions', permissionKey: '/promotions', Component: Promotions },
  {
    path: SITE_CUSTOMIZER_PERMISSION_KEY,
    permissionKey: SITE_CUSTOMIZER_PERMISSION_KEY,
    Component: SiteCustomization,
  },
];

const LoadingScreen: React.FC = () => (
  <div className="flex items-center justify-center h-screen">
    <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-brand-primary" />
  </div>
);

const PrivateRoute: React.FC<{ children: React.ReactElement; permissionKey?: string }> = ({
  children,
  permissionKey,
}) => {
  const { role, loading, logout } = useAuth();

  if (loading) {
    return <LoadingScreen />;
  }

  if (!role) {
    return <Navigate to="/login" replace />;
  }

  const permission = permissionKey ? role.permissions?.[permissionKey] : undefined;
  const hasPermission = permissionKey ? isPermissionGranted(permission) : true;

  if (!hasPermission) {
    const redirectPath = getHomeRedirectPath(role);
    if (redirectPath) {
      return <Navigate to={redirectPath} replace />;
    }

    return <NoAccess onLogout={logout} />;
  }

  return children;
};

const RootRoute: React.FC = () => {
  const { role, loading, logout } = useAuth();

  if (loading) {
    return <LoadingScreen />;
  }

  if (!role) {
    return <Navigate to="/login" replace />;
  }

  const redirectPath = getHomeRedirectPath(role);
  if (!redirectPath) {
    return <NoAccess onLogout={logout} />;
  }

  return <Navigate to={redirectPath} replace />;
};

const ProtectedAppShell: React.FC = () => (
  <PrivateRoute>
    <ProtectedLayout />
  </PrivateRoute>
);

const AppRoutes: React.FC = () => (
  <Routes>
    <Route path="/" element={<RootRoute />} />
    <Route path="/login" element={<Acceso />} />
    {/* Le fichier de l'application, ouvert directement : Cloudflare le sert sans « .html ». */}
    <Route path="/app.html" element={<Navigate to="/login" replace />} />
    <Route path="/app" element={<Navigate to="/login" replace />} />

    {/* Cuisine en plein écran, hors du cadre Layout : elle porte sa propre barre. */}
    <Route
      path="/cocina"
      element={(
        <PrivateRoute permissionKey="/cocina">
          <Cuisine />
        </PrivateRoute>
      )}
    />

    <Route element={<ProtectedAppShell />}>
      {PROTECTED_ROUTES.map(({ path, permissionKey, Component }) => (
        <Route
          key={path}
          path={path}
          element={(
            <PrivateRoute permissionKey={permissionKey}>
              <Component />
            </PrivateRoute>
          )}
        />
      ))}
    </Route>

    <Route path="*" element={<NotFound />} />
  </Routes>
);


const App: React.FC = () => {
  return (
    <AuthProvider>
      <AvisoPedidosProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AvisoPedidosProvider>
    </AuthProvider>
  );
};

export default App;
