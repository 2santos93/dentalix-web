'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { canManageIntegrations } from '@/lib/integrations/integrations-api';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { SettingsPage } from '@/components/settings/settings-page';
import { SectionError } from '@/components/errors/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { IntegrationsManager } from '@/components/integrations/integrations-manager';

const copy = {
  title: 'Integraciones',
  description:
    'Conecta la contabilidad, la web u otros programas con la clínica. Nunca comparten la historia clínica.',
  locationsError: 'No pudimos cargar las sedes.',
  loading: 'Cargando sedes…',
};

/** Claves de la API y avisos a otros programas (DX-578). Solo ADMIN. */
export default function IntegrationsSettingsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);

  if (!accessToken) return null;

  return (
    <SettingsPage title={copy.title} description={copy.description} scope="clinic" width="wide">
      <IntegrationsRoute token={accessToken} />
    </SettingsPage>
  );
}

function IntegrationsRoute({ token }: { token: string }) {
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
    <IntegrationsManager
      token={token}
      allowed={canManageIntegrations(getTokenRole(token))}
      locations={state.locations.filter((l) => l.isActive)}
    />
  );
}
