import { render, screen, waitFor, within } from '@testing-library/react';
import { IntegrationsManager, integrationsCopy as copy } from './integrations-manager';
import { apiKeyFormCopy as keyCopy } from './api-key-form-modal';
import { webhookFormCopy as hookCopy } from './webhook-form-modal';
import { deliveriesCopy } from './webhook-deliveries-dialog';
import * as api from '@/lib/integrations/integrations-api';
import { ApiError } from '@/lib/api/client';
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/integrations/integrations-api', () => ({
  ...jest.requireActual('../../lib/integrations/integrations-api'),
  listApiKeys: jest.fn(),
  createApiKey: jest.fn(),
  revokeApiKey: jest.fn(),
  listWebhooks: jest.fn(),
  createWebhook: jest.fn(),
  updateWebhook: jest.fn(),
  removeWebhook: jest.fn(),
  listWebhookDeliveries: jest.fn(),
  resendWebhookDelivery: jest.fn(),
}));
jest.mock('../../lib/locations/sede-stamp', () => ({
  useSedeStamp: () => ({ date: () => '20/11/2027', dateTime: () => '20/11/2027, 9:00' }),
}));
jest.mock('../errors/notify', () => ({ notifyError: jest.fn() }));
const push = jest.fn();
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => ({ push }) }));

const mocked = jest.mocked(api);
const este = { id: 'este', name: 'Sede Este' } as ClinicLocation;
const oeste = { id: 'oeste', name: 'Sede Oeste' } as ClinicLocation;

const key: api.ApiKey = {
  id: 'k1',
  name: 'Contabilidad',
  prefix: 'dxk_a1B2c3D4',
  scopes: ['payments:read'],
  allLocations: true,
  locations: [],
  status: 'ACTIVE',
  expiresAt: null,
  lastUsedAt: null,
  createdAt: '2027-11-20T12:00:00.000Z',
  revokedAt: null,
  createdByName: 'Ana Rivas',
};
const hook: api.WebhookEndpoint = {
  id: 'w1',
  name: 'Panel propio',
  url: 'https://hooks.example.com/dentalix',
  events: ['payment.created'],
  active: true,
  createdAt: '2027-11-20T12:00:00.000Z',
};

const renderManager = (locations = [este, oeste], allowed = true) =>
  render(<IntegrationsManager token="tok" allowed={allowed} locations={locations} />);

describe('IntegrationsManager (DX-578)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocked.listApiKeys.mockResolvedValue([key]);
    mocked.listWebhooks.mockResolvedValue([hook]);
  });

  it('sin permiso no pide nada', () => {
    renderManager([este], false);
    expect(screen.getByText(copy.forbiddenTitle)).toBeInTheDocument();
    expect(mocked.listApiKeys).not.toHaveBeenCalled();
  });

  it('lista las claves por su prefijo y los destinos', async () => {
    renderManager();
    const keys = await screen.findByRole('table', { name: copy.keysTable });
    expect(within(keys).getByText('dxk_a1B2c3D4…')).toBeInTheDocument();
    expect(within(keys).getByText('Cobros')).toBeInTheDocument();
    expect(within(keys).getByText(copy.neverUsed)).toBeInTheDocument();
    const hooks = await screen.findByRole('table', { name: copy.hooksTable });
    expect(within(hooks).getByText('Cobro registrado')).toBeInTheDocument();
  });

  it('crea una clave de una sede, la enseña una vez y la olvida al cerrar', async () => {
    const user = setupUser();
    mocked.createApiKey.mockResolvedValue({ ...key, id: 'k2', name: 'Web', key: 'dxk_entera' });
    renderManager();
    await screen.findByRole('table', { name: copy.keysTable });
    await user.click(screen.getByRole('button', { name: copy.newKey }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(keyCopy.name), 'Web');
    await user.click(within(dialog).getByRole('button', { name: keyCopy.create }));
    expect(within(dialog).getByText(keyCopy.invalidScopes)).toBeInTheDocument();
    expect(mocked.createApiKey).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('checkbox', { name: 'Citas' }));
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(keyCopy.someLocations) }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Sede Este' }));
    await user.click(within(dialog).getByRole('button', { name: keyCopy.create }));
    expect(mocked.createApiKey).toHaveBeenCalledWith('tok', {
      name: 'Web',
      scopes: ['appointments:read'],
      locationIds: ['este'],
    });
    expect(await within(dialog).findByLabelText(keyCopy.keyLabel)).toHaveValue('dxk_entera');
    await user.click(within(dialog).getByRole('button', { name: keyCopy.done }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByDisplayValue('dxk_entera')).toBeNull();
    expect(screen.getByText('Web')).toBeInTheDocument();
  });

  it('sin segundo factor lleva a Mi perfil', async () => {
    const user = setupUser();
    mocked.createApiKey.mockRejectedValue(
      new ApiError(403, 'Activa la verificación en dos pasos en tu perfil para gestionar integraciones.', {
        code: 'INTEGRATIONS_MFA_REQUIRED',
      }),
    );
    renderManager([este]);
    await screen.findByRole('table', { name: copy.keysTable });
    await user.click(screen.getByRole('button', { name: copy.newKey }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(keyCopy.name), 'Web');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Citas' }));
    await user.click(within(dialog).getByRole('button', { name: keyCopy.create }));
    await user.click(await within(dialog).findByRole('button', { name: keyCopy.mfaAction }));
    expect(push).toHaveBeenCalledWith('/settings/profile');
  });

  it('revoca con confirmación', async () => {
    const user = setupUser();
    mocked.revokeApiKey.mockResolvedValue({ ...key, status: 'REVOKED', revokedAt: '2027-11-21T12:00:00.000Z' });
    renderManager();
    const keys = await screen.findByRole('table', { name: copy.keysTable });
    await user.click(within(keys).getByRole('button', { name: /Contabilidad/ }));
    await user.click(screen.getByRole('menuitem', { name: copy.revoke }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: copy.revoke }));
    expect(await within(keys).findByText(copy.status.REVOKED)).toBeInTheDocument();
  });

  it('valida la dirección del destino antes de enviarla', async () => {
    const user = setupUser();
    mocked.listWebhooks.mockResolvedValue([]);
    renderManager();
    await user.click(await screen.findByRole('button', { name: copy.newHook }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(hookCopy.name), 'Panel');
    await user.type(within(dialog).getByLabelText(hookCopy.url), 'http://hooks.example.com');
    await user.click(within(dialog).getByRole('button', { name: hookCopy.create }));
    expect(within(dialog).getByText(hookCopy.invalidUrl)).toBeInTheDocument();
    expect(mocked.createWebhook).not.toHaveBeenCalled();
  });

  it('enseña las entregas y reenvía la que falló', async () => {
    const user = setupUser();
    const failed: api.WebhookDelivery = {
      id: 'd1',
      eventType: 'payment.created',
      resourceId: 'p1',
      occurredAt: '2027-11-20T13:00:00.000Z',
      state: 'FAILED',
      attempts: 8,
      lastAttemptAt: '2027-11-20T15:00:00.000Z',
      responseStatus: null,
      durationMs: 10000,
      errorCode: 'TIMEOUT',
    };
    mocked.listWebhookDeliveries.mockResolvedValue([failed]);
    mocked.resendWebhookDelivery.mockResolvedValue({ ...failed, state: 'PENDING' });
    renderManager();
    const hooks = await screen.findByRole('table', { name: copy.hooksTable });
    await user.click(within(hooks).getByRole('button', { name: /Panel propio/ }));
    await user.click(screen.getByRole('menuitem', { name: copy.deliveries }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/8 intentos · No respondió a tiempo/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Reenviar/ }));
    expect(await within(dialog).findByText(deliveriesCopy.states.PENDING)).toBeInTheDocument();
    expect(mocked.resendWebhookDelivery).toHaveBeenCalledWith('tok', 'd1');
  });
});
