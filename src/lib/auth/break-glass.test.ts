import { breakGlassExpiresAt, normalizeTotpCode } from './break-glass';

describe('normalizeTotpCode (SEC-008)', () => {
  it('acepta 6 dígitos con espacios o guion', () => {
    expect(normalizeTotpCode('123456')).toBe('123456');
    expect(normalizeTotpCode(' 123 456 ')).toBe('123456');
    expect(normalizeTotpCode('123-456')).toBe('123456');
  });

  it('rechaza lo que no son exactamente 6 dígitos', () => {
    for (const raw of ['', '12345', '1234567', 'abcdef', '12a456']) {
      expect(normalizeTotpCode(raw)).toBeNull();
    }
  });
});

describe('breakGlassExpiresAt (DX-221)', () => {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = (claims: Record<string, unknown>) => `${part({ alg: 'HS256' })}.${part(claims)}.x`;
  const exp = Date.parse('2026-10-27T19:30:00.000Z') / 1000;

  it('con `breakGlass: true`, el `exp` del token como ISO', () => {
    expect(breakGlassExpiresAt(jwt({ breakGlass: true, exp }))).toBe('2026-10-27T19:30:00.000Z');
  });

  it('`null` en una sesión normal, sin `exp` legible o sin token', () => {
    expect(breakGlassExpiresAt(jwt({ exp }))).toBeNull();
    expect(breakGlassExpiresAt(jwt({ breakGlass: 'true', exp }))).toBeNull();
    expect(breakGlassExpiresAt(jwt({ breakGlass: true }))).toBeNull();
    expect(breakGlassExpiresAt(null)).toBeNull();
    expect(breakGlassExpiresAt('basura')).toBeNull();
  });
});
