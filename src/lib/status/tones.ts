import type { components } from '@/lib/api/schema';

type Schemas = components['schemas'];

/**
 * El vocabulario de estados de Dentalix (DESIGN.md → Status tones), en UN solo
 * mapa: cada estado de dominio → tono + etiqueta. Ninguna pantalla decide el
 * color de un estado por su cuenta; todas pasan por aquí (`StatusBadge`,
 * `statusTone`, `statusLabel`).
 *
 * Regla de tonos (investigación UX v2 §2.2, reglas de etiquetas del NHS):
 * - success: hecho y bien — atendida, pagada, completada, vigente.
 * - warning: pide una acción o una espera — pendiente, parcial, por vencer, en espera.
 * - danger: salió mal o venció — no asistió, vencida, rechazada, falló.
 * - info: en curso y reconocido — confirmada, en sillón, aceptado, abierta.
 * - neutral: aún nada o ya cerrado sin juicio — borrador, agendada, cancelada, anulada.
 *
 * El acento de la clínica NUNCA es un tono de estado: es configurable por
 * clínica y una clínica roja o verde haría que «Confirmada» se leyera como
 * alarma o como éxito.
 *
 * Cada mapa se tipa con el enum del esquema de la API (`satisfies Record<…>`):
 * un estado nuevo en el backend rompe `tsc` hasta que alguien le da tono y
 * etiqueta aquí. Las etiquetas son adjetivos en mayúscula inicial y reutilizan
 * literalmente el texto que la interfaz ya mostraba.
 */
export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface StatusPresentation {
  readonly tone: StatusTone;
  readonly label: string;
}

type Presentations<K extends string> = Record<K, StatusPresentation>;

const s = (tone: StatusTone, label: string): StatusPresentation => ({ tone, label });

// ── Clínica: sedación ───────────────────────────────────────────────────────

/** Hoja de sedación: valorada, checklist y en curso son pasos en marcha; el egreso la cierra bien. */
const sedationSheet = {
  ASSESSED: s('info', 'Valorada'),
  CHECKED: s('info', 'Checklist hecho'),
  IN_PROGRESS: s('info', 'En curso'),
  DISCHARGED: s('success', 'Egreso firmado'),
} satisfies Presentations<Schemas['SedationSheetDto']['status']>;

// ── Agenda ──────────────────────────────────────────────────────────────────

const appointment = {
  SCHEDULED: s('neutral', 'Agendada'),
  CONFIRMED: s('info', 'Confirmada'),
  COMPLETED: s('success', 'Completada'),
  CANCELLED: s('neutral', 'Cancelada'),
  NO_SHOW: s('danger', 'No asistió'),
  // DX-200: el paciente en la clínica. En espera pide que alguien lo pase; en
  // el sillón está en curso; listo para cobrar pide el cobro.
  ARRIVED: s('warning', 'En espera'),
  IN_CHAIR: s('info', 'En sillón'),
  READY_FOR_CHECKOUT: s('warning', 'Listo para cobrar'),
} satisfies Presentations<Schemas['AppointmentStatus']>;

/** Puntualidad de la llegada (DX-200); el chip muestra los minutos en el estado y toma el tono de aquí. */
const punctuality = {
  ON_TIME: s('success', 'A tiempo'),
  LATE: s('warning', 'Hasta 5 min tarde'),
  VERY_LATE: s('danger', 'Más de 5 min tarde'),
} satisfies Presentations<NonNullable<Schemas['InClinicItemDto']['punctuality']>>;

/** Envío de un recordatorio por email. SENT y SKIPPED llevan detalle: la vista pasa su propio texto. */
const reminder = {
  PENDING: s('warning', 'Pendiente'),
  SENDING: s('info', 'Enviándose'),
  SENT: s('success', 'Enviado'),
  SKIPPED: s('warning', 'Omitido'),
  MISSED: s('neutral', 'No enviado'),
  FAILED: s('danger', 'Falló el envío'),
} satisfies Presentations<Schemas['AppointmentReminderState']>;

// ── Tratamientos ────────────────────────────────────────────────────────────

const treatmentPlan = {
  DRAFT: s('neutral', 'Borrador'),
  // Presentado: espera la respuesta del paciente (DX-040).
  PRESENTED: s('warning', 'Presentado'),
  ACCEPTED: s('info', 'Aceptado'),
  REJECTED: s('danger', 'Rechazado'),
  COMPLETED: s('success', 'Completado'),
  // Cancelado no es un error del paciente (≠ Rechazado).
  CANCELLED: s('neutral', 'Cancelado'),
} satisfies Presentations<Schemas['TreatmentPlanStatus']>;

/**
 * Validez del presupuesto (DX-379). Solo el vencido lleva chip, con su fecha
 * como texto propio («Vencido · valía hasta el 03/11/2026»); el vigente es una línea
 * secundaria («Válido hasta el …»), sin chip. El servidor decide si venció
 * (`quoteExpired`, con el día de la sede): la web no lo recalcula.
 */
const quoteValidity = {
  EXPIRED: s('danger', 'Vencido'),
} satisfies Presentations<'EXPIRED'>;

/**
 * Aceptación parcial del presupuesto (DX-417), un chip junto al estado: el
 * original queda «Aceptado parcialmente» (info, el tono de Aceptado) y el
 * presupuesto nuevo con lo no aceptado espera la respuesta del paciente
 * (warning, el tono de Presentado).
 */
const planSplit = {
  PARTIAL: s('info', 'Aceptado parcialmente'),
  PENDING_REST: s('warning', 'Pendiente de aceptación parcial'),
} satisfies Presentations<'PARTIAL' | 'PENDING_REST'>;

/**
 * Cómo cambia un precio al actualizarlo (DX-379 B): sube pide atención
 * (warning: el paciente pagará más), baja es a favor del paciente (success) y
 * sin cambio es neutro. Colorea la diferencia de la vista previa.
 */
const priceChange = {
  UP: s('warning', 'Sube'),
  DOWN: s('success', 'Baja'),
  SAME: s('neutral', 'Sin cambio'),
} satisfies Presentations<'UP' | 'DOWN' | 'SAME'>;

const treatmentPlanItem = {
  PROPOSED: s('neutral', 'Propuesto'),
  ACCEPTED: s('info', 'Aceptado'),
  DONE: s('success', 'Realizado'),
} satisfies Presentations<Schemas['TreatmentPlanItemStatus']>;

/** Registro del odontograma (y, por extensión, implantes y documentos anulados). */
const toothRecord = {
  PLANNED: s('warning', 'Planificado'),
  COMPLETED: s('success', 'Completado'),
  // Anulado = registro inmutable retirado (no un error): neutro, como en el estado de cuenta.
  VOIDED: s('neutral', 'Anulado'),
} satisfies Presentations<Schemas['ToothTimelineEntryDto']['status'] | 'VOIDED'>;

/** Cualquier registro clínico inmutable retirado (implante, documento): neutro, nunca rojo. */
const clinicalRecord = {
  VOIDED: s('neutral', 'Anulado'),
} satisfies Presentations<'VOIDED'>;

// DX-296: estado de un implante, derivado de sus hitos. Retirado = cerrado sin juicio; fracasado, salió mal.
const implant = {
  PLACED: s('info', 'Colocado'),
  LOADED: s('success', 'Cargado'),
  REMOVED: s('neutral', 'Retirado'),
  FAILED: s('danger', 'Fracasado'),
} satisfies Presentations<Schemas['PatientImplantDto']['status']>;

// DX-190: caso de ortodoncia. Abandonado = cerrado sin juicio: neutro.
const orthoCase = {
  ACTIVE: s('info', 'Activo'),
  RETENTION: s('info', 'En retención'),
  FINISHED: s('success', 'Finalizado'),
  ABANDONED: s('neutral', 'Abandonado'),
} satisfies Presentations<Schemas['OrthoCaseDto']['status']>;

// DX-190: seguimiento de la lista de ortodoncia.
const orthoFollowUp = {
  OVERDUE: s('danger', 'Atrasado'),
  NO_NEXT_APPOINTMENT: s('warning', 'Sin próxima cita'),
  ON_TRACK: s('neutral', 'Al día'),
} satisfies Presentations<'OVERDUE' | 'NO_NEXT_APPOINTMENT' | 'ON_TRACK'>;

// DX-017: orden de laboratorio dental. El estado sale de sus fechas (API).
// Enviada = espera al laboratorio; Recibida = falta revisarla; Revisada, hecho.
const labOrder = {
  DRAFT: s('neutral', 'Borrador'),
  SENT: s('warning', 'Enviada'),
  RECEIVED: s('info', 'Recibida'),
  CHECKED: s('success', 'Revisada'),
  CANCELLED: s('neutral', 'Anulada'),
} satisfies Presentations<Schemas['LabOrderStatus']>;

const perioExam = {
  DRAFT: s('neutral', 'Borrador'),
  FINAL: s('success', 'Finalizado'),
} satisfies Presentations<Schemas['PerioExamStatus']>;

const prescription = {
  ISSUED: s('success', 'Emitida'),
  // Anulada = documento inmutable retirado, no un error.
  VOIDED: s('neutral', 'Anulada'),
} satisfies Presentations<Schemas['PrescriptionStatus']>;

// DX-306: el certificado no tiene estado en la API; vigente = sin `voidedAt`.
const certificate = {
  LIVE: s('success', 'Vigente'),
  // Anulado = documento inmutable retirado, no un error.
  VOIDED: s('neutral', 'Anulado'),
} satisfies Presentations<'LIVE' | 'VOIDED'>;

// DX-572: orden de estudios o referencia externa. Emitida y con resultado son
// documentos vigentes (la falta de resultado la marca «Vencida», aparte);
// anulada = documento inmutable retirado, no un error.
const externalOrder = {
  ISSUED: s('success', 'Emitida'),
  RESULT_RECEIVED: s('success', 'Resultado recibido'),
  VOIDED: s('neutral', 'Anulada'),
} satisfies Presentations<Schemas['ExternalOrderStatus']>;

// ── Anamnesis y consentimientos ─────────────────────────────────────────────

const anamnesisSubmission = {
  PENDING_PATIENT: s('warning', 'Esperando al paciente'),
  SUBMITTED: s('warning', 'Anamnesis pendiente de revisión'),
  ACCEPTED: s('success', 'Aceptada'),
  REJECTED: s('danger', 'Rechazada'),
  EXPIRED: s('neutral', 'Caducada o anulada'),
} satisfies Presentations<Schemas['MedicalHistorySubmissionStatus']>;

/** Decisión del paciente sobre un ámbito de tratamiento de datos (`granted` true/false/null). */
const dataConsent = {
  GRANTED: s('success', 'Autorizado'),
  DENIED: s('warning', 'No autorizado'),
  UNDECIDED: s('neutral', 'Sin decisión'),
} satisfies Presentations<'GRANTED' | 'DENIED' | 'UNDECIDED'>;

// ── Dinero ──────────────────────────────────────────────────────────────────

const installment = {
  PAID: s('success', 'Pagada'),
  PARTIAL: s('warning', 'Parcial'),
  PENDING: s('warning', 'Pendiente'),
  OVERDUE: s('danger', 'Vencida'),
} satisfies Presentations<Schemas['DerivedInstallmentDto']['status']>;

/**
 * DX-123: el plan de cuotas. Cancelado es un cierre sin juicio (como un plan
 * de tratamiento cancelado), completado está hecho.
 */
const paymentPlan = {
  ACTIVE: s('info', 'Activo'),
  COMPLETED: s('success', 'Completado'),
  CANCELLED: s('neutral', 'Cancelado'),
} satisfies Presentations<Schemas['PaymentPlanDto']['status']>;

const expense = {
  PENDING: s('warning', 'Pendiente'),
  PARTIAL: s('warning', 'Parcial'),
  PAID: s('success', 'Pagado'),
  VOIDED: s('neutral', 'Anulado'),
} satisfies Presentations<Exclude<NonNullable<Schemas['ExpenseDto']['status']>, 'OPEN'>>;

const paymentPromise = {
  OPEN: s('warning', 'Abierto'),
  KEPT: s('success', 'Cumplido'),
  BROKEN: s('danger', 'Incumplido'),
} satisfies Presentations<Schemas['PaymentPromiseStatus']>;

/** Turno de caja: la API da OPEN/CLOSED + `reopenCount`; «Reabierta» es un abierto con reaperturas. */
const cashSession = {
  OPEN: s('info', 'Abierta'),
  REOPENED: s('warning', 'Reabierta'),
  CLOSED: s('neutral', 'Cerrada'),
} satisfies Presentations<Schemas['CashSessionStatus'] | 'REOPENED'>;

/**
 * DX-569: enlace de pago enviado al paciente. Vigente hasta que reporta (lo
 * usa), vence a los 7 días o se anula (otro enlace del mismo destino, o el
 * archivado).
 */
const paymentLink = {
  LIVE: s('success', 'Vigente'),
  USED: s('info', 'Reportado'),
  EXPIRED: s('danger', 'Vencido'),
  REVOKED: s('neutral', 'Anulado'),
} satisfies Presentations<Schemas['PatientPaymentLinkDto']['status']>;

/** DX-569: el pago que reporta el paciente espera a que la caja lo confirme o lo rechace. */
const paymentReport = {
  PENDING: s('warning', 'Por confirmar'),
  CONFIRMED: s('success', 'Confirmado'),
  REJECTED: s('danger', 'Rechazado'),
} satisfies Presentations<Schemas['PaymentReportStatus']>;

/**
 * DX-016: la solicitud de la reserva online. Pendiente espera a recepción;
 * reservada (directa) y aceptada acaban en cita; rechazada es un «no» de la clínica.
 */
const onlineRequest = {
  PENDING: s('warning', 'Por revisar'),
  BOOKED: s('success', 'Reservada'),
  ACCEPTED: s('success', 'Aceptada'),
  DECLINED: s('danger', 'Rechazada'),
} satisfies Presentations<Schemas['OnlineBookingStatus']>;

/**
 * Los métodos de pago NO son estados: son categorías. Todos neutros (sin
 * punto); el icono, si hace falta, distingue. Efectivo en verde y tarjeta en el
 * acento hacían que dos valores categóricos se leyeran como «bien» y «elegido».
 */
const paymentMethod = {
  CASH: s('neutral', 'Efectivo'),
  CARD: s('neutral', 'Tarjeta'),
  TRANSFER: s('neutral', 'Transferencia'),
  OTHER: s('neutral', 'Otro'),
} satisfies Presentations<Schemas['PaymentMethod']>;

// ── Pacientes ───────────────────────────────────────────────────────────────

const coverage = {
  ACTIVE: s('success', 'Vigente'),
  EXPIRED: s('danger', 'Vencida'),
  NOT_STARTED: s('warning', 'Pendiente de inicio'),
} satisfies Presentations<Schemas['PatientCoverageDto']['status']>;

const agreement = {
  ACTIVE: s('success', 'Vigente'),
  EXPIRED: s('danger', 'Vencido'),
  NOT_STARTED: s('warning', 'Pendiente de inicio'),
  INACTIVE: s('neutral', 'Convenio inactivo'),
} satisfies Presentations<Schemas['PatientAgreementStatus']>;

const patientImport = {
  VALIDATED: s('neutral', 'Validado, sin importar'),
  QUEUED: s('info', 'En cola'),
  RUNNING: s('info', 'Importando'),
  COMPLETED: s('success', 'Importado'),
  FAILED: s('danger', 'Con errores'),
  UNDONE: s('neutral', 'Deshecho'),
  EXPIRED: s('neutral', 'Caducado'),
} satisfies Presentations<Schemas['PatientImportStatus']>;

// ── Clínica y administración ────────────────────────────────────────────────

/** DX-078: el semáforo del insumo (`stockStatus` de la API). */
const inventoryStock = {
  OUT: s('danger', 'Sin stock'),
  LOW: s('warning', 'Bajo mínimo'),
  OK: s('success', 'Suficiente'),
  UNKNOWN: s('neutral', '—'),
} satisfies Presentations<NonNullable<Schemas['InventoryItemDto']['stockStatus']> | 'UNKNOWN'>;

/** DX-078: un lote caducado o que caduca dentro del plazo mirado. */
const inventoryLotExpiry = {
  EXPIRED: s('danger', 'Caducado'),
  SOON: s('warning', 'Caduca pronto'),
  VALID: s('success', 'Vigente'),
} satisfies Presentations<'EXPIRED' | 'SOON' | 'VALID'>;

/** Directorio del personal: miembro activo, invitación pendiente o inactivo. */
const staff = {
  ACTIVE: s('success', 'Activo'),
  PENDING: s('warning', 'Pendiente'),
  INACTIVE: s('neutral', 'Inactivo'),
} satisfies Presentations<Schemas['StaffDirectoryEntryDto']['status']>;

/**
 * Correo de una invitación (DX-088). «Pendiente» aquí es el despachador
 * trabajando, no algo que el usuario deba hacer: neutro. Solo el fallo pide
 * una acción (reenviar).
 */
const invitationEmail = {
  PENDING: s('neutral', 'Correo: Pendiente'),
  SENT: s('neutral', 'Correo: Enviado'),
  FAILED: s('danger', 'Correo: Falló'),
} satisfies Presentations<Schemas['ReminderEmailDelivery']>;

const tenantDomain = {
  PENDING: s('warning', 'Pendiente'),
  VERIFIED: s('success', 'Verificado'),
  EXPIRED: s('danger', 'Expirado'),
  DISABLED: s('neutral', 'Desactivado'),
} satisfies Presentations<Schemas['TenantDomainState']>;

/**
 * Firma a distancia (DX-243). Enviado y abierto: en curso. Firmado por el
 * paciente: falta la firma del profesional (una acción). Bloqueado: salió mal
 * (anular y reenviar). Caducado y anulado: cerrados sin juicio.
 */
const signatureRequest = {
  SENT: s('info', 'Enviado'),
  OPENED: s('info', 'Abierto'),
  LOCKED: s('danger', 'Bloqueado'),
  EXPIRED: s('neutral', 'Caducado'),
  REVOKED: s('neutral', 'Anulado'),
  SIGNED_BY_PATIENT: s('warning', 'Firmado por paciente'),
  COMPLETE: s('success', 'Completo'),
} satisfies Presentations<Schemas['SignatureRequestStatus']>;

// ── Recall (DX-015) ─────────────────────────────────────────────────────────

/** Por llamar pide una acción; con cita está reconocido; pausado o retirado, sin juicio. */
const recall = {
  DUE: s('warning', 'Por llamar'),
  UPCOMING: s('neutral', 'Al día'),
  SCHEDULED: s('info', 'Con cita'),
  PAUSED: s('neutral', 'En pausa'),
  INACTIVE: s('neutral', 'Retirado'),
} satisfies Presentations<Schemas['RecallStatus']>;

// ── Equipos biomédicos (DX-542) ─────────────────────────────────────────────

/**
 * Programa de mantenimiento del equipo en el día de su sede: vencido es un
 * fallo, «Vence pronto» pide agendarlo, «Al día» (como el recall) y «Sin
 * programar» no piden nada.
 */
const equipmentMaintenance = {
  OVERDUE: s('danger', 'Vencido'),
  DUE_SOON: s('warning', 'Vence pronto'),
  UP_TO_DATE: s('neutral', 'Al día'),
  UNSCHEDULED: s('neutral', 'Sin programar'),
} satisfies Presentations<Schemas['EquipmentMaintenanceStatus']>;

/**
 * DX-546 · FE-115: un mantenimiento de la hoja de vida de un equipo. No se
 * edita ni se borra: si estaba mal, se anula con motivo. Anulado = registro
 * retirado, neutro como en el resto del producto, nunca rojo.
 */
const equipmentMaintenanceRecord = {
  VOIDED: s('neutral', 'Anulado'),
} satisfies Presentations<'VOIDED'>;

/** Activo como el personal; dado de baja es un cierre sin juicio. */
const equipment = {
  ACTIVE: s('success', 'Activo'),
  RETIRED: s('neutral', 'Dado de baja'),
} satisfies Presentations<Schemas['EquipmentStatus']>;

/**
 * DX-342: revisión del paso a la mayoría de edad. Pendiente pide revisar a
 * quién van los avisos; vencida lleva tiempo sin revisar; revisada está hecha.
 */
const majorityReview = {
  PENDING: s('warning', 'Pendiente'),
  OVERDUE: s('danger', 'Vencida'),
  REVIEWED: s('success', 'Revisado'),
} satisfies Presentations<'PENDING' | 'OVERDUE' | 'REVIEWED'>;

/**
 * DX-464: estado de pago de una liquidación de honorarios. Pendiente y parcial
 * piden pagar; pagada está hecha; sin importe es un cierre sin juicio.
 */
const commissionPayment = {
  UNPAID: s('warning', 'Pendiente de pago'),
  PARTIALLY_PAID: s('warning', 'Pagada parcialmente'),
  PAID: s('success', 'Pagada'),
  NOTHING_TO_PAY: s('neutral', 'Sin importe a pagar'),
} satisfies Presentations<Schemas['CommissionSettlementPaymentStatus']>;

/**
 * DX-464: la conformidad del profesional con un pago. Sin pedir es nada aún;
 * pedida espera su firma; caducado es un enlace que ya no sirve (como la firma
 * a distancia); firmada, hecha.
 */
const commissionReceipt = {
  NONE: s('neutral', 'Sin conformidad'),
  PENDING: s('warning', 'Por firmar'),
  EXPIRED: s('neutral', 'Caducado'),
  SIGNED: s('success', 'Firmada conforme'),
} satisfies Presentations<Schemas['CommissionReceiptStatus']>;

/**
 * DX-053: la exportación de los datos de la clínica. En cola es una espera;
 * generándose está en curso; lista para descargar es el éxito; descargada y
 * caducada son cierres sin juicio (un solo uso, 24 h); falló salió mal.
 */
const clinicExport = {
  PENDING: s('warning', 'En cola'),
  RUNNING: s('info', 'Generándose'),
  READY: s('success', 'Lista'),
  DOWNLOADED: s('neutral', 'Descargada'),
  EXPIRED: s('neutral', 'Caducada'),
  FAILED: s('danger', 'Falló'),
} satisfies Presentations<Schemas['ClinicExportState']>;

/**
 * DX-556: la etapa de un prospecto. Nuevo pide el primer contacto; contactado
 * y con cita están en curso; asistió es el éxito (ya es paciente); perdido es
 * un cierre sin juicio (puede reabrirse).
 */
const lead = {
  NEW: s('warning', 'Nuevo'),
  CONTACTED: s('info', 'Contactado'),
  SCHEDULED: s('info', 'Cita agendada'),
  ATTENDED: s('success', 'Asistió'),
  LOST: s('neutral', 'Perdido'),
} satisfies Presentations<Schemas['LeadStage']>;

/**
 * DX-571: cada movimiento del extracto y cada abono en la conciliación con el
 * banco. Conciliado es el cierre bueno; importe distinto, sin abono y sin
 * movimiento piden que alguien los revise.
 */
const bankReconciliation = {
  CONCILIADO: s('success', 'Conciliado'),
  IMPORTE_DISTINTO: s('warning', 'Importe distinto'),
  MOVIMIENTO_SIN_ABONO: s('warning', 'Sin abono'),
  SIN_MOVIMIENTO: s('warning', 'Sin movimiento'),
} satisfies Presentations<Schemas['ReconciliationItemDto']['status']>;

// ── Recordatorios por WhatsApp (DX-126-bis) ─────────────────────────────────

/**
 * Un recordatorio por WhatsApp en el panel «Mensajes»: pendiente y saliendo
 * esperan; enviado está en curso; entregado y leído, bien; falló, mal; «No
 * enviado» (CANCELLED: el tope o la revisión antes de enviar) se cierra sin
 * juicio, con su motivo al lado.
 */
const whatsappMessage = {
  PENDING: s('warning', 'Pendiente'),
  QUEUED: s('warning', 'Pendiente'),
  SENDING: s('info', 'Enviando'),
  SENT: s('info', 'Enviado'),
  DELIVERED: s('success', 'Entregado'),
  READ: s('success', 'Leído'),
  FAILED: s('danger', 'Falló'),
  CANCELLED: s('neutral', 'No enviado'),
} satisfies Presentations<Schemas['WhatsappMessageDto']['status']>;

/**
 * DX-192: una carga de autoclave. En cuarentena espera una decisión (o el
 * biológico); liberada se puede usar; rechazada no se usa nunca.
 */
const sterilizationLoad = {
  QUARANTINE: s('warning', 'En cuarentena'),
  RELEASED: s('success', 'Liberada'),
  REJECTED: s('danger', 'Rechazada'),
} satisfies Presentations<Schemas['SterilizationLoadStatus']>;

/** DX-192: el indicador biológico de la carga. Positivo = la carga no era estéril. */
const sterilizationBi = {
  NOT_RUN: s('neutral', 'Sin biológico'),
  PENDING: s('warning', 'En incubación'),
  NEGATIVE: s('success', 'Negativo'),
  POSITIVE: s('danger', 'Positivo'),
} satisfies Presentations<Schemas['SterilizationBiResult']>;

export const STATUS_PRESENTATION = {
  sterilizationLoad,
  sterilizationBi,
  whatsappMessage,
  bankReconciliation,
  lead,
  majorityReview,
  equipmentMaintenance,
  equipmentMaintenanceRecord,
  equipment,
  appointment,
  punctuality,
  reminder,
  treatmentPlan,
  quoteValidity,
  planSplit,
  priceChange,
  treatmentPlanItem,
  toothRecord,
  clinicalRecord,
  implant,
  orthoCase,
  orthoFollowUp,
  labOrder,
  perioExam,
  prescription,
  certificate,
  externalOrder,
  anamnesisSubmission,
  dataConsent,
  installment,
  paymentPlan,
  expense,
  paymentPromise,
  recall,
  cashSession,
  paymentLink,
  paymentReport,
  onlineRequest,
  paymentMethod,
  coverage,
  agreement,
  patientImport,
  inventoryStock,
  inventoryLotExpiry,
  staff,
  invitationEmail,
  tenantDomain,
  signatureRequest,
  sedationSheet,
  commissionPayment,
  commissionReceipt,
  clinicExport,
} as const;

export type StatusKind = keyof typeof STATUS_PRESENTATION;
export type StatusOf<K extends StatusKind> = keyof (typeof STATUS_PRESENTATION)[K] & string;

/** Categorías que se pintan como chip neutro sin punto: no son estados. */
export const CATEGORY_KINDS: ReadonlySet<StatusKind> = new Set<StatusKind>(['paymentMethod']);

export function statusPresentation<K extends StatusKind>(kind: K, status: StatusOf<K>): StatusPresentation {
  return (STATUS_PRESENTATION[kind] as Record<string, StatusPresentation>)[status];
}

export function statusTone<K extends StatusKind>(kind: K, status: StatusOf<K>): StatusTone {
  return statusPresentation(kind, status).tone;
}

export function statusLabel<K extends StatusKind>(kind: K, status: StatusOf<K>): string {
  return statusPresentation(kind, status).label;
}

/** `{ ESTADO: etiqueta }` de un tipo: para `<option>`s y textos que citan el estado. */
export function statusLabels<K extends StatusKind>(kind: K): Record<StatusOf<K>, string> {
  const map = STATUS_PRESENTATION[kind] as Record<string, StatusPresentation>;
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v.label])) as Record<StatusOf<K>, string>;
}

/** `{ ESTADO: tono }` de un tipo. */
export function statusTones<K extends StatusKind>(kind: K): Record<StatusOf<K>, StatusTone> {
  const map = STATUS_PRESENTATION[kind] as Record<string, StatusPresentation>;
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v.tone])) as Record<StatusOf<K>, StatusTone>;
}

/**
 * Clases por tono para superficies que no son un chip: bloques de la agenda
 * semanal, puntos del calendario mensual, el chip-select del estado de la cita.
 * Mismos tokens que `Badge` (DESIGN.md → Status tones).
 */
export const TONE_CLASSES: Record<
  StatusTone,
  { readonly subtle: string; readonly text: string; readonly dot: string; readonly border: string }
> = {
  neutral: { subtle: 'bg-surface-active', text: 'text-ink', dot: 'bg-muted', border: 'border-border-input' },
  info: { subtle: 'bg-info-subtle', text: 'text-info-text', dot: 'bg-info', border: 'border-info' },
  success: { subtle: 'bg-success-subtle', text: 'text-success-text', dot: 'bg-success', border: 'border-success' },
  warning: { subtle: 'bg-warning-subtle', text: 'text-warning-text', dot: 'bg-warning', border: 'border-warning' },
  danger: { subtle: 'bg-danger-subtle', text: 'text-danger-text', dot: 'bg-danger', border: 'border-danger' },
};
