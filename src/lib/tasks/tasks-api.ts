import { apiFetch } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

type Schemas = components['schemas'];

// Tareas internas (DX-201): tipos del cliente generado (`npm run codegen`).
export type StaffTask = Schemas['StaffTaskDto'];
export type StaffTaskDetail = Schemas['StaffTaskDetailDto'];
export type StaffTaskNote = Schemas['StaffTaskNoteDto'];
export type StaffTaskPage = Schemas['StaffTaskListDto'];
export type StaffTaskCount = Schemas['StaffTaskCountDto'];
export type StaffTaskAssignee = Schemas['StaffTaskAssigneeDto'];
export type StaffTaskStatus = Schemas['StaffTaskStatus'];
export type StaffTaskPriority = Schemas['StaffTaskPriority'];
export type StaffTaskDueFilter = Schemas['StaffTaskDueFilter'];
export type StaffTaskDueState = Schemas['StaffTaskDueState'];
export type CreateStaffTaskInput = Schemas['CreateStaffTaskDto'];
export type UpdateStaffTaskInput = Schemas['UpdateStaffTaskDto'];

export const TASKS_HREF = '/tareas';

/** Evento de ventana tras crear, cerrar o reabrir: el contador y las listas se releen. */
export const STAFF_TASKS_CHANGED_EVENT = 'dentalix:staff-tasks-changed';

export function notifyStaffTasksChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STAFF_TASKS_CHANGED_EVENT));
}

/** Topes de la API (`staff-task-rules.ts`): título 200, nota 1000. */
export const STAFF_TASK_TITLE_MAX = 200;
export const STAFF_TASK_NOTE_MAX = 1000;

/** Los cuatro roles usan las tareas (STAFF_TASK_ROLES en la API). */
export function canUseStaffTasks(role: ClinicRole | null): boolean {
  return role !== null;
}

export const STAFF_TASK_ROLE_LABELS: Record<ClinicRole, string> = {
  ADMIN: 'Administración',
  DENTIST: 'Odontólogos',
  ASSISTANT: 'Asistentes',
  RECEPTION: 'Recepción',
};

/** Orden de los roles en el selector de responsable. */
export const STAFF_TASK_ROLE_ORDER: readonly ClinicRole[] = ['RECEPTION', 'DENTIST', 'ASSISTANT', 'ADMIN'];

export const STAFF_TASK_PRIORITY_LABELS: Record<StaffTaskPriority, string> = {
  NORMAL: 'Normal',
  HIGH: 'Alta',
};

export const STAFF_TASK_DUE_FILTER_LABELS: Record<StaffTaskDueFilter, string> = {
  overdue: 'Vencidas',
  today: 'Vencen hoy',
  upcoming: 'Próximas',
  none: 'Sin fecha',
};

/** El responsable tal como se lee: la persona o «Recepción (rol)». */
export function assigneeLabel(task: Pick<StaffTask, 'assigneeName' | 'assigneeRole'>): string {
  if (task.assigneeRole) return `${STAFF_TASK_ROLE_LABELS[task.assigneeRole]} (rol)`;
  return task.assigneeName ?? 'Persona retirada';
}

/**
 * Valor del selector de responsable: `user:<id>` o `role:<ROL>`; vacío sin
 * elegir. Se traduce al cuerpo de la API con `assigneeFromValue`.
 */
export type AssigneeValue = '' | `user:${string}` | `role:${ClinicRole}`;

export function assigneeValueOf(task: Pick<StaffTask, 'assigneeUserId' | 'assigneeRole'>): AssigneeValue {
  if (task.assigneeRole) return `role:${task.assigneeRole}`;
  return task.assigneeUserId ? `user:${task.assigneeUserId}` : '';
}

export function assigneeFromValue(
  value: AssigneeValue,
): { assigneeUserId: string; assigneeRole: null } | { assigneeUserId: null; assigneeRole: ClinicRole } | null {
  if (value.startsWith('user:')) return { assigneeUserId: value.slice(5), assigneeRole: null };
  if (value.startsWith('role:')) return { assigneeUserId: null, assigneeRole: value.slice(5) as ClinicRole };
  return null;
}

export interface StaffTaskFilters {
  mine?: boolean;
  status?: StaffTaskStatus;
  due?: StaffTaskDueFilter;
  assigneeUserId?: string;
  assigneeRole?: ClinicRole;
  patientId?: string;
  appointmentId?: string;
  page?: number;
  pageSize?: number;
}

function query(filters: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== false) search.set(key, String(value));
  }
  const q = search.toString();
  return q ? `?${q}` : '';
}

const path = (id: string) => `/tasks/${encodeURIComponent(id)}`;

/** `GET /tasks`: la bandeja (sede activa por la cabecera de `apiFetch`); auditada. */
export function listStaffTasks(token: string, filters: StaffTaskFilters = {}): Promise<StaffTaskPage> {
  return apiFetch<StaffTaskPage>(`/tasks${query({ ...filters })}`, { token });
}

/** `GET /tasks/count`: mis abiertas y, de ellas, las vencidas (sin auditoría). */
export function countMyStaffTasks(token: string): Promise<StaffTaskCount> {
  return apiFetch<StaffTaskCount>('/tasks/count', { token });
}

/** `GET /tasks/appointment-flags`: citas del rango con tareas abiertas (máx. 45 días). */
export function getAppointmentTaskFlags(
  token: string,
  range: { from: string; to: string },
): Promise<Schemas['StaffTaskAppointmentFlagsDto']> {
  return apiFetch<Schemas['StaffTaskAppointmentFlagsDto']>(`/tasks/appointment-flags${query(range)}`, { token });
}

/** `GET /tasks/assignees`: quién puede recibir una tarea en la sede. */
export function listStaffTaskAssignees(token: string, locationId?: string): Promise<StaffTaskAssignee[]> {
  return apiFetch<StaffTaskAssignee[]>(`/tasks/assignees${query({ locationId })}`, { token });
}

export function createStaffTask(token: string, input: CreateStaffTaskInput): Promise<StaffTask> {
  return apiFetch<StaffTask>('/tasks', { token, method: 'POST', body: input });
}

/** `GET /tasks/:id`: la tarea con su hilo de notas (auditada como lectura). */
export function getStaffTask(token: string, id: string): Promise<StaffTaskDetail> {
  return apiFetch<StaffTaskDetail>(path(id), { token });
}

export function updateStaffTask(token: string, id: string, input: UpdateStaffTaskInput): Promise<StaffTask> {
  return apiFetch<StaffTask>(path(id), { token, method: 'PATCH', body: input });
}

export function addStaffTaskNote(token: string, id: string, body: string): Promise<StaffTaskNote> {
  return apiFetch<StaffTaskNote>(`${path(id)}/notes`, { token, method: 'POST', body: { body } });
}

export function closeStaffTask(token: string, id: string): Promise<StaffTask> {
  return apiFetch<StaffTask>(`${path(id)}/done`, { token, method: 'POST' });
}

export function reopenStaffTask(token: string, id: string): Promise<StaffTask> {
  return apiFetch<StaffTask>(`${path(id)}/reopen`, { token, method: 'POST' });
}

/** «Vencida», «Vence hoy» o nada (la fecha va al lado). */
export function dueStateLabel(state: StaffTaskDueState): string | null {
  if (state === 'overdue') return 'Vencida';
  if (state === 'today') return 'Vence hoy';
  return null;
}

/** El contador de la cabecera, como se lee. */
export function taskCountLabel(count: StaffTaskCount): string {
  if (count.open === 0) return 'Sin tareas pendientes';
  const open = count.open === 1 ? '1 tarea pendiente' : `${count.open} tareas pendientes`;
  if (count.overdue === 0) return open;
  return `${open}, ${count.overdue === 1 ? '1 vencida' : `${count.overdue} vencidas`}`;
}
