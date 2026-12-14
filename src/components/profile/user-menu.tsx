'use client';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { ChevronUp, LogOut, Monitor, Moon, Settings, UserRound } from 'lucide-react';
import { useTheme } from 'next-themes';
import { forgetOfflineSession } from '@/lib/offline/offline-agenda';
import { setSharedDevice, useSharedDevice } from '@/lib/drafts/drafts-runtime';
import { useAuthStore } from '@/lib/auth/auth-store';
import { logout } from '@/lib/auth/auth-api';
import type { ClinicRole, MyProfile } from '@/lib/me/me-api';
import { clearSessionStore, useMe } from '@/lib/session/session-store';
import { getTokenRole } from '@/lib/auth/token-role';
import { readJwtClaims } from '@/lib/auth/jwt-claims';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';
import { initials } from '@/lib/format/initials';

// Tope de espera a la revocación en el servidor al cerrar sesión: la API suele
// responder en milisegundos; si la red está caída no se deja al usuario
// mirando un botón muerto (DX-061).
const LOGOUT_TIMEOUT_MS = 3000;

/**
 * Revoca el refresh token de la cookie en la API (`POST /auth/logout`, que
 * además borra la cookie) best-effort: resuelve cuando la API responde, cuando
 * falla o al vencer el timeout — nunca lanza. El cierre local tiene que ocurrir
 * igual en todos los casos.
 */
export async function revokeSession(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, LOGOUT_TIMEOUT_MS);
  });
  try {
    await Promise.race([logout().catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cerrar sesión (compartido por el menú de cuenta y la hoja «Más» del
 * móvil): revoca primero el refresh token en la API (DX-061, FE-003) —en un
 * ordenador compartido de recepción, un refresh copiado antes del logout no
 * debe seguir sirviendo— y solo después limpia el store y va a /login, pase
 * lo que pase con la llamada.
 */
export function useLogout(): { loggingOut: boolean; logout: () => Promise<void> } {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutRef = useRef(false);
  const doLogout = useCallback(async () => {
    if (logoutRef.current) return;
    logoutRef.current = true;
    setLoggingOut(true);
    // La cookie es HttpOnly: desde aquí no se sabe si existe, así que siempre
    // se pide el logout (sin cookie, la API responde 204 igual).
    await revokeSession();
    useAuthStore.getState().clear();
    // FE-031: el perfil y las sedes de esta sesión no sobreviven al logout.
    clearSessionStore();
    // DX-405: ni la copia cifrada de la agenda ni su clave (aunque la API no
    // contestara a tiempo al logout).
    await forgetOfflineSession();
    router.push('/login');
  }, [router]);
  return { loggingOut, logout: doLogout };
}

const copy = {
  account: 'Cuenta',
  profile: 'Mi perfil',
  // DX-282: los ajustes de la clínica viven en /settings, agrupados por tema.
  settings: 'Ajustes',
  darkTheme: 'Tema oscuro',
  // DX-574
  sharedDevice: 'Este equipo es compartido',
  sharedDeviceHint: 'No se guardan borradores en este equipo; al marcarlo se borran los que haya.',
  logout: 'Cerrar sesión',
  loggingOut: 'Cerrando sesión…',
};

// Etiquetas de rol en español — espejo de las de profile-view.tsx.
const ROLE_LABEL: Record<ClinicRole, string> = {
  ADMIN: 'Administrador/a',
  DENTIST: 'Odontólogo/a',
  ASSISTANT: 'Asistente',
  RECEPTION: 'Recepción',
};

/**
 * El rol de ESTA clínica: el del token (`GET /me` trae todas las membresías sin
 * decir cuál es la de este host); sin token legible, la membresía de su
 * clínica y, en último término, la primera.
 */
function sessionRole(token: string | null, profile: MyProfile): ClinicRole | null {
  const fromToken = getTokenRole(token);
  if (fromToken) return fromToken;
  const tenantId = readJwtClaims(token)?.tenantId;
  const own = profile.memberships.find((m) => m.tenantId === tenantId) ?? profile.memberships[0];
  return own?.role ?? null;
}

/**
 * Clases de los ítems del menú de cuenta. Bajo `md` llegan a 44 px de alto
 * (FE-068): en el móvil es un objetivo táctil.
 */
export const USER_MENU_ITEM_CLASS = 'max-md:min-h-11 pointer-coarse:min-h-11';

/**
 * Tema oscuro como `menuitemcheckbox`: entra en el recorrido con flechas (un
 * `switch` suelto dentro de un `role="menu"` no lo alcanza el teclado) y
 * anuncia su estado. El interruptor de la derecha es solo la marca visual.
 * Cambiarlo no cierra el menú: se ve el efecto y se sigue.
 */
function ThemeItem() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // Marca el montaje en cliente para evitar el mismatch de hidratación de
  // next-themes; setState-en-effect intencional para este patrón SSR.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  const isDark = mounted && resolvedTheme === 'dark';

  return (
    <DropdownMenuPrimitive.CheckboxItem
      checked={isDark}
      disabled={!mounted}
      onSelect={(event) => {
        event.preventDefault();
        setTheme(isDark ? 'light' : 'dark');
      }}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink outline-none transition-colors',
        'data-[highlighted]:bg-surface-sunken data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        USER_MENU_ITEM_CLASS,
      )}
    >
      <Moon className="size-4 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">{copy.darkTheme}</span>
      <span
        aria-hidden
        className={cn(
          // Apagado: pista `border-input` (≥ 3:1), como el Switch de la UI.
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          isDark ? 'bg-primary' : 'bg-border-input',
        )}
      >
        <span
          className={cn(
            'inline-block h-5 w-5 rounded-full bg-surface transition-transform',
            isDark ? 'translate-x-5' : 'translate-x-0.5',
          )}
        />
      </span>
    </DropdownMenuPrimitive.CheckboxItem>
  );
}

/**
 * DX-574: «Este equipo es compartido» (`menuitemcheckbox`, como el tema). En
 * un equipo marcado no se guardan borradores de formularios clínicos y, al
 * marcarlo, se borran los de todos los usuarios del equipo. La marca vive en
 * IndexedDB (almacén `device`) y no es un dato de salud.
 */
function SharedDeviceItem() {
  const shared = useSharedDevice();
  const checked = shared === true;
  const labelId = useId();
  const hintId = useId();
  return (
    <DropdownMenuPrimitive.CheckboxItem
      checked={checked}
      disabled={shared === null}
      aria-labelledby={labelId}
      aria-describedby={hintId}
      onSelect={(event) => {
        event.preventDefault();
        void setSharedDevice(!checked);
      }}
      className={cn(
        'flex cursor-pointer select-none items-start gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink outline-none transition-colors',
        'data-[highlighted]:bg-surface-sunken data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        USER_MENU_ITEM_CLASS,
      )}
    >
      <Monitor className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={labelId}>{copy.sharedDevice}</span>
        <span id={hintId} className="text-xs text-muted">
          {copy.sharedDeviceHint}
        </span>
      </span>
      <span
        aria-hidden
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-border-input',
        )}
      >
        <span
          className={cn(
            'inline-block h-5 w-5 rounded-full bg-surface transition-transform',
            checked ? 'translate-x-5' : 'translate-x-0.5',
          )}
        />
      </span>
    </DropdownMenuPrimitive.CheckboxItem>
  );
}

/**
 * Menú de cuenta (DX-282, sobre Radix como pedía DX-065). Muestra avatar (foto
 * o iniciales), nombre y rol del usuario autenticado (`GET /me`) y despliega
 * «Mi perfil», «Ajustes», el tema y «Cerrar sesión».
 *
 * Los ajustes de la clínica ya no están aquí: con 21 entradas el menú se salía
 * por arriba de una pantalla de 1366×768 (FE-062). Ahora son cuatro ítems, y
 * aun así el panel lleva un tope de alto con scroll propio y Radix lo
 * recoloca si choca con el borde (`collisionPadding`), por si el menú crece.
 * Radix da además flechas, Escape, foco devuelto al disparador y clic fuera.
 * No modal (`modal={false}`): un menú de cuenta no tiene por qué bloquear el
 * scroll ni marcar `aria-hidden` el resto de la página, que sigue teniendo
 * elementos enfocables (axe `aria-hidden-focus`); Tab fuera lo cierra.
 *
 * - `variant="card"` (default): tarjeta a lo ancho para el pie del sidebar; el
 *   menú se abre hacia ARRIBA, a lo ancho de la tarjeta.
 * - `variant="rail"`: solo el avatar, para el sidebar colapsado; el menú abre
 *   hacia arriba y desborda el rail hacia el contenido.
 * - `variant="compact"`: solo el avatar (topbar en móvil); el menú abre abajo.
 */
export function UserMenu({
  variant = 'card',
  leadingItems,
  indicator,
}: {
  variant?: 'card' | 'compact' | 'rail';
  /**
   * Ítems al principio del menú, con su separador (DX-201: «Tareas» en el
   * teléfono, donde la barra no tiene sitio para su contador a 320 px).
   */
  leadingItems?: ReactNode;
  /** Marca sobre el avatar (decorativa: lo que avisa lo dice el ítem del menú). */
  indicator?: ReactNode;
}) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const { loggingOut, logout: handleLogout } = useLogout();
  // FE-031: el perfil sale de la caché de la sesión; las dos copias del menú
  // (barra lateral y barra del teléfono) comparten una sola lectura de `/me`.
  // Si falla, el menú simplemente no muestra datos (como antes).
  const me = useMe();
  const profile = me.status === 'ready' ? me.data : null;
  const name = profile?.fullName ?? null;
  const avatarUrl = profile?.avatarUrl ?? null;
  const role = profile ? sessionRole(accessToken, profile) : null;
  const [open, setOpen] = useState(false);

  if (!accessToken) return null;

  const roleLabel = role ? (ROLE_LABEL[role] ?? role) : null;

  // Neutro (superficie activa + tinta), nunca el acento: con el color de otra
  // clínica o sobre el tinte del hover, el acento no llega a 4,5:1 (DX-282).
  const avatar = (size: string) => (
    <Avatar size="sm" className={size} initials={name ? initials(name) : '·'} src={avatarUrl} />
  );

  const menu = (
    <DropdownMenuContent
      side={variant === 'compact' ? 'bottom' : 'top'}
      align={variant === 'compact' ? 'end' : 'start'}
      avoidCollisions
      collisionPadding={8}
      // Cuatro ítems: de «Mi perfil» a «Cerrar sesión» con una sola flecha.
      loop
      className={cn(
        // Red de seguridad (FE-062): nunca más alto que el hueco que deja Radix
        // ni que la ventana; si no cabe, scroll dentro del propio menú.
        'max-h-[min(var(--radix-dropdown-menu-content-available-height),calc(100dvh-1rem))] overflow-auto overscroll-contain',
        // En card, a lo ancho de la tarjeta; en rail el disparador mide 40px y
        // el menú lleva un ancho propio.
        variant === 'card' ? 'w-(--radix-dropdown-menu-trigger-width)' : 'w-56',
      )}
    >
      {leadingItems ? (
        <>
          {leadingItems}
          <DropdownMenuSeparator />
        </>
      ) : null}
      <DropdownMenuItem asChild className={USER_MENU_ITEM_CLASS}>
        <Link href="/settings/profile">
          <UserRound aria-hidden />
          {copy.profile}
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem asChild className={USER_MENU_ITEM_CLASS}>
        <Link href="/settings">
          <Settings aria-hidden />
          {copy.settings}
        </Link>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <ThemeItem />
      <SharedDeviceItem />
      <DropdownMenuSeparator />
      {/* El menú se queda abierto mientras se revoca la sesión (hasta 3 s si
          la red no responde): el ítem pasa a «Cerrando sesión…», ocupado y
          deshabilitado, en vez de cerrarse sin señal. Luego se va a /login. */}
      <DropdownMenuItem
        destructive
        disabled={loggingOut}
        aria-busy={loggingOut}
        onSelect={(event) => {
          event.preventDefault();
          void handleLogout();
        }}
        className={cn('font-medium', USER_MENU_ITEM_CLASS)}
      >
        <LogOut aria-hidden />
        {loggingOut ? copy.loggingOut : copy.logout}
      </DropdownMenuItem>
    </DropdownMenuContent>
  );

  if (variant === 'compact' || variant === 'rail') {
    const isRail = variant === 'rail';
    return (
      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            // En rail el avatar es lo único que se ve: el nombre pasa al title
            // para que el hover lo revele, igual que los ítems de la nav.
            aria-label={[!avatarUrl && name ? initials(name) : null, copy.account, name].filter(Boolean).join(' · ')}
            title={isRail ? (name ?? copy.account) : undefined}
            className={cn(
              'relative flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-text',
              isRail ? 'size-10 justify-center pointer-coarse:size-11' : 'size-11 justify-center',
            )}
          >
            {avatar(isRail ? 'size-9' : 'size-8')}
            {indicator}
          </button>
        </DropdownMenuTrigger>
        {menu}
      </DropdownMenu>
    );
  }

  // variant === 'card' — pie del sidebar
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-text',
            open ? 'border-primary-border bg-primary-subtle' : 'border-border hover:bg-surface-sunken',
          )}
        >
          {avatar('size-9')}
          <span className="min-w-0 flex-1">
            {/* DX-587: el nombre se corta con elipsis en el pie de 240px; el
                `title` lo dice entero al pasar el ratón. */}
            <span className="block truncate text-sm font-semibold text-ink" title={name ?? copy.account}>
              {name ?? copy.account}
            </span>
            {roleLabel && <span className="block truncate text-xs text-muted">{roleLabel}</span>}
          </span>
          <ChevronUp
            aria-hidden
            className={cn('size-4 shrink-0 text-muted transition-transform', open ? '' : 'rotate-180')}
          />
        </button>
      </DropdownMenuTrigger>
      {menu}
    </DropdownMenu>
  );
}
