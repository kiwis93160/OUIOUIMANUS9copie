import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { NAV_LINKS, PAYMENTS_PERMISSION_KEY, ROLE_HOME_PAGE_META_KEY, ROLES, SITE_CUSTOMIZER_PERMISSION_KEY } from '../../constants';
import { useAuth } from '../../contexts/AuthContext';
import { borrarRol, cambiarRol, crearRol, ErrorAcceso, leerRoles } from '../../services/acceso';
import { Role } from '../../types';

export type PermissionLevel = Role['permissions'][string];

export interface RoleFormState {
  id?: string;
  name: string;
  /** Código nuevo. Vacío al modificar: el código queda igual. El actual no se puede leer. */
  pin: string;
  homePage: string;
  permissions: Role['permissions'];
}

interface UseRoleManagerArgs {
  isOpen: boolean;
  onClose: () => void;
}

const PIN_LENGTH = 6;
/** Permisos propios de la aplicación: las páginas y los pagos. No se pueden quitar. */
const SYSTEM_KEYS = [...NAV_LINKS.map(link => link.permissionKey), PAYMENTS_PERMISSION_KEY];
const PAYMENTS_LABEL = 'Pagos en línea: ver y confirmar';
const DEFAULT_HOME_PAGE = NAV_LINKS[0]?.permissionKey ?? '/dashboard';

const isAdminRoleName = (name?: string | null): boolean => {
  if (!name) {
    return false;
  }

  const normalized = name.trim().toLowerCase();
  return normalized === ROLES.ADMIN || normalized === 'administrateur';
};

const ensureNavPermissions = (
  permissions?: Role['permissions'],
  roleName?: string | null,
): Role['permissions'] => {
  const base: Record<string, PermissionLevel> = { ...(permissions || {}) };
  delete base[ROLE_HOME_PAGE_META_KEY];

  NAV_LINKS.forEach(link => {
    if (!(link.permissionKey in base)) {
      if (link.permissionKey === SITE_CUSTOMIZER_PERMISSION_KEY && isAdminRoleName(roleName)) {
        base[link.permissionKey] = 'editor';
      } else {
        base[link.permissionKey] = 'none';
      }
    }
  });

  // Los pagos solo son Editor o Sin acceso.
  if (!(PAYMENTS_PERMISSION_KEY in base)) {
    base[PAYMENTS_PERMISSION_KEY] = isAdminRoleName(roleName) ? 'editor' : 'none';
  } else if (base[PAYMENTS_PERMISSION_KEY] !== 'editor') {
    base[PAYMENTS_PERMISSION_KEY] = 'none';
  }

  return base;
};

const getDefaultHomePage = (permissions: Role['permissions']): string => {
  const accessibleLink = NAV_LINKS.find(link => isPermissionGranted(permissions[link.permissionKey]));
  return accessibleLink?.permissionKey ?? DEFAULT_HOME_PAGE;
};

const createEmptyFormState = (): RoleFormState => {
  const permissions = ensureNavPermissions();
  return {
    name: '',
    pin: '',
    permissions,
    homePage: getDefaultHomePage(permissions),
  };
};

export const isPermissionGranted = (permission?: PermissionLevel) => permission === 'editor' || permission === 'readonly';

/** El servidor explica por qué se negó; el resto lleva el mensaje general. */
const mensajeDe = (error: unknown, general: string): string => (error instanceof ErrorAcceso ? error.message : general);

export const useRoleManager = ({ isOpen, onClose }: UseRoleManagerArgs) => {
  const { refreshRole, role: currentRole } = useAuth();
  const [roles, setRoles] = useState<Role[]>([]);
  const [formState, setFormState] = useState<RoleFormState>(createEmptyFormState);
  const [mode, setMode] = useState<'create' | 'edit'>('create');
  const [isFetching, setIsFetching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasAccessibleHomePage = useMemo(
    () => NAV_LINKS.some(link => isPermissionGranted(formState.permissions[link.permissionKey])),
    [formState.permissions],
  );

  const loadRoles = useCallback(async () => {
    setIsFetching(true);
    try {
      const fetchedRoles = await leerRoles();
      setRoles(fetchedRoles);
      setErrorMessage(null);
    } catch (error) {
      console.error('Failed to load roles:', error);
      setErrorMessage(mensajeDe(error, 'No se pudieron cargar los roles.'));
    } finally {
      setIsFetching(false);
    }
  }, []);

  const resetForm = useCallback(() => {
    setMode('create');
    setFormState(createEmptyFormState());
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setStatusMessage(null);
    setErrorMessage(null);
    resetForm();
    loadRoles();
  }, [isOpen, loadRoles, resetForm]);

  useEffect(() => {
    setFormState(prev => {
      const currentHomePage = prev.homePage;
      if (isPermissionGranted(prev.permissions[currentHomePage])) {
        return prev;
      }

      const fallbackHomePage = getDefaultHomePage(prev.permissions);
      if (fallbackHomePage === currentHomePage) {
        return prev;
      }

      return {
        ...prev,
        homePage: fallbackHomePage,
      };
    });
  }, [formState.permissions]);

  const getPermissionLabel = useCallback(
    (key: string) => {
      if (key === PAYMENTS_PERMISSION_KEY) {
        return PAYMENTS_LABEL;
      }
      const navLink = NAV_LINKS.find(link => link.permissionKey === key);
      if (navLink) {
        return navLink.name;
      }

      return key;
    },
    [],
  );

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormState(prev => ({
      ...prev,
      [name]: name === 'pin' ? value.replace(/\D/g, '').slice(0, PIN_LENGTH) : value,
    }));
  };

  const handlePermissionChange = (key: string, value: PermissionLevel) => {
    setFormState(prev => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [key]: value,
      },
    }));
  };

  const handleHomePageChange = (value: string) => {
    setFormState(prev => ({
      ...prev,
      homePage: value,
    }));
  };

  const handleSelectRole = (role: Role) => {
    const permissions = ensureNavPermissions(role.permissions, role.name);
    setMode('edit');
    setFormState({
      id: role.id,
      name: role.name,
      pin: '',
      permissions,
      homePage: role.homePage ?? getDefaultHomePage(permissions),
    });
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!confirm('¿Eliminar este rol? No se puede deshacer y quienes lo usan saldrán de la aplicación.')) {
      return;
    }

    setDeletingRoleId(roleId);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      await borrarRol(roleId);
      setStatusMessage('Rol eliminado.');
      if (mode === 'edit' && formState.id === roleId) {
        resetForm();
      }
      await loadRoles();
      if (currentRole?.id === roleId) {
        await refreshRole();
      }
    } catch (error) {
      console.error('Failed to delete role:', error);
      setErrorMessage(mensajeDe(error, 'No se pudo eliminar el rol.'));
    } finally {
      setDeletingRoleId(null);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const pin = formState.pin.trim();
    if (!formState.name.trim()) {
      setErrorMessage('Escribe el nombre del rol.');
      return;
    }
    if (mode === 'create' && !pin) {
      setErrorMessage('Escribe un código de 6 números.');
      return;
    }
    if (pin && pin.length !== PIN_LENGTH) {
      setErrorMessage('El código tiene 6 números. Déjalo vacío para conservar el actual.');
      return;
    }

    setIsSubmitting(true);

    try {
      const permissions = ensureNavPermissions(formState.permissions, formState.name);
      const resolvedHomePage = isPermissionGranted(permissions[formState.homePage])
        ? formState.homePage
        : getDefaultHomePage(permissions);

      if (mode === 'create') {
        await crearRol({
          name: formState.name.trim(),
          pin,
          permissions,
          homePage: resolvedHomePage,
        });
        setStatusMessage('Rol creado.');
        await loadRoles();
        await refreshRole();
        resetForm();
      } else if (formState.id) {
        const updatedRole = await cambiarRol(formState.id, {
          name: formState.name.trim(),
          pin,
          permissions,
          homePage: resolvedHomePage,
        });
        setStatusMessage(pin ? 'Rol guardado con su código nuevo.' : 'Rol guardado. El código no cambió.');
        const nextPermissions = ensureNavPermissions(updatedRole.permissions, updatedRole.name);
        setFormState({
          id: updatedRole.id,
          name: updatedRole.name,
          pin: '',
          permissions: nextPermissions,
          homePage: updatedRole.homePage ?? getDefaultHomePage(nextPermissions),
        });
        await loadRoles();
        if (currentRole?.id === updatedRole.id) {
          await refreshRole();
        }
      }
    } catch (error) {
      console.error('Failed to save role:', error);
      setErrorMessage(mensajeDe(error, 'No se pudo guardar el rol.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    resetForm();
    setStatusMessage(null);
    setErrorMessage(null);
    onClose();
  };

  return {
    roles,
    formState,
    mode,
    isFetching,
    isSubmitting,
    deletingRoleId,
    statusMessage,
    errorMessage,
    permissionKeys: SYSTEM_KEYS,
    hasAccessibleHomePage,
    handleInputChange,
    handlePermissionChange,
    handleHomePageChange,
    handleSelectRole,
    handleDeleteRole,
    handleSubmit,
    handleClose,
    resetForm,
    getPermissionLabel,
    isPermissionGranted,
  };
};

export type UseRoleManagerReturn = ReturnType<typeof useRoleManager>;
