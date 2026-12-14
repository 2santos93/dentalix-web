import { render, screen } from '@testing-library/react';
import { TasksHeaderButton } from './tasks-header-button';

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
