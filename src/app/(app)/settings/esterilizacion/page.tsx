'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { canManageSterilization } from '@/lib/sterilization/sterilization-api';
import { RouteForbidden } from '@/components/layouts/route-role-gate';
import { SettingsPage } from '@/components/settings/settings-page';
import { SectionError } from '@/components/errors/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { SterilizersManager } from '@/components/sterilization/sterilizers-manager';

const copy = {
  title: 'Esterilización',
  description: 'Los autoclaves de cada sede y cada cuánto pide la clínica un indicador biológico negativo.',
  locationsError: 'No pudimos cargar las sedes.',
  loading: 'Cargando sedes…',
};

/** Ajustes › Esterilización (DX-192). Solo ADMIN (la API da 403 al resto). */
export default function SterilizationSettingsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return null;
  const role = getTokenRole(accessToken);
  if (role !== null && !canManageSterilization(role)) return <RouteForbidden />;
  return <SterilizationSettingsScreen token={accessToken} />;
}

function SterilizationSettingsScreen({ token }: { token: string }) {
  const state = useLocationsState(token);
  return (
    <SettingsPage title={copy.title} description={copy.description} scope="sede" width="wide">
      {state.status === 'loading' ? (
        <div role="status" className="flex flex-col gap-2">
          <span className="sr-only">{copy.loading}</span>
          <Skeleton className="h-10 w-full sm:w-72" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : state.status === 'error' ? (
        <SectionError description={copy.locationsError} onRetry={state.retry} />
      ) : (
        <SterilizersManager token={token} locations={state.locations} initialLocationId={state.activeLocationId} />
      )}
    </SettingsPage>
  );
}
