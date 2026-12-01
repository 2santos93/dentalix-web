import type { ClinicRole } from '@/lib/me/me-api';

/** DX-066: solo ADMIN cambia los umbrales (`PUT /perio/settings`, ADMIN_ONLY en la API). */
export function canManagePerioSettings(role: ClinicRole | null): boolean {
  return role === 'ADMIN';
}

/** Ajustes › Periodontograma. */
export const PERIO_SETTINGS_HREF = '/settings/periodontograma';
