import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BreakGlassBanner } from './break-glass-banner';
import { useAuthStore } from '@/lib/auth/auth-store';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';

jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
const listLocationsMock = listLocations as jest.MockedFunction<typeof listLocations>;

const logout = jest.fn().mockResolvedValue(undefined);
jest.mock('../profile/user-menu', () => ({
  useLogout: () => ({ loggingOut: false, logout }),
}));

/** JWT sin firma válida: el banner solo lee los claims. */
function jwt(claims: Record<string, unknown>): string {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.firma`;
}

// 19:30 UTC = 3:30 p. m. en Caracas (UTC−4). Jest corre con TZ=UTC.
const EXP = Date.parse('2026-10-27T19:30:00.000Z') / 1000;
const base = { sub: 'u-soporte', tenantId: 't1', role: 'ADMIN', exp: EXP };
const caracas = clinicLocation({ id: 'caracas', timeZone: 'America/Caracas', locale: 'es-VE', hourCycle: 'h12' });

function signIn(token: string) {
  act(() => useAuthStore.getState().setAccessToken(token));
}

describe('BreakGlassBanner (DX-221)', () => {
  beforeEach(() => {
    listLocationsMock.mockResolvedValue([caracas]);
  });
  afterEach(() => {
    act(() => useAuthStore.getState().clear());
    listLocationsMock.mockReset();
    logout.mockClear();
  });

  it('con un token breakGlass: «Sesión de soporte · hasta» con la hora en la zona y el reloj de la sede', async () => {
    signIn(jwt({ ...base, breakGlass: true }));
    render(<BreakGlassBanner />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Sesión de soporte');
    await waitFor(() => expect(banner).toHaveTextContent('hasta 3:30 p. m.'));
    expect(banner.querySelector('time')).toHaveAttribute('dateTime', '2026-10-27T19:30:00.000Z');
  });

  it('mientras no se sabe el reloj de la sede, «—» y nunca la hora del navegador', () => {
    listLocationsMock.mockReturnValue(new Promise(() => undefined));
    signIn(jwt({ ...base, sub: 'otro', breakGlass: true }));
    render(<BreakGlassBanner />);
    expect(screen.getByRole('status')).toHaveTextContent('hasta —');
    expect(screen.getByRole('status')).not.toHaveTextContent('19:30');
  });

  it('«Salir» cierra la sesión', async () => {
    signIn(jwt({ ...base, breakGlass: true }));
    render(<BreakGlassBanner />);
    await userEvent.click(screen.getByRole('button', { name: 'Salir' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('en una sesión normal no aparece (ni pide las sedes)', () => {
    signIn(jwt(base));
    const { container } = render(<BreakGlassBanner />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('Sesión de soporte')).toBeNull();
    expect(listLocationsMock).not.toHaveBeenCalled();
  });

  it('sin sesión no aparece', () => {
    const { container } = render(<BreakGlassBanner />);
    expect(container).toBeEmptyDOMElement();
  });
});
