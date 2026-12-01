'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { SuppliersView } from '@/components/inventory/suppliers-view';
import { RouteRoleGate } from '@/components/layouts/route-role-gate';

// DX-078: Proveedores del inventario. Sin entrada propia en el menú: la abre quien ve
// «Inventario» (mismas reglas que la entrada del menú).
export default function InventorySuppliersPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return null;
  return (
    <RouteRoleGate href="/inventory" token={accessToken}>
      <SuppliersView token={accessToken} />
    </RouteRoleGate>
  );
}
