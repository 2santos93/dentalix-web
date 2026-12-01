'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { ExpiringLotsView } from '@/components/inventory/expiring-lots-view';
import { RouteRoleGate } from '@/components/layouts/route-role-gate';

// DX-078: «Caducan pronto». Sin entrada propia en el menú: la abre quien ve
// «Inventario» (mismas reglas que la entrada del menú).
export default function InventoryExpiringPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return null;
  return (
    <RouteRoleGate href="/inventory" token={accessToken}>
      <ExpiringLotsView token={accessToken} />
    </RouteRoleGate>
  );
}
