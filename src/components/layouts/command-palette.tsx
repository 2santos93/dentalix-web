'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { hasUnsavedChanges, requestNavigation } from '@/components/settings/unsaved-changes';
import { Cake, CalendarPlus, CalendarCheck2, ClipboardList, CornerDownLeft, ListTodo, Phone, PhoneCall, Search, UserPlus, UserRound, UsersRound, Factory, Percent, BadgePercent, ShieldCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { listPatients, type Patient } from '@/lib/patients/patients-api';
import { documentText, dtoDocTypeName } from '@/lib/patients/doc-type';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { visibleSettingsSections } from '@/components/settings/settings-sections';
import type { ClinicRole } from '@/lib/me/me-api';
import { Button } from '@/components/ui/button';
import { InlineError } from '@/components/errors/inline-error';
import { cn } from '@/lib/utils';
import { NEW_APPOINTMENT_EVENT, NEW_APPOINTMENT_PARAM } from '@/lib/ui/new-appointment';
import { canManageRecall } from '@/lib/recall/presentation';
import { TASKS_HREF, canUseStaffTasks } from '@/lib/tasks/tasks-api';
import { canReviewMajority, COMING_OF_AGE_HREF } from '@/lib/patients/majority-review-api';
import { canManageDuplicates, DUPLICATES_HREF } from '@/lib/patients/patient-merge-api';
import { canReadExternalOrders, PENDING_EXTERNAL_ORDERS_HREF } from '@/lib/external-orders/external-orders-api';
import { canReadLabOrders, LAB_ORDERS_HREF } from '@/lib/lab-orders/lab-orders-roles';
import { canUseSterilization, STERILIZATION_HREF } from '@/lib/sterilization/sterilization-api';
import { canViewCommissions, COMMISSIONS_HREF } from '@/lib/commissions/commissions-api';
import { canReviewOnlineRequests, ONLINE_REQUESTS_HREF } from '@/lib/online-booking/online-booking-api';
import { canSee, ALL_NAV_ITEMS } from './nav-config';
import { useEffectivePermissions } from '@/lib/auth/permissions';
import { useCloseOnBack } from './use-shell-media';


const copy = {
  title: 'Buscar',
  description: 'Pacientes, secciones y acciones. Flechas para moverse, Enter para abrir.',
  placeholder: 'Buscar pacientes, secciones o acciones…',
  patients: 'Pacientes',
  goTo: 'Ir a',
  // DX-201: la bandeja de tareas internas (sin entrada en la barra: contador en la cabecera).
  tasks: 'Tareas',
  tasksHint: 'Encargos del equipo: mías, de la sede y completadas',
  recall: 'Recall',
  recallHint: 'Pacientes por llamar: control vencido y sin cita',
  comingOfAge: 'Cumplen la mayoría de edad',
  comingOfAgeHint: 'Revisar a quién van los avisos de quien deja de ser menor',
  duplicates: 'Posibles duplicados',
  duplicatesHint: 'Pacientes registrados dos veces: fusionar o descartar',
  pendingOrders: 'Órdenes sin resultado',
  pendingOrdersHint: 'Estudios y referencias emitidos que esperan su resultado',
  // DX-192: el libro de esterilización (Inventario › Esterilización).
  sterilization: 'Esterilización',
  sterilizationHint: 'Libro del autoclave: cargas, indicador biológico, liberación y etiquetas',
  labOrders: 'Laboratorio dental',
  labOrdersHint: 'Trabajos de laboratorio: coronas y prótesis enviadas, atrasadas y recibidas',
  commissions: 'Honorarios',
  commissionsHint: 'Liquidación de honorarios de los odontólogos: comisiones del período y cierre',
  // DX-556: el informe de descuentos dejó la barra lateral (900 px) a «Prospectos».
  discounts: 'Descuentos',
  discountsHint: 'Informe de los descuentos dados: quién, cuánto y por qué',
  onlineRequests: 'Solicitudes online',
  onlineRequestsHint: 'Citas pedidas por los pacientes desde la reserva online',
  actions: 'Acciones',
  searching: 'Buscando pacientes…',
  searchFailed: 'No se pudo buscar pacientes. Revisa la conexión e inténtalo de nuevo.',
  retry: 'Reintentar',
  minChars: 'Escribe al menos 2 letras para buscar pacientes.',
  noResults: (q: string) => `Nada coincide con «${q}».`,
  newAppointment: 'Nueva cita',
  newPatient: 'Nuevo paciente',
  caller: '¿Quién llama?',
  noDocument: 'Sin documento',
  settingsHint: 'Ajustes',
  // DX-503: «Mi día» es el bloque «Pendientes» de Inicio (sin entrada propia
  // en la barra: el presupuesto de 900 px no la admite, DESIGN.md → Navigation).
  myDay: 'Mi día',
  myDayHint: 'Pendientes de Inicio',
};

const PATIENT_LIMIT = 6;
const DEBOUNCE_MS = 200;

interface Option {
  id: string;
  group: 'patients' | 'goto' | 'actions';
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

/** Minúsculas y sin tildes: «auditoria» encuentra «Auditoría». */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/**
 * Paleta de comandos (⌘K / Ctrl+K, y la lupa de la barra superior en móvil):
 * pacientes por nombre o documento (`GET /patients?query=`, con 200 ms de
 * espera), «Ir a» (las secciones que el rol puede abrir y las pantallas de
 * Ajustes) y «Acciones» (Nueva cita, Nuevo paciente).
 *
 * Patrón combobox + listbox de ARIA: el foco se queda en el campo y la opción
 * activa se anuncia con `aria-activedescendant`. Flechas, Inicio/Fin y Enter.
 * En el teléfono ocupa la pantalla entera (el teclado se come media).
 */
export function CommandPalette({
  open,
  onOpenChange,
  token,
  role,
  onOpenCaller,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string | null;
  role: ClinicRole | null;
  /** DX-224: abre «¿Quién llama?» (en el raíl no hay botón; Alt+Mayús+Q también). */
  onOpenCaller?: () => void;
}) {
  const router = useRouter();
  // DX-090: «Ir a» ofrece también lo que abren los permisos extra.
  const permissions = useEffectivePermissions();
  const [query, setQuery] = React.useState('');
  const debounced = useDebouncedValue(query.trim(), DEBOUNCE_MS);
  const [patients, setPatients] = React.useState<Patient[]>([]);
  const [patientState, setPatientState] = React.useState<'idle' | 'loading' | 'error'>('idle');
  const [searchAttempt, setSearchAttempt] = React.useState(0);
  const [active, setActive] = React.useState(0);
  const listId = React.useId();
  const listRef = React.useRef<HTMLUListElement>(null);
  const close = React.useCallback(() => onOpenChange(false), [onOpenChange]);
  const { skipBack } = useCloseOnBack(open, close);

  // Al cerrar se limpia: la próxima apertura empieza en blanco.
  React.useEffect(() => {
    if (open) return;
    const reset = () => {
      setQuery('');
      setPatients([]);
      setPatientState('idle');
      setActive(0);
    };
    reset();
  }, [open]);

  const searchable = debounced.length >= 2;
  React.useEffect(() => {
    if (!open || !token || !searchable) return;
    let cancelled = false;
    async function search() {
      setPatientState('loading');
      try {
        const res = await listPatients(token!, { query: debounced, pageSize: PATIENT_LIMIT });
        if (cancelled) return;
        setPatients(res.items.slice(0, PATIENT_LIMIT));
        setPatientState('idle');
      } catch {
        if (!cancelled) {
          setPatients([]);
          setPatientState('error');
        }
      }
    }
    void search();
    return () => {
      cancelled = true;
    };
  }, [open, token, debounced, searchable, searchAttempt]);

  const go = React.useCallback(
    (href: string) => {
      // Con cambios sin guardar, la paleta se cierra como con Esc (retira su
      // entrada del historial) y la guarda pregunta antes de navegar.
      if (hasUnsavedChanges() && requestNavigation(href)) {
        onOpenChange(false);
        return;
      }
      skipBack();
      onOpenChange(false);
      router.push(href);
    },
    [onOpenChange, router, skipBack],
  );

  const options = React.useMemo<Option[]>(() => {
    const q = fold(query.trim());
    const matches = (...texts: (string | undefined)[]) => !q || texts.some((t) => t && fold(t).includes(q));
    const result: Option[] = [];
    if (searchable && query.trim().length >= 2) {
      for (const p of patients) {
        const doc = documentText(dtoDocTypeName(p), p.docNumber);
        result.push({
          id: `patient-${p.id}`,
          group: 'patients',
          label: `${p.firstName} ${p.lastName}`.trim(),
          hint: doc ?? copy.noDocument,
          icon: UserRound,
          run: () => go(`/patients/${p.id}`),
        });
      }
    }
    for (const item of ALL_NAV_ITEMS) {
      if (!canSee(item, role, permissions)) continue;
      const label = item.fullLabel ?? item.label;
      if (!matches(label, item.tabLabel)) continue;
      result.push({ id: `nav-${item.href}`, group: 'goto', label, icon: item.icon, run: () => go(item.href) });
    }
    if (q && role && matches(copy.myDay, copy.myDayHint)) {
      result.push({
        id: 'nav-my-day',
        group: 'goto',
        label: copy.myDay,
        hint: copy.myDayHint,
        icon: ListTodo,
        run: () => go('/dashboard#pendientes'),
      });
    }
    // DX-201: «Tareas» tampoco gasta entrada en la barra (presupuesto de 900
    // px): se llega desde su contador en la cabecera, «Pendientes» y aquí.
    if (q && canUseStaffTasks(role) && matches(copy.tasks, copy.tasksHint)) {
      result.push({
        id: 'nav-tasks',
        group: 'goto',
        label: copy.tasks,
        hint: copy.tasksHint,
        icon: ListTodo,
        run: () => go(TASKS_HREF),
      });
    }
    // DX-015: la lista de recall no gasta entrada en la barra (presupuesto de
    // 900 px, DESIGN.md → Navigation): se llega desde «Mi día» y desde aquí.
    if (q && canManageRecall(role) && matches(copy.recall, copy.recallHint)) {
      result.push({
        id: 'nav-recall',
        group: 'goto',
        label: copy.recall,
        hint: copy.recallHint,
        icon: PhoneCall,
        run: () => go('/recall'),
      });
    }
    // DX-342: tampoco gasta entrada en la barra; se llega desde Pacientes y desde aquí.
    if (q && canReviewMajority(role) && matches(copy.comingOfAge, copy.comingOfAgeHint)) {
      result.push({
        id: 'nav-coming-of-age',
        group: 'goto',
        label: copy.comingOfAge,
        hint: copy.comingOfAgeHint,
        icon: Cake,
        run: () => go(COMING_OF_AGE_HREF),
      });
    }
    // DX-266: tampoco gasta entrada en la barra; solo ADMIN.
    if (q && canManageDuplicates(role) && matches(copy.duplicates, copy.duplicatesHint)) {
      result.push({
        id: 'nav-duplicates',
        group: 'goto',
        label: copy.duplicates,
        hint: copy.duplicatesHint,
        icon: UsersRound,
        run: () => go(DUPLICATES_HREF),
      });
    }
    // DX-572: tampoco gasta entrada en la barra; los cuatro roles. Se llega
    // también desde la pestaña «Órdenes» de la ficha.
    if (q && canReadExternalOrders(role) && matches(copy.pendingOrders, copy.pendingOrdersHint)) {
      result.push({
        id: 'nav-pending-external-orders',
        group: 'goto',
        label: copy.pendingOrders,
        hint: copy.pendingOrdersHint,
        icon: ClipboardList,
        run: () => go(PENDING_EXTERNAL_ORDERS_HREF),
      });
    }
    // DX-192: tampoco gasta entrada en la barra (presupuesto de 900 px); el
    // personal clínico. Se llega también desde Inventario (quien lo ve).
    if (q && canUseSterilization(role) && matches(copy.sterilization, copy.sterilizationHint)) {
      result.push({
        id: 'nav-sterilization',
        group: 'goto',
        label: copy.sterilization,
        hint: copy.sterilizationHint,
        icon: ShieldCheck,
        run: () => go(STERILIZATION_HREF),
      });
    }
    // DX-017: tampoco gasta entrada en la barra (presupuesto de 900 px); los
    // cuatro roles. Se llega también desde la sección «Laboratorio» de la ficha.
    if (q && canReadLabOrders(role) && matches(copy.labOrders, copy.labOrdersHint)) {
      result.push({
        id: 'nav-lab-orders',
        group: 'goto',
        label: copy.labOrders,
        hint: copy.labOrdersHint,
        icon: Factory,
        run: () => go(LAB_ORDERS_HREF),
      });
    }
    // DX-018: tampoco gasta entrada en la barra; ADMIN y DENTIST (lo suyo).
    // Se llega también desde Reportes y Ajustes › Honorarios.
    if (q && canViewCommissions(role) && matches(copy.commissions, copy.commissionsHint)) {
      result.push({
        id: 'nav-commissions',
        group: 'goto',
        label: copy.commissions,
        hint: copy.commissionsHint,
        icon: Percent,
        run: () => go(COMMISSIONS_HREF),
      });
    }
    // DX-556: el informe de descuentos (DX-204, solo ADMIN) dejó la barra a
    // «Prospectos»; se llega desde aquí y desde Ajustes › Descuentos.
    if (q && role === 'ADMIN' && matches(copy.discounts, copy.discountsHint)) {
      result.push({
        id: 'nav-discounts',
        group: 'goto',
        label: copy.discounts,
        hint: copy.discountsHint,
        icon: BadgePercent,
        run: () => go('/caja/descuentos'),
      });
    }
    // DX-016: la bandeja de la reserva online no gasta entrada en la barra
    // (presupuesto de 900 px); se llega desde Pendientes de Inicio y desde aquí.
    if (q && canReviewOnlineRequests(role) && matches(copy.onlineRequests, copy.onlineRequestsHint, 'reserva')) {
      result.push({
        id: 'nav-online-requests',
        group: 'goto',
        label: copy.onlineRequests,
        hint: copy.onlineRequestsHint,
        icon: CalendarCheck2,
        run: () => go(ONLINE_REQUESTS_HREF),
      });
    }
    // Las pantallas de Ajustes solo al escribir: sin texto, la lista es corta.
    if (q) {
      for (const section of visibleSettingsSections(role)) {
        for (const entry of section.entries) {
          if (!matches(entry.label, section.title)) continue;
          result.push({
            id: `settings-${entry.href}`,
            group: 'goto',
            label: entry.label,
            hint: `${copy.settingsHint} · ${section.title}`,
            icon: entry.icon,
            run: () => go(entry.href),
          });
        }
      }
    }
    const actions: Option[] = [
      {
        id: 'action-new-appointment',
        group: 'actions',
        label: copy.newAppointment,
        icon: CalendarPlus,
        run: () => {
          if (typeof window !== 'undefined' && window.location.pathname === '/agenda') {
            skipBack();
            onOpenChange(false);
            window.dispatchEvent(new Event(NEW_APPOINTMENT_EVENT));
          } else {
            go(`/agenda?${NEW_APPOINTMENT_PARAM}=cita`);
          }
        },
      },
      { id: 'action-new-patient', group: 'actions', label: copy.newPatient, icon: UserPlus, run: () => go('/patients/new') },
      ...(onOpenCaller
        ? [
            {
              id: 'action-caller',
              group: 'actions' as const,
              label: copy.caller,
              icon: Phone,
              run: () => {
                skipBack();
                onOpenChange(false);
                onOpenCaller();
              },
            },
          ]
        : []),
    ];
    for (const a of actions) if (matches(a.label)) result.push(a);
    return result;
  }, [query, searchable, patients, role, permissions, go, onOpenChange, skipBack, onOpenCaller]);

  const activeIndex = options.length === 0 ? -1 : Math.min(active, options.length - 1);
  const activeOption = activeIndex >= 0 ? options[activeIndex] : undefined;
  const optionDomId = (o: Option) => `${listId}-${o.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  React.useEffect(() => {
    if (!activeOption) return;
    const el = document.getElementById(optionDomId(activeOption));
    el?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOption?.id]);

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    // El campo es un combobox expandido, y `DialogContent` no se cierra con
    // Esc mientras uno lo está (`keepOpenWhileComboboxExpanded`, pensado para
    // los desplegables dentro de un formulario). Aquí la lista ES el diálogo:
    // Esc lo cierra.
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (options.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((activeIndex + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((activeIndex - 1 + options.length) % options.length);
    } else if (event.key === 'Home' && event.ctrlKey) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End' && event.ctrlKey) {
      event.preventDefault();
      setActive(options.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      activeOption?.run();
    }
  }

  const groups: { id: Option['group']; label: string }[] = [
    { id: 'patients', label: copy.patients },
    { id: 'goto', label: copy.goTo },
    { id: 'actions', label: copy.actions },
  ];
  const trimmed = query.trim();
  let status: string | null = null;
  if (trimmed.length === 1) status = copy.minChars;
  else if (trimmed.length >= 2 && patientState === 'loading') status = copy.searching;
  const searchError = trimmed.length >= 2 && patientState === 'error';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="command-palette"
        className={cn(
          'flex max-w-xl flex-col gap-0 overflow-hidden p-0',
          'md:top-[12dvh] md:max-h-[min(36rem,76dvh)] md:translate-y-0',
          // Teléfono: pantalla completa (el teclado ocupa la mitad de abajo).
          'max-md:inset-0 max-md:h-[100dvh] max-md:max-h-none max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:border-0',
        )}
      >
        <DialogTitle className="sr-only">{copy.title}</DialogTitle>
        <DialogDescription className="sr-only">{copy.description}</DialogDescription>
        <div className="flex items-center gap-2 border-b border-border px-4 pt-[env(safe-area-inset-top)] pr-12">
          <Search aria-hidden className="size-4 shrink-0 text-muted" />
          <input
            autoFocus
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeOption ? optionDomId(activeOption) : undefined}
            aria-label={copy.title}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={copy.placeholder}
            autoComplete="off"
            spellCheck={false}
            className="h-14 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-faint md:text-sm"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {searchError && (
            <div className="flex flex-col items-start gap-2 px-3 py-2">
              <InlineError>{copy.searchFailed}</InlineError>
              <Button type="button" variant="secondary" size="sm" onClick={() => setSearchAttempt((n) => n + 1)}>
                {copy.retry}
              </Button>
            </div>
          )}
          {status && (
            <p role="status" className="px-3 py-2 text-sm text-muted">
              {status}
            </p>
          )}
          <ul id={listId} ref={listRef} role="listbox" aria-label={copy.title} className="flex flex-col">
            {groups.map((g) => {
              const items = options.filter((o) => o.group === g.id);
              if (items.length === 0) return null;
              const headingId = `${listId}-${g.id}`;
              return (
                <li key={g.id} role="presentation" className="flex flex-col">
                  <p id={headingId} aria-hidden className="t-overline px-3 pb-1 pt-3">
                    {g.label}
                  </p>
                  <ul role="group" aria-labelledby={headingId} className="flex flex-col">
                    {items.map((o) => {
                      const selected = o === activeOption;
                      const Icon = o.icon;
                      return (
                        <li
                          key={o.id}
                          id={optionDomId(o)}
                          role="option"
                          aria-selected={selected}
                          onMouseMove={() => setActive(options.indexOf(o))}
                          onClick={() => o.run()}
                          className={cn(
                            'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm',
                            selected ? 'bg-primary-subtle text-primary-subtle-text' : 'text-ink',
                          )}
                        >
                          <Icon className={cn('size-4 shrink-0', selected ? '' : 'text-muted')} />
                          <span className="min-w-0 flex-1 truncate font-medium">{o.label}</span>
                          {o.hint && (
                            <span className={cn('t-data min-w-0 max-w-[50%] truncate text-xs', selected ? '' : 'text-muted')}>
                              {o.hint}
                            </span>
                          )}
                          {selected && <CornerDownLeft aria-hidden className="size-3.5 shrink-0 max-md:hidden" />}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
          {options.length === 0 && !status && !searchError && (
            <p role="status" className="px-3 py-6 text-center text-sm text-muted">
              {copy.noResults(trimmed)}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Pequeña insignia del atajo: ⌘K en Mac, Ctrl K en el resto. */
export function ShortcutHint({ className }: { className?: string }) {
  const [mac, setMac] = React.useState(false);
  React.useEffect(() => {
    const detect = () => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
    detect();
  }, []);
  return (
    <kbd
      className={cn(
        'inline-flex h-5 items-center rounded border border-border bg-surface-sunken px-1.5 font-sans text-[0.6875rem] font-medium text-muted',
        className,
      )}
    >
      {mac ? '⌘K' : 'Ctrl K'}
    </kbd>
  );
}
