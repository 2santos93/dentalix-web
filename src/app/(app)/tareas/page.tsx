'use client';
import { Suspense } from 'react';
import { useAuthStore } from '@/lib/auth/auth-store';
import { TasksView } from '@/components/tasks/tasks-view';

// «Tareas» (DX-201): encargos internos entre el equipo. Los cuatro roles
// (STAFF_TASK_ROLES en la API); se llega desde el contador de la cabecera,
// «Pendientes» de Inicio y la paleta (⌘K).
export default function TasksPage() {
  const accessToken = useAuthStore((s) => s.accessToken);

  if (!accessToken) return null;
  return (
    <Suspense>
      <TasksView token={accessToken} />
    </Suspense>
  );
}
