'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/auth/auth-store';
import { useSessionBootstrap } from '@/lib/auth/use-session-bootstrap';
import { RouteRoleGate } from '@/components/layouts/route-role-gate';
import { ToOrderPrintView } from '@/components/inventory/to-order-print-view';

const copy = {
  checkingSession: 'Verificando sesión…',
};

/**
 * «Por pedir» para imprimir en A4 (DX-078). Fuera del grupo `(app)` como las
 * demás vistas imprimibles: sin raíl ni pestañas, solo el documento.
 */
export default function InventoryToOrderPrintPage() {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);
  // Pestaña nueva: la sesión se recupera de la cookie HttpOnly (DX-062).
  useSessionBootstrap();

  useEffect(() => {
    if (hasHydrated && !accessToken) router.replace('/login');
  }, [accessToken, hasHydrated, router]);

  if (!hasHydrated) {
    return (
      <p role="status" className="px-4 py-8 text-center text-sm text-muted">
        {copy.checkingSession}
      </p>
    );
  }
  if (!accessToken) return null;

  return (
    <RouteRoleGate href="/inventory" token={accessToken}>
      <ToOrderPrintView token={accessToken} />
    </RouteRoleGate>
  );
}
