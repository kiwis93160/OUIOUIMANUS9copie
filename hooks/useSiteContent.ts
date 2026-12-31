import { useCallback, useEffect, useRef, useState } from 'react';
import { SiteContent } from '../types';
import { api, SITE_CONTENT_CONFLICT_MESSAGE } from '../services/api';
import { DEFAULT_SITE_CONTENT, resolveSiteContent } from '../utils/siteContent';

export const SITE_CONTENT_UNREADABLE_MESSAGE =
  'No pudimos leer el contenido guardado del sitio. Para no borrarlo, no se puede guardar hasta recargarlo.';

type SiteContentUpdate = SiteContent | ((current: SiteContent) => SiteContent);

let lastResolvedContent: SiteContent | null = null;

interface UseSiteContentResult {
  content: SiteContent | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /** Con una función, el cambio se aplica sobre el contenido recién leído de la base. */
  updateContent: (next: SiteContentUpdate) => Promise<SiteContent>;
}

const useSiteContent = (): UseSiteContentResult => {
  const [content, setContent] = useState<SiteContent | null>(lastResolvedContent);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Solo se puede guardar encima de un contenido que sí se leyó de la base.
  const readSucceededRef = useRef(false);
  // Versión que se está editando: si otra persona guardó después, no se escribe encima.
  const versionRef = useRef<string | undefined>(undefined);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const remote = await api.getSiteContent();
      const resolved = resolveSiteContent(remote ?? undefined);
      lastResolvedContent = resolved;
      readSucceededRef.current = true;
      versionRef.current = api.getSiteContentVersion(remote);
      setContent(resolved);
      setError(null);
    } catch (err) {
      console.error('Failed to fetch site content', err);
      readSucceededRef.current = false;
      setContent((current: SiteContent | null) => current ?? DEFAULT_SITE_CONTENT);
      setError(SITE_CONTENT_UNREADABLE_MESSAGE);
    } finally {
      setLoading(false);
    }
  }, []);

  const updateContent = useCallback(async (next: SiteContentUpdate) => {
    if (!readSucceededRef.current) {
      throw new Error(SITE_CONTENT_UNREADABLE_MESSAGE);
    }

    const applyToLatest = async (change: (current: SiteContent) => SiteContent): Promise<SiteContent> => {
      const remote = await api.getSiteContent();
      return api.updateSiteContent(change(resolveSiteContent(remote ?? undefined)), {
        expectedVersion: api.getSiteContentVersion(remote),
      });
    };

    const save = async (): Promise<SiteContent> => {
      if (typeof next !== 'function') {
        return api.updateSiteContent(next, { expectedVersion: versionRef.current });
      }
      try {
        return await applyToLatest(next);
      } catch (err) {
        // Alguien guardó entre la lectura y la escritura: el cambio se aplica una vez más sobre lo nuevo.
        if (!(err instanceof Error) || err.message !== SITE_CONTENT_CONFLICT_MESSAGE) throw err;
        return applyToLatest(next);
      }
    };

    const updated = await save();
    versionRef.current = api.getSiteContentVersion(updated);
    const resolved = resolveSiteContent(updated);
    setContent(resolved);
    lastResolvedContent = resolved;
    return resolved;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    content,
    loading,
    error,
    refresh,
    updateContent,
  };
};

export default useSiteContent;
export { DEFAULT_SITE_CONTENT };
