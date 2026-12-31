import React, { ChangeEvent, FormEvent } from 'react';
import { Save } from 'lucide-react';
import { NAV_LINKS } from '../../constants';
import PermissionMatrix from './PermissionMatrix';
import { PermissionLevel, RoleFormState } from './useRoleManager';

interface RoleFormProps {
  mode: 'create' | 'edit';
  formState: RoleFormState;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onHomePageChange: (value: string) => void;
  onPermissionChange: (key: string, value: PermissionLevel) => void;
  onCancel: () => void;
  isSubmitting: boolean;
  hasAccessibleHomePage: boolean;
  permissionKeys: string[];
  getPermissionLabel: (key: string) => string;
  isPermissionGranted: (permission?: PermissionLevel) => boolean;
}

const RoleForm: React.FC<RoleFormProps> = ({
  mode,
  formState,
  onSubmit,
  onInputChange,
  onHomePageChange,
  onPermissionChange,
  onCancel,
  isSubmitting,
  hasAccessibleHomePage,
  permissionKeys,
  getPermissionLabel,
  isPermissionGranted,
}) => {
  return (
    <div>
      <h4 className="mb-4 text-lg font-semibold text-gray-900">
        {mode === 'edit' ? 'Cambiar el rol' : 'Crear un rol'}
      </h4>
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="role-name" className="mb-1 block text-sm font-medium text-gray-900">
            Nombre del rol
          </label>
          <input
            id="role-name"
            name="name"
            value={formState.name}
            onChange={onInputChange}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
            placeholder="Ej. Caja"
          />
        </div>
        <div>
          <label htmlFor="role-pin" className="mb-1 block text-sm font-medium text-gray-900">
            Código de entrada
          </label>
          <input
            id="role-pin"
            name="pin"
            value={formState.pin}
            onChange={onInputChange}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-primary focus:outline-none focus:ring-1 focus:ring-brand-primary"
            placeholder={mode === 'edit' ? 'Vacío = sin cambio' : '6 números'}
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="role-home-page" className="mb-1 block text-sm font-medium text-gray-900">
            Página de inicio
          </label>
          <select
            id="role-home-page"
            name="homePage"
            value={formState.homePage}
            onChange={event => onHomePageChange(event.target.value)}
            disabled={!hasAccessibleHomePage}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-primary focus:outline-none focus:ring-1 focus:ring-brand-primary disabled:cursor-not-allowed disabled:bg-gray-100"
          >
            {NAV_LINKS.map(link => {
              const canAccess = isPermissionGranted(formState.permissions[link.permissionKey]);
              return (
                <option key={link.permissionKey} value={link.permissionKey} disabled={!canAccess}>
                  {getPermissionLabel(link.permissionKey)}
                  {!canAccess ? ' (sin permiso)' : ''}
                </option>
              );
            })}
          </select>
          {hasAccessibleHomePage ? (
            <p className="mt-1 text-xs text-gray-900">Solo se puede elegir una página con permiso.</p>
          ) : (
            <p className="mt-1 text-xs font-medium text-red-700">Da al menos un permiso para elegir la página de inicio.</p>
          )}
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-gray-900">Permisos por página</p>
          <PermissionMatrix
            permissionKeys={permissionKeys}
            permissions={formState.permissions}
            onChange={onPermissionChange}
            getPermissionLabel={getPermissionLabel}
          />
        </div>
        <div className="flex justify-end space-x-2">
          {mode === 'edit' && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-100"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center rounded-md bg-brand-primary px-4 py-2 text-sm font-semibold text-white shadow hover:bg-brand-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save className="mr-2 h-4 w-4" />
            {isSubmitting ? 'Guardando...' : mode === 'edit' ? 'Guardar' : 'Crear'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default RoleForm;
