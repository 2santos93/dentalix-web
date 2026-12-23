import { listCatalogPriceHistory } from '@/lib/catalog/price-changes-api';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { clearSessionStore } from '@/lib/session/session-store';
import { tokenForRole } from '@/lib/test/data-consents';
import type userEvent from '@testing-library/user-event';
import { setupUser } from '@/lib/test/user';
import { CatalogView } from './catalog-view';
import {
  listCatalogDirectory,
  listCatalogItems,
  createCatalogItem,
  updateCatalogItem,
  type DentalCatalogItem,
} from '@/lib/odontogram/catalog-api';
import { Toaster } from '@/components/errors/toaster';
import { setActiveLocationId } from '@/lib/locations/location-store';
import { listLocations, type ClinicLocation } from '@/lib/locations/locations-api';
import { ApiError } from '@/lib/api/client';
import { tokenFor } from '@/lib/test/prescriptions';
import { clinicLocation } from '@/lib/test/locations';
import { listNoteTemplates } from '@/lib/clinical-notes/note-templates-api';
import { prophylaxisTemplate, resinTemplate } from '@/components/clinical-notes/fixtures';

// NOTE: jest.mock's string literal is not alias-rewritten by the SWC transform
// (only real import/require specifiers are) — use a relative path here, same
// convention as staff-view.test.tsx / agenda-view.test.tsx.
jest.mock('../../lib/odontogram/catalog-api', () => ({
  ...jest.requireActual('../../lib/odontogram/catalog-api'),
  listCatalogDirectory: jest.fn(),
  listCatalogItems: jest.fn(),
  createCatalogItem: jest.fn(),
  updateCatalogItem: jest.fn(),
}));

// DX-455: el formulario pide las plantillas de evolución al abrirse.
jest.mock('../../lib/clinical-notes/note-templates-api', () => ({
  ...jest.requireActual('../../lib/clinical-notes/note-templates-api'),
  listNoteTemplates: jest.fn(() => Promise.resolve([])),
}));
const mockedTemplates = listNoteTemplates as jest.MockedFunction<typeof listNoteTemplates>;

// Las sedes deciden la moneda base de la clínica (DX-063): una clínica con
// la moneda del fixture por defecto.
jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/catalog/price-changes-api', () => ({
  ...jest.requireActual('../../lib/catalog/price-changes-api'),
  listCatalogPriceHistory: jest.fn(),
}));
const mockedLocations = listLocations as jest.MockedFunction<typeof listLocations>;

// DX-560: los idiomas de los pacientes de la clínica (la descripción para el paciente).
jest.mock('../../lib/patients/patient-languages', () => ({
  ...jest.requireActual('../../lib/patients/patient-languages'),
  getPatientLanguages: jest.fn(() => Promise.resolve({ languages: ['es', 'en'] })),
}));

function clinicIn(country: ClinicLocation['country']): ClinicLocation[] {
  return [
    clinicLocation({
      id: 'l1',
      name: 'Principal',
      address: null,
      country,
      isActive: true,
      currency: country === 'ES' ? 'EUR' : 'VES',
      timeZone: country === 'ES' ? 'Europe/Madrid' : 'America/Caracas',
      locale: country === 'ES' ? 'es-ES' : 'es-VE',
      createdAt: '2026-01-01T00:00:00Z',
    }),
  ];
}

const mockedList = listCatalogDirectory as jest.MockedFunction<
  typeof listCatalogDirectory
>;
const mockedCreate = createCatalogItem as jest.MockedFunction<
  typeof createCatalogItem
>;
const mockedUpdate = updateCatalogItem as jest.MockedFunction<
  typeof updateCatalogItem
>;

const item1: DentalCatalogItem = {
  id: 'c1',
  tenantId: 't1',
  code: 'PROF',
  category: 'Preventiva',
  kind: 'PROCEDURE',
  labelEs: 'Profilaxis',
  labelEn: null,
  labelPt: null,
  color: '#0E7490',
  defaultPrice: 80000,
  active: true,
  createdAt: '2026-07-31T10:00:00.000Z',
  updatedAt: '2026-07-31T10:00:00.000Z',
};

/** Envuelve filas en la página que devuelve el endpoint de directorio. */
function page(items: DentalCatalogItem[], total = items.length, pageNum = 1) {
  return { items, total, page: pageNum, pageSize: 20 };
}

/** Los params de la ÚLTIMA llamada al API — lo que de verdad se le pidió al servidor. */
function lastParams() {
  return mockedList.mock.calls[mockedList.mock.calls.length - 1][1];
}

/** Abre el menú ⋯ de una fila y devuelve su contenido. */
async function openRowMenu(
  user: ReturnType<typeof userEvent.setup>,
  name: RegExp,
) {
  await user.click(screen.getByRole('button', { name }));
  return screen.findByRole('menu');
}

const ADMIN_TOKEN = tokenForRole('ADMIN');
const mockedHistory = jest.mocked(listCatalogPriceHistory);

describe('CatalogView', () => {
  beforeEach(() => {
    mockedList.mockReset();
    mockedCreate.mockReset();
    mockedUpdate.mockReset();
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    mockedTemplates.mockReset().mockResolvedValue([]);
    // La sede activa vive en localStorage y persiste entre tests del mismo
    // fichero: sin limpiarla, el aviso de alcance se filtra a los demás casos.
    window.localStorage.clear();
  });

  it.each(['DENTIST', 'ASSISTANT'] as const)('DX-064: %s lee el catálogo sin acciones de escritura', async (role) => {
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={tokenForRole(role)} initialItemId={item1.id} />);

    const table = await screen.findByRole('table', { name: /catálogo/i });
    expect(within(table).getByText(item1.labelEs)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Agregar ítem' })).not.toBeInTheDocument();
    // DX-205: «Actualizar precios» y el historial de precios son solo de ADMIN.
    expect(screen.queryByRole('button', { name: 'Actualizar precios' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /acciones de/i })).not.toBeInTheDocument();
    // Ni la fila ni `?item=` abren el formulario de edición.
    fireEvent.click(within(table).getByText(item1.labelEs));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('DX-064: ADMIN ve «Agregar ítem» y las acciones de la fila', async () => {
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });
    expect(screen.getByRole('button', { name: 'Agregar ítem' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actualizar precios' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /acciones de/i })).toBeInTheDocument();
  });

  it('DX-205: el menú de la fila abre el historial de precios del ítem', async () => {
    mockedList.mockResolvedValue(page([item1]));
    mockedHistory.mockResolvedValue([
      {
        id: 'h1',
        previousPrice: 40,
        newPrice: 42,
        batchId: 'b1',
        actorUserId: 'u1',
        actorName: 'Dra. Admin',
        createdAt: '2027-01-05T15:00:00.000Z',
      },
    ]);
    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });
    const menu = await openRowMenu(user, /acciones de/i);
    await user.click(within(menu).getByRole('menuitem', { name: 'Historial de precios' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`Historial de precios · ${item1.labelEs}`)).toBeInTheDocument();
    expect(await within(dialog).findByText('Dra. Admin')).toBeInTheDocument();
    expect(within(dialog).getByText('Actualización en bloque')).toBeInTheDocument();
    expect(mockedHistory).toHaveBeenCalledWith(ADMIN_TOKEN, item1.id);
  });

  it('pinta las filas de la página que devuelve el directorio', async () => {
    mockedList.mockResolvedValue(page([item1]));

    render(<CatalogView token={ADMIN_TOKEN} />);

    const table = await screen.findByRole('table', { name: /catálogo/i });
    expect(within(table).getByText('Profilaxis')).toBeInTheDocument();
    expect(within(table).getByText('PROF')).toBeInTheDocument();
    // La categoría acompaña al nombre en la misma celda, como línea secundaria.
    expect(within(table).getByText('Preventiva')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(2); // cabecera + 1 ítem
  });

  it('el tipo va solo en su columna; bajo el nombre, la categoría; el código en `t-id`', async () => {
    const caries: DentalCatalogItem = { ...item1, id: 'c2', code: 'DX-CARIES', kind: 'DIAGNOSIS', labelEs: 'Caries', category: 'Diagnóstico', defaultPrice: null };
    mockedList.mockResolvedValue(page([item1, caries]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    const row = within(table).getByRole('row', { name: /profilaxis/i });
    expect(within(row).getAllByText('Procedimiento')).toHaveLength(1);
    expect(within(row).getByText('PROF')).toHaveClass('t-id');
  });

  it('un procedimiento sin precio lo dice en warning; un diagnóstico sin precio no', async () => {
    const sinPrecio: DentalCatalogItem = { ...item1, id: 'c2', code: 'RES', labelEs: 'Resina', defaultPrice: null };
    const caries: DentalCatalogItem = { ...item1, id: 'c3', code: 'DX', kind: 'DIAGNOSIS', labelEs: 'Caries', defaultPrice: null };
    mockedList.mockResolvedValue(page([sinPrecio, caries]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    expect(within(within(table).getByRole('row', { name: /resina/i })).getByText('Sin precio')).toBeInTheDocument();
    const dx = within(table).getByRole('row', { name: /caries/i });
    expect(within(dx).queryByText('Sin precio')).not.toBeInTheDocument();
    expect(within(dx).getByText('—')).toBeInTheDocument();
  });

  it('solo los inactivos llevan chip de estado; los activos van limpios', async () => {
    const inactivo: DentalCatalogItem = { ...item1, id: 'c2', code: 'OLD', labelEs: 'Amalgama', active: false };
    mockedList.mockResolvedValue(page([item1, inactivo]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    expect(within(table).queryByText(/^activo$/i)).not.toBeInTheDocument();
    expect(within(within(table).getByRole('row', { name: /amalgama/i })).getByText('Inactivo')).toBeInTheDocument();
    expect(screen.getByLabelText(/filtrar por estado/i)).toHaveDisplayValue('Todos los estados');
  });

  it('tocar la fila abre el ítem en edición', async () => {
    const user = setupUser();
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    await user.click(within(table).getByRole('button', { name: /^profilaxis/i }));
    expect(await screen.findByRole('dialog', { name: 'Editar ítem' })).toBeInTheDocument();
  });

  it('en el teléfono cada ítem es una tarjeta de dos líneas, sin fila «ACCIONES»', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: true, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      mockedList.mockResolvedValue(page([item1]));
      render(<CatalogView token={ADMIN_TOKEN} />);
      const list = await screen.findByRole('list', { name: /catálogo/i });
      const card = within(list).getByRole('button', { name: /^profilaxis/i });
      expect(card).toHaveTextContent('Preventiva · Procedimiento');
      expect(card).not.toHaveTextContent('PROF');
      expect(within(list).queryByText(/^acciones$/i)).not.toBeInTheDocument();
      expect(within(list).getByRole('button', { name: 'Acciones de Profilaxis' })).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });

  it('pide la primera página al montar, sin filtros', async () => {
    mockedList.mockResolvedValue(page([item1]));

    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });

    expect(lastParams()).toEqual({ page: 1, pageSize: 20 });
  });

  it('crear un ítem manda el payload correcto y recarga', async () => {
    mockedList.mockResolvedValueOnce(page([], 0));
    mockedCreate.mockResolvedValue(item1);
    mockedList.mockResolvedValueOnce(page([item1]));

    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);

    await screen.findByText(/el catálogo todavía está vacío/i);

    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    await user.type(screen.getByLabelText(/^nombre$/i), 'Profilaxis');
    await user.type(screen.getByLabelText(/^código$/i), 'PROF');
    await user.type(screen.getByLabelText(/precio por defecto/i), '80000');

    await user.click(screen.getByRole('button', { name: /^crear$/i }));

    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(ADMIN_TOKEN, {
        code: 'PROF',
        kind: 'PROCEDURE',
        labelEs: 'Profilaxis',
        color: '#0E7490',
        allowDiscount: true,
        requiresPostOpCheck: false,
        defaultPrice: 80000,
      }),
    );
    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Profilaxis')).toBeInTheDocument();
  });

  // «Tipo» era el único campo del formulario sin texto de ayuda, y es el que
  // decide dónde acaba el ítem: elegir mal no da error, simplemente el ítem no
  // aparece nunca donde se le espera. La ayuda no es adorno, es la única señal.
  it('el campo Tipo explica cuál elegir, y el desplegable da ejemplos', async () => {
    mockedList.mockResolvedValue(page([], 0));
    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByText(/el catálogo todavía está vacío/i);

    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));

    expect(
      screen.getByText(/solo los procedimientos entran en un plan/i),
    ).toBeInTheDocument();
    // Los ejemplos van en las opciones del formulario, no en el filtro de la
    // barra: es aquí donde hay que elegir sin conocer la distinción.
    expect(
      within(screen.getByLabelText(/^tipo$/i)).getByRole('option', {
        name: /procedimiento \(resina/i,
      }),
    ).toBeInTheDocument();
  });

  it('elegir «Diagnóstico» manda kind DIAGNOSIS, no el PROCEDURE por defecto', async () => {
    mockedList.mockResolvedValueOnce(page([], 0));
    mockedCreate.mockResolvedValue({ ...item1, kind: 'DIAGNOSIS' });
    mockedList.mockResolvedValueOnce(page([{ ...item1, kind: 'DIAGNOSIS' }]));

    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByText(/el catálogo todavía está vacío/i);

    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    await user.type(screen.getByLabelText(/^nombre$/i), 'Caries dental');
    // DX-105-bis: «Admite descuentos» solo existe para los procedimientos.
    expect(screen.getByLabelText('Admite descuentos')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/^tipo$/i), 'DIAGNOSIS');
    expect(screen.queryByLabelText('Admite descuentos')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/^código$/i), 'DX-CARIES');

    await user.click(screen.getByRole('button', { name: /^crear$/i }));

    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(ADMIN_TOKEN, {
        code: 'DX-CARIES',
        kind: 'DIAGNOSIS',
        labelEs: 'Caries dental',
        color: '#0E7490',
      }),
    );
  });

  it('«Editar» vive en el menú ⋯, abre el modal relleno y hace PATCH', async () => {
    mockedList.mockResolvedValueOnce(page([item1]));
    mockedUpdate.mockResolvedValue({ ...item1, labelEs: 'Profilaxis dental' });
    mockedList.mockResolvedValueOnce(
      page([{ ...item1, labelEs: 'Profilaxis dental' }]),
    );

    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });

    const menu = await openRowMenu(user, /acciones de profilaxis/i);
    await user.click(within(menu).getByRole('menuitem', { name: /editar/i }));

    const nameInput = screen.getByLabelText(/^nombre$/i);
    expect(nameInput).toHaveValue('Profilaxis');
    await user.clear(nameInput);
    await user.type(nameInput, 'Profilaxis dental');
    await user.click(screen.getByRole('button', { name: /^guardar$/i }));

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(ADMIN_TOKEN, 'c1', {
        code: 'PROF',
        kind: 'PROCEDURE',
        labelEs: 'Profilaxis dental',
        color: '#0E7490',
        allowDiscount: true,
        requiresPostOpCheck: false,
        defaultPrice: 80000,
        category: 'Preventiva',
      }),
    );
    expect(await screen.findByText('Profilaxis dental')).toBeInTheDocument();
  });

  // Revisión DX-241: un precio de catálogo en VES con céntimos (la API lo
  // guarda en Decimal(12,2)) se edita sin tocar el precio y se guarda tal cual.
  it('DX-241: editar un ítem con precio en VES con céntimos guarda sin tocar el precio', async () => {
    const withCents = { ...item1, defaultPrice: 150000.5 };
    mockedList.mockResolvedValueOnce(page([withCents]));
    mockedUpdate.mockResolvedValue({ ...withCents, labelEs: 'Profilaxis dental' });
    mockedList.mockResolvedValueOnce(page([{ ...withCents, labelEs: 'Profilaxis dental' }]));

    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await waitFor(() => expect(screen.getByText('VES 150.000,50')).toBeInTheDocument());

    const menu = await openRowMenu(user, /acciones de profilaxis/i);
    await user.click(within(menu).getByRole('menuitem', { name: /editar/i }));
    const nameInput = screen.getByLabelText(/^nombre$/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Profilaxis dental');
    await user.click(screen.getByRole('button', { name: /^guardar$/i }));

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(ADMIN_TOKEN, 'c1', expect.objectContaining({ defaultPrice: 150000.5 })),
    );
  });

  it('«Desactivar» hace PATCH { active: false } y la fila pasa a ofrecer «Activar»', async () => {
    mockedList.mockResolvedValueOnce(page([item1]));
    mockedUpdate.mockResolvedValue({ ...item1, active: false });
    mockedList.mockResolvedValueOnce(page([{ ...item1, active: false }]));

    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });

    const menu = await openRowMenu(user, /acciones de profilaxis/i);
    await user.click(
      within(menu).getByRole('menuitem', { name: /desactivar/i }),
    );

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(ADMIN_TOKEN, 'c1', { active: false }),
    );
    expect(await screen.findByText('Inactivo')).toBeInTheDocument();

    const reopened = await openRowMenu(user, /acciones de profilaxis/i);
    expect(
      within(reopened).getByRole('menuitem', { name: /activar/i }),
    ).toBeInTheDocument();
  });

  it('un fallo al desactivar sale como toast con reintento, no como banner (escalón 3)', async () => {
    const { ApiError } = jest.requireActual('../../lib/api/client');
    mockedList.mockResolvedValue(page([item1]));
    mockedUpdate.mockRejectedValueOnce(new ApiError(500, 'Error del servidor'));
    mockedUpdate.mockResolvedValueOnce({ ...item1, active: false });

    const user = setupUser();
    render(
      <>
        <Toaster />
        <CatalogView token={ADMIN_TOKEN} />
      </>,
    );
    await screen.findByRole('table', { name: /catálogo/i });

    const menu = await openRowMenu(user, /acciones de profilaxis/i);
    await user.click(
      within(menu).getByRole('menuitem', { name: /desactivar/i }),
    );

    expect(await screen.findByText('No pudimos cambiar el estado del ítem.')).toBeInTheDocument();
    // Ningún banner compite con el toast por el mismo fallo: la tabla sigue
    // siendo correcta y no se toca.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /reintentar/i }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(2));
  });

  it('muestra el error del backend tal cual cuando falla la edición', async () => {
    const { ApiError } = jest.requireActual('../../lib/api/client');
    mockedList.mockResolvedValueOnce(page([item1]));
    mockedUpdate.mockRejectedValue(new ApiError(409, 'El código ya existe'));

    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });

    const menu = await openRowMenu(user, /acciones de profilaxis/i);
    await user.click(within(menu).getByRole('menuitem', { name: /editar/i }));
    await user.click(screen.getByRole('button', { name: /^guardar$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El código ya existe',
    );
  });

  describe('búsqueda y filtros (en servidor)', () => {
    it('teclear manda la búsqueda al servidor, recortada y una sola vez', async () => {
      mockedList.mockResolvedValue(page([item1]));
      const user = setupUser();
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      const callsBefore = mockedList.mock.calls.length;
      await user.type(
        screen.getByLabelText(/buscar por nombre/i),
        '  resina  ',
      );

      await waitFor(() =>
        expect(lastParams()).toMatchObject({ query: 'resina' }),
      );
      // Un debounce, no una petición por tecla: 10 caracteres, 1 llamada más.
      expect(mockedList.mock.calls.length).toBe(callsBefore + 1);
    });

    it('el filtro de tipo viaja como `kind`', async () => {
      mockedList.mockResolvedValue(page([item1]));
      const user = setupUser();
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      await user.selectOptions(
        screen.getByLabelText(/filtrar por tipo/i),
        'DIAGNOSIS',
      );

      await waitFor(() =>
        expect(lastParams()).toMatchObject({ kind: 'DIAGNOSIS' }),
      );
    });

    it('«Solo activos» viaja como activeOnly=true y «Solo inactivos» como false', async () => {
      mockedList.mockResolvedValue(page([item1]));
      const user = setupUser();
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      const select = screen.getByLabelText(/filtrar por estado/i);
      await user.selectOptions(select, 'ACTIVE');
      await waitFor(() =>
        expect(lastParams()).toMatchObject({ activeOnly: true }),
      );

      await user.selectOptions(select, 'INACTIVE');
      await waitFor(() =>
        expect(lastParams()).toMatchObject({ activeOnly: false }),
      );
    });

    it('cambiar de filtro devuelve a la página 1', async () => {
      mockedList.mockResolvedValue(page([item1], 60, 1));
      const user = setupUser();
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      await user.click(screen.getByRole('button', { name: /siguiente/i }));
      await waitFor(() => expect(lastParams()).toMatchObject({ page: 2 }));

      await user.selectOptions(
        screen.getByLabelText(/filtrar por tipo/i),
        'DIAGNOSIS',
      );

      // Sin esto la tabla se quedaría en la página 3 de un resultado que ahora
      // tiene una sola, y aparecería vacía sin motivo aparente.
      await waitFor(() => expect(lastParams()).toMatchObject({ page: 1 }));
    });

    it('sin resultados ofrece limpiar los filtros; el catálogo vacío no', async () => {
      mockedList.mockResolvedValueOnce(page([item1]));
      const user = setupUser();
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      mockedList.mockResolvedValue(page([], 0));
      await user.type(screen.getByLabelText(/buscar por nombre/i), 'zzz');

      expect(
        await screen.findByText(/ningún ítem coincide/i),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /limpiar filtros/i }),
      ).toBeInTheDocument();
    });

    it('el catálogo vacío de verdad enseña el mensaje de bienvenida, no el de "sin coincidencias"', async () => {
      mockedList.mockResolvedValue(page([], 0));
      render(<CatalogView token={ADMIN_TOKEN} />);

      expect(
        await screen.findByText(/el catálogo todavía está vacío/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/ningún ítem coincide/i),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /limpiar filtros/i }),
      ).not.toBeInTheDocument();
    });

    it('el conteo dice cuántos hay, y se anuncia', async () => {
      mockedList.mockResolvedValue(page([item1], 137));
      render(<CatalogView token={ADMIN_TOKEN} />);

      // Por texto y no por `role="status"`: el esqueleto de carga también lo
      // lleva, así que buscar por rol encontraría ese primero.
      const count = await screen.findByText('137 ítems');
      expect(count).toHaveAttribute('aria-live', 'polite');
    });
  });

  describe('paginación', () => {
    it('no pinta controles cuando todo cabe en una página', async () => {
      mockedList.mockResolvedValue(page([item1], 1));
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      expect(
        screen.queryByRole('navigation', { name: /paginación/i }),
      ).not.toBeInTheDocument();
    });

    it('«Siguiente» pide la página 2 al servidor', async () => {
      mockedList.mockResolvedValue(page([item1], 45, 1));
      const user = setupUser();
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      expect(screen.getByText('1–20 de 45')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /siguiente/i }));

      await waitFor(() => expect(lastParams()).toMatchObject({ page: 2 }));
    });

    it('el debounce del buscador no devuelve a la página 1 si no se tecleó nada', async () => {
      mockedList.mockResolvedValue(page([item1], 45, 1));
      const user = setupUser();
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      await user.click(screen.getByRole('button', { name: /siguiente/i }));
      await waitFor(() => expect(lastParams()).toMatchObject({ page: 2 }));

      // Se deja vencer el debounce del montaje (300 ms): con el buscador sin
      // tocar no hay búsqueda nueva, así que la página debe seguir en la 2.
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(lastParams()).toMatchObject({ page: 2 });
    });
  });

  describe('alcance del selector de sede', () => {
    it('con una sede activa avisa de que el catálogo es de toda la clínica', async () => {
      setActiveLocationId('sede-norte');
      mockedList.mockResolvedValue(page([item1]));

      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      expect(await screen.findByText(/de toda la clínica/i)).toBeInTheDocument();
    });

    it('en «Todas las sedes» no aparece el aviso', async () => {
      setActiveLocationId(null);
      mockedList.mockResolvedValue(page([item1]));

      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('table', { name: /catálogo/i });

      expect(screen.queryByText(/de toda la clínica/i)).not.toBeInTheDocument();
    });
  });

  // DX-063 / FE-014: los precios iban siempre en USD («US$») aunque la clínica
  // cobre en otra moneda.
  it('formatea los precios en la moneda base de la clínica (USD en Venezuela), no en USD', async () => {
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    await waitFor(() => expect(within(table).getByText('VES 80.000,00')).toBeInTheDocument());
    expect(within(table).queryByText(/US\$|USD/)).not.toBeInTheDocument();
  });

  it('una clínica en España ve los precios en euros', async () => {
    mockedLocations.mockResolvedValue(clinicIn('ES'));
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    await waitFor(() => expect(within(table).getByText('80.000,00 EUR')).toBeInTheDocument());
  });

  it('una clínica con sedes en Venezuela y España pinta el importe sin moneda, elija la sede que elija', async () => {
    mockedLocations.mockResolvedValue([
      ...clinicIn('VE'),
      clinicLocation({
        id: 'l2',
        name: 'Madrid',
        address: null,
        country: 'ES',
        isActive: true,
        currency: 'EUR',
        timeZone: 'Europe/Madrid',
        locale: 'es-ES',
        createdAt: '2026-01-01T00:00:00Z',
      }),
    ]);
    setActiveLocationId('l2');
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    await waitFor(() => expect(mockedLocations).toHaveBeenCalled());
    await waitFor(() => expect(within(table).getByText('80.000,00')).toBeInTheDocument());
    expect(within(table).queryByText(/€|EUR|VES|US\$|USD/)).not.toBeInTheDocument();
  });

  describe('DX-502-ter: la moneda del catálogo viene de la API', () => {
    const mixedSedes = () => [
      ...clinicIn('VE'),
      clinicLocation({
        id: 'l2',
        name: 'Madrid',
        address: null,
        country: 'ES',
        isActive: true,
        currency: 'EUR',
        timeZone: 'Europe/Madrid',
        locale: 'es-ES',
        createdAt: '2026-01-01T00:00:00Z',
      }),
    ];

    it.each(['ADMIN', 'DENTIST', 'ASSISTANT'] as const)(
      '%s ve los precios en la moneda fijada aunque las sedes usen monedas distintas',
      async (role) => {
        mockedLocations.mockResolvedValue(mixedSedes());
        mockedList.mockResolvedValue({ ...page([item1]), catalogCurrency: 'USD' });
        render(<CatalogView token={tokenForRole(role)} />);
        const table = await screen.findByRole('table', { name: /catálogo/i });
        await waitFor(() => expect(within(table).getByText(/80[.,]000[.,]00/)).toBeInTheDocument());
        expect(within(table).getByText(/US\$|USD/)).toBeInTheDocument();
        expect(within(table).queryByText(/€|EUR|VES/)).not.toBeInTheDocument();
      },
    );

    it('la moneda de la API manda sobre la de las sedes', async () => {
      mockedList.mockResolvedValue({ ...page([item1]), catalogCurrency: 'USD' });
      render(<CatalogView token={ADMIN_TOKEN} />);
      const table = await screen.findByRole('table', { name: /catálogo/i });
      await waitFor(() => expect(within(table).getByText(/US\$|USD/)).toBeInTheDocument());
      expect(within(table).queryByText(/VES/)).not.toBeInTheDocument();
    });

    it('con la página vacía también la conoce (el alta de un ítem nuevo)', async () => {
      mockedLocations.mockResolvedValue(mixedSedes());
      mockedList.mockResolvedValue({ ...page([], 0), catalogCurrency: 'USD' });
      render(<CatalogView token={ADMIN_TOKEN} />);
      await screen.findByRole('button', { name: 'Agregar ítem' });
      await waitFor(() => expect(mockedList).toHaveBeenCalled());
      const user = setupUser();
      await user.click(screen.getByRole('button', { name: 'Agregar ítem' }));
      await user.type(await screen.findByLabelText(/^Precio/), '100');
      // La vista previa del importe lleva la moneda del catálogo, no «sin moneda».
      expect(await screen.findByText(/US\$|USD/)).toBeInTheDocument();
    });

    it('si la API no la sabe (null), el importe va sin moneda', async () => {
      mockedLocations.mockResolvedValue(mixedSedes());
      mockedList.mockResolvedValue({ ...page([item1]), catalogCurrency: null });
      render(<CatalogView token={ADMIN_TOKEN} />);
      const table = await screen.findByRole('table', { name: /catálogo/i });
      await waitFor(() => expect(within(table).getByText('80.000,00')).toBeInTheDocument());
      expect(within(table).queryByText(/€|EUR|VES|US\$|USD/)).not.toBeInTheDocument();
    });
  });

  it('sin sedes cargadas el importe sale «—» y un aviso, nunca en USD ni con otro formato', async () => {
    mockedLocations.mockRejectedValue(new TypeError('Failed to fetch'));
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    await waitFor(() => expect(within(table).getAllByText('—').length).toBeGreaterThan(0));
    expect(within(table).queryByText(/80[.,]000/)).not.toBeInTheDocument();
    expect(within(table).queryByText(/US\$|USD/)).not.toBeInTheDocument();
  });

  it('JPY location shows JPY without decimals', async () => {
    // País VE a propósito: la moneda sale de la sede, nunca del país.
    mockedLocations.mockResolvedValue([clinicLocation({ id: 'l1', country: 'VE', currency: 'JPY' })]);
    mockedList.mockResolvedValue(page([{ ...item1, defaultPrice: 8000 }]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    await waitFor(() => expect(within(table).getByText(/^JPY\s8\.000$/)).toBeInTheDocument());
    expect(within(table).queryByText(/VES|,00/)).not.toBeInTheDocument();
  });

  it('location without currency shows SedeConfigError and never VES', async () => {
    const user = setupUser();
    mockedLocations.mockResolvedValue([clinicLocation({ id: 'l1', country: 'VE', currency: null })]);
    mockedList.mockResolvedValue(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    expect(
      await screen.findByText(
        'No se pudo saber la moneda de la sede. Vuelve a intentarlo o revisa la sede en Ajustes → Sedes.',
      ),
    ).toBeInTheDocument();
    expect(within(table).getByText('80.000,00')).toBeInTheDocument();
    expect(within(table).queryByText(/VES|US\$|USD/)).not.toBeInTheDocument();

    mockedLocations.mockResolvedValue([clinicLocation({ id: 'l1', currency: 'EUR' })]);
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(within(table).getByText('EUR 80.000,00')).toBeInTheDocument());
  });

  it('el precio sale con el formato de la sede: Berlín (de-DE) «80.000,00 EUR», Miami (en-US) «USD 80,000.00» (DX-354b)', async () => {
    mockedLocations.mockResolvedValue([clinicLocation({ id: 'l1', currency: 'EUR', locale: 'de-DE', hourCycle: 'h23', timeZone: 'Europe/Berlin' })]);
    mockedList.mockResolvedValue(page([item1]));
    const first = render(<CatalogView token={ADMIN_TOKEN} />);
    await waitFor(() => expect(within(first.container).getAllByText('80.000,00 EUR').length).toBeGreaterThan(0));
    first.unmount();
    clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente
    mockedLocations.mockResolvedValue([clinicLocation({ id: 'l1', currency: 'USD', locale: 'en-US', hourCycle: 'h12', timeZone: 'America/New_York' })]);
    const second = render(<CatalogView token={ADMIN_TOKEN} />);
    await waitFor(() => expect(within(second.container).getAllByText('USD 80,000.00').length).toBeGreaterThan(0));
  });

  // DX-063: un 500 de la API no llega a la pantalla como «Internal server error».
  it('un 500 al cargar muestra texto en español con reintento', async () => {
    const user = setupUser();
    mockedList
      .mockRejectedValueOnce(new ApiError(500, 'Internal server error'))
      .mockResolvedValueOnce(page([item1]));
    render(<CatalogView token={ADMIN_TOKEN} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar el catálogo.');
    expect(alert).not.toHaveTextContent(/internal server error/i);
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('table', { name: /catálogo/i })).toBeInTheDocument();
  });
});

// DX-320 (decisión D4): el catálogo se identifica por su código interno; no
// hay código de procedimiento ni ningún «código externo» del procedimiento.
describe('CatalogView · sin código externo (DX-320)', () => {
  const admin = tokenFor('ADMIN', 'u-admin');

  beforeEach(() => {
    mockedList.mockReset().mockResolvedValue(page([item1]));
    mockedUpdate.mockReset().mockResolvedValue(item1);
    mockedCreate.mockReset().mockResolvedValue(item1);
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    (listCatalogItems as jest.Mock).mockReset().mockResolvedValue([item1]);
    window.localStorage.clear();
  });

  it('la tabla no tiene columna de código externo', async () => {
    render(<CatalogView token={admin} />);
    const table = await screen.findByRole('table', { name: /catálogo/i });
    expect(within(table).queryByRole('columnheader', { name: /CU[P]S/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/CU[P]S/i)).not.toBeInTheDocument();
  });

  it('el formulario de edición no pide ningún código externo, y no lo envía', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} initialItemId="c1" />);
    const dialog = await screen.findByRole('dialog', { name: 'Editar ítem' });
    expect(within(dialog).queryByLabelText(/CU[P]S/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/código externo/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/CU[P]S/i)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0][2]).not.toHaveProperty('cupsCode');
  });

  it('el alta no pide código externo', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    expect(screen.queryByLabelText(/CU[P]S/i)).not.toBeInTheDocument();
  });
});

describe('CatalogView · admite descuentos (DX-105)', () => {
  const admin = tokenFor('ADMIN', 'u-admin');

  beforeEach(() => {
    mockedList.mockReset().mockResolvedValue(page([item1]));
    mockedUpdate.mockReset().mockResolvedValue(item1);
    mockedCreate.mockReset().mockResolvedValue(item1);
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    (listCatalogItems as jest.Mock).mockReset().mockResolvedValue([item1]);
    window.localStorage.clear();
  });

  it('un ítem nuevo nace con «Admite descuentos» marcada y lo envía', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    const box = await screen.findByRole('checkbox', { name: 'Admite descuentos' });
    expect(box).toBeChecked();
    await user.type(screen.getByLabelText('Nombre'), 'Resina');
    await user.type(screen.getByLabelText('Código'), 'RES');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(admin, expect.objectContaining({ allowDiscount: true })),
    );
  });

  it('al editar muestra el valor del ítem y guarda el cambio', async () => {
    const user = setupUser();
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, allowDiscount: false }]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    const box = await screen.findByRole('checkbox', { name: 'Admite descuentos' });
    expect(box).not.toBeChecked();
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(admin, 'c1', expect.objectContaining({ allowDiscount: true })),
    );
  });

  it('un ítem sin el campo (respuesta antigua) se trata como que admite descuentos', async () => {
    render(<CatalogView token={admin} initialItemId="c1" />);
    expect(await screen.findByRole('checkbox', { name: 'Admite descuentos' })).toBeChecked();
  });
});

describe('CatalogView · control postoperatorio (DX-566)', () => {
  const admin = tokenFor('ADMIN', 'u-admin');

  beforeEach(() => {
    mockedList.mockReset().mockResolvedValue(page([item1]));
    mockedUpdate.mockReset().mockResolvedValue(item1);
    mockedCreate.mockReset().mockResolvedValue(item1);
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    (listCatalogItems as jest.Mock).mockReset().mockResolvedValue([item1]);
    window.localStorage.clear();
  });

  it('marcada, pide los días (1 por defecto) y los manda; sin marcar no hay campo de días', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    const box = await screen.findByRole('checkbox', { name: 'Pide control postoperatorio' });
    expect(box).not.toBeChecked();
    expect(screen.queryByLabelText('Días después')).not.toBeInTheDocument();
    await user.click(box);
    const days = screen.getByLabelText('Días después');
    expect(days).toHaveValue(1);
    await user.clear(days);
    await user.type(days, '3');
    await user.type(screen.getByLabelText('Nombre'), 'Extracción simple');
    await user.type(screen.getByLabelText('Código'), 'EXO');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(
        admin,
        expect.objectContaining({ requiresPostOpCheck: true, postOpCheckAfterDays: 3 }),
      ),
    );
  });

  it('fuera de 1–30 no guarda y avisa junto al campo', async () => {
    const user = setupUser();
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, requiresPostOpCheck: true, postOpCheckAfterDays: 2 }]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    const days = await screen.findByLabelText('Días después');
    expect(days).toHaveValue(2);
    await user.clear(days);
    await user.type(days, '31');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Escribe un número de días entre 1 y 30.')).toBeInTheDocument();
    expect(days).toHaveAttribute('aria-invalid', 'true');
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('el 400 de la API sobre los días va junto al campo de días', async () => {
    const user = setupUser();
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, requiresPostOpCheck: true, postOpCheckAfterDays: 2 }]);
    mockedUpdate.mockRejectedValue(new ApiError(400, 'Los días del control postoperatorio van de 1 a 30.'));
    render(<CatalogView token={admin} initialItemId="c1" />);
    await screen.findByLabelText('Días después');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    const error = await screen.findByText('Los días del control postoperatorio van de 1 a 30.');
    expect(screen.getByLabelText('Días después')).toHaveAttribute('aria-describedby', expect.stringContaining(error.id));
  });

  it('desmarcada no manda los días; un diagnóstico no ofrece la casilla ni la manda', async () => {
    const user = setupUser();
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, requiresPostOpCheck: true, postOpCheckAfterDays: 2 }]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    const box = await screen.findByRole('checkbox', { name: 'Pide control postoperatorio' });
    expect(box).toBeChecked();
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled());
    const patch = mockedUpdate.mock.calls[0][2];
    expect(patch).toEqual(expect.objectContaining({ requiresPostOpCheck: false }));
    expect(patch).not.toHaveProperty('postOpCheckAfterDays');
  });
});

describe('CatalogView · duración del procedimiento (DX-283-bis)', () => {
  const admin = tokenFor('ADMIN', 'u-admin');

  beforeEach(() => {
    mockedList.mockReset().mockResolvedValue(page([item1]));
    mockedUpdate.mockReset().mockResolvedValue(item1);
    mockedCreate.mockReset().mockResolvedValue(item1);
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    (listCatalogItems as jest.Mock).mockReset().mockResolvedValue([item1]);
    window.localStorage.clear();
  });

  it('«Duración (min)» es opcional: vacía no se manda; escrita, sí', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    const duration = await screen.findByLabelText('Duración (min)');
    expect(duration).toHaveValue(null);
    await user.type(screen.getByLabelText('Nombre'), 'Endodoncia molar');
    await user.type(screen.getByLabelText('Código'), 'ENDO');
    await user.type(duration, '90');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(admin, expect.objectContaining({ durationMinutes: 90 })),
    );
  });

  it('sin escribirla, el alta no la manda', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    await user.type(await screen.findByLabelText('Nombre'), 'Limpieza');
    await user.type(screen.getByLabelText('Código'), 'LIMP');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(mockedCreate.mock.calls[0][1]).not.toHaveProperty('durationMinutes');
  });

  it('al editar muestra la guardada; vaciarla la quita con null; sin tocarla no se manda', async () => {
    const user = setupUser();
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, durationMinutes: 45 }]);
    const { unmount } = render(<CatalogView token={admin} initialItemId="c1" />);
    const duration = await screen.findByLabelText('Duración (min)');
    expect(duration).toHaveValue(45);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0][2]).not.toHaveProperty('durationMinutes');
    unmount();

    render(<CatalogView token={admin} initialItemId="c1" />);
    const again = await screen.findByLabelText('Duración (min)');
    await user.clear(again);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(2));
    expect(mockedUpdate.mock.calls[1][2]).toEqual(expect.objectContaining({ durationMinutes: null }));
  });

  it.each(['7', '0', '485'])('«%s» no guarda y avisa junto al campo', async (value) => {
    const user = setupUser();
    render(<CatalogView token={admin} initialItemId="c1" />);
    const duration = await screen.findByLabelText('Duración (min)');
    await user.type(duration, value);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Escribe un múltiplo de 5 entre 5 y 480, o déjalo vacío.')).toBeInTheDocument();
    expect(duration).toHaveAttribute('aria-invalid', 'true');
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('el 400 de la API sobre la duración va junto a su campo', async () => {
    const user = setupUser();
    mockedUpdate.mockRejectedValue(new ApiError(400, 'La duración debe ser un múltiplo de 5 entre 5 y 480 minutos.'));
    render(<CatalogView token={admin} initialItemId="c1" />);
    const duration = await screen.findByLabelText('Duración (min)');
    await user.type(duration, '60');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    const error = await screen.findByText('La duración debe ser un múltiplo de 5 entre 5 y 480 minutos.');
    expect(duration).toHaveAttribute('aria-describedby', expect.stringContaining(error.id));
  });

  it('un diagnóstico no ofrece duración', async () => {
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, kind: 'DIAGNOSIS' }]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    await screen.findByRole('dialog');
    expect(screen.queryByLabelText('Duración (min)')).not.toBeInTheDocument();
  });
});

describe('CatalogView · garantía del procedimiento (DX-217)', () => {
  const admin = tokenFor('ADMIN', 'u-admin');
  const withWarranty = { ...item1, warrantyMonths: 12, warrantyConditions: 'Con controles al día.' };

  beforeEach(() => {
    mockedList.mockReset().mockResolvedValue(page([item1]));
    mockedUpdate.mockReset().mockResolvedValue(item1);
    mockedCreate.mockReset().mockResolvedValue(item1);
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    (listCatalogItems as jest.Mock).mockReset().mockResolvedValue([withWarranty]);
    window.localStorage.clear();
  });

  it('en el alta es opcional; con meses se piden también las condiciones', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    await user.type(await screen.findByLabelText('Nombre'), 'Resina');
    await user.type(screen.getByLabelText('Código'), 'RES-2');
    expect(screen.queryByLabelText('Condiciones de la garantía')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Garantía (meses)'), '24');
    await user.type(screen.getByLabelText('Condiciones de la garantía'), 'Sin bruxismo.');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(
        admin,
        expect.objectContaining({ warrantyMonths: 24, warrantyConditions: 'Sin bruxismo.' }),
      ),
    );
  });

  it('al editar, sin tocarla no se manda; vaciarla quita los meses y las condiciones', async () => {
    const user = setupUser();
    const { unmount } = render(<CatalogView token={admin} initialItemId="c1" />);
    expect(await screen.findByLabelText('Garantía (meses)')).toHaveValue(12);
    expect(screen.getByLabelText('Condiciones de la garantía')).toHaveValue('Con controles al día.');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0][2]).not.toHaveProperty('warrantyMonths');
    expect(mockedUpdate.mock.calls[0][2]).not.toHaveProperty('warrantyConditions');
    unmount();

    render(<CatalogView token={admin} initialItemId="c1" />);
    await user.clear(await screen.findByLabelText('Garantía (meses)'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(2));
    expect(mockedUpdate.mock.calls[1][2]).toEqual(
      expect.objectContaining({ warrantyMonths: null, warrantyConditions: null }),
    );
  });

  it.each(['121', '1.5', '-1'])('«%s» no guarda y avisa junto al campo', async (value) => {
    const user = setupUser();
    render(<CatalogView token={admin} initialItemId="c1" />);
    const months = await screen.findByLabelText('Garantía (meses)');
    await user.clear(months);
    await user.type(months, value);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText('Escribe un número entero de meses entre 0 y 120, o déjalo vacío.'),
    ).toBeInTheDocument();
    expect(months).toHaveFocus();
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('un diagnóstico no ofrece garantía', async () => {
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, kind: 'DIAGNOSIS' }]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    await screen.findByRole('dialog');
    expect(screen.queryByLabelText('Garantía (meses)')).not.toBeInTheDocument();
  });
});

describe('CatalogView · plantilla de evolución del procedimiento (DX-455)', () => {
  const inactiveResin = { ...resinTemplate, active: false };

  beforeEach(() => {
    mockedList.mockReset();
    mockedUpdate.mockReset().mockResolvedValue(item1);
    mockedCreate.mockReset();
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    mockedTemplates.mockReset();
    window.localStorage.clear();
  });

  async function openEditOf(item: DentalCatalogItem) {
    mockedList.mockResolvedValue(page([item]));
    const user = setupUser();
    render(<CatalogView token={ADMIN_TOKEN} />);
    await screen.findByRole('table', { name: /catálogo/i });
    const menu = await openRowMenu(user, /acciones de profilaxis/i);
    await user.click(within(menu).getByRole('menuitem', { name: /editar/i }));
    return user;
  }

  it('ofrece las activas y «Sin plantilla», y guarda el vínculo elegido', async () => {
    mockedTemplates.mockResolvedValue([resinTemplate, prophylaxisTemplate, { ...resinTemplate, id: 'x', name: 'Vieja', active: false }]);
    const user = await openEditOf(item1);
    const select = await screen.findByRole('combobox', { name: 'Plantilla de evolución' });
    expect(mockedTemplates).toHaveBeenCalledWith(ADMIN_TOKEN, { includeInactive: true });
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Sin plantilla', 'Profilaxis', 'Resina']);
    await user.selectOptions(select, 'tpl-resina');
    await user.click(screen.getByRole('button', { name: /^guardar$/i }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(
        ADMIN_TOKEN,
        'c1',
        expect.objectContaining({ clinicalNoteTemplateId: 'tpl-resina' }),
      ),
    );
  });

  it('sin tocar la plantilla no la manda; «Sin plantilla» la desliga con null', async () => {
    mockedTemplates.mockResolvedValue([resinTemplate]);
    const linked = { ...item1, clinicalNoteTemplateId: 'tpl-resina', suggestedClinicalNoteTemplateId: 'tpl-resina' };
    const user = await openEditOf(linked);
    const select = await screen.findByRole('combobox', { name: 'Plantilla de evolución' });
    expect(select).toHaveValue('tpl-resina');
    await user.click(screen.getByRole('button', { name: /^guardar$/i }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0][2]).not.toHaveProperty('clinicalNoteTemplateId');
  });

  it('una ligada que se desactivó se ve como «(desactivada)», no elegible, y explica por qué no se sugiere', async () => {
    mockedTemplates.mockResolvedValue([inactiveResin, prophylaxisTemplate]);
    const linked = { ...item1, clinicalNoteTemplateId: 'tpl-resina', suggestedClinicalNoteTemplateId: null };
    const user = await openEditOf(linked);
    const select = await screen.findByRole('combobox', { name: 'Plantilla de evolución' });
    expect(select).toHaveValue('tpl-resina');
    const inactive = within(select).getByRole('option', { name: 'Resina (desactivada)' });
    expect(inactive).toBeDisabled();
    expect(screen.getByText(/«Resina» está desactivada: no se sugiere al marcar hecho/)).toBeInTheDocument();
    await user.selectOptions(select, '');
    await user.click(screen.getByRole('button', { name: /^guardar$/i }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(ADMIN_TOKEN, 'c1', expect.objectContaining({ clinicalNoteTemplateId: null })),
    );
  });

  it('el error de la API sobre la plantilla sale junto al campo, con el foco', async () => {
    mockedTemplates.mockResolvedValue([resinTemplate]);
    mockedUpdate.mockReset().mockRejectedValue(
      new ApiError(400, 'La plantilla «Resina» está desactivada: actívala en Ajustes → Plantillas de evolución o elige otra.'),
    );
    const user = await openEditOf(item1);
    const select = await screen.findByRole('combobox', { name: 'Plantilla de evolución' });
    await user.selectOptions(select, 'tpl-resina');
    await user.click(screen.getByRole('button', { name: /^guardar$/i }));
    expect(await screen.findByText(/La plantilla «Resina» está desactivada/)).toBeInTheDocument();
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveFocus();
  });

  it('si las plantillas no cargan, el campo se sustituye por su error con reintento (escalón 2)', async () => {
    mockedTemplates.mockRejectedValueOnce(new Error('boom')).mockResolvedValue([resinTemplate]);
    const user = await openEditOf(item1);
    expect(await screen.findByText('Plantillas no disponibles')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('combobox', { name: 'Plantilla de evolución' })).toBeInTheDocument();
  });

  it('un diagnóstico no ofrece plantilla', async () => {
    mockedTemplates.mockResolvedValue([resinTemplate]);
    const user = await openEditOf(item1);
    await screen.findByRole('combobox', { name: 'Plantilla de evolución' });
    await user.selectOptions(screen.getByLabelText('Tipo'), 'DIAGNOSIS');
    expect(screen.queryByRole('combobox', { name: 'Plantilla de evolución' })).not.toBeInTheDocument();
  });
});

describe('CatalogView · descripción para el paciente (DX-560)', () => {
  const admin = tokenFor('ADMIN', 'u-admin');

  beforeEach(() => {
    mockedList.mockReset().mockResolvedValue(page([item1]));
    mockedUpdate.mockReset().mockResolvedValue(item1);
    mockedCreate.mockReset().mockResolvedValue(item1);
    mockedLocations.mockReset().mockResolvedValue(clinicIn('VE'));
    (listCatalogItems as jest.Mock).mockReset().mockResolvedValue([item1]);
    window.localStorage.clear();
  });

  it('un campo por idioma de la clínica con su contador y su ayuda; manda la lista entera', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    const es = await screen.findByLabelText('Español (es)');
    const en = await screen.findByLabelText('English (en)');
    expect(es).toHaveAttribute('lang', 'es');
    expect(en).toHaveAttribute('lang', 'en');
    expect(screen.getByText(/Texto claro para el paciente, sin datos de nadie, sin enlaces ni HTML/)).toBeInTheDocument();
    expect(screen.getAllByText('0/300')).toHaveLength(2);
    await user.type(es, 'Limpieza profunda de las encías.');
    expect(screen.getByText('32/300')).toBeInTheDocument();
    await user.type(en, 'Deep cleaning of the gums.');
    await user.type(screen.getByLabelText('Nombre'), 'Raspado');
    await user.type(screen.getByLabelText('Código'), 'RAS');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(
        admin,
        expect.objectContaining({
          patientDescription: [
            { language: 'es', text: 'Limpieza profunda de las encías.' },
            { language: 'en', text: 'Deep cleaning of the gums.' },
          ],
        }),
      ),
    );
  });

  it('un enlace no se guarda: el aviso de la API, junto al campo', async () => {
    const user = setupUser();
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    const es = await screen.findByLabelText('Español (es)');
    await user.type(es, 'Más en ejemplo.com');
    await user.type(screen.getByLabelText('Nombre'), 'Raspado');
    await user.type(screen.getByLabelText('Código'), 'RAS');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    expect(
      await screen.findByText('La descripción para el paciente no admite enlaces ni HTML: escríbela como texto.'),
    ).toBeInTheDocument();
    expect(es).toHaveAttribute('aria-invalid', 'true');
    expect(es).toHaveFocus();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('el 400 de la API va junto al campo de su idioma', async () => {
    const user = setupUser();
    mockedCreate.mockRejectedValue(
      new ApiError(400, 'La descripción para el paciente no puede tener más de 300 caracteres.'),
    );
    render(<CatalogView token={admin} />);
    await screen.findByRole('table', { name: /catálogo/i });
    await user.click(screen.getByRole('button', { name: /agregar ítem/i }));
    const en = await screen.findByLabelText('English (en)');
    await user.type(en, 'Gum cleaning');
    await user.type(screen.getByLabelText('Nombre'), 'Raspado');
    await user.type(screen.getByLabelText('Código'), 'RAS');
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    expect(
      await screen.findByText('La descripción para el paciente no puede tener más de 300 caracteres.'),
    ).toBeInTheDocument();
    expect(en).toHaveAttribute('aria-invalid', 'true');
  });

  it('un idioma que la clínica retiró se conserva tal cual (o se quita) y sin cambios no se manda', async () => {
    const user = setupUser();
    const withRetired = {
      ...item1,
      patientDescription: [
        { language: 'es', text: 'Limpieza de las encías.' },
        { language: 'ca', text: 'Neteja de les genives.' },
      ],
    };
    (listCatalogItems as jest.Mock).mockResolvedValue([withRetired]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    expect(await screen.findByLabelText('Español (es)')).toHaveValue('Limpieza de las encías.');
    const retired = await screen.findByTestId('patient-description-retired');
    expect(retired).toHaveTextContent('Neteja de les genives.');
    expect(within(retired).getByText('Neteja de les genives.')).toHaveAttribute('lang', 'ca');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled());
    expect(mockedUpdate.mock.calls[0][2]).not.toHaveProperty('patientDescription');
  });

  it('quitar el idioma retirado manda la lista sin él', async () => {
    const user = setupUser();
    (listCatalogItems as jest.Mock).mockResolvedValue([
      {
        ...item1,
        patientDescription: [
          { language: 'es', text: 'Limpieza de las encías.' },
          { language: 'ca', text: 'Neteja de les genives.' },
        ],
      },
    ]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    await user.click(await screen.findByRole('button', { name: /Quitar la descripción en/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(
        admin,
        'c1',
        expect.objectContaining({ patientDescription: [{ language: 'es', text: 'Limpieza de las encías.' }] }),
      ),
    );
  });

  it('un diagnóstico no tiene descripción para el paciente', async () => {
    (listCatalogItems as jest.Mock).mockResolvedValue([{ ...item1, kind: 'DIAGNOSIS', defaultPrice: null }]);
    render(<CatalogView token={admin} initialItemId="c1" />);
    await screen.findByLabelText('Nombre');
    expect(screen.queryByText('Descripción para el paciente')).not.toBeInTheDocument();
  });
});
