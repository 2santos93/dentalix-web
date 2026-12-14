'use client';
import * as React from 'react';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { ListTodo } from 'lucide-react';
import { STAFF_TASKS_CHANGED_EVENT, getAppointmentTaskFlags } from '@/lib/tasks/tasks-api';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export const taskFlagCopy = {
  title: (n: number) => (n === 1 ? '1 tarea abierta' : `${n} tareas abiertas`),
};

/** La API acepta 45 días por petición: el mes de la agenda cabe. */
const MAX_SPAN_MS = 45 * 86_400_000;

const FlagsContext = createContext<ReadonlyMap<string, number>>(new Map());

/**
 * DX-201: qué citas de la agenda tienen tareas abiertas. Una lectura de
 * `GET /tasks/appointment-flags` por rango visible (y otra al crear, cerrar o
 * reabrir una tarea); los chips de cada vista la leen del contexto.
 */
export function AppointmentTaskFlagsProvider({
  token,
  appointments,
  children,
}: {
  token: string;
  appointments: readonly { start: string; end: string }[];
  children: React.ReactNode;
}) {
  const [flags, setFlags] = useState<ReadonlyMap<string, number>>(new Map());
  const [reloadKey, setReloadKey] = useState(0);

  // Del primer inicio al último fin, recortado a lo que la API admite.
  const range = useMemo(() => {
    if (appointments.length === 0) return null;
    let from = Infinity;
    let to = -Infinity;
    for (const a of appointments) {
      from = Math.min(from, new Date(a.start).getTime());
      to = Math.max(to, new Date(a.end).getTime());
    }
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
    return { from: new Date(from).toISOString(), to: new Date(Math.min(to, from + MAX_SPAN_MS)).toISOString() };
  }, [appointments]);

  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    window.addEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
  }, []);

  const rangeKey = range ? `${range.from}|${range.to}` : '';
  useEffect(() => {
    if (!range) return;
    let cancelled = false;
    getAppointmentTaskFlags(token, range)
      .then((res) => {
        if (!cancelled) setFlags(new Map(res.items.map((f) => [f.appointmentId, f.open])));
      })
      .catch(() => {
        /* sin iconos: la cita sigue abriéndose y su detalle lista sus tareas */
      });
    return () => {
      cancelled = true;
    };
    // `range` cambia de identidad con la lista; la clave es su valor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, rangeKey, reloadKey]);

  return <FlagsContext.Provider value={flags}>{children}</FlagsContext.Provider>;
}

export function useAppointmentOpenTasks(appointmentId: string): number {
  return useContext(FlagsContext).get(appointmentId) ?? 0;
}

/** El icono de la cita con tareas abiertas (con el número). */
export function AppointmentTaskChip({ appointmentId, className }: { appointmentId: string; className?: string }) {
  const open = useAppointmentOpenTasks(appointmentId);
  if (open === 0) return null;
  const title = taskFlagCopy.title(open);
  return (
    <Badge variant="neutral" title={title} data-testid="appointment-task-chip" className={cn('gap-1', className)}>
      <ListTodo aria-hidden className="size-3" />
      <span aria-hidden className="tabular-nums">
        {open}
      </span>
      <span className="sr-only">{title}</span>
    </Badge>
  );
}
