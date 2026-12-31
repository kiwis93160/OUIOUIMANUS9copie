import React, { useMemo } from 'react';
import { NAV_LINKS, PAYMENTS_PERMISSION_KEY } from '../../constants';
import { Role } from '../../types';
import { PermissionLevel } from './useRoleManager';

interface PermissionMatrixProps {
  permissionKeys: string[];
  permissions: Role['permissions'];
  onChange: (key: string, value: PermissionLevel) => void;
  getPermissionLabel: (key: string) => string;
}

interface PermissionSection {
  id: string;
  title: string;
  keys: string[];
}

const PERMISSION_LEVELS: Array<{
  value: PermissionLevel;
  label: string;
  headerDescription: string;
  helper: string;
  tooltip: string;
}> = [
  {
    value: 'editor',
    label: 'Editor',
    headerDescription: 'Gestión completa',
    helper: 'Crear, editar y validar el contenido.',
    tooltip: 'Permite todas las acciones, incluida la edición y validación de datos.',
  },
  {
    value: 'readonly',
    label: 'Solo lectura',
    headerDescription: 'Consulta',
    helper: 'Ver la información sin modificarla.',
    tooltip: 'Solo permite consultar la información sin posibilidad de editarla.',
  },
  {
    value: 'none',
    label: 'Sin acceso',
    headerDescription: 'Acceso bloqueado',
    helper: 'Oculta por completo la sección.',
    tooltip: 'Bloquea totalmente la sección o funcionalidad.',
  },
];

const PermissionMatrix: React.FC<PermissionMatrixProps> = ({
  permissionKeys,
  permissions,
  onChange,
  getPermissionLabel,
}) => {
  const sections = useMemo<PermissionSection[]>(() => {
    if (permissionKeys.length === 0) {
      return [];
    }

    const navOrder = NAV_LINKS.map(link => link.permissionKey);
    const navKeys = navOrder.filter(key => permissionKeys.includes(key));
    const computedSections: PermissionSection[] = [];

    if (navKeys.length > 0) {
      computedSections.push({
        id: 'navigation',
        title: 'Navegación principal',
        keys: navKeys,
      });
    }

    if (permissionKeys.includes(PAYMENTS_PERMISSION_KEY)) {
      computedSections.push({
        id: 'payments',
        title: 'Pagos',
        keys: [PAYMENTS_PERMISSION_KEY],
      });
    }

    return computedSections;
  }, [permissionKeys]);

  const applyBulkChange = (level: PermissionLevel) => {
    permissionKeys.forEach(key => {
      // Los pagos no tienen "Solo lectura".
      const target = key === PAYMENTS_PERMISSION_KEY && level === 'readonly' ? 'none' : level;
      const currentLevel = permissions[key] ?? 'none';
      if (currentLevel !== target) {
        onChange(key, target);
      }
    });
  };

  if (permissionKeys.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm font-medium text-gray-900">
        No hay permisos disponibles para este rol por el momento.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="permission-action-button"
          onClick={() => applyBulkChange('editor')}
          title="Autoriza todas las secciones en modo edición."
        >
          Autorizar todo
        </button>
        <button
          type="button"
          className="permission-action-button"
          onClick={() => applyBulkChange('readonly')}
          title="Pone todas las secciones en solo lectura."
        >
          Solo lectura en todo
        </button>
        <button
          type="button"
          className="permission-action-button is-danger"
          onClick={() => applyBulkChange('none')}
          title="Revoca todos los permisos."
        >
          Bloquear todo
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="max-h-96 overflow-auto">
          <div className="min-w-full">
            <div className="grid grid-cols-[minmax(220px,2fr)_repeat(3,minmax(140px,1fr))]">
              <div className="border-b border-gray-200 bg-gray-50 px-4 py-3 text-sm font-semibold text-gray-900">
                Sección / permiso
              </div>
              {PERMISSION_LEVELS.map(level => (
                <div
                  key={level.value}
                  className="border-b border-l border-gray-200 bg-gray-50 px-4 py-3 text-sm font-semibold text-gray-900"
                >
                  <div>{level.label}</div>
                  <p className="mt-1 text-xs font-medium text-gray-900">{level.headerDescription}</p>
                </div>
              ))}

              {sections.map(section => (
                <React.Fragment key={section.id}>
                  <div className="col-span-4 border-t border-gray-200 bg-gray-100 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-gray-900">
                    {section.title}
                  </div>
                  {section.keys.map(key => {
                    const currentValue = permissions[key] ?? 'none';
                    const inputName = `permission-${key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

                    return (
                      <React.Fragment key={key}>
                        <div className="border-t border-gray-100 px-4 py-3">
                          <div className="text-sm font-semibold text-gray-900">{getPermissionLabel(key)}</div>
                        </div>
                        {PERMISSION_LEVELS.map(level => {
                          const isActive = currentValue === level.value;

                          if (key === PAYMENTS_PERMISSION_KEY && level.value === 'readonly') {
                            return <div key={level.value} className="border-t border-l border-gray-100" />;
                          }

                          return (
                            <div
                              key={level.value}
                              className="border-t border-l border-gray-100 px-4 py-3"
                            >
                              <label
                                className={`permission-choice${isActive ? ' is-active' : ''}`}
                                title={level.tooltip}
                              >
                                <input
                                  type="radio"
                                  className="sr-only"
                                  name={inputName}
                                  value={level.value}
                                  checked={isActive}
                                  onChange={() => onChange(key, level.value)}
                                />
                                <span className="permission-choice__label">{level.label}</span>
                                <span className="permission-choice__helper">{level.helper}</span>
                              </label>
                            </div>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PermissionMatrix;
