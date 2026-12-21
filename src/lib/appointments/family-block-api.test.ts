import {
  confirmFamilyBlock,
  familyBlockConflictsOf,
  isFamilyBlockStale,
  listFamilyMembers,
  searchFamilyBlock,
} from './family-block-api';
import { apiErrorFromBody, apiFetch } from '@/lib/api/client';

jest.mock('../api/client', () => ({ ...jest.requireActual('../api/client'), apiFetch: jest.fn() }));
const mockedFetch = jest.mocked(apiFetch);

describe('family-block-api (DX-563)', () => {
  beforeEach(() => mockedFetch.mockReset());

  it('miembros: el paciente va codificado en la consulta', () => {
    void listFamilyMembers('t', 'a&b');
    expect(mockedFetch).toHaveBeenLastCalledWith('/appointments/family-block/members?patientId=a%26b', { token: 't' });
  });

  it('buscar y crear: POST con la sede en la cabecera', () => {
    const search = { members: [], providerIds: ['p1'], from: '2027-02-15', to: '2027-02-15' };
    void searchFamilyBlock('t', search, 'loc-1');
    expect(mockedFetch).toHaveBeenLastCalledWith('/appointments/family-block', {
      method: 'POST',
      body: search,
      token: 't',
      headers: { 'X-Location-Id': 'loc-1' },
    });
    void confirmFamilyBlock('t', { members: [] });
    expect(mockedFetch).toHaveBeenLastCalledWith('/appointments/family-block/confirm', {
      method: 'POST',
      body: { members: [] },
      token: 't',
    });
  });

  it('el 409 de conflicto trae qué paciente no cabe y por qué; lo mal formado se descarta', () => {
    const start = '2027-02-15T13:00:00.000Z';
    const end = '2027-02-15T13:30:00.000Z';
    const err = apiErrorFromBody(
      409,
      {
        code: 'APPOINTMENT_FAMILY_BLOCK_CONFLICT',
        message: 'No caben',
        conflicts: [
          {
            patientId: 'p1',
            start,
            end,
            reasons: [{ code: 'PROVIDER_OVERLAP', message: 'Ocupado.' }, { code: 'PAST' }],
          },
          { start },
          null,
        ],
      },
      null,
    );
    expect(familyBlockConflictsOf(err)).toEqual([
      { patientId: 'p1', start, end, reasons: [{ code: 'PROVIDER_OVERLAP', message: 'Ocupado.' }] },
    ]);
    expect(isFamilyBlockStale(err)).toBe(false);
  });

  it('cita de partida que cambió: `stale`, sin conflictos', () => {
    const err = apiErrorFromBody(409, { code: 'APPOINTMENT_FAMILY_BLOCK_STALE', message: 'Cambió' }, null);
    expect(isFamilyBlockStale(err)).toBe(true);
    expect(familyBlockConflictsOf(err)).toBeNull();
    expect(familyBlockConflictsOf(new Error('x'))).toBeNull();
  });
});
