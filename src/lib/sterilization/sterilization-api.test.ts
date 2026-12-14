import {
  canManageSterilization,
  canUseSterilization,
  normalizeLoadCode,
  packageUseLabel,
  sterilizationAffectedHref,
  sterilizationLabelHref,
} from './sterilization-api';

describe('sterilization-api (DX-192)', () => {
  it('normaliza el código de la etiqueta como lo lee la API', () => {
    expect(normalizeLoadCode('S1-A1-125')).toBe('S1-A1-125');
    expect(normalizeLoadCode('  s1-a1-125 ')).toBe('S1-A1-125');
    expect(normalizeLoadCode('S1–A1—125')).toBe('S1-A1-125');
    expect(normalizeLoadCode('S12-A3-0000125')).toBe('S12-A3-0000125');
    expect(normalizeLoadCode('S1-125')).toBeNull();
    expect(normalizeLoadCode('S1-A1-12345678')).toBeNull();
    expect(normalizeLoadCode('')).toBeNull();
  });

  it('«Paquete de la carga 125 (14/12, liberada)»; sin formato de la sede, solo el estado', () => {
    expect(packageUseLabel({ loadNumber: 125, loadStatus: 'RELEASED' }, '14/12')).toBe(
      'Paquete de la carga 125 (14/12, liberada)',
    );
    expect(packageUseLabel({ loadNumber: 130, loadStatus: 'REJECTED' }, null)).toBe(
      'Paquete de la carga 130 (rechazada)',
    );
  });

  it('roles: el libro es del personal clínico; autoclaves, frecuencia y afectados, de ADMIN', () => {
    expect(['ADMIN', 'DENTIST', 'ASSISTANT', 'RECEPTION', null].map((r) => canUseSterilization(r as never))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(['ADMIN', 'DENTIST', 'ASSISTANT', 'RECEPTION'].map((r) => canManageSterilization(r as never))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('rutas de la etiqueta y de los afectados', () => {
    expect(sterilizationLabelHref('l 1')).toBe('/print/sterilization/l%201');
    expect(sterilizationAffectedHref('l1')).toBe('/inventory/esterilizacion/l1/afectados');
  });
});
