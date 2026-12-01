'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { canManagePerioSettings } from '@/lib/perio/perio-roles';
import { SettingsPage } from '@/components/settings/settings-page';
import { PerioSettingsSection } from '@/components/perio/perio-settings-section';

const copy = {
  title: 'Periodontograma',
  description: 'Desde qué sondaje una bolsa está en alerta o es severa: colorea la carta y cuenta los índices.',
};

/** Ajustes del periodontograma de la clínica (DX-066). Solo ADMIN. */
export default function PerioSettingsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);

  if (!accessToken) return null;
  return (
    <SettingsPage title={copy.title} description={copy.description} scope="clinic">
      <PerioSettingsSection token={accessToken} allowed={canManagePerioSettings(getTokenRole(accessToken))} />
    </SettingsPage>
  );
}
