import { render, screen } from '@testing-library/react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { TasksAccountMenuItem, TasksAvatarDot, TasksHeaderButton } from './tasks-header-button';

describe('TasksHeaderButton (DX-201)', () => {
  it('sin lectura todavía: solo «Tareas», sin número', () => {
    render(<TasksHeaderButton count={null} variant="sidebar" />);
    const link = screen.getByRole('link', { name: 'Tareas' });
    expect(link).toHaveAttribute('href', '/tareas');
    expect(link.querySelector('[aria-hidden][data-overdue], span[aria-hidden]')).toBeNull();
  });

  it('con abiertas: el número en la insignia y el resumen en el nombre accesible', () => {
    render(<TasksHeaderButton count={{ open: 3, overdue: 0 }} variant="phone" />);
    const link = screen.getByRole('link', { name: 'Tareas: 3 tareas pendientes' });
    expect(link).toHaveTextContent('3');
    expect(link.querySelector('[data-overdue]')).toBeNull();
  });

  it('con vencidas: la insignia en tono de peligro y lo dice el nombre', () => {
    render(<TasksHeaderButton count={{ open: 2, overdue: 1 }} variant="sidebar" />);
    const link = screen.getByRole('link', { name: 'Tareas: 2 tareas pendientes, 1 vencida' });
    expect(link.querySelector('[data-overdue="true"]')).toHaveClass('text-danger-text');
  });

  it('más de 99: «99+»', () => {
    render(<TasksHeaderButton count={{ open: 120, overdue: 0 }} variant="sidebar" />);
    expect(screen.getByRole('link', { name: /120 tareas pendientes/ })).toHaveTextContent('99+');
  });
});

describe('Tareas en el menú de cuenta del teléfono (DX-201)', () => {
  const inMenu = (node: React.ReactNode) =>
    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>Cuenta</DropdownMenuTrigger>
        <DropdownMenuContent>{node}</DropdownMenuContent>
      </DropdownMenu>,
    );

  it('el ítem lleva a /tareas y dice cuántas y cuántas vencidas', () => {
    inMenu(<TasksAccountMenuItem count={{ open: 2, overdue: 1 }} />);
    const item = screen.getByRole('menuitem', { name: /^Tareas ?: 2 tareas pendientes, 1 vencida$/ });
    expect(item).toHaveAttribute('href', '/tareas');
    expect(item.querySelector('[data-overdue="true"]')).toHaveTextContent('2');
  });

  it('sin abiertas: «Tareas» sin número', () => {
    inMenu(<TasksAccountMenuItem count={{ open: 0, overdue: 0 }} />);
    const item = screen.getByRole('menuitem', { name: /^Tareas ?: Sin tareas pendientes$/ });
    expect(item.querySelector('[data-overdue]')).toBeNull();
  });

  it('la marca del avatar: solo con abiertas, de peligro si alguna venció, y oculta a los lectores', () => {
    const { rerender, container } = render(<TasksAvatarDot count={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<TasksAvatarDot count={{ open: 0, overdue: 0 }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<TasksAvatarDot count={{ open: 3, overdue: 0 }} />);
    const dot = screen.getByTestId('tasks-avatar-dot');
    expect(dot).toHaveAttribute('aria-hidden', 'true');
    expect(dot).toHaveClass('bg-warning');
    rerender(<TasksAvatarDot count={{ open: 3, overdue: 2 }} />);
    expect(screen.getByTestId('tasks-avatar-dot')).toHaveClass('bg-danger');
  });
});
