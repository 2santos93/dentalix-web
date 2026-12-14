'use client';
import type { SedeStamp } from '@/lib/locations/sede-stamp';
import { assigneeLabel, dueStateLabel, type StaffTask } from '@/lib/tasks/tasks-api';
import type { RowAction } from '@/components/shared/row-actions';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { StaffTaskPriorityBadge, StaffTaskStatusBadge } from './staff-task-badges';

export const taskListCopy = {
  colTask: 'Tarea',
  colAssignee: 'Responsable',
  colDue: 'Vence',
  colStatus: 'Estado',
  noDue: 'Sin fecha',
  notes: (n: number) => (n === 1 ? '1 nota' : `${n} notas`),
  open: 'Ver tarea',
};
const copy = taskListCopy;

/**
 * La lista de tareas (DX-201), la de `/tareas` y la de la pestaña del
 * paciente: título (con el paciente debajo si `showPatient`), responsable,
 * vencimiento en el día de la sede y estado. Toda la fila abre el detalle.
 */
export function StaffTaskList({
  label,
  tasks,
  stamp,
  showPatient = true,
  onOpen,
}: {
  label: string;
  tasks: readonly StaffTask[];
  stamp: SedeStamp;
  showPatient?: boolean;
  onOpen: (task: StaffTask) => void;
}) {
  const due = (t: StaffTask) => (t.dueOn ? stamp.civilDate(t.dueOn, t.locationId) : copy.noDue);
  const columns: DataListColumn<StaffTask>[] = [
    {
      id: 'task',
      header: copy.colTask,
      mobile: 'primary',
      cell: (t) => (
        <span className="block min-w-[12rem]">
          <span className="flex flex-wrap items-center gap-2">
            <span className="break-words">{t.title}</span>
            <StaffTaskPriorityBadge task={t} />
          </span>
          {(showPatient && t.patientName) || t.notesCount > 0 ? (
            <span className="block text-xs font-normal text-muted">
              {[showPatient ? t.patientName : null, t.notesCount > 0 ? copy.notes(t.notesCount) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          ) : null}
        </span>
      ),
      mobileCell: (t) => t.title,
    },
    {
      id: 'assignee',
      header: copy.colAssignee,
      cell: (t) => assigneeLabel(t),
      // En el teléfono, el paciente va con el responsable (el título ocupa la línea 1).
      mobileCell: (t) => [assigneeLabel(t), showPatient ? t.patientName : null].filter(Boolean).join(' · '),
    },
    {
      id: 'due',
      header: copy.colDue,
      headerClassName: 'whitespace-nowrap',
      cell: (t) => (
        <span
          className={
            t.status === 'OPEN' && t.dueState === 'overdue'
              ? 'whitespace-nowrap text-danger-text tabular-nums'
              : 'whitespace-nowrap tabular-nums'
          }
        >
          {due(t)}
        </span>
      ),
      // En el teléfono: la fecha, «Vencida»/«Vence hoy» y la prioridad alta.
      mobileCell: (t) => {
        const state = t.status === 'OPEN' ? dueStateLabel(t.dueState) : null;
        const date = t.dueOn ? [due(t), state].filter(Boolean).join(' · ') : null;
        if (!date && (t.priority !== 'HIGH' || t.status !== 'OPEN')) return null;
        return (
          <span className="inline-flex flex-wrap items-center gap-2">
            {date ? (
              <span
                className={
                  t.status === 'OPEN' && t.dueState === 'overdue' ? 'text-danger-text tabular-nums' : 'tabular-nums'
                }
              >
                {date}
              </span>
            ) : null}
            <StaffTaskPriorityBadge task={t} />
          </span>
        );
      },
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (t) => <StaffTaskStatusBadge task={t} />,
    },
  ];
  const actions = (t: StaffTask): RowAction[] => [{ label: copy.open, onSelect: () => onOpen(t) }];
  return (
    <DataList
      label={label}
      rows={tasks}
      columns={columns}
      getRowKey={(t) => t.id}
      onRowClick={onOpen}
      getRowLabel={(t) => t.title}
      rowActions={actions}
    />
  );
}
