'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { onLocationChange } from '@/lib/locations/location-store';
import { countMyStaffTasks, STAFF_TASKS_CHANGED_EVENT, type StaffTaskCount } from '@/lib/tasks/tasks-api';

/** Cada cuánto se relee con la pestaña visible (DX-201: «cada 60 s»). */
export const STAFF_TASK_COUNT_POLL_MS = 60_000;
/**
 * Al navegar se relee si la última lectura tiene al menos esto: el ticket pide
 * refrescar «al navegar», pero ir y volver entre dos pantallas en segundos no
 * repite la petición (la misma prudencia que DX-298 con «Mi día»).
 */
export const STAFF_TASK_COUNT_NAV_MIN_AGE_MS = 10_000;

/**
 * El contador de la cabecera (DX-201): mis tareas abiertas (a mí o a mi rol)
 * y, de ellas, las vencidas. Se relee cada minuto con la pestaña visible, al
 * volver a ella, al cambiar de sede, al navegar y al recibir
 * `STAFF_TASKS_CHANGED_EVENT`. Un fallo deja el último valor: es un contador,
 * la bandeja `/tareas` tiene su propio estado de error.
 */
export function useStaffTaskCount(token: string | null): StaffTaskCount | null {
  const pathname = usePathname();
  const [count, setCount] = useState<StaffTaskCount | null>(null);
  const lastAt = useRef(0);
  const loadRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let inFlight = false;
    const load = () => {
      if (inFlight) return;
      inFlight = true;
      countMyStaffTasks(token)
        .then((c) => {
          if (cancelled) return;
          lastAt.current = Date.now();
          setCount(c);
        })
        .catch(() => {
          /* se queda el último valor */
        })
        .finally(() => {
          inFlight = false;
        });
    };
    loadRef.current = load;
    load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, STAFF_TASK_COUNT_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastAt.current >= STAFF_TASK_COUNT_POLL_MS) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(STAFF_TASKS_CHANGED_EVENT, load);
    const offLocation = onLocationChange(load);
    return () => {
      cancelled = true;
      loadRef.current = null;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(STAFF_TASKS_CHANGED_EVENT, load);
      offLocation();
    };
  }, [token]);

  useEffect(() => {
    if (lastAt.current > 0 && Date.now() - lastAt.current >= STAFF_TASK_COUNT_NAV_MIN_AGE_MS) loadRef.current?.();
  }, [pathname]);

  return token ? count : null;
}
