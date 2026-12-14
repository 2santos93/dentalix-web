import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PresupuestosPage from './page';

const mockToken = 'tok';
let mockSearch = '';
const mockReplace = jest.fn((url: string) => {
  mockSearch = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
});
const mockPendingMount = jest.fn();
const mockUnscheduledMount = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/presupuestos',
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
jest.mock('../../../lib/auth/auth-store', () => ({
  useAuthStore: (select: (s: object) => unknown) => select({ accessToken: mockToken, _hasHydrated: true }),
}));
jest.mock('../../../components/treatment-plans/pending-follow-up-view', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    FollowUpScopeMarker: () => null,
    PendingFollowUpView: () => {
      useEffect(() => mockPendingMount(), []);
      return <p>Lista presentada</p>;
    },
  };
});
jest.mock('../../../components/treatment-plans/unscheduled-plans-view', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    UnscheduledPlansView: () => {
      useEffect(() => mockUnscheduledMount(), []);
      return <p>Lista aceptada</p>;
    },
  };
});

/** El panel de la pestaña: el inactivo se oculta por CSS (`data-[state=inactive]:hidden`). */
const panelOf = (text: string) => screen.getByText(text).closest('[role="tabpanel"]');

describe('/presupuestos (DX-283-bis)', () => {
  beforeEach(() => {
    mockSearch = '';
    jest.clearAllMocks();
  });

  it('cada lista se pide al abrir su pestaña y no otra vez al volver a ella', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PresupuestosPage />);
    expect(await screen.findByText('Lista presentada')).toBeInTheDocument();
    expect(mockPendingMount).toHaveBeenCalledTimes(1);
    // La otra pestaña no se carga hasta que se abre.
    expect(mockUnscheduledMount).not.toHaveBeenCalled();

    await user.click(screen.getByRole('tab', { name: 'Aceptado sin agendar' }));
    expect(mockReplace).toHaveBeenLastCalledWith('/presupuestos?tab=aceptado', { scroll: false });
    act(() => rerender(<PresupuestosPage />));
    expect(await screen.findByText('Lista aceptada')).toBeInTheDocument();
    expect(panelOf('Lista aceptada')).toHaveAttribute('data-state', 'active');
    expect(panelOf('Lista presentada')).toHaveAttribute('data-state', 'inactive');
    expect(panelOf('Lista presentada')).toHaveClass('data-[state=inactive]:hidden');
    expect(mockUnscheduledMount).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('tab', { name: 'Presentado sin aceptar' }));
    act(() => rerender(<PresupuestosPage />));
    expect(panelOf('Lista presentada')).toHaveAttribute('data-state', 'active');
    expect(panelOf('Lista aceptada')).toHaveAttribute('data-state', 'inactive');
    expect(mockPendingMount).toHaveBeenCalledTimes(1);
    expect(mockUnscheduledMount).toHaveBeenCalledTimes(1);
  });
});
