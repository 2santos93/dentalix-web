'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { ClinicRole } from '@/lib/me/me-api';
import {
  STAFF_TASK_PRIORITY_LABELS,
  STAFF_TASK_ROLE_LABELS,
  STAFF_TASK_ROLE_ORDER,
  STAFF_TASK_TITLE_MAX,
  assigneeFromValue,
  assigneeValueOf,
  createStaffTask,
  listStaffTaskAssignees,
  notifyStaffTasksChanged,
  updateStaffTask,
  type AssigneeValue,
  type StaffTask,
  type StaffTaskAssignee,
  type StaffTaskPriority,
} from '@/lib/tasks/tasks-api';
import { FormField, fieldErrorId } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { Callout } from '@/components/ui/callout';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { SegmentedControl } from '@/components/ui/segmented-control';

export const taskFormCopy = {
  createTitle: 'Nueva tarea',
  editTitle: 'Editar tarea',
  createDescription: (context: string | null) =>
    context ? `Un encargo para el equipo sobre ${context}.` : 'Un encargo para el equipo: quién, qué y para cuándo.',
  editDescription: 'Cambia el título, el responsable, la fecha o la prioridad.',
  notClinical: 'Es un encargo interno, no historia clínica: no escribas diagnósticos ni datos de salud.',
  title: 'Qué hay que hacer',
  titlePlaceholder: 'Llamar a la paciente con el resultado de la radiografía',
  titleRequired: 'Escribe qué hay que hacer.',
  titleTooLong: `El título admite hasta ${STAFF_TASK_TITLE_MAX} caracteres.`,
  assignee: 'Responsable',
  assigneeHint: 'Una persona, o un rol: la ve como suya cualquiera con ese rol.',
  assigneePlaceholder: 'Elige a quién',
  assigneeRoles: 'Un rol',
  assigneePeople: 'Una persona',
  assigneeRole: (role: ClinicRole) => `${STAFF_TASK_ROLE_LABELS[role]} (cualquiera)`,
  assigneeRequired: 'Elige quién se encarga.',
  assigneesError: 'No pudimos cargar las personas de la sede: puedes asignarla a un rol.',
  due: 'Vence (opcional)',
  dueHint: 'El día de la sede. Sin fecha, no vence.',
  priority: 'Prioridad',
  submitCreate: 'Crear tarea',
  submitEdit: 'Guardar cambios',
  saveError: 'No pudimos guardar la tarea. Intenta de nuevo.',
};
const copy = taskFormCopy;

/** De dónde sale la tarea: la ficha del paciente o una cita de la agenda. */
export interface StaffTaskContext {
  patientId?: string;
  appointmentId?: string;
  /** «Luisa Fernández» o «la cita de Luisa Fernández del 18/02 a las 10:00». */
  label?: string;
  /** Sede de la cita (los responsables posibles son los de esa sede). */
  locationId?: string;
}

/**
 * «Nueva tarea» / «Editar tarea» (DX-201). Título, responsable (persona de la
 * sede o un rol), vencimiento opcional (día de la sede) y prioridad. Desde la
 * ficha o la cita, el paciente y la cita van fijos (la API pone la sede de la
 * cita). Aviso fijo: no es historia clínica.
 */
export function StaffTaskFormDialog({
  open,
  onOpenChange,
  token,
  context,
  task,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  context?: StaffTaskContext;
  /** Con tarea, edita; sin ella, crea. */
  task?: StaffTask;
  onSaved: (task: StaffTask) => void;
}) {
  const editing = !!task;
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState<AssigneeValue>('');
  const [dueOn, setDueOn] = useState<string | null>(null);
  const [priority, setPriority] = useState<StaffTaskPriority>('NORMAL');
  const [errors, setErrors] = useState<{ title?: string; assignee?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [people, setPeople] = useState<StaffTaskAssignee[] | null>(null);
  const [peopleError, setPeopleError] = useState(false);

  // Cada apertura empieza en blanco (o con la tarea a editar).
  const [prevOpen, setPrevOpen] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setTitle(task?.title ?? '');
      setAssignee(task ? assigneeValueOf(task) : '');
      setDueOn(task?.dueOn ?? null);
      setPriority(task?.priority ?? 'NORMAL');
      setErrors({});
      setSubmitError(null);
    }
  }

  const locationId = task?.locationId ?? context?.locationId;
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listStaffTaskAssignees(token, locationId)
      .then((list) => {
        if (cancelled) return;
        setPeople(list);
        setPeopleError(false);
      })
      .catch(() => {
        if (!cancelled) {
          setPeople([]);
          setPeopleError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, token, locationId]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const clean = title.trim().replace(/\s+/g, ' ');
    const next: typeof errors = {};
    if (!clean) next.title = copy.titleRequired;
    else if (clean.length > STAFF_TASK_TITLE_MAX) next.title = copy.titleTooLong;
    const who = assigneeFromValue(assignee);
    if (!who) next.assignee = copy.assigneeRequired;
    setErrors(next);
    if (Object.keys(next).length > 0 || !who) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const saved = task
        ? await updateStaffTask(token, task.id, { title: clean, ...who, dueOn, priority })
        : await createStaffTask(token, {
            title: clean,
            ...who,
            dueOn,
            priority,
            ...(context?.appointmentId
              ? { appointmentId: context.appointmentId }
              : context?.patientId
                ? { patientId: context.patientId }
                : {}),
          });
      notifyStaffTasksChanged();
      onOpenChange(false);
      onSaved(saved);
    } catch (err) {
      setSubmitError(apiErrorMessage(err, { fallback: copy.saveError }));
    } finally {
      setSubmitting(false);
    }
  }

  // La persona de la tarea puede no estar ya en la lista (se fue de la sede):
  // se ofrece igual para no cambiarla sin querer.
  const current = task?.assigneeUserId && !people?.some((p) => p.userId === task.assigneeUserId) ? task : null;

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? copy.editTitle : copy.createTitle}
      description={editing ? copy.editDescription : copy.createDescription(context?.label ?? null)}
      onSubmit={(e) => void submit(e)}
      submitLabel={editing ? copy.submitEdit : copy.submitCreate}
      submitting={submitting}
      error={submitError}
      touchTargets
    >
      <Callout tone="info">{copy.notClinical}</Callout>
      <FormField htmlFor="staff-task-title" label={copy.title} error={errors.title}>
        <Input
          id="staff-task-title"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setErrors((prev) => ({ ...prev, title: undefined }));
          }}
          placeholder={copy.titlePlaceholder}
          maxLength={STAFF_TASK_TITLE_MAX + 20}
          autoComplete="off"
          aria-invalid={errors.title ? true : undefined}
          aria-describedby={errors.title ? fieldErrorId('staff-task-title') : undefined}
        />
      </FormField>
      <FormField
        htmlFor="staff-task-assignee"
        label={copy.assignee}
        hint={peopleError ? copy.assigneesError : copy.assigneeHint}
        error={errors.assignee}
      >
        <NativeSelect
          id="staff-task-assignee"
          value={assignee}
          onChange={(e) => {
            setAssignee(e.target.value as AssigneeValue);
            setErrors((prev) => ({ ...prev, assignee: undefined }));
          }}
          aria-invalid={errors.assignee ? true : undefined}
        >
          <option value="">{copy.assigneePlaceholder}</option>
          <optgroup label={copy.assigneeRoles}>
            {STAFF_TASK_ROLE_ORDER.map((role) => (
              <option key={role} value={`role:${role}`}>
                {copy.assigneeRole(role)}
              </option>
            ))}
          </optgroup>
          {(people?.length ?? 0) > 0 || current ? (
            <optgroup label={copy.assigneePeople}>
              {current ? <option value={`user:${current.assigneeUserId}`}>{current.assigneeName ?? '—'}</option> : null}
              {(people ?? []).map((p) => (
                <option key={p.userId} value={`user:${p.userId}`}>
                  {`${p.fullName} · ${STAFF_TASK_ROLE_LABELS[p.role]}`}
                </option>
              ))}
            </optgroup>
          ) : null}
        </NativeSelect>
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField htmlFor="staff-task-due" label={copy.due} hint={copy.dueHint}>
          <DatePicker id="staff-task-due" value={dueOn} onChange={setDueOn} />
        </FormField>
        <div className="flex flex-col gap-1.5">
          <span id="staff-task-priority-label" className="text-sm font-medium text-ink">
            {copy.priority}
          </span>
          <SegmentedControl
            aria-labelledby="staff-task-priority-label"
            value={priority}
            onValueChange={setPriority}
            options={(['NORMAL', 'HIGH'] as const).map((p) => ({ value: p, label: STAFF_TASK_PRIORITY_LABELS[p] }))}
          />
        </div>
      </div>
    </FormModal>
  );
}
