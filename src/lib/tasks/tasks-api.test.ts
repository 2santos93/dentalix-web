import { assigneeFromValue, assigneeLabel, assigneeValueOf, dueStateLabel, taskCountLabel } from './tasks-api';

describe('tasks-api (DX-201)', () => {
  it('el responsable: persona o rol, ida y vuelta por el selector', () => {
    expect(assigneeValueOf({ assigneeUserId: 'u1', assigneeRole: null })).toBe('user:u1');
    expect(assigneeValueOf({ assigneeUserId: null, assigneeRole: 'DENTIST' })).toBe('role:DENTIST');
    expect(assigneeFromValue('user:u1')).toEqual({ assigneeUserId: 'u1', assigneeRole: null });
    expect(assigneeFromValue('role:RECEPTION')).toEqual({ assigneeUserId: null, assigneeRole: 'RECEPTION' });
    expect(assigneeFromValue('')).toBeNull();
  });

  it('se lee la persona o «Rol (rol)»; una persona retirada no queda en blanco', () => {
    expect(assigneeLabel({ assigneeName: 'Dra. Carmen Rojas', assigneeRole: null })).toBe('Dra. Carmen Rojas');
    expect(assigneeLabel({ assigneeName: null, assigneeRole: 'DENTIST' })).toBe('Odontólogos (rol)');
    expect(assigneeLabel({ assigneeName: null, assigneeRole: null })).toBe('Persona retirada');
  });

  it('el contador de la cabecera, en palabras', () => {
    expect(taskCountLabel({ open: 0, overdue: 0 })).toBe('Sin tareas pendientes');
    expect(taskCountLabel({ open: 1, overdue: 0 })).toBe('1 tarea pendiente');
    expect(taskCountLabel({ open: 3, overdue: 1 })).toBe('3 tareas pendientes, 1 vencida');
    expect(taskCountLabel({ open: 4, overdue: 2 })).toBe('4 tareas pendientes, 2 vencidas');
  });

  it('vencida y de hoy se dicen; las demás, no', () => {
    expect(dueStateLabel('overdue')).toBe('Vencida');
    expect(dueStateLabel('today')).toBe('Vence hoy');
    expect(dueStateLabel('upcoming')).toBeNull();
    expect(dueStateLabel('none')).toBeNull();
  });
});
