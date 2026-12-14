'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { canManageSurvey } from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { SettingsPage } from '@/components/settings/settings-page';
import { SurveySettingsManager } from '@/components/satisfaction-surveys/survey-settings-manager';

const copy = {
  title: 'Encuesta de satisfacción',
  description:
    'Una pregunta tras cada visita para saber si el paciente te recomendaría, con aviso a administración cuando la nota es baja.',
};

/** Encuesta de satisfacción tras la visita, por sede (DX-171). Solo ADMIN. */
export default function SatisfactionSurveySettingsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);

  if (!accessToken) return null;

  return (
    <SettingsPage title={copy.title} description={copy.description} scope="sede">
      <SurveySettingsManager token={accessToken} allowed={canManageSurvey(getTokenRole(accessToken))} />
    </SettingsPage>
  );
}
