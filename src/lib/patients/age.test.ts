import { ageFrom } from './age';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';

describe('ageFrom (DX-336-bis)', () => {
  afterEach(() => jest.useRealTimers());

  it('el día del cumpleaños suma el año; el día antes, todavía no', () => {
    expect(ageFrom('1990-12-15', '2026-12-14')).toBe(35);
    expect(ageFrom('1990-12-15', '2026-12-15')).toBe(36);
    expect(ageFrom('1990-12-15', '2026-12-16')).toBe(36);
  });

  it('lee la fecha civil de un ISO de medianoche UTC por sus diez primeros caracteres', () => {
    expect(ageFrom('1990-12-15T00:00:00.000Z', '2026-12-14')).toBe(35);
    expect(ageFrom('1990-12-15T00:00:00.000Z', '2026-12-15')).toBe(36);
  });

  it('sin «hoy» de la sede (cargando o sin zona) no hay edad', () => {
    expect(ageFrom('1990-12-15', null)).toBeNull();
  });

  it('sin fecha de nacimiento, o ilegible o inexistente, no hay edad', () => {
    expect(ageFrom(null, '2026-12-14')).toBeNull();
    expect(ageFrom('', '2026-12-14')).toBeNull();
    expect(ageFrom('no-es-fecha', '2026-12-14')).toBeNull();
    expect(ageFrom('1990-02-30', '2026-12-14')).toBeNull();
    expect(ageFrom('1990-12-15', '2026-13-01')).toBeNull();
  });

  it('nacido un 29 de febrero: en año no bisiesto cumple el 1 de marzo, no el 28 de febrero (como antes)', () => {
    expect(ageFrom('2000-02-29', '2027-02-28')).toBe(26);
    expect(ageFrom('2000-02-29', '2027-03-01')).toBe(27);
    expect(ageFrom('2000-02-29', '2028-02-29')).toBe(28);
  });

  it('el día del recién nacido, 0', () => {
    expect(ageFrom('2026-12-14', '2026-12-14')).toBe(0);
  });

  it('sigue el «hoy» recibido aunque el reloj del sistema esté en otro día', () => {
    jest.useFakeTimers();
    // Navegador en Tokio: ya es 15 de diciembre allí (y en UTC), pero en Caracas sigue siendo el 14.
    jest.setSystemTime(new Date('2026-12-15T03:00:00.000Z'));
    const caracas = sedeToday('America/Caracas');
    expect(caracas).toBe('2026-12-14');
    expect(ageFrom('1990-12-15', caracas)).toBe(35);
    expect(ageFrom('1990-12-15', sedeToday('Asia/Tokyo'))).toBe(36);
    // Al revés: el sistema aún en el 14 y la sede (Tokio) ya en el 15.
    jest.setSystemTime(new Date('2026-12-14T20:00:00.000Z'));
    expect(ageFrom('1990-12-15', '2026-12-15')).toBe(36);
  });
});
