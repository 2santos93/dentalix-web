import { canManageCommissions } from '@/lib/commissions/commissions-api';
import { canManageWaitingRoomScreens } from '@/lib/waiting-room/waiting-room-api';
import { canManageIntegrations } from '@/lib/integrations/integrations-api';
import { canExportClinicData } from '@/lib/clinic-exports/clinic-exports-api';
import type { ComponentType } from 'react';
import {
  Archive,
  Armchair,
  ArrowLeftRight,
  BadgePercent,
  BellRing,
  Hourglass,
  Building2,
  Store,
  CalendarClock,
  CalendarDays,
  CalendarCheck2,
  ClipboardClock,
  ClipboardList,
  ClipboardPlus,
  Repeat,
  Stethoscope,
  Syringe,
  Coins,
  FileBadge,
  FileClock,
  Clock,
  FileSignature,
  FileUp,
  Globe,
  Handshake,
  History,
  IdCard,
  KeyRound,
  Landmark,
  LifeBuoy,
  ListChecks,
  ListOrdered,
  MonitorPlay,
  NotebookPen,
  Pill,
  Plug,
  ScanBarcode,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Languages,
  MailCheck,
  MessageSquareText,
  UserRound,
  Wallet,
  Smile,
  ThumbsUp,
  Activity,
  Factory,
  Percent,
  Megaphone,
  ShieldPlus,
} from 'lucide-react';
import { canManageOrthoSettings } from '@/lib/ortho/ortho-roles';
import { canManagePerioSettings, PERIO_SETTINGS_HREF } from '@/lib/perio/perio-roles';
import { canManageDentalLabs } from '@/lib/lab-orders/lab-orders-roles';
import type { ClinicRole } from '@/lib/me/me-api';
import { canManagePatientLanguages } from '@/lib/patients/patient-languages';
import { canManageCertificateSettings } from '@/lib/certificates/certificates-api';
import { canManageExternalOrderSettings } from '@/lib/external-orders/external-orders-api';
import { canManageConsentTemplates } from '@/lib/consents/consents-api';
import { canManagePrescriptionSettings } from '@/lib/prescriptions/prescriptions-api';
import { canManageAnestheticCatalog } from '@/lib/anesthesia/anesthesia-api';
import { canManageAppointmentTypes } from '@/lib/appointments/appointment-types-api';
import { canManageRecallTypes } from '@/lib/recall/recall-api';
import { canManageSlotOfferSettings } from '@/lib/appointments/slot-offer-settings-api';
import { canManageOnlineBooking } from '@/lib/online-booking/online-booking-api';
import { canManageChairs } from '@/lib/chairs/chairs-api';
import { canManageLeadSettings } from '@/lib/leads/leads-api';
import { canManagePatientSources } from '@/lib/patients/patient-sources-api';
import { canManageEquipment } from '@/lib/equipment/equipment-api';
import { canManagePayers } from '@/lib/payers/payers-api';
import { canManagePriceLists } from '@/lib/price-lists/price-lists-api';
import { canManageAgreements } from '@/lib/agreements/agreements-api';
import { canManageNoteTemplates } from '@/lib/clinical-notes/note-templates-api';
import { canManagePlanTemplates } from '@/lib/treatment-plans/plan-templates-api';
import { canManagePostOpTemplates } from '@/lib/postop/postop-api';
import { canManageReminders } from '@/lib/reminders/reminders-api';
import { canManageMembershipPlans } from '@/lib/memberships/memberships-api';
import { canManageSurvey } from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { canManageDiscounts } from '@/lib/discounts/discounts-api';
import { canManageCashSessions } from '@/lib/cash-sessions/cash-sessions-api';
import { canManageExchangeRates } from '@/lib/exchange/exchange-settings-api';
import { canManageCurrencyTexts } from '@/lib/exchange/currency-texts-api';
import { canManageAnamnesisSettings } from '@/lib/clinical/medical-alerts';
import { canManageDocumentTypeNames } from '@/lib/patients/document-type-names-api';
import { canManagePatientSettings } from '@/lib/patients/patient-settings-api';
import { canManageDomains } from '@/lib/domains/domains-api';
import { canImportPatients } from '@/lib/patient-imports/patient-imports-api';
import { canManageLocationCalendar } from '@/lib/locations/location-calendar';
import { canSearchImplantLots } from '@/lib/implants/implants-api';
import { canReadSupportAccesses } from '@/lib/support-accesses/support-accesses-api';
import { canReadAuditLog } from '@/lib/audit/audit-api';
import { canManageClinicSettings } from '@/lib/clinic/clinic-settings-api';
import { canManageWeeklyDigest } from '@/lib/clinic/weekly-digest-api';
import { canManageMessageTemplates } from '@/lib/message-templates/message-templates-api';
import { canManageSecurityPolicy } from '@/lib/auth/mfa-api';
import { STERILIZATION_SETTINGS_HREF, canManageSterilization } from '@/lib/sterilization/sterilization-api';

export interface SettingsEntry {
  href: string;
  label: string;
  /** Una línea: para qué sirve la pantalla. */
  description: string;
  icon: ComponentType<{ className?: string }>;
  /**
   * Quién ve la entrada, con la misma función que decide la pantalla. Sin
   * `visible`, la ven todos (la leen todos y solo ADMIN cambia). Solo decide
   * qué se PINTA: el rol sale del token y la API sigue respondiendo 403.
   */
  visible?: (role: ClinicRole | null) => boolean;
}

export interface SettingsSection {
  id: string;
  title: string;
  entries: SettingsEntry[];
}

/** Enlace «← Ajustes» de la cabecera de cada pantalla de ajustes. */
export const SETTINGS_BACK = { href: '/settings', label: 'Ajustes' } as const;

/**
 * Índice de Ajustes (DX-282): la única entrada a las pantallas de ajustes de la
 * clínica. Antes vivían en el menú de cuenta, que con 21 entradas ya no cabía
 * en una pantalla de recepción (FE-062).
 *
 * Es el mapa completo (B6): «Tu cuenta» (Mi perfil) arriba y las herramientas
 * y registros (importar, implantes, accesos de soporte, auditoría) aparte de
 * las políticas. La misma lista alimenta el índice (móvil y escritorio) y la
 * sub-navegación persistente de escritorio (`SettingsNav`). La etiqueta de
 * cada entrada es EXACTAMENTE el título de su pantalla.
 *
 * Añadir un ajuste es añadir una línea a la sección que toca. Un test comprueba
 * que toda carpeta de `src/app/(app)/settings` tiene su entrada aquí.
 */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: 'cuenta',
    title: 'Tu cuenta',
    entries: [
      {
        href: '/settings/profile',
        label: 'Mi perfil',
        description: 'Tu nombre, tu foto, tu contraseña y la verificación en dos pasos.',
        icon: UserRound,
      },
    ],
  },
  {
    id: 'clinica',
    title: 'Clínica y sedes',
    entries: [
      // DX-019: marca y datos fiscales de la clínica.
      {
        href: '/settings/clinica',
        label: 'Datos de la clínica',
        description: 'Nombre, logo y color de la marca, y los datos fiscales y de contacto que salen en los documentos.',
        icon: Store,
        visible: canManageClinicSettings,
      },
      // G1: alta y edición de sedes (moneda, zona, formato); DX-319: datos legales.
      {
        href: '/settings/sedes',
        label: 'Sedes',
        description: 'Alta de sedes, su país, moneda, zona horaria y formato, sus datos legales y su política de cancelación.',
        icon: Building2,
      },
      // DX-316.
      {
        href: '/settings/calendario',
        label: 'Calendario de la sede',
        description: 'Días hábiles y festivos de cada sede, para los plazos en días hábiles.',
        icon: CalendarDays,
        visible: canManageLocationCalendar,
      },
      // DX-328.
      {
        href: '/settings/mayoria-de-edad',
        label: 'Mayoría de edad',
        description: 'Desde qué edad el paciente recibe sus propios avisos y recibos.',
        icon: UserCheck,
        visible: canManagePatientSettings,
      },
      // DX-327.
      {
        href: '/settings/tipos-de-documento',
        label: 'Nombres de documentos',
        description: 'Cómo se llama cada tipo de documento en tu clínica. Se usa en fichas, recibos, recetas y consentimientos, y al importar pacientes.',
        icon: IdCard,
        visible: canManageDocumentTypeNames,
      },
      // DX-497.
      {
        href: '/settings/idiomas-de-pacientes',
        label: 'Idiomas de los pacientes',
        description: 'Los idiomas en que se puede escribir a cada paciente: recordatorio y página para confirmar la cita.',
        icon: Languages,
        visible: canManagePatientLanguages,
      },
      // DX-565: los textos de los mensajes al paciente (email y WhatsApp).
      {
        href: '/settings/mensajes',
        label: 'Mensajes',
        description: 'Los textos de los emails y WhatsApp que reciben los pacientes, en cada idioma.',
        icon: MessageSquareText,
        visible: canManageMessageTemplates,
      },
      // DX-568: el email semanal con las cifras de cada sede.
      {
        href: '/settings/resumen-semanal',
        label: 'Resumen semanal',
        description: 'Un email cada semana con las cifras de cada sede frente a la anterior, para los administradores que elijas.',
        icon: MailCheck,
        visible: canManageWeeklyDigest,
      },
    ],
  },
  {
    id: 'agenda',
    title: 'Agenda',
    entries: [
      // Aplica a la sede activa del selector de sede.
      {
        href: '/settings/horarios',
        label: 'Horarios',
        description: 'Horario de atención de la sede y turnos de cada profesional.',
        icon: Clock,
      },
      // DX-121.
      {
        href: '/settings/tipos-de-cita',
        label: 'Tipos de cita',
        description: 'Duración y color de cada tipo de cita.',
        icon: CalendarClock,
        visible: canManageAppointmentTypes,
      },
      // DX-211.
      {
        href: '/settings/sillones',
        label: 'Sillones',
        description: 'Los sillones de cada sede, su orden en la agenda y su profesional por defecto.',
        icon: Armchair,
        visible: canManageChairs,
      },
      // DX-588: el televisor de la sala de espera.
      {
        href: '/settings/pantallas-de-sala',
        label: 'Pantallas de sala de espera',
        description: 'El televisor de la sala: quién espera y a quién llaman, por un enlace de solo lectura.',
        icon: MonitorPlay,
        visible: canManageWaitingRoomScreens,
      },
      // DX-192: autoclaves de cada sede y frecuencia mínima del indicador biológico.
      {
        href: STERILIZATION_SETTINGS_HREF,
        label: 'Esterilización',
        description: 'Los autoclaves de cada sede y cada cuánto toca un indicador biológico negativo.',
        icon: ShieldPlus,
        visible: canManageSterilization,
      },
      // DX-542.
      {
        href: '/settings/equipos',
        label: 'Equipos biomédicos',
        description: 'Inventario de equipos de cada sede, su hoja de vida y sus mantenimientos.',
        icon: Stethoscope,
        visible: canManageEquipment,
      },
      // DX-448: caducidad y antelación de la oferta de hueco por enlace.
      {
        href: '/settings/ofertas-de-hueco',
        label: 'Ofertas de hueco',
        description: 'Cuánto antes del hueco caduca el enlace de la oferta y con cuánta antelación se puede enviar.',
        icon: Hourglass,
        visible: canManageSlotOfferSettings,
      },
      // DX-016: la página pública /reservar.
      {
        href: '/settings/reserva-online',
        label: 'Reserva online',
        description: 'La página donde los pacientes piden o reservan cita por internet y qué tratamientos ofrece.',
        icon: CalendarCheck2,
        visible: canManageOnlineBooking,
      },
      // DX-556: motivos de los prospectos y conservación de los perdidos.
      {
        href: '/settings/prospectos',
        label: 'Prospectos',
        description: 'Motivos de interés y de pérdida de los prospectos, y cuánto se conservan los perdidos.',
        icon: UserPlus,
        visible: canManageLeadSettings,
      },
      // DX-172: las opciones de «¿Cómo nos conoció?».
      {
        href: '/settings/origen-de-pacientes',
        label: 'Origen de pacientes',
        description: 'Las opciones de «¿Cómo nos conoció?» al dar de alta un paciente: canales, recomendaciones y profesionales externos.',
        icon: Megaphone,
        visible: canManagePatientSources,
      },
      // DX-026.
      {
        href: '/settings/recordatorios',
        label: 'Recordatorios',
        description: 'Avisos antes de cada cita por correo o WhatsApp, y el asistente que contesta en WhatsApp, por sede.',
        icon: BellRing,
        visible: canManageReminders,
      },
      // DX-015-bis: tipos de recall, sus disparadores y la exclusión.
      {
        href: '/settings/recall',
        label: 'Recall',
        description: 'Cada cuánto vuelve el paciente, qué reinicia el plazo, qué se excluye y cuántas veces se le llama.',
        icon: Repeat,
        visible: canManageRecallTypes,
      },
      // DX-171: la encuesta tras la visita y su enlace de reseña, por sede; solo ADMIN.
      {
        href: '/settings/encuesta-de-satisfaccion',
        label: 'Encuesta de satisfacción',
        description: 'La encuesta que recibe el paciente tras su visita, por sede, y el enlace para dejar una reseña.',
        icon: ThumbsUp,
        visible: canManageSurvey,
      },
    ],
  },
  {
    id: 'cobro',
    title: 'Cobro',
    entries: [
      // DX-027.
      {
        href: '/settings/caja',
        label: 'Caja',
        // DX-515-bis: también los medios de pago (DX-377) y el recibo (DX-515);
        // DX-091: y el cierre contable.
        description:
          'Cómo se abre y se cierra la caja por turno, con qué medios se cobra, qué dice el recibo y el cierre contable.',
        icon: Wallet,
        visible: canManageCashSessions,
      },
      // DX-374.
      {
        href: '/settings/tasa-de-cambio',
        label: 'Tasa de cambio',
        description: 'Si la tasa del día la da un proveedor o la registra la clínica, y las tasas registradas.',
        icon: ArrowLeftRight,
        visible: canManageExchangeRates,
      },
      // DX-517.
      {
        href: '/settings/monedas',
        label: 'Monedas',
        description: 'Cómo se escribe cada moneda en importes, recibos y mensajes, y en qué moneda está el catálogo de precios.',
        icon: Coins,
        visible: canManageCurrencyTexts,
      },
      // DX-204.
      {
        href: '/settings/descuentos',
        label: 'Descuentos',
        description: 'Cuánto puede descontar cada rol y cuándo hay que decir el motivo.',
        icon: BadgePercent,
        visible: canManageDiscounts,
      },
      // DX-153.
      {
        href: '/settings/pagadores',
        label: 'Pagadores',
        description: 'Aseguradoras, planes prepago y demás entidades que pagan por el paciente.',
        icon: Landmark,
        visible: canManagePayers,
      },
      // DX-105.
      {
        href: '/settings/convenios',
        label: 'Convenios',
        description: 'Condiciones pactadas con un pagador: descuento o lista de precios.',
        icon: Handshake,
        visible: canManageAgreements,
      },
      // DX-206.
      {
        href: '/settings/planes-de-la-clinica',
        label: 'Planes de la clínica',
        description: 'Cuota, prestaciones incluidas al año y descuento para los pacientes que se hacen socios.',
        icon: IdCard,
        visible: canManageMembershipPlans,
      },
      {
        href: '/settings/listas-de-precios',
        label: 'Listas de precios',
        description: 'Precios propios por sede o por convenio.',
        icon: ListOrdered,
        visible: canManagePriceLists,
      },
      // DX-379: la leen todos; solo ADMIN la cambia (la pantalla y la API).
      // DX-561: el seguimiento automático es una subpantalla
      // (/settings/presupuestos/seguimiento, solo ADMIN): no cuenta como entrada.
      {
        href: '/settings/presupuestos',
        label: 'Presupuestos',
        description: 'Cuántos días valen los precios de un presupuesto y su seguimiento automático.',
        icon: FileClock,
      },
    ],
  },
  {
    id: 'historia',
    title: 'Historia clínica',
    entries: [
      // DX-247.
      {
        href: '/settings/historia-clinica',
        label: 'Historia clínica',
        description: 'Vigencia de la anamnesis, conservación de la historia clínica y aviso de registro profesional.',
        icon: ClipboardClock,
        visible: canManageAnamnesisSettings,
      },
      // DX-170.
      {
        href: '/settings/plantillas-de-evolucion',
        label: 'Plantillas de evolución',
        description: 'Preguntas guía para redactar las evoluciones.',
        icon: NotebookPen,
        visible: canManageNoteTemplates,
      },
      // DX-190.
      {
        href: '/settings/ortodoncia',
        label: 'Ortodoncia',
        description: 'Activar el caso de ortodoncia en la ficha y los calibres de arco del control.',
        icon: Smile,
        visible: canManageOrthoSettings,
      },
      // DX-066.
      {
        href: PERIO_SETTINGS_HREF,
        label: 'Periodontograma',
        description: 'Desde qué sondaje una bolsa está en alerta o es severa: colorea la carta y cuenta los índices.',
        icon: Activity,
        visible: canManagePerioSettings,
      },
      // DX-559.
      {
        href: '/settings/plantillas-de-plan',
        label: 'Plantillas de plan',
        description: 'Procedimientos de un caso habitual, por visitas, para el plan de tratamiento.',
        icon: ListChecks,
        visible: canManagePlanTemplates,
      },
      // DX-006.
      {
        href: '/settings/consentimientos',
        label: 'Consentimientos informados',
        description: 'Plantillas de consentimiento informado que firma el paciente.',
        icon: FileSignature,
        visible: canManageConsentTemplates,
      },
      // DX-013, DX-324.
      {
        href: '/settings/recetas',
        label: 'Recetas',
        description: 'Plantillas y datos que imprime la receta.',
        icon: Pill,
        visible: canManagePrescriptionSettings,
      },
      // DX-408: el catálogo de anestésicos (DX-307).
      {
        href: '/settings/anestesicos',
        label: 'Anestésicos',
        description: 'Concentración, carpule y dosis máximas de los anestésicos que se registran en la evolución.',
        icon: Syringe,
        visible: canManageAnestheticCatalog,
      },
      // DX-306.
      {
        href: '/settings/certificados',
        label: 'Certificados',
        description: 'Días de reposo y diagnóstico en los certificados del paciente.',
        icon: FileBadge,
        visible: canManageCertificateSettings,
      },
      // DX-572.
      {
        href: '/settings/ordenes-externas',
        label: 'Órdenes externas',
        description: 'Plantillas de órdenes de estudios y referencias, y el plazo para darlas por vencidas.',
        icon: ClipboardPlus,
        visible: canManageExternalOrderSettings,
      },
      // DX-018.
      {
        href: '/settings/honorarios',
        label: 'Honorarios',
        description: 'Qué porcentaje cobra cada odontólogo: sobre lo cobrado o lo producido, y cuándo se libera.',
        icon: Percent,
        visible: canManageCommissions,
      },
      // DX-017.
      {
        href: '/settings/laboratorios',
        label: 'Laboratorios dentales',
        description: 'Los laboratorios a los que se mandan coronas y prótesis, con sus servicios y plazos.',
        icon: Factory,
        visible: canManageDentalLabs,
      },
      // DX-222.
      {
        href: '/settings/indicaciones',
        label: 'Indicaciones postoperatorias',
        description: 'Plantillas de indicaciones que se entregan tras un procedimiento.',
        icon: ClipboardList,
        visible: canManagePostOpTemplates,
      },
    ],
  },
  {
    id: 'datos',
    title: 'Datos y seguridad',
    entries: [
      // DX-037: todos la leen; solo ADMIN publica.
      {
        href: '/settings/privacidad',
        label: 'Privacidad de datos',
        description: 'Política de tratamiento de datos que acepta el paciente.',
        icon: ShieldCheck,
      },
      // DX-021.
      {
        href: '/settings/seguridad',
        label: 'Seguridad de la clínica',
        description: 'Qué se exige para entrar a los datos de la clínica.',
        icon: KeyRound,
        visible: canManageSecurityPolicy,
      },
      // SEC-009.
      {
        href: '/settings/dominios',
        label: 'Dominios propios',
        description: 'Un dominio de la clínica desde el que el equipo entra a Dentalix.',
        icon: Globe,
        visible: canManageDomains,
      },
    ],
  },
  {
    id: 'herramientas',
    title: 'Herramientas y registros',
    entries: [
      // DX-107.
      {
        href: '/settings/importar-pacientes',
        label: 'Importar pacientes',
        description: 'Traer pacientes y saldos desde una hoja CSV o Excel.',
        icon: FileUp,
        visible: canImportPatients,
      },
      // DX-053: el volcado de toda la clínica (ZIP de CSV), solo ADMIN.
      {
        href: '/settings/exportar-datos',
        label: 'Exportar datos',
        description: 'Descargar todos los datos de la clínica en un ZIP de hojas CSV.',
        icon: Archive,
        visible: canExportClinicData,
      },
      // DX-578: claves de la API y avisos a otros programas, solo ADMIN.
      {
        href: '/settings/integraciones',
        label: 'Integraciones',
        description: 'Conectar otros programas: claves de lectura y avisos de citas y cobros.',
        icon: Plug,
        visible: canManageIntegrations,
      },
      // DX-191.
      {
        href: '/settings/implantes',
        label: 'Implantes',
        description: 'Buscar implantes colocados por lote y exportarlos.',
        icon: ScanBarcode,
        visible: canSearchImplantLots,
      },
      // SEC-008.
      {
        href: '/settings/accesos-de-soporte',
        label: 'Accesos de soporte',
        description: 'Cuándo y por qué entró el soporte de Dentalix a la clínica.',
        icon: LifeBuoy,
        visible: canReadSupportAccesses,
      },
      // DX-009: AUDIT_READ_ROLES (lleva IP y user agent). Antes en la barra
      // lateral; desde M2 en Ajustes, junto a los accesos de soporte.
      {
        href: '/settings/auditoria',
        label: 'Auditoría',
        description: 'Quién vio o cambió qué y cuándo: altas, consultas y cambios de la clínica.',
        icon: History,
        visible: canReadAuditLog,
      },
    ],
  },
];

/** Las secciones con lo que `role` puede abrir; sin entradas, la sección no sale. */
export function visibleSettingsSections(role: ClinicRole | null): SettingsSection[] {
  return SETTINGS_SECTIONS.map((section) => ({
    ...section,
    entries: section.entries.filter((entry) => !entry.visible || entry.visible(role)),
  })).filter((section) => section.entries.length > 0);
}
