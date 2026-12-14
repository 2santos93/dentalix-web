import { render, screen, waitFor, within } from '@testing-library/react';
import { LoadFormModal } from './load-form-modal';
import { createLoad } from '@/lib/sterilization/sterilization-api';
import { setupUser } from '@/lib/test/user';
import { makeLoad, makeSterilizer } from '@/lib/test/sterilization';

jest.mock('../../lib/sterilization/sterilization-api', () => ({
  ...jest.requireActual('../../lib/sterilization/sterilization-api'),
  createLoad: jest.fn(),
}));

function renderForm(sterilizers = [makeSterilizer()], isAdmin = false) {
  const onSaved = jest.fn();
  render(
    <LoadFormModal
      open
      onOpenChange={jest.fn()}
      token="tok"
      sterilizers={sterilizers}
      timeZoneOf={() => 'America/Caracas'}
      isAdmin={isAdmin}
      onSaved={onSaved}
    />,
  );
  return { onSaved, dialog: screen.getByRole('dialog', { name: 'Nueva carga' }) };
}

describe('«Nueva carga» (DX-192)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sin datos no se registra y dice qué falta en cada campo', async () => {
    const user = setupUser();
    const { dialog } = renderForm();
    await user.click(within(dialog).getByRole('button', { name: 'Registrar carga' }));
    expect(await within(dialog).findByText('Escribe el programa del ciclo.')).toBeInTheDocument();
    expect(within(dialog).getByText('Indica el resultado del indicador químico.')).toBeInTheDocument();
    expect(within(dialog).getByText('Escribe cuántos paquetes lleva la carga (de 1 a 999).')).toBeInTheDocument();
    expect(createLoad).not.toHaveBeenCalled();
  });

  it('la carga 125 del autoclave 1 con 6 paquetes: el ciclo en la hora de la sede, cifras con coma', async () => {
    const user = setupUser();
    jest.mocked(createLoad).mockResolvedValue(makeLoad());
    const { dialog, onSaved } = renderForm();
    await user.type(within(dialog).getByRole('textbox', { name: 'Programa' }), '134 °C · 4 min (envuelto)');
    await user.type(within(dialog).getByRole('textbox', { name: 'Tiempo (min)' }), '4');
    await user.type(within(dialog).getByRole('textbox', { name: 'Temperatura (°C)' }), '134,5');
    await user.click(
      within(dialog)
        .getByRole('radiogroup', { name: /Parámetros físicos/ })
        .querySelector('input[value="OK"]')!,
    );
    await user.click(
      within(dialog)
        .getByRole('radiogroup', { name: /Indicador químico/ })
        .querySelector('input[value="OK"]')!,
    );
    await user.click(within(dialog).getByRole('checkbox', { name: /Lleva implantables/ }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Nº de paquetes' }), '6');
    await user.type(within(dialog).getByRole('textbox', { name: 'Contenido' }), 'Kits de exodoncia');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar carga' }));
    await waitFor(() => expect(createLoad).toHaveBeenCalled());
    const [, body] = jest.mocked(createLoad).mock.calls[0];
    expect(body).toMatchObject({
      sterilizerId: 'st1',
      program: '134 °C · 4 min (envuelto)',
      durationMinutes: 4,
      temperatureC: 134.5,
      pressureBar: null,
      physicalResult: 'OK',
      chemicalResult: 'OK',
      biologicalResult: 'NOT_RUN',
      containsImplants: true,
      packageCount: 6,
      contents: 'Kits de exodoncia',
    });
    // El instante es el minuto actual en Caracas: nunca en el futuro.
    expect(Date.parse(body.startedAt)).toBeLessThanOrEqual(Date.now());
    expect(Date.now() - Date.parse(body.startedAt)).toBeLessThan(2 * 60_000);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ code: 'S1-A1-125' }));
  });

  it('sin autoclaves activos: lo dice y, a ADMIN, le lleva a Ajustes', () => {
    renderForm([], true);
    expect(screen.getByText('Esta sede no tiene autoclaves activos.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a Ajustes › Esterilización' })).toHaveAttribute(
      'href',
      '/settings/esterilizacion',
    );
  });
});
