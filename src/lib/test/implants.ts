import type { ImplantCard, ImplantLotMatch, ImplantMilestone, PatientImplant } from '@/lib/implants/implants-api';
import { REGIONAL_VE } from '@/lib/test/document-regional';

export { tokenFor } from './prescriptions';

/** Implante de ejemplo (DX-191) para los tests de componentes. */
export function makeImplant(overrides: Partial<PatientImplant> = {}): PatientImplant {
  return {
    id: 'impl-1',
    patientId: 'p1',
    locationId: 'loc-1',
    locationName: 'Sede principal',
    professionalId: 'u-dentist',
    professionalName: 'Dra. Laura Ruiz',
    placedOn: '2026-10-10',
    toothNumber: '36',
    treatmentPlanItemId: null,
    kind: 'IMPLANT',
    manufacturer: 'Straumann',
    system: 'BLT',
    reference: '021.5310',
    lot: 'LOT-AB12',
    udi: null,
    diameterMm: 4.1,
    lengthMm: 10,
    sanitaryRegistration: 'REG-2019-0019876',
    notes: null,
    createdAt: '2026-10-10T15:00:00.000Z',
    voidedAt: null,
    voidedById: null,
    voidedByName: null,
    voidReason: null,
    cardDeliveredAt: null,
    insertionTorqueNcm: null,
    loadingProtocol: null,
    status: 'PLACED',
    milestones: [],
    ...overrides,
  };
}

export function makeMilestone(overrides: Partial<ImplantMilestone> = {}): ImplantMilestone {
  return {
    id: 'hito-1',
    kind: 'CONTROL',
    occurredOn: '2026-12-01',
    prosthesisType: null,
    note: null,
    locationId: 'loc-1',
    locationName: 'Sede principal',
    professionalId: 'u-dentist',
    professionalName: 'Dra. Laura Ruiz',
    createdAt: '2026-12-01T15:00:00.000Z',
    voidedAt: null,
    voidedById: null,
    voidedByName: null,
    voidReason: null,
    ...overrides,
  };
}

export function makeImplantCard(overrides: Partial<ImplantCard> = {}): ImplantCard {
  return {
    patientId: 'p1',
    patientName: 'Lucía Gómez',
    patientDocument: 'Documento nacional DOC-0002',
    patientBirthDate: '1980-05-02',
    clinicName: 'Clínica Demo',
    regional: REGIONAL_VE,
    locations: [{ id: 'loc-1', name: 'Sede principal', address: 'Av. Urdaneta 72' }],
    placedOn: '2026-10-10',
    professionals: ['Dra. Laura Ruiz'],
    items: [
      {
        id: 'impl-1',
        toothNumber: '36',
        kind: 'IMPLANT',
        kindLabel: 'Implante',
        manufacturer: 'Straumann',
        system: 'BLT',
        reference: '021.5310',
        lot: 'LOT-AB12',
        udi: null,
        diameterMm: 4.1,
        lengthMm: 10,
        sanitaryRegistration: 'REG-2019-0019876',
        voided: false,
        voidedAt: null,
        cardDeliveredAt: null,
      },
      {
        id: 'impl-2',
        toothNumber: '36',
        kind: 'ABUTMENT',
        kindLabel: 'Pilar',
        manufacturer: 'Straumann',
        system: 'BLT',
        reference: 'RC-ABUT-4',
        lot: 'LOT-PILAR-7',
        udi: null,
        diameterMm: null,
        lengthMm: null,
        sanitaryRegistration: null,
        voided: true,
        voidedAt: '2026-10-11T10:00:00.000Z',
        cardDeliveredAt: null,
      },
    ],
    deliveredAt: null,
    ...overrides,
  };
}

export function makeLotMatch(overrides: Partial<ImplantLotMatch> = {}): ImplantLotMatch {
  return {
    implantId: 'impl-1',
    patientId: 'p1',
    patientName: 'Lucía Gómez',
    patientDocument: 'Documento nacional DOC-0002',
    phone: '+58 412 000 0001',
    placedOn: '2026-10-10',
    toothNumber: '36',
    kind: 'IMPLANT',
    manufacturer: 'Straumann',
    system: 'BLT',
    reference: '021.5310',
    lot: 'LOT-AB12',
    professionalName: 'Dra. Laura Ruiz',
    locationName: 'Sede principal',
    voided: false,
    status: 'PLACED',
    endedOn: null,
    endReason: null,
    ...overrides,
  };
}
