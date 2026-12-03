import { render, screen, within } from '@testing-library/react';
import { WhatsappRemindersSettings } from './whatsapp-reminders-settings';
import {
  getWhatsappChannel,
  getWhatsappStats,
  listWhatsappLocations,
  saveWhatsappChannel,
  type WhatsappChannel,
} from '@/lib/whatsapp/whatsapp-api';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/whatsapp/whatsapp-api', () => ({
  ...jest.requireActual('../../lib/whatsapp/whatsapp-api'),
  getWhatsappChannel: jest.fn(),
  listWhatsappLocations: jest.fn(),
  getWhatsappStats: jest.fn(),
  saveWhatsappChannel: jest.fn(),
}));
jest.mock('../../lib/locations/use-sede-format', () => ({ useSedeFormat: () => ({ status: 'loading' }) }));

const empty: WhatsappChannel = {
  configured: false,
  provider: 'META',
  phoneNumberId: null,
  businessAccountId: null,
  displayPhone: null,
  templateName: null,
  templateLanguage: null,
  utilityRateUsd: null,
  platformUtilityRateUsd: null,
  accessTokenLast4: null,
  updatedAt: null,
};

describe('WhatsappRemindersSettings (DX-126)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listWhatsappLocations as jest.Mock).mockResolvedValue([
      {
        locationId: 'l1',
        locationName: 'Sede Altamira',
        enabled: false,
        leadHours: [48, 2],
        monthlyCap: null,
        updatedAt: null,
      },
    ]);
    (getWhatsappStats as jest.Mock).mockResolvedValue([]);
  });

  it('sin canal: «Sin configurar» y el alta exige los tres secretos antes de llamar a la API', async () => {
    (getWhatsappChannel as jest.Mock).mockResolvedValue(empty);
    const user = setupUser();
    render(<WhatsappRemindersSettings token="t" />);
    expect(await screen.findByText('Sin configurar')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Configurar canal' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Phone number ID'), '106540352242922');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar canal' }));
    expect(await within(dialog).findByText(/token de acceso, el app secret y el verify token/)).toBeInTheDocument();
    expect(saveWhatsappChannel).not.toHaveBeenCalled();
  });

  it('configurado: solo los últimos 4 del token, nunca el secreto', async () => {
    (getWhatsappChannel as jest.Mock).mockResolvedValue({
      ...empty,
      configured: true,
      phoneNumberId: '106540352242922',
      displayPhone: '+582125550101',
      templateName: 'recordatorio_cita',
      accessTokenLast4: 'Ab12',
      platformUtilityRateUsd: '0.0080',
    });
    render(<WhatsappRemindersSettings token="t" />);
    expect(await screen.findByText('Configurado')).toBeInTheDocument();
    expect(screen.getByText('•••• Ab12')).toBeInTheDocument();
    expect(screen.getByText('0.0080 USD (de la plataforma)')).toBeInTheDocument();
    expect(await screen.findByText('Aún no se han enviado recordatorios')).toBeInTheDocument();
  });
});
