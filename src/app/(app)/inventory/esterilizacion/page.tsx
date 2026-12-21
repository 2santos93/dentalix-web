'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { canUseSterilization } from '@/lib/sterilization/sterilization-api';
import { RouteForbidden } from '@/components/layouts/route-role-gate';
import { SterilizationView } from '@/components/sterilization/sterilization-view';

// DX-192: Inventario › Esterilización. Sin entrada propia en la barra (presupuesto
// de 900 px): se llega desde Inventario y la paleta (⌘K). Sus roles no son los
// del inventario (el odontólogo sí, recepción no): los decide la pantalla.
export default function SterilizationPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return null;
  const role = getTokenRole(accessToken);
  if (role !== null && !canUseSterilization(role)) return <RouteForbidden />;
  return <SterilizationView token={accessToken} />;
}
