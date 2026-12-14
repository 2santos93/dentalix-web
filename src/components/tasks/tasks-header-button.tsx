'use client';
import Link from 'next/link';
import { ListTodo } from 'lucide-react';
import { TASKS_HREF, taskCountLabel, type StaffTaskCount } from '@/lib/tasks/tasks-api';
import { cn } from '@/lib/utils';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { USER_MENU_ITEM_CLASS } from '@/components/profile/user-menu';

export const tasksHeaderCopy = {
  label: 'Tareas',
  title: (summary: string) => `Tareas · ${summary}`,
};

function badgeClass(overdue: boolean) {
  // Como los contadores del menú: aviso (hay trabajo); con alguna vencida, el
  // tinte de peligro de «Te esperan».
  return overdue ? 'border border-danger/40 bg-danger-subtle text-danger-text' : 'bg-warning-subtle text-warning-text';
}

/**
 * DX-201: el contador de «Tareas» en la cabecera de la barra lateral, en la
 * fila de la búsqueda y «¿Quién llama?» (no suma alto: presupuesto de 900 px).
 * En el teléfono no cabe en la barra superior (320 px, o 390 con una sede de
 * nombre largo): allí va como primer ítem del menú de cuenta
 * (`TasksAccountMenuItem`) con una marca sobre el avatar (`TasksAvatarDot`). El número son mis abiertas; con alguna
 * vencida, la insignia pasa al tinte de peligro. Abre la bandeja «Mías» (`/tareas`).
 * El número lo lee UNA vez la cáscara (`useStaffTaskCount`) para los dos sitios.
 */
export function TasksHeaderButton({ count, variant }: { count: StaffTaskCount | null; variant: 'sidebar' | 'phone' }) {
  const summary = count ? taskCountLabel(count) : null;
  const open = count?.open ?? 0;
  const overdue = (count?.overdue ?? 0) > 0;
  return (
    <Link
      href={TASKS_HREF}
      aria-label={summary ? `${tasksHeaderCopy.label}: ${summary}` : tasksHeaderCopy.label}
      title={summary ? tasksHeaderCopy.title(summary) : tasksHeaderCopy.label}
      data-testid="tasks-header-button"
      className={cn(
        'relative flex shrink-0 items-center justify-center text-muted transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-text',
        variant === 'sidebar' ? 'size-9 rounded-md border border-border bg-surface' : 'size-11 rounded-lg',
      )}
    >
      <ListTodo aria-hidden className={variant === 'sidebar' ? 'size-4' : 'size-5'} />
      {open > 0 ? (
        <span
          aria-hidden
          data-overdue={overdue ? 'true' : undefined}
          className={cn(
            'absolute inline-flex min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums',
            variant === 'sidebar' ? '-top-2 -right-2' : 'top-0.5 right-0',
            badgeClass(overdue),
          )}
        >
          {open > 99 ? '99+' : open}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * DX-201, teléfono: «Tareas» con su número, primer ítem del menú de cuenta. El
 * nombre accesible dice cuántas y cuántas vencidas, como el de la barra lateral.
 */
export function TasksAccountMenuItem({ count }: { count: StaffTaskCount | null }) {
  const summary = count ? taskCountLabel(count) : null;
  const open = count?.open ?? 0;
  const overdue = (count?.overdue ?? 0) > 0;
  return (
    <DropdownMenuItem asChild className={USER_MENU_ITEM_CLASS}>
      <Link href={TASKS_HREF} data-testid="tasks-account-item">
        <ListTodo aria-hidden />
        {/* El resumen va como texto para lectores (no aria-label): el nombre
            empieza por lo que se ve, «Tareas» (axe label-content-name-mismatch). */}
        <span className="flex-1">
          {tasksHeaderCopy.label}
          {summary ? <span className="sr-only">{`: ${summary}`}</span> : null}
        </span>
        {open > 0 ? (
          <span
            aria-hidden
            data-overdue={overdue ? 'true' : undefined}
            className={cn(
              'inline-flex min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums',
              badgeClass(overdue),
            )}
          >
            {open > 99 ? '99+' : open}
          </span>
        ) : null}
      </Link>
    </DropdownMenuItem>
  );
}

/**
 * DX-201, teléfono: la marca sobre el avatar cuando tengo tareas abiertas (de
 * peligro si alguna venció). Decorativa: el número y su lectura están en
 * «Tareas» del menú de cuenta, y el nombre del botón de cuenta no cambia.
 */
export function TasksAvatarDot({ count }: { count: StaffTaskCount | null }) {
  if (!count || count.open === 0) return null;
  const overdue = count.overdue > 0;
  return (
    <span
      aria-hidden
      data-testid="tasks-avatar-dot"
      data-overdue={overdue ? 'true' : undefined}
      className={cn(
        'absolute top-1 right-1 size-2.5 rounded-full ring-2 ring-surface',
        overdue ? 'bg-danger' : 'bg-warning',
      )}
    />
  );
}
