import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api/client';
import {
  closeStaffTask,
  createStaffTask,
  getStaffTask,
  listStaffTaskAssignees,
  listStaffTasks,
  type StaffTask,
  type StaffTaskPage,
} from '@/lib/tasks/tasks-api';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';
import { tokenForRole } from '@/lib/test/data-consents';
import { TasksView, tasksViewCopy as copy } from './tasks-view';

const replace = jest.fn();
let search = new URLSearchParams();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  usePathname: () => '/tareas',
  useSearchParams: () => search,
}));
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/tasks/tasks-api', () => ({
  ...jest.requireActual('../../lib/tasks/tasks-api'),
  listStaffTasks: jest.fn(),
  listStaffTaskAssignees: jest.fn(),
  getStaffTask: jest.fn(),
  createStaffTask: jest.fn(),
  closeStaffTask: jest.fn(),
}));
const mockedList = jest.mocked(listStaffTasks);

const RECEPTION = tokenForRole('RECEPTION');

const task = (over: Partial<StaffTask> = {}): StaffTask => ({
  id: 't1',
  locationId: 'l1',
  locationName: 'Sede Chacao',
  title: 'Llamar con el resultado de la radiografía',
  assigneeUserId: null,
  assigneeName: null,
  assigneeRole: 'DENTIST',
  dueOn: '2027-02-17',
  dueState: 'overdue',
  priority: 'HIGH',
  patientId: 'p1',
  patientName: 'Luisa Fernández',
  appointmentId: 'a1',
  appointmentStart: '2027-02-18T14:00:00.000Z',
  status: 'OPEN',
  createdById: 'u-recep',
  createdByName: 'Ana Pérez',
  origin: 'STAFF',
  contactPhone: null,
  contactMessage: null,
  createdAt: '2027-02-16T14:00:00.000Z',
  doneAt: null,
  doneById: null,
  doneByName: null,
  suppressed: false,
  notesCount: 1,
  ...over,
});
const page = (items: StaffTask[], total = items.length): StaffTaskPage => ({ items, total, page: 1, pageSize: 25 });

describe('TasksView (DX-201)', () => {
  beforeEach(() => {
    search = new URLSearchParams();
    replace.mockReset();
    mockedList.mockReset();
    jest
      .mocked(listStaffTaskAssignees)
      .mockResolvedValue([{ userId: 'u-dr', fullName: 'Dra. Carmen Rojas', role: 'DENTIST' }]);
    jest.mocked(listLocations).mockResolvedValue([clinicLocation({ id: 'l1' })]);
  });

  it('«Mías» por defecto: pide las abiertas mías y pinta título, paciente, responsable, vencida y prioridad', async () => {
    mockedList.mockResolvedValue(page([task()]));
    render(<TasksView token={RECEPTION} />);
    const row = (await screen.findByText('Llamar con el resultado de la radiografía')).closest('tr')!;
    expect(mockedList).toHaveBeenCalledWith(RECEPTION, { page: 1, status: 'OPEN', mine: true });
    expect(within(row).getByText('Luisa Fernández · 1 nota')).toBeInTheDocument();
    expect(within(row).getByText('Odontólogos (rol)')).toBeInTheDocument();
    expect(within(row).getByText('Vencida')).toBeInTheDocument();
    expect(within(row).getByText('Prioridad alta')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Mías', selected: true })).toBeInTheDocument();
  });

  it('vacío: «No tienes tareas pendientes»', async () => {
    mockedList.mockResolvedValue(page([]));
    render(<TasksView token={RECEPTION} />);
    expect(await screen.findByText(copy.empty.mine.title)).toBeInTheDocument();
  });

  it('error con Reintentar, que vuelve a pedir', async () => {
    mockedList.mockRejectedValueOnce(new ApiError(500, 'Error')).mockResolvedValue(page([task()]));
    render(<TasksView token={RECEPTION} />);
    await userEvent.click(await screen.findByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByText('Llamar con el resultado de la radiografía')).toBeInTheDocument();
    expect(mockedList).toHaveBeenCalledTimes(2);
  });

  it('«Todas de la sede» filtra por responsable y vencimiento; «Completadas» pide las hechas', async () => {
    search = new URLSearchParams('vista=sede');
    mockedList.mockResolvedValue(page([task()]));
    const { rerender } = render(<TasksView token={RECEPTION} />);
    await screen.findByText('Llamar con el resultado de la radiografía');
    expect(mockedList).toHaveBeenLastCalledWith(RECEPTION, { page: 1, status: 'OPEN' });
    await userEvent.selectOptions(screen.getByLabelText(copy.filterAssignee), 'Dra. Carmen Rojas');
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith(RECEPTION, { page: 1, status: 'OPEN', assigneeUserId: 'u-dr' }),
    );
    await userEvent.selectOptions(screen.getByLabelText(copy.filterDue), 'Vencidas');
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith(RECEPTION, {
        page: 1,
        status: 'OPEN',
        due: 'overdue',
        assigneeUserId: 'u-dr',
      }),
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Completadas' }));
    expect(replace).toHaveBeenCalledWith('/tareas?vista=completadas', { scroll: false });
    search = new URLSearchParams('vista=completadas');
    rerender(<TasksView token={RECEPTION} />);
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith(RECEPTION, { page: 1, status: 'DONE', assigneeUserId: 'u-dr' }),
    );
  });

  it('el detalle: el hilo de notas y «Marcar como hecha», que relee la lista', async () => {
    mockedList.mockResolvedValue(page([task()]));
    jest.mocked(getStaffTask).mockResolvedValue({
      ...task(),
      notes: [
        {
          id: 'n1',
          body: 'Llamé, no contesta.',
          authorId: 'u-recep',
          authorName: 'Ana Pérez',
          createdAt: '2027-02-17T14:00:00.000Z',
        },
      ],
    });
    jest
      .mocked(closeStaffTask)
      .mockResolvedValue(task({ status: 'DONE', doneAt: '2027-02-17T15:00:00.000Z', doneById: 'u-dr' }));
    render(<TasksView token={RECEPTION} />);
    await userEvent.click(await screen.findByText('Llamar con el resultado de la radiografía'));
    const dialog = await screen.findByRole('dialog', { name: 'Llamar con el resultado de la radiografía' });
    expect(await within(dialog).findByText('Llamé, no contesta.')).toBeInTheDocument();
    expect(within(dialog).getByText(/no historia clínica/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Marcar como hecha' }));
    expect(closeStaffTask).toHaveBeenCalledWith(RECEPTION, 't1');
    expect(await within(dialog).findByText('Tarea cerrada.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Reabrir' })).toBeInTheDocument();
    await waitFor(() => expect(mockedList.mock.calls.length).toBeGreaterThan(1));
  });

  it('«Nueva tarea» a un rol, con el aviso de que no es historia clínica', async () => {
    mockedList.mockResolvedValue(page([]));
    jest.mocked(createStaffTask).mockResolvedValue(task());
    render(<TasksView token={RECEPTION} />);
    await userEvent.click(await screen.findByRole('button', { name: copy.newTask }));
    const dialog = await screen.findByRole('dialog', { name: 'Nueva tarea' });
    expect(within(dialog).getByText(/no escribas diagnósticos/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Crear tarea' }));
    expect(await within(dialog).findByText('Escribe qué hay que hacer.')).toBeInTheDocument();
    expect(within(dialog).getByText('Elige quién se encarga.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Qué hay que hacer'), 'Pedir autorización al seguro');
    await userEvent.selectOptions(within(dialog).getByLabelText('Responsable'), 'Recepción (cualquiera)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Crear tarea' }));
    await waitFor(() =>
      expect(createStaffTask).toHaveBeenCalledWith(RECEPTION, {
        title: 'Pedir autorización al seguro',
        assigneeUserId: null,
        assigneeRole: 'RECEPTION',
        dueOn: null,
        priority: 'NORMAL',
      }),
    );
    expect(await screen.findByText(copy.created)).toBeInTheDocument();
  });

  it('DX-575: la tarea del asistente dice quién la abrió, qué escribió y a qué WhatsApp contestar', async () => {
    const fromAssistant = task({
      title: 'Contestar por WhatsApp: pide hablar con recepción',
      patientId: null,
      patientName: null,
      createdById: null,
      createdByName: null,
      origin: 'WHATSAPP_ASSISTANT',
      contactPhone: '+584125550123',
      contactMessage: 'Quiero saber si atienden mañana',
    });
    mockedList.mockResolvedValue(page([fromAssistant]));
    jest.mocked(getStaffTask).mockResolvedValue({ ...fromAssistant, notes: [] });
    render(<TasksView token={RECEPTION} />);
    await userEvent.click(await screen.findByText(fromAssistant.title));
    const dialog = await screen.findByRole('dialog', { name: fromAssistant.title });
    expect(await within(dialog).findByText('Quiero saber si atienden mañana')).toBeInTheDocument();
    expect(within(dialog).getByText(/^Asistente de WhatsApp · /)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /Contestar por WhatsApp a \+584125550123/ })).toHaveAttribute(
      'href',
      'https://wa.me/584125550123',
    );
  });
});
