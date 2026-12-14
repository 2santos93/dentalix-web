'use client';
import { useParams } from 'next/navigation';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { canManageSterilization } from '@/lib/sterilization/sterilization-api';
import { RouteForbidden } from '@/components/layouts/route-role-gate';
import { AffectedView } from '@/components/sterilization/affected-view';

// DX-192: pacientes afectados por un indicador biológico positivo. Solo ADMIN
// (la lista lleva pacientes y teléfonos; la API audita cada lectura).
export default function SterilizationAffectedPage() {
  const params = useParams<{ id: string }>();
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return null;
  const role = getTokenRole(accessToken);
  if (role !== null && !canManageSterilization(role)) return <RouteForbidden />;
  return <AffectedView token={accessToken} loadId={params.id} />;
}
