'use client';
import { useEffect, useState } from 'react';
import { ListTodo, Plus } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import {
  STAFF_TASKS_CHANGED_EVENT,
  listStaffTasks,
  type StaffTaskPage,
  type StaffTaskStatus,
} from '@/lib/tasks/tasks-api';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { Pagination } from '@/components/shared/pagination';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SectionHeader } from '@/components/ui/section-header';
import { StaffTaskDetailDialog } from './staff-task-detail-dialog';
import { StaffTaskFormDialog } from './staff-task-form-dialog';
import { StaffTaskList } from './staff-task-list';

export const patientTasksCopy = {
  heading: 'Tareas',
  description: 'Encargos del equipo sobre este paciente. No son historia clínica.',
  newTask: 'Nueva tarea',
  statusLabel: 'Estado de las tareas',
  open: 'Abiertas',
  done: 'Completadas',
  listLabel: (name: string) => `Tareas de ${name}`,
  emptyOpen: 'No hay tareas abiertas para este paciente',
  emptyDone: 'No hay tareas completadas para este paciente',
  emptyHint: 'Con «Nueva tarea» le encargas a alguien del equipo algo sobre este paciente.',
  loadError: 'No pudimos cargar las tareas del paciente.',
  created: 'Tarea creada.',
};
const copy = patientTasksCopy;

/**
 * Pestaña «Tareas» de la ficha (DX-201): las del paciente (abiertas o
 * completadas, de todas las sedes del usuario) y «Nueva tarea» con el
 * paciente fijo. Llega en su propio trozo de JS (`patient-lazy-tabs`): la
 * ficha tiene un presupuesto de 73 KB.
 */
export function PatientTasksTab({ token, patient }: { token: string; patient: { id: string; fullName: string } }) {
  const [status, setStatus] = useState<StaffTaskStatus>('OPEN');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<StaffTaskPage | null>(null);
  // La lectura en curso: su clave frente a la de la última que terminó.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const stamp = useSedeStamp(
    token,
    data?.items.map((t) => t.locationId),
  );

  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    window.addEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
  }, []);

  const requestKey = `${patient.id}|${status}|${page}|${reloadKey}`;
  const loading = settledKey !== requestKey;
  useEffect(() => {
    let cancelled = false;
    const key = requestKey;
    listStaffTasks(token, { patientId: patient.id, status, page, pageSize: 10 })
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(apiErrorMessage(err, { fallback: copy.loadError }));
      })
      .finally(() => {
        if (!cancelled) setSettledKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [token, patient.id, status, page, reloadKey, requestKey]);

  const items = data?.items ?? [];
  return (
    <section className="flex flex-col gap-4" aria-labelledby="patient-tasks-heading">
      <SectionHeader
        as="h2"
        titleId="patient-tasks-heading"
        title={copy.heading}
        description={copy.description}
        actions={
          <Button type="button" size="sm" onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            {copy.newTask}
          </Button>
        }
      />
      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>
      <SegmentedControl
        aria-label={copy.statusLabel}
        value={status}
        onValueChange={(v) => {
          setStatus(v);
          setPage(1);
          setData(null);
        }}
        options={[
          { value: 'OPEN', label: copy.open },
          { value: 'DONE', label: copy.done },
        ]}
        size="sm"
      />
      <SedeStampNote stamp={stamp} />
      <AsyncSection
        loading={loading && !data}
        error={loadError}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={items.length === 0}
        emptyTitle={status === 'OPEN' ? copy.emptyOpen : copy.emptyDone}
        emptyDescription={copy.emptyHint}
        emptyIcon={<ListTodo aria-hidden />}
        skeleton={<TableSkeleton rows={3} />}
      >
        <StaffTaskList
          label={copy.listLabel(patient.fullName)}
          tasks={items}
          stamp={stamp}
          showPatient={false}
          onOpen={(t) => setOpenId(t.id)}
        />
      </AsyncSection>
      {!loadError && (data?.total ?? 0) > (data?.pageSize ?? Infinity) ? (
        <Pagination
          page={page}
          pageSize={data?.pageSize ?? 0}
          total={data?.total ?? 0}
          onPageChange={setPage}
          disabled={loading}
        />
      ) : null}
      <StaffTaskDetailDialog
        token={token}
        taskId={openId}
        onOpenChange={(open) => {
          if (!open) setOpenId(null);
        }}
        onChanged={() => setReloadKey((k) => k + 1)}
      />
      <StaffTaskFormDialog
        open={creating}
        onOpenChange={setCreating}
        token={token}
        context={{ patientId: patient.id, label: patient.fullName }}
        onSaved={() => {
          setNotice(copy.created);
          setReloadKey((k) => k + 1);
        }}
      />
    </section>
  );
}
