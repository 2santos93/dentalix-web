'use client';
import { Badge } from '@/components/ui/badge';
import { dueStateLabel, type StaffTask } from '@/lib/tasks/tasks-api';

export const taskBadgeCopy = {
  done: 'Hecha',
  open: 'Abierta',
  high: 'Prioridad alta',
};

/** «Hecha», «Vencida», «Vence hoy» o «Abierta», con su tono. */
export function StaffTaskStatusBadge({ task }: { task: Pick<StaffTask, 'status' | 'dueState'> }) {
  if (task.status === 'DONE') return <Badge variant="success">{taskBadgeCopy.done}</Badge>;
  const due = dueStateLabel(task.dueState);
  if (task.dueState === 'overdue') return <Badge variant="danger">{due}</Badge>;
  if (task.dueState === 'today') return <Badge variant="warning">{due}</Badge>;
  return <Badge variant="neutral">{taskBadgeCopy.open}</Badge>;
}

/** Solo la alta se marca: la normal no lleva insignia. */
export function StaffTaskPriorityBadge({ task }: { task: Pick<StaffTask, 'priority' | 'status'> }) {
  if (task.priority !== 'HIGH' || task.status === 'DONE') return null;
  return <Badge variant="warning">{taskBadgeCopy.high}</Badge>;
}
