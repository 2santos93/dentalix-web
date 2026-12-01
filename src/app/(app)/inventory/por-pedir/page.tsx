'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { ToOrderView } from '@/components/inventory/to-order-view';
import { RouteRoleGate } from '@/components/layouts/route-role-gate';

// DX-078: «Por pedir». Sin entrada propia en el menú: la abre quien ve
// «Inventario» (mismas reglas que la entrada del menú).
export default function InventoryToOrderPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return null;
  return (
    <RouteRoleGate href="/inventory" token={accessToken}>
      <ToOrderView token={accessToken} />
    </RouteRoleGate>
  );
}
