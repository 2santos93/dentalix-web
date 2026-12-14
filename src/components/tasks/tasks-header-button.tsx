'use client';
import Link from 'next/link';
import { ListTodo } from 'lucide-react';
import { TASKS_HREF, taskCountLabel, type StaffTaskCount } from '@/lib/tasks/tasks-api';
import { cn } from '@/lib/utils';

export const tasksHeaderCopy = {
  label: 'Tareas',
  title: (summary: string) => `Tareas · ${summary}`,
};

/**
 * DX-201: el contador de «Tareas» en la cabecera. En la barra lateral va en la
 * fila de la búsqueda y «¿Quién llama?» (no suma alto: presupuesto de 900 px);
 * en el teléfono, en la barra superior. El número son mis abiertas; con alguna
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
            // Como los contadores del menú: aviso (hay trabajo); con alguna
            // vencida, el tinte de peligro de «Te esperan».
            overdue
              ? 'border border-danger/40 bg-danger-subtle text-danger-text'
              : 'bg-warning-subtle text-warning-text',
          )}
        >
          {open > 99 ? '99+' : open}
        </span>
      ) : null}
    </Link>
  );
}
