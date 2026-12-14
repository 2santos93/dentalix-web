'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { ListTodo, Plus } from 'lucide-react';
import { STAFF_TASKS_CHANGED_EVENT, listStaffTasks, type StaffTask } from '@/lib/tasks/tasks-api';
import { Button } from '@/components/ui/button';
import { StaffTaskStatusBadge } from './staff-task-badges';

// Los diálogos llegan al abrirlos: la agenda no los paga en su primera carga.
const StaffTaskFormDialog = dynamic(() => import('./staff-task-form-dialog').then((m) => m.StaffTaskFormDialog), {
  ssr: false,
});
const StaffTaskDetailDialog = dynamic(() => import('./staff-task-detail-dialog').then((m) => m.StaffTaskDetailDialog), {
  ssr: false,
});

export const appointmentTasksCopy = {
  heading: 'Tareas de la cita',
  newTask: 'Nueva tarea',
  none: 'Sin tareas abiertas.',
  loadError: 'No pudimos cargar las tareas de la cita.',
  retry: 'Volver a cargar las tareas',
  context: (patient: string) => `la cita de ${patient}`,
  created: 'Tarea creada.',
};
const copy = appointmentTasksCopy;

/**
 * DX-201: las tareas abiertas de una cita y «Nueva tarea» en el detalle de
 * la agenda (los cuatro roles). Recepción deja aquí el encargo al odontólogo
 * («llamar con el resultado de la RX»); el paciente, la cita y la sede van
 * fijos. Cancelada o no, la cita admite tareas.
 */
export function AppointmentTasksAction({
  token,
  appointment,
  patientName,
}: {
  token: string;
  appointment: { id: string; locationId: string };
  patientName: string;
}) {
  const [tasks, setTasks] = useState<StaffTask[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    window.addEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
  }, []);

  useEffect(() => {
    let cancelled = false;
    listStaffTasks(token, { appointmentId: appointment.id, status: 'OPEN', pageSize: 10 })
      .then((res) => {
        if (cancelled) return;
        setTasks(res.items);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, appointment.id, reloadKey]);

  return (
    <section aria-labelledby={`appointment-tasks-${appointment.id}`} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3
          id={`appointment-tasks-${appointment.id}`}
          className="flex items-center gap-1.5 text-sm font-medium text-ink"
        >
          <ListTodo aria-hidden className="size-4 text-muted" />
          {copy.heading}
        </h3>
        <Button type="button" variant="secondary" size="sm" onClick={() => setCreating(true)}>
          <Plus aria-hidden />
          {copy.newTask}
        </Button>
      </div>
      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>
      {failed ? (
        <p className="text-sm text-muted">
          {copy.loadError}{' '}
          <button
            type="button"
            className="text-primary-text underline-offset-4 hover:underline"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            {copy.retry}
          </button>
        </p>
      ) : tasks && tasks.length === 0 ? (
        <p className="text-sm text-muted">{copy.none}</p>
      ) : tasks ? (
        <ul className="flex flex-col gap-1.5">
          {tasks.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => setOpenId(t.id)}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-left text-sm text-ink hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text pointer-coarse:min-h-11"
              >
                <span className="min-w-0 break-words">{t.title}</span>
                <StaffTaskStatusBadge task={t} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {creating ? (
        <StaffTaskFormDialog
          open
          onOpenChange={setCreating}
          token={token}
          context={{
            appointmentId: appointment.id,
            locationId: appointment.locationId,
            label: copy.context(patientName),
          }}
          onSaved={() => {
            setNotice(copy.created);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : null}
      {openId ? (
        <StaffTaskDetailDialog
          token={token}
          taskId={openId}
          onOpenChange={(open) => {
            if (!open) setOpenId(null);
          }}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      ) : null}
    </section>
  );
}
