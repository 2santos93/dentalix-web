'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, MessageCircle, Pencil, RotateCcw } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import {
  STAFF_TASK_NOTE_MAX,
  STAFF_TASK_PRIORITY_LABELS,
  addStaffTaskNote,
  assigneeLabel,
  closeStaffTask,
  dueStateLabel,
  getStaffTask,
  notifyStaffTasksChanged,
  reopenStaffTask,
  type StaffTask,
  type StaffTaskDetail,
} from '@/lib/tasks/tasks-api';
import { waDigits } from '@/lib/whatsapp/whatsapp-api';
import { InlineError } from '@/components/errors/inline-error';
import { fieldErrorId } from '@/components/shared/form-field';
import { ExternalLink } from '@/components/shared/external-link';
import { AsyncSection } from '@/components/shared/async-section';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { StaffTaskStatusBadge } from './staff-task-badges';
import { StaffTaskFormDialog } from './staff-task-form-dialog';

export const taskDetailCopy = {
  loading: 'Cargando la tarea…',
  loadError: 'No pudimos cargar la tarea.',
  assignee: 'Responsable',
  due: 'Vence',
  noDue: 'Sin fecha',
  priority: 'Prioridad',
  location: 'Sede',
  patient: 'Paciente',
  appointment: 'Cita',
  createdBy: 'Creada',
  doneBy: 'Cerrada',
  byAt: (who: string | null, when: string) => `${who ?? 'Persona retirada'} · ${when}`,
  // DX-171: la crea la encuesta de satisfacción (nota de 6 o menos), sin autor.
  bySurvey: (when: string) => `Encuesta de satisfacción · ${when}`,
  // DX-575: la abre el asistente de WhatsApp al pasar la conversación, sin autor.
  byAssistant: (when: string) => `Asistente de WhatsApp · ${when}`,
  contact: 'WhatsApp',
  contactReply: 'Contestar por WhatsApp',
  contactReplyLabel: (phone: string) => `Contestar por WhatsApp a ${phone}`,
  contactMessage: 'Lo que escribió',
  notes: 'Notas',
  notesEmpty: 'Sin notas todavía.',
  notesHint: 'Las notas no se editan ni se borran: quedan en el hilo con su autor y su hora.',
  notClinical: 'Es un encargo interno, no historia clínica: sin diagnósticos ni datos de salud.',
  noteLabel: 'Añadir una nota',
  noteRequired: 'Escribe la nota.',
  noteTooLong: `La nota admite hasta ${STAFF_TASK_NOTE_MAX} caracteres.`,
  noteCounter: (n: number) => `${n}/${STAFF_TASK_NOTE_MAX}`,
  addNote: 'Añadir nota',
  noteError: 'No pudimos guardar la nota. Intenta de nuevo.',
  close: 'Marcar como hecha',
  reopen: 'Reabrir',
  edit: 'Editar',
  statusError: 'No pudimos cambiar el estado. Intenta de nuevo.',
  closed: 'Tarea cerrada.',
  reopened: 'Tarea reabierta.',
  noteAdded: 'Nota añadida.',
  suppressed:
    'Esta tarea se retiró al suprimir los datos del paciente: ya no tiene título ni notas y no se puede cambiar.',
};
const copy = taskDetailCopy;

/**
 * El detalle de una tarea (DX-201): quién, para cuándo, de qué paciente o
 * cita, el hilo de notas (solo añadir) y las acciones: marcar como hecha,
 * reabrir y editar. Cada cambio avisa al contador (`notifyStaffTasksChanged`)
 * y a la lista (`onChanged`).
 */
export function StaffTaskDetailDialog({
  token,
  taskId,
  onOpenChange,
  onChanged,
}: {
  token: string;
  taskId: string | null;
  onOpenChange: (open: boolean) => void;
  onChanged: (task: StaffTask) => void;
}) {
  const [task, setTask] = useState<StaffTaskDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'note' | 'status' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const stamp = useSedeStamp(token, task ? [task.locationId] : undefined);

  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    getStaffTask(token, taskId)
      .then((t) => {
        if (cancelled) return;
        setTask(t);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(apiErrorMessage(err, { fallback: copy.loadError }));
      });
    return () => {
      cancelled = true;
    };
  }, [token, taskId, reloadKey]);

  // Al cambiar de tarea (o cerrar), todo en blanco.
  const [prevId, setPrevId] = useState(taskId);
  if (taskId !== prevId) {
    setPrevId(taskId);
    setTask(null);
    setNote('');
    setNoteError(null);
    setActionError(null);
    setNotice(null);
  }

  function changed(next: StaffTask, message: string) {
    setTask((prev) => (prev ? { ...prev, ...next } : prev));
    setNotice(message);
    notifyStaffTasksChanged();
    onChanged(next);
  }

  async function submitNote(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!task) return;
    const body = note.trim();
    if (!body) return setNoteError(copy.noteRequired);
    if (body.length > STAFF_TASK_NOTE_MAX) return setNoteError(copy.noteTooLong);
    setBusy('note');
    setNoteError(null);
    try {
      const created = await addStaffTaskNote(token, task.id, body);
      setTask((prev) => (prev ? { ...prev, notes: [...prev.notes, created], notesCount: prev.notesCount + 1 } : prev));
      setNote('');
      setNotice(copy.noteAdded);
      onChanged({ ...task, notesCount: task.notesCount + 1 });
    } catch (err) {
      setNoteError(apiErrorMessage(err, { fallback: copy.noteError }));
    } finally {
      setBusy(null);
    }
  }

  async function toggleStatus() {
    if (!task) return;
    setBusy('status');
    setActionError(null);
    try {
      const next =
        task.status === 'OPEN' ? await closeStaffTask(token, task.id) : await reopenStaffTask(token, task.id);
      changed(next, next.status === 'DONE' ? copy.closed : copy.reopened);
    } catch (err) {
      setActionError(apiErrorMessage(err, { fallback: copy.statusError }));
      setReloadKey((k) => k + 1);
    } finally {
      setBusy(null);
    }
  }

  const due = task?.dueOn ? stamp.civilDate(task.dueOn, task.locationId) : copy.noDue;
  const dueTag = task && task.status === 'OPEN' ? dueStateLabel(task.dueState) : null;
  const contactDigits = waDigits(task?.contactPhone);
  const length = note.trim().length;

  return (
    <>
      <Dialog open={taskId !== null && !editing} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-xl" aria-busy={!task && !loadError}>
          <DialogHeader>
            <DialogTitle className="break-words">{task?.title ?? copy.loading}</DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-wrap items-center gap-2">
                {task ? <StaffTaskStatusBadge task={task} /> : null}
                {task ? <span>{assigneeLabel(task)}</span> : null}
              </div>
            </DialogDescription>
          </DialogHeader>
          <AsyncSection loading={!task && !loadError} error={loadError} onRetry={() => setReloadKey((k) => k + 1)}>
            {task ? (
              <div className="flex flex-col gap-4">
                <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
                  {notice}
                </p>
                {task.suppressed ? <Callout tone="warning">{copy.suppressed}</Callout> : null}
                <DescriptionList>
                  <DescriptionItem label={copy.assignee}>{assigneeLabel(task)}</DescriptionItem>
                  <DescriptionItem
                    label={copy.due}
                    numeric
                    valueClassName={cn(dueTag === 'Vencida' && 'text-danger-text')}
                  >
                    {dueTag ? `${due} · ${dueTag}` : due}
                  </DescriptionItem>
                  <DescriptionItem label={copy.priority}>{STAFF_TASK_PRIORITY_LABELS[task.priority]}</DescriptionItem>
                  <DescriptionItem label={copy.location}>{task.locationName}</DescriptionItem>
                  {task.patientId ? (
                    <DescriptionItem label={copy.patient}>
                      <Link
                        href={`/patients/${task.patientId}?tab=tasks`}
                        className="text-primary-text underline-offset-4 hover:underline"
                      >
                        {task.patientName}
                      </Link>
                    </DescriptionItem>
                  ) : null}
                  {task.appointmentStart ? (
                    <DescriptionItem label={copy.appointment} numeric>
                      {stamp.dateTime(task.appointmentStart, task.locationId)}
                    </DescriptionItem>
                  ) : null}
                  {task.contactPhone ? (
                    <DescriptionItem label={copy.contact} numeric>
                      <span className="flex flex-wrap items-center gap-2">
                        <span>{task.contactPhone}</span>
                        {contactDigits ? (
                          <Button asChild variant="secondary" size="sm">
                            <ExternalLink
                              href={`https://wa.me/${contactDigits}`}
                              aria-label={copy.contactReplyLabel(task.contactPhone)}
                            >
                              <MessageCircle aria-hidden />
                              {copy.contactReply}
                            </ExternalLink>
                          </Button>
                        ) : null}
                      </span>
                    </DescriptionItem>
                  ) : null}
                  {task.contactMessage ? (
                    <DescriptionItem label={copy.contactMessage}>
                      <span className="whitespace-pre-line break-words">{task.contactMessage}</span>
                    </DescriptionItem>
                  ) : null}
                  <DescriptionItem label={copy.createdBy} numeric>
                    {task.origin === 'SATISFACTION_SURVEY'
                      ? copy.bySurvey(stamp.dateTime(task.createdAt, task.locationId))
                      : task.origin === 'WHATSAPP_ASSISTANT'
                        ? copy.byAssistant(stamp.dateTime(task.createdAt, task.locationId))
                        : copy.byAt(task.createdByName, stamp.dateTime(task.createdAt, task.locationId))}
                  </DescriptionItem>
                  {task.doneAt ? (
                    <DescriptionItem label={copy.doneBy} numeric>
                      {copy.byAt(task.doneByName, stamp.dateTime(task.doneAt, task.locationId))}
                    </DescriptionItem>
                  ) : null}
                </DescriptionList>

                <section aria-labelledby="staff-task-notes-heading" className="flex flex-col gap-2">
                  <h3 id="staff-task-notes-heading" className="text-sm font-medium text-ink">
                    {copy.notes}
                  </h3>
                  {task.notes.length === 0 ? (
                    <p className="text-sm text-muted">{copy.notesEmpty}</p>
                  ) : (
                    <ol className="flex flex-col gap-2" data-testid="staff-task-notes">
                      {task.notes.map((n) => (
                        <li key={n.id} className="rounded-lg border border-border bg-surface-sunken px-3 py-2">
                          <p className="text-xs text-muted tabular-nums">
                            {copy.byAt(n.authorName, stamp.dateTime(n.createdAt, task.locationId))}
                          </p>
                          <p className="mt-0.5 whitespace-pre-line break-words text-sm text-ink">{n.body}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                  {!task.suppressed ? (
                    <form onSubmit={(e) => void submitNote(e)} className="flex flex-col gap-1.5" noValidate>
                      <Label htmlFor="staff-task-note">{copy.noteLabel}</Label>
                      <p id="staff-task-note-hint" className="text-xs text-muted">
                        {copy.notesHint} {copy.notClinical}
                      </p>
                      <Textarea
                        id="staff-task-note"
                        value={note}
                        onChange={(e) => {
                          setNote(e.target.value);
                          if (noteError) setNoteError(null);
                        }}
                        rows={2}
                        autoGrow
                        aria-invalid={noteError ? true : undefined}
                        aria-describedby={cn(
                          'staff-task-note-hint staff-task-note-counter',
                          noteError && fieldErrorId('staff-task-note'),
                        )}
                      />
                      <div className="flex items-start justify-between gap-3">
                        {noteError ? (
                          <InlineError id={fieldErrorId('staff-task-note')}>{noteError}</InlineError>
                        ) : (
                          <span />
                        )}
                        <p
                          id="staff-task-note-counter"
                          className={cn(
                            'shrink-0 text-xs tabular-nums',
                            length > STAFF_TASK_NOTE_MAX ? 'text-danger-text' : 'text-muted',
                          )}
                        >
                          {copy.noteCounter(length)}
                        </p>
                      </div>
                      <div>
                        <Button type="submit" variant="secondary" size="sm" disabled={busy !== null}>
                          {copy.addNote}
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </section>

                {actionError ? <InlineError variant="summary">{actionError}</InlineError> : null}
                {!task.suppressed ? (
                  <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                    {task.status === 'OPEN' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setEditing(true)}
                        disabled={busy !== null}
                      >
                        <Pencil aria-hidden />
                        {copy.edit}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant={task.status === 'OPEN' ? 'default' : 'secondary'}
                      onClick={() => void toggleStatus()}
                      disabled={busy !== null}
                    >
                      {task.status === 'OPEN' ? <CheckCircle2 aria-hidden /> : <RotateCcw aria-hidden />}
                      {task.status === 'OPEN' ? copy.close : copy.reopen}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </AsyncSection>
        </DialogContent>
      </Dialog>
      {task && editing ? (
        <StaffTaskFormDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(false);
          }}
          token={token}
          task={task}
          onSaved={(next) => {
            setEditing(false);
            setTask((prev) => (prev ? { ...prev, ...next } : prev));
            setNotice(null);
            onChanged(next);
          }}
        />
      ) : null}
    </>
  );
}
