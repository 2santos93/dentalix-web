import { readJwtClaims } from '@/lib/auth/jwt-claims';

/**
 * Acceso de soporte (break-glass) de un superadmin a una clínica en la que no
 * es miembro (SEC-008). Los mismos topes que la API (`LoginDto`).
 */
export const BREAK_GLASS_REASON_MIN = 10;
export const BREAK_GLASS_REASON_MAX = 500;

/** Códigos con los que la API pide el paso siguiente del login. */
export const BREAK_GLASS_REQUIRED = 'BREAK_GLASS_REQUIRED';
export const MFA_NOT_ENROLLED = 'MFA_NOT_ENROLLED';
/** MFA recién activado: espera de seguridad antes del primer acceso de soporte. */
export const MFA_COOLDOWN = 'MFA_COOLDOWN';

/**
 * Código TOTP tal como lo teclea la persona («123 456», «123-456») → los 6
 * dígitos, o `null` si no son exactamente 6.
 */
export function normalizeTotpCode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * DX-221: si el access token es de una sesión de soporte (claim `breakGlass`),
 * el instante en que caduca (claim `exp`, en segundos) como ISO; si no, `null`.
 * El token break-glass no tiene refresh: su `exp` es el final de la sesión.
 * Solo decide qué se PINTA (el aviso de la cabecera); la API valida el token.
 */
export function breakGlassExpiresAt(token: string | null | undefined): string | null {
  const claims = readJwtClaims(token);
  if (claims?.breakGlass !== true) return null;
  const exp = claims.exp;
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return null;
  return new Date(exp * 1000).toISOString();
}
