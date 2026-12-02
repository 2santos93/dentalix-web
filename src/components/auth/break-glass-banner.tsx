'use client';
import { LifeBuoy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLogout } from '@/components/profile/user-menu';
import { useAuthStore } from '@/lib/auth/auth-store';
import { breakGlassExpiresAt } from '@/lib/auth/break-glass';
import { readyClock, sedeTime, useSedeClock } from '@/lib/locations/sede-clock';

const copy = {
  label: 'Sesión de soporte',
  until: 'hasta',
  exit: 'Salir',
  exiting: 'Saliendo…',
};

/**
 * DX-221: aviso discreto en lo alto de la app mientras dura una sesión de
 * soporte (break-glass, SEC-008): «Sesión de soporte · hasta HH:MM», con la
 * hora en la zona y el reloj de la sede (nunca los del navegador; «—» si aún no
 * se saben), y «Salir» para cerrar la sesión. En una sesión normal no pinta
 * nada. Lo sabe por el access token (claims `breakGlass` y `exp`): esa sesión
 * no tiene refresh, así que el `exp` del token es su final.
 *
 * No es la escalera de errores ni un `Callout` de pantalla: es contexto de la
 * sesión, en todas las pantallas, como el selector de sede. Tono `warning`
 * (sutil): un modo especial que conviene tener presente, no una alarma.
 */
export function BreakGlassBanner() {
  const token = useAuthStore((s) => s.accessToken);
  const expiresAt = breakGlassExpiresAt(token);
  if (!token || !expiresAt) return null;
  return <SupportSessionBar token={token} expiresAt={expiresAt} />;
}

function SupportSessionBar({ token, expiresAt }: { token: string; expiresAt: string }) {
  const clock = readyClock(useSedeClock(token));
  const { loggingOut, logout } = useLogout();
  return (
    <div
      role="status"
      data-testid="break-glass-banner"
      className="flex shrink-0 items-center gap-2 border-b border-warning/40 bg-warning-subtle py-1 pl-4 pr-2 text-sm text-ink md:pl-8 md:pr-4"
    >
      <LifeBuoy aria-hidden className="size-4 shrink-0 text-warning-text" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{copy.label}</span>
        <span aria-hidden> · </span>
        <span className="sr-only">, </span>
        {copy.until}{' '}
        <time dateTime={expiresAt} className="tnum">
          {sedeTime(expiresAt, clock)}
        </time>
      </p>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        loading={loggingOut}
        onClick={() => void logout()}
        className="shrink-0"
      >
        {loggingOut ? copy.exiting : copy.exit}
      </Button>
    </div>
  );
}
