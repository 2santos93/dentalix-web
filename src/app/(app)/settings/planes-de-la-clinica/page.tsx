'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { canManageMembershipPlans } from '@/lib/memberships/memberships-api';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { SettingsPage } from '@/components/settings/settings-page';
import { SectionError } from '@/components/errors/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { MembershipPlansManager } from '@/components/memberships/membership-plans-manager';

const copy = {
  title: 'Planes de la clínica',
  description:
    'Una cuota a cambio de prestaciones incluidas al año y un descuento. Es un precio propio de la clínica, no un seguro.',
  locationsError: 'No pudimos cargar las sedes.',
  loading: 'Cargando sedes…',
};

/** Planes de la clínica para pacientes (DX-206). Solo ADMIN. */
export default function MembershipPlansSettingsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);

  if (!accessToken) return null;

  return (
    <SettingsPage title={copy.title} description={copy.description} scope="clinic" width="wide">
      <MembershipPlansRoute token={accessToken} />
    </SettingsPage>
  );
}

function MembershipPlansRoute({ token }: { token: string }) {
  const state = useLocationsState(token);
  if (state.status === 'loading') {
    return (
      <div role="status" className="flex flex-col gap-2">
        <span className="sr-only">{copy.loading}</span>
        <Skeleton className="h-10 w-full sm:w-72" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (state.status === 'error') {
    return <SectionError description={copy.locationsError} onRetry={state.retry} />;
  }
  return (
    <MembershipPlansManager
      token={token}
      allowed={canManageMembershipPlans(getTokenRole(token))}
      locations={state.locations.filter((l) => l.isActive)}
    />
  );
}
