import { render, screen, within } from '@testing-library/react';
import { WhatsappAssistantSettingsSection } from './whatsapp-assistant-settings';
import { getOnlineBookingSettings } from '@/lib/online-booking/online-booking-api';
import { listLocations } from '@/lib/locations/locations-api';
import {
  listWhatsappAssistants,
  saveWhatsappAssistant,
  type WhatsappAssistantSettings,
} from '@/lib/whatsapp/whatsapp-api';
import { clinicLocation } from '@/lib/test/locations';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/whatsapp/whatsapp-api', () => ({
  ...jest.requireActual('../../lib/whatsapp/whatsapp-api'),
  listWhatsappAssistants: jest.fn(),
  saveWhatsappAssistant: jest.fn(),
}));
jest.mock('../../lib/online-booking/online-booking-api', () => ({
  ...jest.requireActual('../../lib/online-booking/online-booking-api'),
  getOnlineBookingSettings: jest.fn(),
}));
jest.mock('../../lib/locations/locations-api', () => ({
  ...jest.requireActual('../../lib/locations/locations-api'),
  listLocations: jest.fn(),
}));

const row: WhatsappAssistantSettings = {
  locationId: 'l1',
  locationName: 'Sede Altamira',
  enabled: false,
  welcomeText: null,
  options: ['CONFIRM'],
  attentionDays: [1, 2, 3, 4, 5],
  attentionFromMinute: 540,
  attentionUntilMinute: 1440,
  updatedAt: null,
};

async function openModal(channelConfigured = true) {
  const user = setupUser();
  render(<WhatsappAssistantSettingsSection token="t" channelConfigured={channelConfigured} />);
  await user.click(await screen.findByRole('button', { name: /Configurar el asistente de Sede Altamira/ }));
  return { user, dialog: await screen.findByRole('dialog') };
}

describe('WhatsappAssistantSettingsSection (DX-575)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listWhatsappAssistants).mockResolvedValue([row]);
    jest.mocked(getOnlineBookingSettings).mockResolvedValue({ enabled: false } as never);
    jest.mocked(listLocations).mockResolvedValue([clinicLocation({ id: 'l1' })]);
  });

  it('la lista dice el estado, lo que ofrece y cuándo atiende recepción', async () => {
    render(<WhatsappAssistantSettingsSection token="t" channelConfigured />);
    expect((await screen.findAllByText('Desactivado')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Confirmar mi cita').length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/^Lunes a viernes, .* – medianoche$/)).length).toBeGreaterThan(0);
  });

  it('sin canal no se puede activar', async () => {
    const { dialog } = await openModal(false);
    expect(within(dialog).getByLabelText('Contestar automáticamente')).toBeDisabled();
    expect(within(dialog).getByText('Configura primero el canal de WhatsApp de la clínica.')).toBeInTheDocument();
  });

  it('«Pedir una cita» avisa si la reserva online está apagada y guarda la medianoche como 1440', async () => {
    const { user, dialog } = await openModal();
    expect(within(dialog).queryByText('La reserva online está apagada')).not.toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('Pedir una cita'));
    expect(within(dialog).getByText('La reserva online está apagada')).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('Contestar automáticamente'));
    jest.mocked(saveWhatsappAssistant).mockResolvedValue({ ...row, enabled: true, options: ['CONFIRM', 'BOOK'] });
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(saveWhatsappAssistant).toHaveBeenCalledWith('t', 'l1', {
      enabled: true,
      welcomeText: null,
      options: ['CONFIRM', 'BOOK'],
      attentionDays: [1, 2, 3, 4, 5],
      attentionFromMinute: 540,
      attentionUntilMinute: 1440,
    });
    expect(await screen.findByText('Asistente activado en Sede Altamira.')).toBeInTheDocument();
  });

  it('sin días de atención no llama a la API y lleva el foco a los días', async () => {
    const { user, dialog } = await openModal();
    for (const day of ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'])
      await user.click(within(dialog).getByLabelText(day));
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(within(dialog).getByText('Elige al menos un día de atención.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Lunes')).toHaveFocus();
    expect(saveWhatsappAssistant).not.toHaveBeenCalled();
  });
});
