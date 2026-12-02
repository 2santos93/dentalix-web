import { isValidRequestId, resolveRequestId } from './request-id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('request id de la web (DX-087)', () => {
  it('acepta lo mismo que la API: 8–128 caracteres seguros', () => {
    expect(isValidRequestId('lb-01:req.42')).toBe(true);
    expect(isValidRequestId('3f1c2b9e-8a4d-4c1e-9f0a-1b2c3d4e5f60')).toBe(true);
    expect(isValidRequestId('corto')).toBe(false);
    expect(isValidRequestId('con espacio 123')).toBe(false);
    expect(isValidRequestId('a"b\ninyectada')).toBe(false);
    expect(isValidRequestId('x'.repeat(129))).toBe(false);
    expect(isValidRequestId(null)).toBe(false);
  });

  it('respeta el del balanceador si es válido y si no genera un UUID', () => {
    expect(resolveRequestId('lb-01:req.42')).toBe('lb-01:req.42');
    expect(resolveRequestId('mal id')).toMatch(UUID);
    expect(resolveRequestId(undefined)).toMatch(UUID);
    expect(resolveRequestId(null)).not.toBe(resolveRequestId(null));
  });
});
