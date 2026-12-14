import type {
  PackageUse,
  SterilizationLoad,
  SterilizationLoadPage,
  Sterilizer,
} from '@/lib/sterilization/sterilization-api';

/** Autoclave 1 de la Sede Centro (S1-A1). */
export function makeSterilizer(overrides: Partial<Sterilizer> = {}): Sterilizer {
  return {
    id: 'st1',
    locationId: 'loc1',
    locationName: 'Sede Centro',
    code: 'A1',
    codePrefix: 'S1-A1',
    number: 1,
    name: 'Autoclave 1',
    brand: 'Euronda',
    model: 'E10',
    serialNumber: 'EU-2026-0042',
    active: true,
    nextLoadNumber: 126,
    createdAt: '2026-11-01T12:00:00.000Z',
    updatedAt: '2026-11-01T12:00:00.000Z',
    ...overrides,
  };
}

/** La carga 125 del autoclave 1, en cuarentena y liberable. */
export function makeLoad(overrides: Partial<SterilizationLoad> = {}): SterilizationLoad {
  return {
    id: 'load125',
    code: 'S1-A1-125',
    locationId: 'loc1',
    locationName: 'Sede Centro',
    timeZone: 'UTC',
    sterilizerId: 'st1',
    sterilizerName: 'Autoclave 1',
    sterilizerCode: 'A1',
    loadNumber: 125,
    startedAt: '2026-12-14T09:30:00.000Z',
    program: '134 °C · 4 min (envuelto)',
    durationMinutes: 4,
    temperatureC: 134,
    pressureBar: 2.1,
    physicalResult: 'OK',
    chemicalResult: 'OK',
    biologicalResult: 'NOT_RUN',
    biologicalResultAt: null,
    biologicalResultByName: null,
    containsImplants: false,
    packageCount: 6,
    contents: 'Kits de exodoncia y espejos',
    expiresOn: '2027-01-13',
    expired: false,
    status: 'QUARANTINE',
    decidedAt: null,
    decidedByName: null,
    rejectionReason: null,
    createdById: 'u-assistant',
    createdByName: 'Carla Méndez',
    createdAt: '2026-12-14T10:00:00.000Z',
    usesCount: 0,
    releasable: true,
    releaseBlocker: null,
    ...overrides,
  };
}

export function loadPage(
  items: SterilizationLoad[],
  biWarnings: SterilizationLoadPage['biWarnings'] = [],
): SterilizationLoadPage {
  return { items, total: items.length, page: 1, pageSize: 25, biWarnings };
}

export function makePackageUse(overrides: Partial<PackageUse> = {}): PackageUse {
  return {
    id: 'use1',
    loadId: 'load125',
    code: 'S1-A1-125',
    loadNumber: 125,
    loadStartedAt: '2026-12-14T09:30:00.000Z',
    loadStatus: 'RELEASED',
    loadBiologicalResult: 'NOT_RUN',
    sterilizerName: 'Autoclave 1',
    timeZone: 'UTC',
    packageDescription: 'Kit de exodoncia',
    appointmentId: 'appt1',
    appointmentStart: '2026-12-15T14:00:00.000Z',
    patientId: 'p1',
    createdById: 'u-dentist',
    createdByName: 'Dra. Valentina Hernández',
    createdAt: '2026-12-15T14:10:00.000Z',
    ...overrides,
  };
}
