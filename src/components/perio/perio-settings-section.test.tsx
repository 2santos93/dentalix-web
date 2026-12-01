import { render, screen } from '@testing-library/react';
import { PerioSettingsSection, validatePerioThresholds } from './perio-settings-section';
import { getPerioSettings, updatePerioSettings } from '@/lib/perio/perio-api';
import { ApiError } from '@/lib/api/client';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/perio/perio-api', () => ({
  ...jest.requireActual('../../lib/perio/perio-api'),
  getPerioSettings: jest.fn(),
  updatePerioSettings: jest.fn(),
}));
const mockedGet = getPerioSettings as jest.MockedFunction<typeof getPerioSettings>;
const mockedPut = updatePerioSettings as jest.MockedFunction<typeof updatePerioSettings>;

describe('validatePerioThresholds (mismos rangos que la API)', () => {
  it('acepta 2–10 / 3–12 con alerta < severo', () => {
    expect(validatePerioThresholds({ alert: '5', severe: '7' }).value).toEqual({ pdAlertMm: 5, pdSevereMm: 7 });
  });
  it('rechaza fuera de rango, no enteros y alerta ≥ severo', () => {
    expect(validatePerioThresholds({ alert: '1', severe: '6' }).errors.alert).toMatch(/entre 2 y 10/);
    expect(validatePerioThresholds({ alert: '4', severe: '13' }).errors.severe).toMatch(/entre 3 y 12/);
    expect(validatePerioThresholds({ alert: '4,5', severe: '6' }).errors.alert).toMatch(/entero/);
    expect(validatePerioThresholds({ alert: '6', severe: '6' }).errors.severe).toBe(
      'El umbral de alerta debe ser menor que el severo.',
    );
  });
});

describe('PerioSettingsSection (DX-066, solo ADMIN)', () => {
  beforeEach(() => {
    mockedGet.mockReset();
    mockedPut.mockReset();
  });

  it('no ADMIN: aviso y sin pedir nada a la API', () => {
    render(<PerioSettingsSection token="tok" allowed={false} />);
    expect(screen.getByText('Solo administración cambia los umbrales del periodontograma.')).toBeInTheDocument();
    expect(mockedGet).not.toHaveBeenCalled();
  });

  it('carga, cambia y guarda los umbrales', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue({ pdAlertMm: 4, pdSevereMm: 6 });
    mockedPut.mockResolvedValue({ pdAlertMm: 5, pdSevereMm: 7 });
    render(<PerioSettingsSection token="tok" allowed />);
    expect(screen.getByRole('status', { name: 'Cargando' })).toBeInTheDocument();
    const alert = await screen.findByRole('textbox', { name: /Alerta desde/ });
    expect(alert).toHaveValue('4');
    await user.clear(alert);
    await user.type(alert, '5');
    const severe = screen.getByRole('textbox', { name: /Severo desde/ });
    await user.clear(severe);
    await user.type(severe, '7');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(mockedPut).toHaveBeenCalledWith('tok', { pdAlertMm: 5, pdSevereMm: 7 });
    expect(await screen.findByText('Umbrales guardados.')).toBeInTheDocument();
  });

  it('alerta ≥ severo: error en el campo, sin llamar a la API', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue({ pdAlertMm: 4, pdSevereMm: 6 });
    render(<PerioSettingsSection token="tok" allowed />);
    const alert = await screen.findByRole('textbox', { name: /Alerta desde/ });
    await user.clear(alert);
    await user.type(alert, '8');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByText('El umbral de alerta debe ser menor que el severo.')).toBeInTheDocument();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it('el 403 de la API sale en español', async () => {
    const user = setupUser();
    mockedGet.mockResolvedValue({ pdAlertMm: 4, pdSevereMm: 6 });
    mockedPut.mockRejectedValue(
      new ApiError(403, 'Solo un administrador puede cambiar los umbrales del periodontograma.'),
    );
    render(<PerioSettingsSection token="tok" allowed />);
    const alert = await screen.findByRole('textbox', { name: /Alerta desde/ });
    await user.clear(alert);
    await user.type(alert, '5');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/Solo un administrador puede cambiar los umbrales/)).toBeInTheDocument();
  });

  it('error al cargar con Reintentar', async () => {
    const user = setupUser();
    mockedGet.mockRejectedValueOnce(new ApiError(500, 'boom'));
    mockedGet.mockResolvedValueOnce({ pdAlertMm: 4, pdSevereMm: 6 });
    render(<PerioSettingsSection token="tok" allowed />);
    await user.click(await screen.findByRole('button', { name: /reintentar/i }));
    expect(await screen.findByRole('textbox', { name: /Alerta desde/ })).toHaveValue('4');
  });
});
