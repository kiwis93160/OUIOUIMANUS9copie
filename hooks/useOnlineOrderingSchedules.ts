import { useCallback, useEffect, useRef, useState } from 'react';
import { WeeklySchedule, DailySchedule } from '../types';
import { api } from '../services/api';

const DEFAULT_SCHEDULE: WeeklySchedule = {
  monday: { startTime: '11:00', endTime: '23:00', closed: false },
  tuesday: { startTime: '11:00', endTime: '23:00', closed: false },
  wednesday: { startTime: '11:00', endTime: '23:00', closed: false },
  thursday: { startTime: '11:00', endTime: '23:00', closed: false },
  friday: { startTime: '11:00', endTime: '23:00', closed: false },
  saturday: { startTime: '11:00', endTime: '23:00', closed: false },
  sunday: { startTime: '11:00', endTime: '23:00', closed: false },
};

const SCHEDULE_UNREADABLE_MESSAGE =
  'No pudimos leer los horarios guardados. Para no borrarlos, no se pueden cambiar hasta recargarlos.';

let cachedSchedule: WeeklySchedule | null = null;

interface UseOnlineOrderingSchedulesResult {
  schedule: WeeklySchedule | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  updateSchedule: (schedule: WeeklySchedule) => Promise<WeeklySchedule>;
}

const useOnlineOrderingSchedules = (): UseOnlineOrderingSchedulesResult => {
  const [schedule, setSchedule] = useState<WeeklySchedule | null>(cachedSchedule);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const readSucceededRef = useRef(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const remote = await api.getOnlineOrderingSchedules();
      const resolved = remote ?? DEFAULT_SCHEDULE;
      cachedSchedule = resolved;
      readSucceededRef.current = true;
      setSchedule(resolved);
      setError(null);
    } catch (err) {
      console.error('Failed to fetch online ordering schedules', err);
      readSucceededRef.current = false;
      setSchedule((current: WeeklySchedule | null) => current ?? DEFAULT_SCHEDULE);
      setError(SCHEDULE_UNREADABLE_MESSAGE);
    } finally {
      setLoading(false);
    }
  }, []);

  const updateSchedule = useCallback(async (newSchedule: WeeklySchedule) => {
    if (!readSucceededRef.current) {
      throw new Error(SCHEDULE_UNREADABLE_MESSAGE);
    }

    const updated = await api.updateOnlineOrderingSchedules(newSchedule);
    setSchedule(updated);
    cachedSchedule = updated;
    return updated;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    schedule,
    loading,
    error,
    refresh,
    updateSchedule,
  };
};

export default useOnlineOrderingSchedules;
export { DEFAULT_SCHEDULE };
