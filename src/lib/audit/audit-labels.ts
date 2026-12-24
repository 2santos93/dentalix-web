import type { AuditAction, AuditEvent, AuditResourceType } from './audit-api';
import type { ClinicRole } from '@/lib/me/me-api';
import type { BadgeProps } from '@/components/ui/badge';
import { NO_SEDE_FORMAT, sedeCivilDate, sedeMoney } from '@/lib/format/sede-number';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { sedeMinute, type SedeClock } from '@/lib/locations/sede-clock';
import { DOC_TYPE_LABEL, genericDocTypeName } from '@/lib/patients/doc-type';
import type { DocType } from '@/lib/patients/patients-api';
import { centsToAmount, roundCents } from '@/lib/money/round';

// Copy en español (i18n-ready), como el resto de etiquetas de dominio.

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  VIEW: 'Consulta',
  CREATE: 'Alta',
  UPDATE: 'Modificación',
  DELETE: 'Eliminación',
  SIGN: 'Firma',
  VOID: 'Anulación',
  LOGIN: 'Inicio de sesión',
  LOGIN_FAILED: 'Inicio de sesión fallido',
  PASSWORD_RESET: 'Contraseña restablecida',
  EXPORT: 'Exportación',
  PRINT: 'Impresión',
  // DX-136: enviar el recibo de caja por email.
  SEND: 'Envío por email',
  // DX-359: el usuario cambia su propia contraseña (cierra sus demás sesiones).
  PASSWORD_CHANGE: 'Contraseña cambiada',
};

export const AUDIT_ACTION_OPTIONS = Object.keys(AUDIT_ACTION_LABELS) as AuditAction[];

/**
 * Tono de la etiqueta: neutro para leer, ámbar para lo que cambia o retira un
 * dato, rojo solo para el login fallido (lo único que es una alerta).
 */
export const AUDIT_ACTION_VARIANT: Record<AuditAction, NonNullable<BadgeProps['variant']>> = {
  VIEW: 'neutral',
  CREATE: 'success',
  UPDATE: 'warning',
  DELETE: 'warning',
  SIGN: 'success',
  VOID: 'warning',
  LOGIN: 'neutral',
  LOGIN_FAILED: 'danger',
  PASSWORD_RESET: 'warning',
  EXPORT: 'neutral',
  PRINT: 'neutral',
  SEND: 'neutral',
  PASSWORD_CHANGE: 'warning',
};

export const AUDIT_RESOURCE_LABELS: Record<AuditResourceType, string> = {
  SESSION: 'Sesión',
  PATIENT: 'Ficha del paciente',
  MEDICAL_HISTORY: 'Historia clínica',
  CLINICAL_ENTRY: 'Evolución',
  ODONTOGRAM: 'Odontograma',
  PERIO_EXAM: 'Periodontograma',
  CONSENT: 'Consentimiento',
  DATA_CONSENT: 'Autorización de datos',
  PRESCRIPTION: 'Receta',
  TREATMENT_PLAN: 'Plan de tratamiento',
  TREATMENT_PLAN_ITEM: 'Ítem del plan',
  PAYMENT: 'Abono',
  PAYMENT_PLAN: 'Plan de cuotas',
  ACCOUNT_STATEMENT: 'Estado de cuenta',
  CLINICAL_ENTRY_ADDENDUM: 'Adenda de evolución',
  // DX-121: mover una cita (hora y profesional antes/después).
  APPOINTMENT: 'Cita',
  // DX-122: bloqueos de agenda y «Pendientes por agendar».
  SCHEDULE_BLOCK: 'Bloqueo de agenda',
  WAITLIST_ENTRY: 'Pendiente por agendar',
  // DX-048: un ADMIN desbloquea el inicio de sesión de un miembro.
  STAFF_MEMBER: 'Miembro del personal',
  // DX-136: recibo de caja de un abono (ver, reimprimir, enviar).
  PAYMENT_RECEIPT: 'Recibo de caja',
  // DX-401: resumen de los recibos de un paciente en un periodo.
  PAYMENT_RECEIPT_SUMMARY: 'Resumen de recibos',
  // DX-170: plantillas de evolución (crear, editar, desactivar, ejemplos).
  CLINICAL_NOTE_TEMPLATE: 'Plantilla de evolución',
  // SEC-009: un ADMIN verifica o elimina un dominio personalizado.
  TENANT_DOMAIN: 'Dominio personalizado',
  // DX-191: registro de implantes, tarjeta y búsqueda por lote.
  PATIENT_IMPLANT: 'Implante',
  // DX-150: cobranza (gestión de cobro y compromiso de pago).
  COLLECTION_NOTE: 'Gestión de cobro',
  PAYMENT_PROMISE: 'Compromiso de pago',
  PATIENT_RECALL: 'Recall del paciente',
  RECALL_CONTACT: 'Contacto de recall',
  // DX-015-bis (D14): Ajustes › Recall (crear, editar, retirar, disparadores).
  RECALL_TYPE: 'Tipo de recall',
  // DX-306: justificante de asistencia y certificado de reposo.
  PATIENT_CERTIFICATE: 'Certificado',
  // DX-204: topes de descuento por rol y umbral del motivo.
  DISCOUNT_POLICY: 'Política de descuentos',
  // DX-210: oferta de un hueco libre a un candidato.
  WAITLIST_OFFER: 'Oferta de hueco',
  CASH_SESSION: 'Caja por turno',
  // DX-212: ítems del catálogo; DX-319: cambios de una sede (nº de registro
  // sanitario con su antes y después).
  DENTAL_CATALOG_ITEM: 'Ítem del catálogo',
  LOCATION: 'Sede',
  // DX-107: lote de importación de pacientes (validar, confirmar, deshacer, informe).
  PATIENT_IMPORT_BATCH: 'Importación de pacientes',
  // DX-222: indicaciones postoperatorias (plantillas y entregas al paciente).
  POSTOP_TEMPLATE: 'Plantilla de indicaciones',
  POSTOP_DELIVERY: 'Indicaciones postoperatorias',
  // DX-151: documentos del paciente (subir, ver, descargar, anular).
  PATIENT_DOCUMENT: 'Documento del paciente',
  // DX-105: listas de precios y convenios (crear, editar, asignar, retirar).
  PRICE_LIST: 'Lista de precios',
  AGREEMENT: 'Convenio',
  // DX-233: horario de un profesional por sede y sus excepciones por fecha.
  PROVIDER_SCHEDULE: 'Horario del profesional',
  CHAIR: 'Sillón',
  // DX-542: equipos biomédicos de la sede y sus mantenimientos.
  EQUIPMENT: 'Equipo biomédico',
  EQUIPMENT_MAINTENANCE: 'Mantenimiento de equipo',
  // DX-099: anamnesis por enlace (enlace, envío, revisión, anulación).
  MEDICAL_HISTORY_SUBMISSION: 'Anamnesis por enlace',
  // DX-243: firma a distancia (enviar, abrir, código, bloqueo, firma, anular).
  SIGNATURE_REQUEST: 'Firma a distancia',
  // DX-279: nueva versión de la política de cancelación de una sede.
  CANCELLATION_POLICY: 'Política de cancelación',
  // DX-274: gastos de la sede, sus pagos y su soporte.
  EXPENSE: 'Gasto',
  // DX-051: un ADMIN reasigna a qué ítems del plan va un abono.
  PAYMENT_ALLOCATION: 'Imputación de abono',
  // DX-328: ajustes de la clínica (mayoría de edad).
  CLINIC_SETTINGS: 'Ajustes de la clínica',
  // DX-316: días hábiles y festivos de una sede (el resourceId es la sede).
  LOCATION_CALENDAR: 'Calendario de la sede',
  // DX-374: tasa de cambio manual registrada por el ADMIN (el resourceId es la tasa).
  EXCHANGE_RATE: 'Tasa de cambio',
  // DX-359: invitaciones al personal (enviar, reenviar, retirar, sustituir) y
  // alta de la clínica en el registro (el resourceId es la clínica).
  STAFF_INVITATION: 'Invitación al personal',
  CLINIC: 'Clínica',
  PAYMENT_METHOD: 'Medio de pago',
  ANESTHETIC_PRODUCT: 'Catálogo de anestésicos',
  ANESTHESIA_ADMINISTRATION: 'Anestesia de evolución',
  SEDATION_RECORD: 'Hoja de sedación',
  CLOSING_QUEUE_DISMISSAL: 'Descarte de «Pendiente de cerrar»',
  PATIENT_CREDIT: 'Saldo a favor',
  // DX-360: configuración de la clínica (el alta de sede va en LOCATION y la
  // de dominio en TENANT_DOMAIN).
  LOCATION_SCHEDULE: 'Horario de la sede',
  REMINDER_SETTINGS: 'Recordatorios de la sede',
  PRIVACY_POLICY: 'Política de datos',
  APPOINTMENT_TYPE: 'Tipo de cita',
  PAYER: 'Pagador',
  CONSENT_TEMPLATE: 'Plantilla de consentimiento',
  PRESCRIPTION_TEMPLATE: 'Plantilla de receta',
  INVENTORY_ITEM: 'Artículo de inventario',
  INVENTORY_MOVEMENT: 'Movimiento de inventario',
  INVENTORY_SUPPLIER: 'Proveedor de inventario',
  // DX-569: el enlace de pago (crear, enviar, anular) y el pago que reporta el
  // paciente desde él (reporte, confirmar, rechazar, ver el comprobante).
  PAYMENT_LINK: 'Enlace de pago',
  PAYMENT_REPORT: 'Pago reportado',
  // DX-559: plantillas de plan de tratamiento (crear, editar, desactivar).
  TREATMENT_PLAN_TEMPLATE: 'Plantilla de plan',
  // DX-190: caso de ortodoncia y sus controles.
  ORTHO_CASE: 'Caso de ortodoncia',
  ORTHO_VISIT: 'Control de ortodoncia',
  // DX-017: laboratorios dentales (y sus servicios) y órdenes de laboratorio.
  DENTAL_LAB: 'Laboratorio dental',
  DENTAL_LAB_ORDER: 'Orden de laboratorio',
  // DX-018: liquidación de honorarios (cierre, detalle y vista previa).
  COMMISSION_SETTLEMENT: 'Liquidación de honorarios',
  // DX-572: órdenes de estudios y referencias externas, y sus plantillas.
  EXTERNAL_ORDER: 'Orden externa',
  EXTERNAL_ORDER_TEMPLATE: 'Plantilla de orden externa',
  // DX-566: control postoperatorio (alta al marcar hecho, intentos y cierre).
  POST_OP_CHECK: 'Control postoperatorio',
  // DX-101: el enlace de acceso del paciente (crear, revocar, verificar, bloqueo).
  PATIENT_ACCESS_LINK: 'Enlace de acceso del paciente',
  // DX-016: reserva online (código, solicitud, reserva, aceptar y rechazar).
  ONLINE_BOOKING: 'Reserva online',
  // DX-556: prospectos (alta, edición, etapa, notas, conversión y anonimizado).
  LEAD: 'Prospecto',
  // DX-571: conciliación con el extracto del banco (cuenta, extracto importado
  // y emparejado movimiento ↔ abono).
  BANK_ACCOUNT: 'Cuenta de conciliación',
  BANK_STATEMENT_IMPORT: 'Extracto del banco',
  BANK_RECONCILIATION_MATCH: 'Emparejado con el banco',
  // DX-588: el televisor de la sala de espera (alta, edición y revocación).
  WAITING_ROOM_SCREEN: 'Pantalla de sala de espera',
  // DX-578: la API pública de la clínica.
  API_KEY: 'Clave de la API',
  WEBHOOK_ENDPOINT: 'Destino de avisos',
  MEMBERSHIP_PLAN: 'Plan de la clínica',
  PATIENT_MEMBERSHIP: 'Socio de un plan',
  // DX-053: pedir y descargar la exportación de los datos de la clínica.
  CLINIC_EXPORT: 'Exportación de datos',
  // DX-201: tareas internas (alta, edición, notas, cierre y reapertura).
  STAFF_TASK: 'Tarea interna',
  // DX-192: libro de esterilización (autoclaves, cargas, biológico y paquetes usados en citas).
  STERILIZER: 'Autoclave',
  STERILIZATION_LOAD: 'Carga de esterilización',
  PATIENT_PHOTO_SERIES: 'Serie fotográfica',
};

export const AUDIT_RESOURCE_OPTIONS = Object.keys(AUDIT_RESOURCE_LABELS) as AuditResourceType[];

const ROLE_LABELS: Record<ClinicRole, string> = {
  ADMIN: 'Administrador/a',
  DENTIST: 'Odontólogo/a',
  ASSISTANT: 'Asistente',
  RECEPTION: 'Recepción',
};

/** Rol con el que actuó; un login fallido no tiene sesión. */
export function actorRoleLabel(role: ClinicRole | null): string {
  return role ? ROLE_LABELS[role] : 'Sin sesión';
}

type AuditMetadata = AuditEvent['metadata'];
type AuditOrigin = NonNullable<AuditMetadata['origin']>;

const COMMUNICATION_REASONS: Record<string, string> = {
  COMMUNICATION_PREFERENCES_CHANGED: 'Comunicaciones',
  REMINDER_OPT_OUT: 'Baja de recordatorios',
};

const ORIGIN_LABELS: Record<AuditOrigin, string> = {
  IN_PERSON: 'en persona',
  LINK: 'con el enlace del email',
  MESSAGE: 'respondiendo al mensaje',
  STAFF: 'anotado por el personal',
  // DX-150: el barrido de cobranza cierra compromisos sin usuario.
  JOB: 'proceso automático',
  // DX-435: el paciente desde el enlace público de la oferta de hueco.
  PUBLIC_LINK: 'desde el enlace de la oferta',
  // DX-016: el paciente desde la página pública de reserva online.
  ONLINE_BOOKING: 'desde la reserva online',
  // DX-265: «Ya llegué» desde el enlace de la cita o con el QR de la sede.
  PATIENT_LINK: 'desde el enlace de su cita',
  SEDE_QR: 'con el QR de la sede',
  // DX-126: respuesta al recordatorio automático por WhatsApp.
  WHATSAPP: 'por WhatsApp',
  // DX-575: el paciente con el asistente de WhatsApp.
  ASSISTANT: 'con el asistente de WhatsApp',
  // DX-578: otro programa, con una clave de la API.
  API_KEY: 'con una clave de la API',
};

/**
 * DX-128: qué cambió en las comunicaciones del paciente y de dónde salió
 * («Comunicaciones · en persona», «Baja de recordatorios · con el enlace del
 * email»), o null si el evento no es de comunicaciones.
 */
export function communicationDetail(metadata: AuditMetadata): string | null {
  const what = metadata.reason ? COMMUNICATION_REASONS[metadata.reason] : undefined;
  if (!what) return null;
  return metadata.origin ? `${what} · ${ORIGIN_LABELS[metadata.origin]}` : what;
}

/** DX-243: pasos de la firma a distancia que hace el propio paciente. */
const PATIENT_SIGNATURE_REASONS = new Set([
  'SIGNATURE_LINK_OPENED',
  'SIGNATURE_CODE_SENT',
  'SIGNATURE_CODE_VERIFIED',
  'SIGNATURE_LINK_LOCKED',
  'SIGNATURE_PATIENT_SIGNED',
]);

/** DX-361: respuestas del paciente desde el enlace de confirmación de la cita. */
const PATIENT_CONFIRMATION_REASONS = new Set([
  'CONFIRMATION_LINK_CONFIRMED',
  'CONFIRMATION_LINK_CANCELLED',
  'CONFIRMATION_LINK_CALL_REQUESTED',
  'CONFIRMATION_LINK_EARLIER_REQUESTED',
  'CONFIRMATION_LINK_EARLIER_CLEARED',
  // DX-126: texto libre al recordatorio de WhatsApp.
  'WHATSAPP_REPLY_RECEIVED',
]);

/**
 * DX-128: la baja la hizo el propio paciente (el evento no tiene usuario).
 * DX-099: también el envío de la anamnesis por enlace y su autorización.
 * DX-243: y los pasos del enlace de firma a distancia.
 * DX-361: y su respuesta al enlace de confirmación de la cita.
 * DX-572: y la apertura y la descarga de la orden con su enlace.
 * DX-265: y su «Ya llegué» (enlace de la cita o QR de la sede).
 * DX-575: y todo lo que hace con el asistente de WhatsApp.
 */
export function isPatientOptOut(metadata: AuditMetadata): boolean {
  return (
    metadata.origin === 'ASSISTANT' ||
    metadata.reason === 'REMINDER_OPT_OUT' ||
    metadata.reason === 'ANAMNESIS_SUBMITTED' ||
    metadata.reason === 'ANAMNESIS_LINK' ||
    // DX-572: el paciente abre y descarga la orden con su enlace.
    metadata.reason === 'EXTERNAL_ORDER_COPY_OPENED' ||
    metadata.reason === 'EXTERNAL_ORDER_COPY_DOWNLOADED' ||
    // DX-265: el paciente marca «Ya llegué».
    metadata.reason === 'PATIENT_SELF_CHECK_IN' ||
    (metadata.reason !== undefined &&
      (PATIENT_SIGNATURE_REASONS.has(metadata.reason) ||
        PATIENT_CONFIRMATION_REASONS.has(metadata.reason)))
  );
}

const ANAMNESIS_REASONS: Record<string, string> = {
  ANAMNESIS_LINK_CREATED: 'Enlace de anamnesis creado',
  // DX-290: lo crea el recordatorio automático (sin usuario).
  ANAMNESIS_LINK_SENT_WITH_REMINDER: 'Enlace de anamnesis enviado con el recordatorio',
  ANAMNESIS_SUBMITTED: 'Anamnesis enviada por el paciente',
  ANAMNESIS_LINK: 'Autorización de datos de salud dada en el enlace de anamnesis',
  ANAMNESIS_ACCEPTED: 'Anamnesis aceptada en la historia clínica',
  ANAMNESIS_REJECTED: 'Anamnesis rechazada',
  ANAMNESIS_LINK_REVOKED: 'Enlace de anamnesis anulado',
};

/** DX-099: qué pasó con la anamnesis por enlace, o null si no es de ella. */
export function anamnesisDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && ANAMNESIS_REASONS[metadata.reason]) ?? null;
}

const SIGNATURE_REASONS: Record<string, string> = {
  SIGNATURE_REQUEST_SENT: 'Enviado a firmar a distancia',
  SIGNATURE_REQUEST_REVOKED: 'Enlace de firma anulado',
  SIGNATURE_LINK_OPENED: 'Enlace de firma abierto',
  SIGNATURE_CODE_SENT: 'Código de verificación enviado',
  SIGNATURE_CODE_VERIFIED: 'Código de verificación correcto',
  SIGNATURE_LINK_LOCKED: 'Enlace bloqueado tras 5 códigos incorrectos',
  SIGNATURE_PATIENT_SIGNED: 'Firmado por el paciente a distancia',
  CONSENT_COUNTERSIGNED: 'Firma del profesional (consentimiento completo)',
  // DX-561: el seguimiento automático (sin usuario) manda un enlace nuevo por opción.
  QUOTE_FOLLOW_UP_SENT: 'Aviso de seguimiento del presupuesto enviado con un enlace para aceptarlo',
};

/** DX-243: qué pasó con la firma a distancia, o null si no es de ella. */
export function signatureRequestDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && SIGNATURE_REASONS[metadata.reason]) ?? null;
}

const TREATMENT_PLAN_ACCEPTANCE_REASONS: Record<string, string> = {
  QUOTE_EXPIRED_ORIGINAL_PRICES: 'Presupuesto vencido aceptado con los precios originales',
  QUOTE_EXPIRED_REPRICED: 'Presupuesto vencido aceptado con los precios actualizados',
  ACCEPT_REPRICE_PREVIEW: 'Vista previa de los precios actualizados para aceptar',
  // DX-417: aceptación parcial (la firma, su vista previa y el alta del pendiente).
  PLAN_PARTIALLY_ACCEPTED: 'Presupuesto aceptado en parte',
  ACCEPT_PARTIAL_PREVIEW: 'Vista previa de la aceptación parcial',
  PLAN_SPLIT_PENDING: 'Presupuesto pendiente creado por una aceptación parcial',
  // DX-559: ítems añadidos al plan desde una plantilla.
  PLAN_TEMPLATE_APPLIED: 'Procedimientos añadidos desde una plantilla',
  // DX-561: la pausa vale para todas las opciones de la presentación.
  QUOTE_FOLLOW_UP_PAUSED: 'Seguimiento automático del presupuesto pausado',
  QUOTE_FOLLOW_UP_RESUMED: 'Seguimiento automático del presupuesto reanudado',
};

/**
 * DX-379 (C): cómo se aceptó un presupuesto vencido (o su vista previa); DX-417:
 * la aceptación parcial. null si no es de ello.
 */
export function treatmentPlanAcceptanceDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && TREATMENT_PLAN_ACCEPTANCE_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-572: qué se hizo con una orden externa o su plantilla. La metadata solo
 * trae ids, número, tipo y estado: nunca la nota, los estudios ni el
 * destinatario.
 */
const EXTERNAL_ORDER_REASONS: Record<string, string> = {
  EXTERNAL_ORDER_ISSUED: 'Orden emitida',
  EXTERNAL_ORDER_VOIDED: 'Orden anulada',
  EXTERNAL_ORDER_RESULT_LINKED: 'Resultado ligado a la orden',
  EXTERNAL_ORDER_RESULT_UNLINKED: 'Resultado desligado de la orden',
  EXTERNAL_ORDER_COPY_SENT: 'Orden enviada al paciente',
  EXTERNAL_ORDER_COPY_OPENED: 'Enlace de la orden abierto por el paciente',
  EXTERNAL_ORDER_COPY_DOWNLOADED: 'Orden descargada por el paciente con el enlace',
  EXTERNAL_ORDER_TEMPLATE_CREATED: 'Plantilla de orden creada',
  EXTERNAL_ORDER_TEMPLATE_UPDATED: 'Plantilla de orden cambiada',
};

/**
 * DX-464: el pago de una liquidación de honorarios (y su gasto en la sede),
 * sus PDF y la conformidad del profesional. Sin importes en la metadata.
 */
const COMMISSION_PAYMENT_REASONS: Record<string, string> = {
  COMMISSION_PAYMENT_CREATED: 'Pago de la liquidación registrado',
  COMMISSION_PAYMENT_VOIDED: 'Pago de la liquidación anulado',
  COMMISSION_SETTLEMENT_PDF: 'PDF de la liquidación descargado',
  COMMISSION_RECEIPT_PDF: 'Recibo del pago descargado',
  COMMISSION_RECEIPT_REQUESTED: 'Conformidad pedida al profesional',
  COMMISSION_RECEIPT_SIGNED: 'Conformidad firmada por el profesional',
  COMMISSION_PAYMENT: 'Gasto del pago de honorarios',
};

export function commissionPaymentDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && COMMISSION_PAYMENT_REASONS[metadata.reason]) ?? null;
}

/** DX-572: el paso de la orden externa, o null si el evento no es de ella. */
export function externalOrderDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && EXTERNAL_ORDER_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-017: qué se hizo con una orden de laboratorio dental o con un laboratorio
 * (y sus servicios). La metadata solo trae campos cambiados, el paso y las
 * fechas: nunca instrucciones, color, descripción ni motivo de anulación.
 */
const DENTAL_LAB_REASONS: Record<string, string> = {
  DENTAL_LAB_ORDER_SENT: 'Orden de laboratorio enviada',
  DENTAL_LAB_ORDER_RECEIVED: 'Orden de laboratorio recibida',
  DENTAL_LAB_ORDER_CHECKED: 'Orden de laboratorio revisada',
  DENTAL_LAB_ORDER_CANCELLED: 'Orden de laboratorio anulada',
  DENTAL_LAB_ORDER_UPDATED: 'Orden de laboratorio cambiada',
  DENTAL_LAB_ORDER_PRINTED: 'Orden de laboratorio impresa',
  DENTAL_LAB_ORDER_LIST: 'Trabajos de laboratorio de la sede consultados',
  DENTAL_LAB_CREATED: 'Laboratorio dental creado',
  DENTAL_LAB_UPDATED: 'Laboratorio dental cambiado',
  DENTAL_LAB_SERVICE_CREATED: 'Servicio del laboratorio creado',
  DENTAL_LAB_SERVICE_UPDATED: 'Servicio del laboratorio cambiado',
};

/**
 * DX-566: qué pasó con un control postoperatorio. La metadata solo trae el
 * intento, la evolución o adenda y el cambio de estado: nunca la nota.
 */
const POST_OP_CHECK_REASONS: Record<string, string> = {
  POST_OP_CHECK_CREATED: 'Control postoperatorio creado',
  POST_OP_CHECK_LIST: 'Controles postoperatorios de la sede consultados',
  POST_OP_CHECK_FINE: 'Control postoperatorio: bien',
  POST_OP_CHECK_DISCOMFORT: 'Control postoperatorio: molestias',
  POST_OP_CHECK_NEEDS_APPOINTMENT: 'Control postoperatorio: necesita cita',
  POST_OP_CHECK_NO_ANSWER: 'Control postoperatorio: no contesta',
  POST_OP_CHECK_PROCEDURE_REVERTED: 'Control postoperatorio anulado: el procedimiento dejó de estar hecho',
  POST_OP_CHECK_ITEM_DELETED: 'Control postoperatorio anulado: se borró el ítem del plan',
  POST_OP_CHECK_RESCHEDULED: 'Control postoperatorio recalculado',
};

/** DX-566: el paso del control postoperatorio, o null si no es de él. */
export function postOpCheckDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && POST_OP_CHECK_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-201: qué pasó con una tarea interna. La metadata trae los nombres de los
 * campos cambiados y el estado antes y después: nunca el título ni las notas.
 */
const STAFF_TASK_REASONS: Record<string, string> = {
  STAFF_TASK_CREATED: 'Tarea interna creada',
  STAFF_TASK_UPDATED: 'Tarea interna editada',
  STAFF_TASK_NOTE_ADDED: 'Nota añadida a la tarea',
  STAFF_TASK_DONE: 'Tarea interna cerrada',
  STAFF_TASK_REOPENED: 'Tarea interna reabierta',
  STAFF_TASK_LIST: 'Tareas internas consultadas',
  STAFF_TASK_VIEWED: 'Tarea interna consultada',
  // DX-575: el asistente pasó la conversación a recepción.
  WHATSAPP_ASSISTANT_HANDOFF: 'El asistente de WhatsApp pasó la conversación a recepción',
};

/** DX-201: el paso de la tarea interna, o null si no es de ella. */
export function staffTaskDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && STAFF_TASK_REASONS[metadata.reason]) ?? null;
}

const PHOTO_SERIES_REASONS: Record<string, string> = {
  PHOTO_SERIES_LIST: 'Series fotográficas consultadas',
  PHOTO_SLOT_SET: 'Foto puesta en una toma',
};

/** DX-444: qué pasó con una serie fotográfica, o null si no es de ella. */
export function photoSeriesDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && PHOTO_SERIES_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-192: qué pasó en el libro de esterilización. La metadata trae el código de
 * la carga y el antes y el después; los afectados y los paquetes de una cita
 * se auditan como consulta con el paciente.
 */
const STERILIZATION_REASONS: Record<string, string> = {
  STERILIZER_CREATED: 'Autoclave añadido',
  STERILIZER_UPDATED: 'Autoclave cambiado',
  STERILIZER_DEACTIVATED: 'Autoclave desactivado',
  STERILIZER_REACTIVATED: 'Autoclave reactivado',
  STERILIZATION_SETTINGS: 'Frecuencia mínima del indicador biológico cambiada',
  STERILIZATION_LOAD_CREATED: 'Carga de esterilización registrada',
  STERILIZATION_LOAD_RELEASED: 'Carga de esterilización liberada',
  STERILIZATION_LOAD_REJECTED: 'Carga de esterilización rechazada',
  STERILIZATION_BI_RECORDED: 'Indicador biológico registrado',
  STERILIZATION_BI_CORRECTED: 'Indicador biológico corregido',
  STERILIZATION_LOG_EXPORTED: 'Libro de esterilización exportado',
  STERILIZATION_PACKAGE_USED: 'Paquete esterilizado anotado en la cita',
  STERILIZATION_PACKAGES_VIEWED: 'Paquetes usados consultados',
  STERILIZATION_AFFECTED_LIST: 'Lista de afectados por indicador biológico positivo consultada',
};

/** DX-192: el paso del libro de esterilización, o null si no es de él. */
export function sterilizationDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && STERILIZATION_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-101: qué pasó con el enlace de acceso del paciente. La metadata trae los
 * apartados, la caducidad y los fallos agregados: nunca el token ni la fecha.
 */
const PATIENT_ACCESS_REASONS: Record<string, string> = {
  PATIENT_ACCESS_LINK_CREATED: 'Enlace de acceso del paciente creado',
  PATIENT_ACCESS_LINK_REVOKED: 'Enlace de acceso del paciente revocado',
  PATIENT_ACCESS_VERIFIED: 'El paciente abrió su enlace de acceso',
  PATIENT_ACCESS_LOCKED: 'Enlace de acceso bloqueado 30 min por intentos fallidos',
};

/** DX-101: el paso del enlace de acceso del paciente, o null si no es de él. */
export function patientAccessDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && PATIENT_ACCESS_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-172: «¿Cómo nos conoció?». La captación de un paciente (el antes y el
 * después de la fuente los pinta `configChangeItems`; el nombre del
 * profesional va oculto), su consulta en la ficha, el informe de captación
 * (consulta y CSV) y el catálogo de fuentes de Ajustes.
 */
const ACQUISITION_REASONS: Record<string, string> = {
  PATIENT_ACQUISITION_CHANGED: '«¿Cómo nos conoció?» cambiado',
  PATIENT_ACQUISITION: 'Consulta de «¿Cómo nos conoció?» y de sus recomendados',
  ACQUISITION_REPORT: 'Informe de captación de pacientes',
  PATIENT_SOURCE_CREATED: 'Origen de pacientes: fuente añadida',
  PATIENT_SOURCE_UPDATED: 'Origen de pacientes: fuente cambiada',
  // DX-557: la fuente, el mes y el importe van en el cambio.
  ACQUISITION_SPEND_SAVED: 'Captación: inversión anotada',
};

/** DX-172: el paso de la captación del paciente o de su catálogo, o null si no es de ellos. */
export function acquisitionDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && ACQUISITION_REASONS[metadata.reason]) ?? null;
}

/** DX-017: el paso de la orden de laboratorio o del laboratorio, o null si no es de ellos. */
export function dentalLabDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && DENTAL_LAB_REASONS[metadata.reason]) ?? null;
}

const STAFF_LOGIN_REASONS: Record<string, string> = {
  LOGIN_UNLOCKED: 'Desbloqueo del inicio de sesión',
  LOGIN_UNLOCK_REFUSED: 'Desbloqueo del inicio de sesión rechazado (sin cambios)',
  // DX-021: inicio de sesión con segundo factor.
  MFA_TOTP: 'Con código de la app',
  MFA_RECOVERY_CODE: 'Con un código de recuperación',
  MFA_ENROLLED: 'Activó la verificación en dos pasos al entrar',
  INVALID_MFA_CODE: 'Código de verificación incorrecto',
  INVALID_EMAIL_CODE: 'Código del correo incorrecto',
  // DX-095: el inicio de sesión que abre aceptar una invitación.
  INVITATION_LOGIN: 'Al aceptar su invitación',
};

/**
 * DX-048 / DX-213: el desbloqueo del login de un miembro y su rechazo se
 * auditan los dos como `Modificación` del miembro; el motivo los distingue.
 * null si el evento no es de desbloqueo.
 */
export function staffLoginDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && STAFF_LOGIN_REASONS[metadata.reason]) ?? null;
}

const STAFF_REASONS: Record<string, string> = {
  INVITATION_SENT: 'Invitación enviada',
  INVITATION_RESENT: 'Invitación reenviada',
  INVITATION_REVOKED: 'Invitación retirada',
  INVITATION_REPLACED: 'Invitación sustituida por una nueva',
  INVITATION_ACCEPTED: 'Invitación aceptada',
  STAFF_UPDATED: 'Datos del miembro cambiados',
  STAFF_DEACTIVATED: 'Miembro desactivado',
  STAFF_REACTIVATED: 'Miembro reactivado',
  CLINIC_REGISTERED: 'Clínica registrada',
  OWN_NAME_CHANGED: 'Cambió su propio nombre',
  SESSIONS_REVOKED: 'Cambió su contraseña y cerró sus demás sesiones',
  // DX-021: verificación en dos pasos de la cuenta propia.
  MFA_ENROLLMENT_STARTED: 'Empezó a activar la verificación en dos pasos',
  MFA_ENABLED: 'Activó la verificación en dos pasos y cerró sus demás sesiones',
  MFA_DISABLED: 'Desactivó la verificación en dos pasos y cerró sus demás sesiones',
  MFA_RECOVERY_CODES_REGENERATED: 'Generó códigos de recuperación nuevos',
  MFA_TRUSTED_DEVICE_ADDED: 'Marcó un dispositivo de confianza',
  MFA_TRUSTED_DEVICE_USED: 'Entró desde un dispositivo de confianza, sin código',
  MFA_TRUSTED_DEVICES_REVOKED: 'Revocó dispositivos de confianza',
  MFA_RESET_LOST_DEVICE: 'Restableció la verificación en dos pasos: perdió el móvil',
  MFA_RESET_DEVICE_REPLACED: 'Restableció la verificación en dos pasos: cambió de móvil',
  MFA_RESET_SECURITY_INCIDENT: 'Restableció la verificación en dos pasos: incidente de seguridad',
  MFA_RESET_BY_SUPPORT: 'Soporte de Dentalix restableció la verificación en dos pasos',
  MFA_RESET_REFUSED: 'Restablecimiento de la verificación rechazado (sin cambios)',
  // PUT /staff/:userId/locations (anterior a DX-359): sin antes ni después.
  LOCATIONS_CHANGED: 'Sedes del miembro cambiadas',
  // DX-090: PUT /staff/:userId/permissions, con el antes y el después.
  PERMISSIONS_CHANGED: 'Permisos extra del miembro cambiados',
};

/** DX-090: los permisos extra por su nombre; uno que esta web no conoce no se pinta en crudo. */
const EXTRA_PERMISSION_LABELS: Record<string, string> = {
  PAYMENT_REGISTER: 'registrar abonos y operar su caja',
  FINANCIAL_REPORTS_VIEW: 'ver reportes financieros y la caja',
};

function extraPermissionsLabel(permissions: readonly string[] | undefined): string {
  if (!permissions || permissions.length === 0) return 'ninguno';
  return permissions.map((p) => EXTRA_PERMISSION_LABELS[p] ?? 'permiso no reconocido').join(', ');
}

type StaffAccessSide = NonNullable<NonNullable<AuditMetadata['staffAccess']>['after']>;

/**
 * Nombres de las sedes de la clínica por id (en minúsculas, como los guarda la
 * auditoría), para decir las sedes de `staffAccess` por su nombre.
 */
export type LocationNames = ReadonlyMap<string, string>;

export function locationNameMap(locations: readonly { id: string; name: string }[]): LocationNames {
  return new Map(locations.map((l) => [l.id.toLowerCase(), l.name]));
}

/**
 * Sedes de un lado de `staffAccess` (null = todas). Con los nombres de las
 * sedes, por su nombre; una que ya no está en la clínica (borrada) se cuenta
 * aparte, nunca con su id. Sin los nombres (no cargaron), se cuentan.
 */
function locationsLabel(ids: string[] | null | undefined, names: LocationNames | null): string {
  if (ids === null || ids === undefined) return 'Todas las sedes';
  if (ids.length === 0) return 'ninguna sede';
  if (!names) return ids.length === 1 ? '1 sede' : `${ids.length} sedes`;
  const known: string[] = [];
  let missing = 0;
  for (const id of ids) {
    const name = names.get(id.toLowerCase());
    if (name === undefined) missing += 1;
    else known.push(name);
  }
  known.sort((a, b) => a.localeCompare(b, 'es'));
  if (missing > 0) {
    known.push(missing === 1 ? '1 sede que ya no existe' : `${missing} sedes que ya no existen`);
  }
  return known.join(', ');
}

const STAFF_ACCESS_FIELDS: {
  key: keyof StaffAccessSide;
  label: string;
  value: (side: StaffAccessSide, names: LocationNames | null) => string;
}[] = [
  // Un rol que esta versión de la web no conoce no se pinta en crudo.
  { key: 'role', label: 'Rol', value: (s) => (s.role ? ROLE_LABELS[s.role] ?? 'rol no reconocido' : 'sin rol') },
  { key: 'locationIds', label: 'Sedes', value: (s, names) => locationsLabel(s.locationIds, names) },
  {
    key: 'professionalLicense',
    label: 'Registro profesional',
    value: (s) => (s.professionalLicense ? `«${s.professionalLicense}»` : 'sin registro'),
  },
  {
    key: 'professionalSpecialty',
    label: 'Especialidad',
    value: (s) => (s.professionalSpecialty ? `«${s.professionalSpecialty}»` : 'sin especialidad'),
  },
  { key: 'extraPermissions', label: 'Permisos extra', value: (s) => extraPermissionsLabel(s.extraPermissions) },
];

/**
 * DX-359: qué se hizo con una invitación, un miembro, la clínica o la propia
 * cuenta, y los accesos que trae `staffAccess` («Datos del miembro cambiados ·
 * Rol: Asistente → Odontólogo/a · Sedes: Centro → Todas las sedes»). Con los
 * dos lados, antes → después; con solo el de después (una alta), su valor; con
 * solo el de antes, «antes …». Las sedes van por nombre si llegan
 * `locationNames` (si no, se cuentan). El nombre del miembro solo se nombra
 * («Nombre», o «Nombre visible en la clínica» desde SEC-015): su valor nunca
 * viaja. null si el evento no es de personal.
 */
export function staffDetail(
  metadata: AuditMetadata,
  locationNames: LocationNames | null = null,
): string | null {
  const what = metadata.reason ? STAFF_REASONS[metadata.reason] : undefined;
  if (!what) return null;
  const parts = [what];
  // `fullName`: eventos de antes de SEC-015, cuando el ADMIN cambiaba el
  // nombre de la cuenta; desde SEC-015 cambia el visible en la clínica.
  if (metadata.reason === 'STAFF_UPDATED' && metadata.changedFields?.includes('fullName')) {
    parts.push('Nombre');
  }
  if (metadata.reason === 'STAFF_UPDATED' && metadata.changedFields?.includes('displayName')) {
    parts.push('Nombre visible en la clínica');
  }
  // Aceptar una invitación puede devolver de alta una membresía desactivada.
  if (
    metadata.reason === 'INVITATION_ACCEPTED' &&
    metadata.statusChange?.from === 'INACTIVE' &&
    metadata.statusChange.to === 'ACTIVE'
  ) {
    parts.push('Miembro reactivado');
  }
  const { before, after } = metadata.staffAccess ?? {};
  for (const field of STAFF_ACCESS_FIELDS) {
    const inBefore = before !== undefined && Object.hasOwn(before, field.key);
    const inAfter = after !== undefined && Object.hasOwn(after, field.key);
    if (inBefore && inAfter) {
      parts.push(
        `${field.label}: ${field.value(before, locationNames)} → ${field.value(after, locationNames)}`,
      );
    } else if (inAfter) {
      parts.push(`${field.label}: ${field.value(after, locationNames)}`);
    } else if (inBefore) {
      parts.push(`${field.label}: antes ${field.value(before, locationNames)}`);
    }
  }
  return parts.join(' · ');
}

const CASH_SESSION_REASONS: Record<string, string> = {
  CASH_SESSION_CLOSED: 'Cierre de caja',
  CASH_SESSION_REOPENED: 'Reapertura de caja',
  CASH_SESSION_ADJUSTMENT: 'Ajuste de un cierre',
  CASH_SESSION_CURRENT: 'Caja abierta propia',
  CASH_SETTINGS: 'Ajustes de caja',
};

const SEDATION_REASONS: Record<string, string> = {
  SEDATION_ASSESSMENT: 'Valoración previa',
  SEDATION_CHECKLIST: 'Checklist previo',
  SEDATION_AGENT: 'Fármaco de sedación',
  SEDATION_VITALS: 'Toma de constantes',
  SEDATION_DISCHARGE: 'Egreso',
};

const CHAIR_REASONS: Record<string, string> = {
  // DX-512: el antes y el después los pinta `configChangeItems`.
  CHAIR_CREATED: 'Sillón creado',
  CHAIR_UPDATED: 'Sillón editado',
  CHAIR_ORDER: 'Orden de los sillones',
  CHAIR_DEACTIVATED: 'Sillón desactivado',
  CHAIR_REACTIVATED: 'Sillón reactivado',
  // DX-542: la baja de un equipo biomédico.
  EQUIPMENT_RETIRED: 'Equipo dado de baja',
};

/** DX-211: qué se hizo con un sillón (alta, edición, orden, desactivar, reactivar) o, DX-542, la baja de un equipo; o null. */
export function chairDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && CHAIR_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-015-bis: por dónde se creó o cambió un recall del paciente fuera del PUT
 * de la ficha (`via`). Tipado con el enum de la API: uno nuevo no compila sin su etiqueta.
 */
const RECALL_VIA_LABELS: Record<NonNullable<AuditMetadata['via']>, string> = {
  DEFAULT: 'Recall por defecto',
  CLINICAL_ENTRY: 'Desde la evolución',
};

/** DX-015-bis: «Recall por defecto» o «Desde la evolución»; null sin `via` o con uno desconocido. */
export function recallViaDetail(metadata: AuditMetadata): string | null {
  return (metadata.via && Object.hasOwn(RECALL_VIA_LABELS, metadata.via) && RECALL_VIA_LABELS[metadata.via]) || null;
}

/** DX-407: qué parte de la hoja de sedación se registró, o null si no es de ella. */
export function sedationDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && SEDATION_REASONS[metadata.reason]) ?? null;
}

/** DX-027: qué se hizo con la caja por turno, o null si no es de caja. */
export function cashSessionDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && CASH_SESSION_REASONS[metadata.reason]) ?? null;
}

const IMPORT_REASONS: Record<string, string> = {
  IMPORT_VALIDATED: 'Validación del archivo',
  IMPORT_CONFIRMED: 'Importación confirmada',
  IMPORT_UNDONE: 'Lote deshecho',
  IMPORT_ERRORS: 'Informe de errores',
};

/**
 * DX-107: qué se hizo con un lote de importación y sus totales (solo números
 * y el inicio del SHA-256 del archivo), o null si no es de importación.
 */
export function importBatchDetail(metadata: AuditMetadata): string | null {
  const what = metadata.reason ? IMPORT_REASONS[metadata.reason] : undefined;
  if (!what) return null;
  const batch = metadata.importBatch;
  if (!batch) return what;
  const parts = [what];
  if (metadata.reason === 'IMPORT_UNDONE') {
    parts.push(`${batch.undoneCreated ?? 0} retirados`, `${batch.undoneFilled ?? 0} revertidos`);
  } else if (batch.rows !== undefined) {
    parts.push(`${batch.rows} filas`, `${batch.valid ?? 0} nuevos`, `${batch.duplicates ?? 0} duplicados`, `${batch.errors ?? 0} con error`);
  }
  parts.push(`SHA-256 ${batch.fileSha256.slice(0, 12)}…`);
  return parts.join(' · ');
}

const BANK_RECONCILIATION_REASONS: Record<string, string> = {
  MANUAL_MATCH: 'Emparejado a mano',
  MANUAL_UNMATCH: 'Emparejado deshecho',
  AUTO_MATCH: 'Volver a emparejar',
  RECONCILIATION_SUMMARY: 'Resumen de la conciliación',
  RECONCILIATION_ITEMS: 'Lista de la conciliación',
  RECONCILIATION_CANDIDATES: 'Abonos candidatos de un movimiento',
};

/**
 * DX-571: qué se hizo en la conciliación con el banco. La importación de un
 * extracto (`IMPORT_CONFIRMED` sobre BANK_STATEMENT_IMPORT) dice sus totales
 * y el inicio del SHA-256 del archivo (nada del extracto en sí); el resto, la
 * acción. null si no es de la conciliación.
 */
export function bankReconciliationDetail(resourceType: string, metadata: AuditMetadata): string | null {
  if (resourceType === 'BANK_STATEMENT_IMPORT' && metadata.reason === 'IMPORT_CONFIRMED') {
    const batch = metadata.importBatch as (AuditMetadata['importBatch'] & { matched?: number }) | undefined;
    const parts = ['Extracto importado'];
    if (batch) {
      if (batch.rows !== undefined) {
        parts.push(
          `${batch.rows} filas`,
          `${batch.created ?? batch.valid ?? 0} nuevos`,
          `${batch.duplicates ?? 0} ya importados`,
          `${batch.errors ?? 0} con error`,
        );
      }
      if (batch.matched !== undefined) parts.push(`${batch.matched} conciliados solos`);
      parts.push(`SHA-256 ${batch.fileSha256.slice(0, 12)}…`);
    }
    return parts.join(' · ');
  }
  if (!resourceType.startsWith('BANK_')) return null;
  return (metadata.reason && BANK_RECONCILIATION_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-191: la búsqueda de implantes por lote/REF (y su CSV) dice qué se buscó y
 * cuántas filas salieron: «Lote LOT-1 · 2 filas». null si no es una búsqueda.
 */
export function implantSearchDetail(metadata: AuditMetadata): string | null {
  const search = metadata.search;
  if (!search) return null;
  const terms = [
    search.lot ? `Lote ${search.lot}` : null,
    search.reference ? `REF ${search.reference}` : null,
  ].filter((t): t is string => t !== null);
  const rows = search.rows === 1 ? '1 fila' : `${search.rows} filas`;
  return [...terms, rows].join(' · ');
}

const WEEKDAY_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

type ScheduleEntry = NonNullable<AuditMetadata['scheduleChange']>['after'][number];

/** Un día o una excepción con el reloj de la sede (DX-354): «lun 8:00 a. m.–1:00 p. m.» o «22 de octubre no trabaja». */
function scheduleEntryLabel(e: ScheduleEntry, fmt: RegionalFormat): string {
  const when =
    e.date !== undefined
      ? fmt.civilLongDate(e.date, { weekday: false, year: false })
      : WEEKDAY_SHORT[e.weekday ?? 0];
  if (e.off) return `${when} no trabaja`;
  return `${when} ${sedeMinute(e.startMinute ?? 0, fmt)}–${sedeMinute(e.endMinute ?? 0, fmt)}`;
}

/**
 * DX-233: horario de un profesional antes y después (semanal o una
 * excepción por fecha): «Antes: lun 08:00–13:00 · Después: …». null si el
 * evento no es un cambio de horario. DX-354: las horas y las fechas con el
 * formato y el reloj de la sede de la pantalla (`fmt`), nunca 24 h a mano; sin
 * él, «—».
 */
export function scheduleChangeDetail(metadata: AuditMetadata, fmt: RegionalFormat | null): string | null {
  const change = metadata.scheduleChange;
  if (!change) return null;
  const side = (entries: ScheduleEntry[]) =>
    entries.length === 0
      ? 'sin horario'
      : fmt
        ? entries.map((e) => scheduleEntryLabel(e, fmt)).join(', ')
        : NO_SEDE_FORMAT;
  return `Antes: ${side(change.before)} · Después: ${side(change.after)}`;
}

/** Nombre de cada miembro del personal por su `userId` (minúsculas). */
export type StaffNames = ReadonlyMap<string, string>;

export function staffNameMap(staff: readonly { userId: string; fullName: string }[]): StaffNames {
  return new Map(staff.map((m) => [m.userId.toLowerCase(), m.fullName]));
}

/** Quien ya no está en el personal: nunca su id. */
export const FORMER_PROVIDER = 'profesional retirado';

/**
 * DX-133-bis: una cita movida (`reason` APPOINTMENT_MOVED), con la hora y el
 * profesional antes y después: «Cita movida · Antes: 10/11/2026 1:00 p. m.,
 * Ana Pérez · Después: 10/11/2026 2:00 p. m., Luis Gómez». La hora va con el
 * reloj de la sede de la cita (`clock`); sin él, «—», nunca otro formato
 * (DX-354). Sin la lista del personal (no cargó) no se nombra a nadie: solo
 * «otro profesional» si cambió. null si el evento no es un movimiento.
 */
export function appointmentMoveDetail(
  metadata: AuditMetadata,
  clock: SedeClock | null,
  staff: StaffNames | null,
): string | null {
  if (metadata.reason !== 'APPOINTMENT_MOVED') return null;
  const move = metadata.move;
  // DX-436-bis: «Asignar» desde «Ocupar este hueco».
  const what = move?.via === 'OPENING' ? 'Cita movida a un hueco liberado' : 'Cita movida';
  if (!move) return what;
  const when = (iso: string) => (clock ? clock.fmt.dateTime(new Date(iso), clock.timeZone) : NO_SEDE_FORMAT);
  const who = (id: string) => staff?.get(id.toLowerCase()) ?? FORMER_PROVIDER;
  if (!staff) {
    const parts = [what, `${when(move.from.start)} → ${when(move.to.start)}`];
    if (move.from.providerId.toLowerCase() !== move.to.providerId.toLowerCase()) parts.push('otro profesional');
    return parts.join(' · ');
  }
  return `${what} · Antes: ${when(move.from.start)}, ${who(move.from.providerId)} · Después: ${when(move.to.start)}, ${who(move.to.providerId)}`;
}

/** DX-200: etiqueta de un estado de la cita en el registro de auditoría. */
const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'Agendada',
  CONFIRMED: 'Confirmada',
  COMPLETED: 'Completada',
  CANCELLED: 'Cancelada',
  NO_SHOW: 'No asistió',
  ARRIVED: 'En espera',
  IN_CHAIR: 'En sillón',
  READY_FOR_CHECKOUT: 'Listo para cobrar',
};

const PATIENT_FLOW_REASONS: Record<string, string> = {
  PATIENT_FLOW: 'Flujo en la clínica',
  ARRIVAL_UNDONE: 'Deshacer llegada',
  // DX-265: el propio paciente marcó su llegada.
  PATIENT_SELF_CHECK_IN: '«Ya llegué» del paciente',
};

/**
 * DX-200: un paso del flujo del paciente en la clínica, con el estado antes y
 * después («Flujo en la clínica · Confirmada → En espera»). null si no lo es.
 */
export function patientFlowDetail(metadata: AuditMetadata): string | null {
  const found = metadata.reason ? PATIENT_FLOW_REASONS[metadata.reason] : undefined;
  if (!found) return null;
  // DX-265: «Ya llegué · con el QR de la sede · Confirmada → En espera».
  const what =
    metadata.reason === 'PATIENT_SELF_CHECK_IN' && metadata.origin
      ? `${found} · ${ORIGIN_LABELS[metadata.origin]}`
      : found;
  const status = metadata.status;
  if (!status) return what;
  const label = (code: string) => APPOINTMENT_STATUS_LABELS[code] ?? code;
  return `${what} · ${label(status.from)} → ${label(status.to)}`;
}


const PLAN_ITEM_ATTRIBUTION_REASONS: Record<string, string> = {
  PLAN_ITEM_ATTRIBUTION_CORRECTED: 'Corrección de quién lo realizó',
  PLAN_ITEM_DONE_REVERTED: 'Se quitó «Realizado»',
  // DX-217: el motivo clínico no viaja en el evento.
  REDO: 'Retratamiento registrado',
  REDO_COURTESY: 'Retratamiento sin cobro fuera de garantía',
};

/**
 * DX-050: un ADMIN corrigió quién o cuándo realizó un ítem del plan, o el ítem
 * salió de «Realizado» («Corrección de quién lo realizó · Fecha 20/10/2026 →
 * 19/10/2026»). La metadata solo trae ids e instantes: se dice qué cambió, no
 * nombres. null si el evento no es de la atribución. DX-354: las fechas con la
 * zona y el formato de la sede de la pantalla (`clock`); sin él, «—».
 */
export function planItemAttributionDetail(metadata: AuditMetadata, clock: SedeClock | null): string | null {
  const formatDate = (iso: string) => (clock ? clock.fmt.date(new Date(iso), clock.timeZone) : NO_SEDE_FORMAT);
  const what = metadata.reason ? PLAN_ITEM_ATTRIBUTION_REASONS[metadata.reason] : undefined;
  if (!what) return null;
  const change = metadata.attribution;
  if (!change) return what;
  const { before, after } = change;
  const parts = [what];
  if (metadata.reason === 'PLAN_ITEM_DONE_REVERTED') {
    if (before.completedAt) parts.push(`realizado el ${formatDate(before.completedAt)}`);
    return parts.join(' · ');
  }
  if (before.performedById === null) {
    parts.push('Antes sin atribuir');
  } else if (before.performedById !== after.performedById) {
    parts.push('Otro profesional');
  }
  if (before.completedAt && after.completedAt && before.completedAt !== after.completedAt) {
    parts.push(`Fecha ${formatDate(before.completedAt)} → ${formatDate(after.completedAt)}`);
  }
  return parts.join(' · ');
}

const CONFIRMATION_LINK_REASONS: Record<string, string> = {
  CONFIRMATION_LINK_CREATED: 'Enlace de confirmación generado',
  CONFIRMATION_LINK_RESENT: 'Enlace de confirmación reenviado',
  CONFIRMATION_LINK_CONFIRMED: 'Cita confirmada',
  CONFIRMATION_LINK_CANCELLED: 'Cita cancelada',
  CONFIRMATION_LINK_CALL_REQUESTED: 'Pidió que lo llamen',
  // DX-437
  CONFIRMATION_LINK_EARLIER_REQUESTED: 'Pidió que le avisen si se libera un hueco antes',
  CONFIRMATION_LINK_EARLIER_CLEARED: 'Quitó el aviso de hueco anterior',
  // DX-126: el texto no viaja en el evento (queda en la cita).
  WHATSAPP_REPLY_RECEIVED: 'Respondió por WhatsApp',
  // DX-126-bis: el personal la marcó «Atendida» (el texto no viaja).
  WHATSAPP_REPLY_RESOLVED: 'Respuesta por WhatsApp atendida',
};

/** De dónde salió: recepción con el botón de la agenda o el paciente con el enlace. */
const CONFIRMATION_LINK_ORIGINS: Partial<Record<AuditOrigin, string>> = {
  STAFF: 'por el personal',
  LINK: 'desde el enlace del paciente',
  PUBLIC_LINK: 'desde el enlace del paciente',
  // DX-126: los botones del recordatorio de WhatsApp.
  WHATSAPP: 'por WhatsApp',
  // DX-575: el menú del asistente.
  ASSISTANT: 'con el asistente de WhatsApp',
};

/**
 * DX-361: el enlace de confirmación de una cita («Enlace de confirmación
 * reenviado · por el personal», «Cita cancelada · desde el enlace del
 * paciente · Agendada → Cancelada · aviso de 90 min · tardía»). La metadata
 * nunca trae el token ni la URL. null si el evento no es del enlace.
 */
export function confirmationLinkDetail(metadata: AuditMetadata): string | null {
  const what = metadata.reason ? CONFIRMATION_LINK_REASONS[metadata.reason] : undefined;
  if (!what) return null;
  const parts = [what];
  const origin = metadata.origin ? CONFIRMATION_LINK_ORIGINS[metadata.origin] : undefined;
  if (origin) parts.push(origin);
  if (metadata.status) {
    const label = (code: string) => APPOINTMENT_STATUS_LABELS[code] ?? code;
    parts.push(`${label(metadata.status.from)} → ${label(metadata.status.to)}`);
  }
  const c = metadata.cancellation;
  if (c) {
    parts.push(`aviso de ${c.noticeMinutes} min`);
    if (c.lateCancellation) parts.push('tardía');
  }
  return parts.join(' · ');
}

const CANCELLATION_KIND_AUDIT: Record<string, string> = {
  PATIENT_LINK: 'el paciente por el enlace',
  STAFF_FOR_PATIENT: 'el paciente avisó',
  CLINIC: 'la clínica',
};

const CANCELLATION_REASON_AUDIT: Record<string, string> = {
  ILLNESS: 'Enfermedad',
  FORGOT: 'Olvido',
  COST: 'Costo',
  TRANSPORT: 'Transporte',
  WORK: 'Trabajo',
  CLINIC_RESCHEDULE: 'La clínica reprograma',
  OTHER: 'Otro',
};

/**
 * DX-279: la cancelación de una cita desde la agenda («Cita cancelada · el
 * paciente avisó · Transporte · aviso de 300 min · tardía») y el cambio de la
 * política de cancelación de una sede («Nueva política de cancelación · v2 ·
 * 24 h»). La metadata solo trae códigos y números. null si no es ninguno.
 */
export function cancellationDetail(metadata: AuditMetadata): string | null {
  if (metadata.reason === 'CANCELLATION_POLICY_CHANGED') return 'Nueva versión de la política de cancelación';
  // DX-291: cargo por inasistencia o cancelación tardía y su condonación
  // (el motivo de la condonación nunca viaja en la metadata).
  if (metadata.reason === 'CANCELLATION_FEE_CHARGED') return 'Cargo por inasistencia o cancelación tardía';
  if (metadata.reason === 'CANCELLATION_FEE_WAIVED') return 'Cargo por inasistencia condonado';
  // SEC-050: anulación con motivo de un cargo ya generado (sin el texto).
  if (metadata.reason === 'CANCELLATION_FEE_VOIDED') return 'Cargo por inasistencia anulado';
  if (metadata.reason !== 'APPOINTMENT_CANCELLED') return null;
  const c = metadata.cancellation;
  if (!c) return 'Cita cancelada';
  const parts = ['Cita cancelada', CANCELLATION_KIND_AUDIT[c.byKind] ?? c.byKind];
  if (c.reasonCode) parts.push(CANCELLATION_REASON_AUDIT[c.reasonCode] ?? c.reasonCode);
  parts.push(`aviso de ${c.noticeMinutes} min`);
  if (c.lateCancellation) parts.push('tardía');
  return parts.join(' · ');
}

const APPOINTMENT_SERIES_REASONS: Record<string, string> = {
  APPOINTMENT_SERIES_CREATED: 'Serie de citas creada',
  APPOINTMENT_SERIES_CANCELLED: 'Citas de la serie canceladas',
  APPOINTMENT_SERIES_MOVED: 'Citas de la serie movidas',
};

/**
 * DX-562: un evento de una serie de citas («cada N semanas»). Crear: «Serie de
 * citas creada · 5 citas · cada 4 semanas · 11/01/2027 9:00 a. m. → 31/05/2027
 * 9:00 a. m.» (la primera y la última). Cancelar: cuántas y, de la primera
 * cancelada, quién, el motivo, el aviso y si fue tardía. Mover: cuántas y la
 * hora de la cita desde la que se movió, antes y después. Horas con el reloj de
 * la sede (`clock`); sin él, «—». null si el evento no es de una serie.
 */
export function appointmentSeriesDetail(metadata: AuditMetadata, clock: SedeClock | null): string | null {
  const what = metadata.reason ? APPOINTMENT_SERIES_REASONS[metadata.reason] : undefined;
  if (!what) return null;
  const series = metadata.appointmentSeries;
  const parts = [what];
  if (series) {
    const n = series.appointmentIds.length;
    parts.push(n === 1 ? '1 cita' : `${n} citas`);
  }
  const when = (iso: string) => (clock ? clock.fmt.dateTime(new Date(iso), clock.timeZone) : NO_SEDE_FORMAT);
  if (metadata.reason === 'APPOINTMENT_SERIES_CREATED' && series) {
    if (series.intervalWeeks) {
      parts.push(series.intervalWeeks === 1 ? 'cada semana' : `cada ${series.intervalWeeks} semanas`);
    }
    const dates = series.dates ?? [];
    if (dates.length > 0) parts.push(`${when(dates[0])} → ${when(dates[dates.length - 1])}`);
  }
  if (metadata.reason === 'APPOINTMENT_SERIES_CANCELLED' && metadata.cancellation) {
    const c = metadata.cancellation;
    parts.push(CANCELLATION_KIND_AUDIT[c.byKind] ?? c.byKind);
    if (c.reasonCode) parts.push(CANCELLATION_REASON_AUDIT[c.reasonCode] ?? c.reasonCode);
    parts.push(`aviso de ${c.noticeMinutes} min`);
    if (c.lateCancellation) parts.push('tardía');
  }
  if (metadata.reason === 'APPOINTMENT_SERIES_MOVED' && metadata.move) {
    parts.push(`Antes: ${when(metadata.move.from.start)}`, `Después: ${when(metadata.move.to.start)}`);
  }
  return parts.join(' · ');
}

/**
 * DX-563: cita agendada junto a las de su familia: «Cita agendada con su
 * familia · 3 citas». La de partida, que ya existía, dice que se le unieron
 * las demás. null si el evento no es de un bloque familiar.
 */
export function familyBlockDetail(metadata: AuditMetadata): string | null {
  const what =
    metadata.reason === 'APPOINTMENT_FAMILY_BLOCK_CREATED'
      ? 'Cita agendada con su familia'
      : metadata.reason === 'APPOINTMENT_FAMILY_BLOCK_JOINED'
        ? 'Se agendaron más citas de su familia junto a esta'
        : null;
  if (!what) return null;
  return metadata.familyBlock ? `${what} · ${metadata.familyBlock.appointments} citas` : what;
}

/**
 * DX-319: el nº de registro sanitario de una sede y si sale en los documentos,
 * antes y después («Nº de registro sanitario: sin nº → «NRS-7» · En los
 * documentos: no → sí»). Solo lo que cambió. null si el evento no lo trae.
 */
export function healthRegistrationDetail(metadata: AuditMetadata): string | null {
  const change = metadata.healthRegistration;
  if (!change) return null;
  const { before, after } = change;
  const number = (n: string | null) => (n === null ? 'sin nº' : `«${n}»`);
  const shown = (s: boolean) => (s ? 'sí' : 'no');
  const parts: string[] = [];
  if (before.number !== after.number) {
    parts.push(`Nº de registro sanitario: ${number(before.number)} → ${number(after.number)}`);
  }
  if (before.shown !== after.shown) {
    parts.push(`En los documentos: ${shown(before.shown)} → ${shown(after.shown)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Edad de un `statusChange` de ajustes de la clínica (`AGE_18` → 18), o null. */
function ageOf(code: string): string | null {
  const match = /^AGE_(\d+)$/.exec(code);
  return match ? match[1] : null;
}

/** DX-379: «1 día», «45 días». */
function quoteDays(days: string): string {
  return days === '1' ? '1 día' : `${days} días`;
}

/** DX-379: `QT_V45` → `45`. */
function quoteDaysOf(code: string): string | null {
  const match = /^QT_V(\d+)$/.exec(code);
  return match ? match[1] : null;
}

interface PrescriptionSettingsCode {
  words: boolean;
  record: boolean;
  days: string;
}

/** Ajustes de la receta de un `statusChange` (`RX_W1_H0_V30`), o null. */
function prescriptionSettingsOf(code: string): PrescriptionSettingsCode | null {
  const match = /^RX_W([01])_H([01])_V(\d+)$/.exec(code);
  return match ? { words: match[1] === '1', record: match[2] === '1', days: match[3] } : null;
}

/**
 * DX-324: el cambio de los ajustes de la receta, solo lo que cambió («Receta:
 * cantidad en letras sí → no; validez 30 → 10 días»). null si los códigos no
 * casan o no cambia nada.
 */
function prescriptionSettingsDetail(from: string, to: string): string | null {
  const before = prescriptionSettingsOf(from);
  const after = prescriptionSettingsOf(to);
  if (!before || !after) return null;
  const yesNo = (v: boolean) => (v ? 'sí' : 'no');
  const parts: string[] = [];
  if (before.words !== after.words) {
    parts.push(`cantidad en letras ${yesNo(before.words)} → ${yesNo(after.words)}`);
  }
  if (before.record !== after.record) {
    parts.push(`nº de historia clínica exigido ${yesNo(before.record)} → ${yesNo(after.record)}`);
  }
  if (before.days !== after.days) {
    // La unidad concuerda con el número que tiene al lado: el de después.
    const unit = after.days === '1' ? 'día' : 'días';
    parts.push(`validez ${before.days} → ${after.days} ${unit}`);
  }
  return parts.length > 0 ? `Receta: ${parts.join('; ')}` : null;
}

/** DX-327: «Nombres de documentos: …» con el nombre genérico de cada tipo cambiado. */
function documentTypeNamesDetail(changedFields: string[] | undefined): string | null {
  if (!changedFields || changedFields.length === 0) return null;
  const names: string[] = [];
  for (const field of changedFields) {
    if (!Object.hasOwn(DOC_TYPE_LABEL, field)) return null;
    names.push(genericDocTypeName(field as DocType));
  }
  return `Nombres de documentos: ${names.join(', ')}`;
}

/**
 * Un cambio de ajustes de la clínica, antes y después. DX-328: la mayoría de
 * edad («Mayoría de edad: 18 → 16 años»). DX-324: los ajustes de la receta.
 * null si el evento no es de uno de esos ajustes.
 */
const EXCHANGE_RATE_SOURCE_LABELS: Record<string, string> = {
  AUTOMATIC: 'automática',
  MANUAL: 'manual',
  BCV: 'BCV oficial',
};

/** DX-374: fuente de la tasa de cambio antes y después, o null con códigos desconocidos. */
function exchangeRateSourceDetail(from: string, to: string): string | null {
  const before = EXCHANGE_RATE_SOURCE_LABELS[from];
  const after = EXCHANGE_RATE_SOURCE_LABELS[to];
  if (!before || !after) return null;
  return `Tasa de cambio: ${before} → ${after}`;
}

/**
 * DX-330: «Conservación de la historia clínica · 2 historias mantienen su fecha».
 * Solo la bajada; la subida la pinta `configChangeItems` (antes y después).
 */
function retentionSettingsDetail(metadata: AuditMetadata): string | null {
  const change = metadata.retentionTermChange;
  if (!change || change.direction !== 'DOWN') return null;
  const n = change.protectedPatients;
  if (!Number.isInteger(n) || n < 0) return null;
  const parts = ['Conservación de la historia clínica'];
  if (n > 0) parts.push(n === 1 ? '1 historia mantiene su fecha' : `${n} historias mantienen su fecha`);
  if (change.withinCorrectionWindow) parts.push('corrección de una subida');
  return parts.join(' · ');
}

export function clinicSettingsDetail(metadata: AuditMetadata): string | null {
  // DX-330: sin `statusChange` (el antes y el después van en `configChange`);
  // va antes del `return null` de abajo o no llegaría nunca.
  if (metadata.reason === 'CLINICAL_RECORD_RETENTION_SETTINGS') {
    return retentionSettingsDetail(metadata);
  }
  // DX-327: sin `statusChange` ni valores (son texto libre); va antes del
  // `return null` de abajo o no llegaría nunca.
  if (metadata.reason === 'DOCUMENT_TYPE_NAMES_SETTINGS') {
    return documentTypeNamesDetail(metadata.changedFields);
  }
  // DX-497: la lista antes y después la pinta `configChangeItems`.
  if (metadata.reason === 'PATIENT_LANGUAGES_SETTINGS') return 'Idiomas de los pacientes';
  // DX-572: solo el campo cambiado; el plazo no viaja en la metadata.
  if (metadata.reason === 'EXTERNAL_ORDER_SETTINGS') return 'Plazo de las órdenes externas sin resultado';
  // DX-568: el antes y el después del resumen semanal los pinta `configChangeItems`.
  if (metadata.reason === 'WEEKLY_DIGEST_SETTINGS') return 'Resumen semanal por email';
  // DX-561: el antes y el después (días, franja, activo) los pinta `configChangeItems`.
  if (metadata.reason === 'QUOTE_FOLLOW_UP_SETTINGS_UPDATED') return 'Seguimiento automático de presupuestos';
  if (metadata.reason === 'WEEKLY_DIGEST_TEST_SENT') return 'Prueba del resumen semanal enviada a su correo';
  if (metadata.reason === 'WEEKLY_DIGEST_UNSUBSCRIBED') {
    return 'Dejó de recibir el resumen semanal desde el enlace del email';
  }
  if (!metadata.statusChange) return null;
  const { from, to } = metadata.statusChange;
  if (metadata.reason === 'PRESCRIPTION_SETTINGS') return prescriptionSettingsDetail(from, to);
  if (metadata.reason === 'EXCHANGE_RATE_SOURCE') return exchangeRateSourceDetail(from, to);
  // DX-540: el aviso de registro profesional de las evoluciones (OFF/ON).
  if (metadata.reason === 'CLINICAL_ENTRY_LICENSE_WARNING') {
    if (from === 'OFF' && to === 'ON') return 'Aviso de registro profesional en las evoluciones: activado';
    if (from === 'ON' && to === 'OFF') return 'Aviso de registro profesional en las evoluciones: desactivado';
    return null;
  }
  // DX-021: solo el sentido del cambio.
  if (metadata.reason === 'MFA_POLICY') {
    if (to === 'ALL_MFA_REQUIRED') return 'Verificación en dos pasos: obligatoria para todo el equipo';
    return to === 'ADMIN_MFA_REQUIRED'
      ? 'Verificación en dos pasos: obligatoria para administradores'
      : 'Verificación en dos pasos: opcional para administradores';
  }
  // DX-379: Ajustes › Presupuestos, `QT_V{días}`.
  if (metadata.reason === 'QUOTE_SETTINGS') {
    const before = quoteDaysOf(from);
    const after = quoteDaysOf(to);
    return before === null || after === null ? null : `Validez del presupuesto: ${quoteDays(before)} → ${quoteDays(after)}`;
  }
  if (metadata.reason !== 'MAJORITY_AGE_SETTINGS') return null;
  const before = ageOf(from);
  const after = ageOf(to);
  if (before === null || after === null) return null;
  return `Mayoría de edad: ${before} → ${after} años`;
}

const LOCATION_CALENDAR_REASONS: Record<string, string> = {
  // DX-265: «Ya llegué» de la sede (ajustes y QR; nunca el token).
  CHECK_IN_SETTINGS_UPDATED: 'Llegada de pacientes: ajustes cambiados',
  CHECK_IN_QR_CREATED: 'Llegada de pacientes: QR generado',
  CHECK_IN_QR_REVOKED: 'Llegada de pacientes: QR retirado',
  WORKING_WEEKDAYS_CHANGED: 'Días hábiles cambiados',
  HOLIDAY_CREATED: 'Festivo añadido',
  HOLIDAY_UPDATED: 'Festivo editado',
  HOLIDAY_DELETED: 'Festivo eliminado',
  HOLIDAYS_IMPORTED: 'Festivos importados',
};

/**
 * DX-402: el barrido congeló en un abono, como tasa de respaldo, la tasa
 * manual de un día anterior a «manual desde» (un día sin tasa del proveedor).
 * Las monedas y el origen; los días van en la metadata (sin formato de sede
 * aquí, no se muestran).
 */
export function exchangeRateBackupDetail(metadata: AuditMetadata): string | null {
  if (metadata.reason !== 'EXCHANGE_RATE_BACKUP') return null;
  const currencies = metadata.exchangeRateBackup?.currencies ?? [];
  const what = `Tasa de respaldo: la manual de un día anterior a «manual desde»${
    currencies.length > 0 ? ` (${currencies.join(', ')})` : ''
  }`;
  return metadata.origin ? `${what} · ${ORIGIN_LABELS[metadata.origin]}` : what;
}

/**
 * DX-381: alta de una tasa de cambio manual: «VES · 29/10/2026 · 36,5» (moneda,
 * día y tasa con el formato de la sede; hasta 8 decimales, como la API). Sin
 * formato de sede, «—» en lugar del día y de la tasa, nunca otro formato.
 * null si el evento no trae `exchangeRate`.
 */
export function exchangeRateDetail(metadata: AuditMetadata, fmt: RegionalFormat | null): string | null {
  const rate = metadata.exchangeRate;
  if (!rate) return null;
  const value = Number(rate.rate);
  const shown = fmt && Number.isFinite(value) ? fmt.number(value, { min: 0, max: 8 }) : NO_SEDE_FORMAT;
  return `${rate.currency} · ${sedeCivilDate(rate.day, fmt)} · ${shown}`;
}

/**
 * DX-401: el periodo del resumen de recibos, «Periodo 01/11/2026 – 30/11/2026»
 * con el formato de la sede («—» sin él). null si el evento no trae `period`.
 */
export function receiptsSummaryPeriodDetail(metadata: AuditMetadata, fmt: RegionalFormat | null): string | null {
  const period = metadata.period;
  if (!period) return null;
  return `Periodo ${sedeCivilDate(period.from, fmt)} – ${sedeCivilDate(period.to, fmt)}`;
}

/** «2 ítems · 100,00 EUR» o «sin imputar»: un lado de la reimputación de un abono. */
function allocationSide(
  lines: readonly { amount: number }[],
  currency: string,
  fmt: RegionalFormat | null,
): string {
  if (lines.length === 0) return 'sin imputar';
  const total = centsToAmount(roundCents(lines.reduce((sum, l) => sum + l.amount * 100, 0)));
  return `${lines.length} ${lines.length === 1 ? 'ítem' : 'ítems'} · ${sedeMoney(total, currency, fmt)}`;
}

/**
 * DX-051/DX-399: un ADMIN reasignó la imputación de un abono. Dice la regla
 * (fijada a mano o devuelta al reparto automático) y el antes y el después, con
 * el importe en la moneda del plan y el formato de la sede: «Imputación fijada
 * a mano · antes: 1 ítem · 100,00 EUR → después: 1 ítem · 25,50 EUR». Los ítems
 * exactos y sus importes van en la metadata. null si el evento no es de ello.
 */
export function paymentAllocationDetail(metadata: AuditMetadata, fmt: RegionalFormat | null): string | null {
  const allocation = metadata.allocation;
  if (metadata.reason !== 'PAYMENT_REALLOCATED' || !allocation) return null;
  const what = allocation.mode === 'MANUAL' ? 'Imputación fijada a mano' : 'Imputación devuelta al reparto automático';
  // En AUTO el reparto lo hace el sistema después de guardar: el evento no inventa un «después».
  const after =
    allocation.mode === 'AUTO' && allocation.after.length === 0
      ? 'lo reparte el sistema'
      : allocationSide(allocation.after, allocation.currency, fmt);
  return `${what} · antes: ${allocationSide(allocation.before, allocation.currency, fmt)} → después: ${after}`;
}

/** DX-316: qué cambió en el calendario de una sede, o null si el evento no es de él. */
export function locationCalendarDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && LOCATION_CALENDAR_REASONS[metadata.reason]) ?? null;
}

/**
 * DX-515: recibo no fiscal, y DX-517: el texto propio de cada moneda (el antes
 * y el después los pinta `configChangeItems`).
 */
const RECEIPT_REASONS: Record<string, string> = {
  CURRENCY_TEXTS: 'Texto de las monedas',
  // DX-019: Ajustes › Datos de la clínica.
  CLINIC_PROFILE: 'Datos de la clínica',
  CLINIC_LOGO: 'Logo de la clínica',
  RECEIPT_SETTINGS: 'Título y leyenda del recibo',
  FINANCIAL_LOCK: 'Cierre contable',
  // DX-018: regla de honorarios de un profesional.
  COMMISSION_RULE: 'Regla de honorarios',
  RECEIPT_LEGEND: 'Leyenda del recibo de la sede',
  EXTERNAL_INVOICE_NUMBER: 'Nº de factura externa del abono',
  // DX-516: ajustes por medio de pago (sobre el medio).
  PAYMENT_METHOD_ADJUSTMENT_CREATED: 'Ajuste por medio de pago creado',
  PAYMENT_METHOD_ADJUSTMENT_UPDATED: 'Ajuste por medio de pago cambiado',
};

export function receiptDetail(metadata: AuditMetadata): string | null {
  return (metadata.reason && RECEIPT_REASONS[metadata.reason]) ?? null;
}
