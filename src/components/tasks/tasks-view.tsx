'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ListTodo, Plus } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { onLocationChange } from '@/lib/locations/location-store';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import type { ClinicRole } from '@/lib/me/me-api';
import {
  STAFF_TASKS_CHANGED_EVENT,
  STAFF_TASK_DUE_FILTER_LABELS,
  STAFF_TASK_ROLE_LABELS,
  STAFF_TASK_ROLE_ORDER,
  listStaffTaskAssignees,
  listStaffTasks,
  type StaffTaskAssignee,
  type StaffTaskDueFilter,
  type StaffTaskFilters,
  type StaffTaskPage,
} from '@/lib/tasks/tasks-api';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { ResultCount } from '@/components/shared/list-toolbar';
import { PageHeader } from '@/components/shared/page-header';
import { Pagination } from '@/components/shared/pagination';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { TabBar } from '@/components/ui/tabs';
import { StaffTaskDetailDialog } from './staff-task-detail-dialog';
import { StaffTaskFormDialog } from './staff-task-form-dialog';
import { StaffTaskList } from './staff-task-list';

export const tasksViewCopy = {
  title: 'Tareas',
  description:
    'Encargos entre el equipo: llamar a un paciente, pedir una autorización al seguro, revisar un presupuesto. No son historia clínica.',
  tabsLabel: 'Bandejas de tareas',
  tabs: { mine: 'Mías', location: 'Todas de la sede', done: 'Completadas' },
  newTask: 'Nueva tarea',
  filterDue: 'Vencimiento',
  filterDueAll: 'Cualquier fecha',
  filterAssignee: 'Responsable',
  filterAssigneeAll: 'Todos',
  roleOption: (role: ClinicRole) => `${STAFF_TASK_ROLE_LABELS[role]} (rol)`,
  listLabel: { mine: 'Mis tareas', location: 'Tareas de la sede', done: 'Tareas completadas' },
  countNoun: 'tarea',
  countNounPlural: 'tareas',
  empty: {
    mine: {
      title: 'No tienes tareas pendientes',
      hint: 'Cuando alguien te encargue algo a ti o a tu rol, aparecerá aquí.',
    },
    location: {
      title: 'No hay tareas abiertas en la sede',
      hint: 'Crea una con «Nueva tarea», desde la ficha de un paciente o desde una cita.',
    },
    done: {
      title: 'Aún no hay tareas completadas',
      hint: 'Las tareas que se marquen como hechas quedan aquí, con quién y cuándo.',
    },
    filtered: { title: 'Ninguna tarea con estos filtros', hint: 'Prueba con otro vencimiento o responsable.' },
  },
  loadError: 'No pudimos cargar las tareas.',
  created: 'Tarea creada.',
};
const copy = tasksViewCopy;

export type TasksTab = 'mine' | 'location' | 'done';
const TAB_PARAM: Record<TasksTab, string> = { mine: 'mias', location: 'sede', done: 'completadas' };
const TABS: readonly TasksTab[] = ['mine', 'location', 'done'];
const DUE_FILTERS: readonly StaffTaskDueFilter[] = ['overdue', 'today', 'upcoming', 'none'];

function tabFromParam(value: string | null): TasksTab {
  return TABS.find((t) => TAB_PARAM[t] === value) ?? 'mine';
}

/** `''`, `user:<id>` o `role:<ROL>`: el filtro de responsable. */
type AssigneeFilter = '' | `user:${string}` | `role:${ClinicRole}`;

/**
 * «Tareas» (DX-201): las bandejas «Mías» (a mí o a mi rol), «Todas de la
 * sede» (abiertas) y «Completadas», con filtros de vencimiento y
 * responsable, paginación, vacío, carga y error con Reintentar. La pestaña va
 * en la URL (`?vista=`). Toda la fila abre el detalle con el hilo de notas.
 */
export function TasksView({ token }: { token: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = tabFromParam(searchParams.get('vista'));
  const [page, setPage] = useState(1);
  const [due, setDue] = useState<StaffTaskDueFilter | ''>('');
  const [assignee, setAssignee] = useState<AssigneeFilter>('');
  const [data, setData] = useState<StaffTaskPage | null>(null);
  // La lectura en curso: su clave frente a la de la última que terminó.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [people, setPeople] = useState<StaffTaskAssignee[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const stamp = useSedeStamp(
    token,
    data?.items.map((t) => t.locationId),
  );

  // Otra sede, o un cambio hecho en otro sitio (el detalle, la agenda): se relee.
  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    window.addEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
    const off = onLocationChange(reload);
    return () => {
      window.removeEventListener(STAFF_TASKS_CHANGED_EVENT, reload);
      off();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    listStaffTaskAssignees(token)
      .then((list) => {
        if (!cancelled) setPeople(list);
      })
      .catch(() => {
        /* el filtro se queda con los roles */
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  const requestKey = `${tab}|${page}|${due}|${assignee}|${reloadKey}`;
  const loading = settledKey !== requestKey;
  useEffect(() => {
    let cancelled = false;
    const filters: StaffTaskFilters = {
      page,
      status: tab === 'done' ? 'DONE' : 'OPEN',
      ...(tab === 'mine' ? { mine: true } : {}),
      ...(due && tab !== 'done' ? { due } : {}),
      ...(tab !== 'mine' && assignee.startsWith('user:') ? { assigneeUserId: assignee.slice(5) } : {}),
      ...(tab !== 'mine' && assignee.startsWith('role:') ? { assigneeRole: assignee.slice(5) as ClinicRole } : {}),
    };
    const key = requestKey;
    listStaffTasks(token, filters)
      .then((res) => {
        if (cancelled) return;
        const lastPage = Math.max(1, Math.ceil(res.total / res.pageSize));
        if (res.items.length === 0 && page > lastPage) {
          setPage(lastPage);
          return;
        }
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
  }, [token, tab, page, due, assignee, reloadKey, requestKey]);

  function selectTab(next: TasksTab) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === 'mine') params.delete('vista');
    else params.set('vista', TAB_PARAM[next]);
    const q = params.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
    setPage(1);
    setData(null);
  }

  const filtered = (due !== '' && tab !== 'done') || (assignee !== '' && tab !== 'mine');
  const empty = filtered ? copy.empty.filtered : copy.empty[tab];
  const items = data?.items ?? [];

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            {copy.newTask}
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <TabBar
          aria-label={copy.tabsLabel}
          value={tab}
          onValueChange={selectTab}
          items={TABS.map((t) => ({ value: t, label: copy.tabs[t], id: `tasks-tab-${t}`, controls: 'tasks-panel' }))}
        />
        <div id="tasks-panel" role="tabpanel" aria-labelledby={`tasks-tab-${tab}`} className="flex flex-col gap-3">
          <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
            {notice}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            {tab !== 'done' ? (
              <div className="flex flex-col gap-1.5 sm:w-48">
                <Label htmlFor="tasks-filter-due">{copy.filterDue}</Label>
                <NativeSelect
                  id="tasks-filter-due"
                  size="sm"
                  value={due}
                  onChange={(e) => {
                    setDue(e.target.value as StaffTaskDueFilter | '');
                    setPage(1);
                  }}
                >
                  <option value="">{copy.filterDueAll}</option>
                  {DUE_FILTERS.map((d) => (
                    <option key={d} value={d}>
                      {STAFF_TASK_DUE_FILTER_LABELS[d]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : null}
            {tab !== 'mine' ? (
              <div className="flex flex-col gap-1.5 sm:w-64">
                <Label htmlFor="tasks-filter-assignee">{copy.filterAssignee}</Label>
                <NativeSelect
                  id="tasks-filter-assignee"
                  size="sm"
                  value={assignee}
                  onChange={(e) => {
                    setAssignee(e.target.value as AssigneeFilter);
                    setPage(1);
                  }}
                >
                  <option value="">{copy.filterAssigneeAll}</option>
                  {STAFF_TASK_ROLE_ORDER.map((role) => (
                    <option key={role} value={`role:${role}`}>
                      {copy.roleOption(role)}
                    </option>
                  ))}
                  {people.map((p) => (
                    <option key={p.userId} value={`user:${p.userId}`}>
                      {p.fullName}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : null}
          </div>
          <SedeStampNote stamp={stamp} />
          <AsyncSection
            loading={loading && !data}
            error={loadError}
            onRetry={() => setReloadKey((k) => k + 1)}
            isEmpty={items.length === 0}
            emptyTitle={empty.title}
            emptyDescription={empty.hint}
            emptyIcon={<ListTodo aria-hidden />}
            skeleton={<TableSkeleton rows={5} />}
          >
            <ResultCount total={data?.total ?? 0} noun={copy.countNoun} nounPlural={copy.countNounPlural} />
            <StaffTaskList label={copy.listLabel[tab]} tasks={items} stamp={stamp} onOpen={(t) => setOpenId(t.id)} />
          </AsyncSection>
          {!loadError ? (
            <Pagination
              page={page}
              pageSize={data?.pageSize ?? 0}
              total={data?.total ?? 0}
              onPageChange={setPage}
              disabled={loading}
            />
          ) : null}
        </div>
      </div>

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
        onSaved={() => {
          setNotice(copy.created);
          setReloadKey((k) => k + 1);
        }}
      />
    </>
  );
}
