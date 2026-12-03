'use client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { canManageReminders } from '@/lib/reminders/reminders-api';
import { SettingsPage, SettingsSection } from '@/components/settings/settings-page';
import { ReminderSettingsManager } from '@/components/reminders/reminder-settings-manager';
import { WhatsappRemindersSettings } from '@/components/whatsapp/whatsapp-reminders-settings';

const copy = {
  title: 'Recordatorios',
  description:
    'Avisos automáticos antes de cada cita, por email o WhatsApp, para que el paciente confirme o cancele.',
  emailTitle: 'Email',
};

/**
 * Recordatorio automático de cita por email (DX-026) y por WhatsApp Business
 * (DX-126), por sede, con el panel «Mensajes». Solo ADMIN.
 */
export default function RemindersSettingsPage() {
  const accessToken = useAuthStore((s) => s.accessToken);

  if (!accessToken) return null;
  const allowed = canManageReminders(getTokenRole(accessToken));

  return (
    <SettingsPage title={copy.title} description={copy.description} scope="sede">
      {allowed ? (
        <div className="flex flex-col gap-10">
          <SettingsSection title={copy.emailTitle}>
            <ReminderSettingsManager token={accessToken} allowed />
          </SettingsSection>
          <WhatsappRemindersSettings token={accessToken} />
        </div>
      ) : (
        <ReminderSettingsManager token={accessToken} allowed={false} />
      )}
    </SettingsPage>
  );
}
