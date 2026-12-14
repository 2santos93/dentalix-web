import { render, screen, waitFor, within } from '@testing-library/react';
import { SterilizersManager } from './sterilizers-manager';
import {
  createSterilizer,
  getSterilizationSettings,
  listSterilizers,
  updateSterilizationSettings,
} from '@/lib/sterilization/sterilization-api';
import { utcSede } from '@/lib/test/sede-clock';
import { setupUser } from '@/lib/test/user';
import { makeSterilizer } from '@/lib/test/sterilization';

jest.mock('../../lib/sterilization/sterilization-api', () => ({
  ...jest.requireActual('../../lib/sterilization/sterilization-api'),
  getSterilizationSettings: jest.fn(),
  updateSterilizationSettings: jest.fn(),
  listSterilizers: jest.fn(),
  createSterilizer: jest.fn(),
  updateSterilizer: jest.fn(),
}));

const LOCATIONS = [utcSede({ id: 'loc1', name: 'Sede Centro' })];

describe('Ajustes › Esterilización (DX-192)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getSterilizationSettings).mockResolvedValue({ biologicalIndicatorMaxDays: 7 });
    jest.mocked(listSterilizers).mockResolvedValue([makeSterilizer()]);
  });

  it('la frecuencia del biológico: 7 días de fábrica, se cambia en su diálogo y valida 1–30', async () => {
    const user = setupUser();
    jest.mocked(updateSterilizationSettings).mockResolvedValue({ biologicalIndicatorMaxDays: 10 });
    render(<SterilizersManager token="tok" locations={LOCATIONS} initialLocationId="loc1" />);
    expect(await screen.findByText('Cada 7 días')).toBeInTheDocument();
    expect(screen.getByText('Por defecto')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cambiar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Frecuencia mínima del indicador biológico' });
    const field = within(dialog).getByRole('textbox', { name: 'Días como máximo' });
    await user.clear(field);
    await user.type(field, '45');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText('Escribe un número de días de 1 a 30.')).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '10');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(updateSterilizationSettings).toHaveBeenCalledWith('tok', 10));
    expect(await screen.findByText('Cada 10 días')).toBeInTheDocument();
  });

  it('los autoclaves de la sede; uno nuevo sigue la numeración del papel', async () => {
    const user = setupUser();
    jest
      .mocked(createSterilizer)
      .mockResolvedValue(makeSterilizer({ id: 'st2', code: 'A2', codePrefix: 'S1-A2', name: 'Autoclave 2' }));
    render(<SterilizersManager token="tok" locations={LOCATIONS} initialLocationId="loc1" />);
    const table = await screen.findByRole('table', { name: 'Autoclaves de la sede' });
    expect(table).toHaveTextContent('S1-A1');
    expect(table).toHaveTextContent('126');
    await user.click(screen.getByRole('button', { name: 'Añadir autoclave' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nuevo autoclave' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Nombre' }), 'Autoclave 2');
    const next = within(dialog).getByRole('textbox', { name: 'Número de la próxima carga' });
    await user.clear(next);
    await user.type(next, '125');
    await user.click(within(dialog).getByRole('button', { name: 'Añadir autoclave' }));
    await waitFor(() =>
      expect(createSterilizer).toHaveBeenCalledWith('tok', {
        name: 'Autoclave 2',
        brand: null,
        model: null,
        serialNumber: null,
        locationId: 'loc1',
        nextLoadNumber: 125,
      }),
    );
  });
});
