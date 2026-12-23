import type { components } from './schema';

/**
 * Error de una respuesta no-2xx de la API.
 *
 * `message` es para logs y depuración, NUNCA para la pantalla: puede venir en
 * inglés técnico («Insufficient role», «Patient not found»). Lo que se enseña a
 * la persona sale siempre de `apiErrorMessage()` (`./error-message.ts`), que
 * lee `status`, `messages` y `retryAfterSeconds`. La regla `no-restricted-syntax`
 * de `eslint.config.mjs` impide leer `.message` de un error fuera de ese helper.
 */
/** El paciente que nombra un 409 `PATIENT_DUPLICATE` (DX-470). */
export interface ExistingPatientRef {
  id: string;
  firstName: string;
  lastName: string;
}

/**
 * DX-556: lo que ya tiene el teléfono en el 409 `LEAD_PHONE_TAKEN` del alta o
 * la edición de un prospecto. `id` y `name` llegan `null` si es un prospecto de
 * una sede que el usuario no ve: entonces solo se avisa.
 */
export interface ExistingRecordRef {
  kind: 'PATIENT' | 'LEAD';
  id: string | null;
  name: string | null;
}

/** DX-556: un paciente candidato del 409 `LEAD_AMBIGUOUS_PATIENTS` al convertir un prospecto. */
export interface CandidateRef {
  id: string;
  name: string;
}

/** DX-562: una fecha del 409 `APPOINTMENT_SERIES_CONFLICT` (índice, inicio y razones). */
export type SeriesConflictRef = components['schemas']['SeriesConflictItemDto'];

/** DX-563: una cita del 409 `APPOINTMENT_FAMILY_BLOCK_CONFLICT` (paciente, hora y razones). */
export type FamilyBlockConflictRef = components['schemas']['FamilyBlockConflictItemDto'];

/** Las citas que nombra un 409 `SCHEDULE_AFFECTS_APPOINTMENTS` (DX-267). */
export type AffectedAppointmentsRef = components['schemas']['ScheduleAffectedAppointmentsDto'];

/** DX-391: cómo contactar con la sede cuando el enlace del aviso de recall ya no vale. */
export interface SedeContactRef {
  phone: string | null;
  whatsappUrl: string | null;
}

export class ApiError extends Error {
  /**
   * Los mensajes que dio el servidor, tal cual: uno, varios (el array de
   * class-validator en un 400) o ninguno (respuesta sin cuerpo JSON).
   */
  public readonly messages: readonly string[];
  /** Segundos de `Retry-After` en un 429/503, si el servidor lo mandó. */
  public readonly retryAfterSeconds: number | null;
  /**
   * Código estable del servidor cuando lo hay (p. ej. `BREAK_GLASS_REQUIRED`
   * en el login de soporte, SEC-008). Sirve para decidir el PASO siguiente,
   * nunca como texto de pantalla.
   */
  public readonly code: string | null;
  /**
   * Campo del cuerpo al que se refiere un 400 de regla de negocio, cuando la
   * API lo dice (p. ej. `currency` en el alta de sede, G1): sirve para poner
   * el mensaje junto a ese campo.
   */
  public readonly field: string | null;
  /**
   * La sede a la que le falta un dato, cuando la API la nombra (p. ej. el 409
   * `LOCATION_LOCALE_REQUIRED`, G1-B §10): «Configurar sede» abre esa sede.
   */
  public readonly locationId: string | null;
  /**
   * El festivo que ya ocupa ese día, en el 409 `HOLIDAY_ALREADY_EXISTS` del
   * calendario de la sede (DX-316): la pantalla puede llevar a él.
   */
  public readonly holidayId: string | null;
  /**
   * La forma de pago (desde 0) de un cobro dividido a la que se refiere el
   * 409 de referencia repetida (DX-390): el motivo se pide en esa línea.
   */
  public readonly line: number | null;
  /**
   * DX-446: en el 409 `RESERVED_SLOT` (hueco reservado), si quien agenda puede
   * reintentar con motivo («Agendar igualmente»). `null` si no viene.
   */
  public readonly canOverride: boolean | null;
  /**
   * DX-470: en el 409 `PATIENT_DUPLICATE` del alta mínima de «Atender sin
   * cita», el paciente que ya tiene ese documento (se ofrece usarlo).
   */
  public readonly existingPatientId: string | null;
  /**
   * DX-470 (QA): ese mismo paciente con su nombre, cuando la API lo manda
   * (quien llama puede verlo): el mostrador ve a quién va a atender.
   */
  public readonly existingPatient: ExistingPatientRef | null;
  /** DX-267: el 409 de un horario que deja citas fuera: cuántas y una muestra. */
  public readonly affectedAppointments: AffectedAppointmentsRef | null;
  /**
   * DX-266: en el 404 `PATIENT_MERGED` de `GET /patients/:id`, el paciente que
   * se conservó en la fusión (la ficha antigua lleva a él).
   */
  public readonly mergedIntoId: string | null;
  /**
   * DX-559: la línea (desde 0) de la plantilla de plan a la que se refiere un
   * 404/422 al guardarla (procedimiento inexistente o que no es procedimiento).
   */
  public readonly position: number | null;
  /** DX-559: la línea de la plantilla que falla al aplicarla (diente, precio, tasa). */
  public readonly lineId: string | null;
  /**
   * DX-091: en el 409 `PERIOD_LOCKED`, el último día cerrado (`YYYY-MM-DD`)
   * para decirlo con el formato de la sede. `null` si no viene (la guarda de
   * la BD no lo sabe).
   */
  public readonly lockedThrough: string | null;
  /**
   * DX-016: en el 409 `ONLINE_SLOT_TAKEN` / `ONLINE_PATIENT_BUSY` de la reserva
   * online, la sesión para reintentar con otro hueco sin volver a mandar los
   * datos del paciente nuevo (su ficha ya se creó). Solo vive en memoria.
   */
  public readonly sessionToken: string | null;
  /** DX-391: el contacto de la sede en el 404 `RECALL_LINK_INVALID`. */
  public readonly contact: SedeContactRef | null;
  /** DX-556: el paciente o prospecto que ya tiene el teléfono (`LEAD_PHONE_TAKEN`). */
  public readonly existingRecord: ExistingRecordRef | null;
  /** DX-556: los pacientes entre los que elegir al convertir (`LEAD_AMBIGUOUS_PATIENTS`). */
  public readonly candidates: readonly CandidateRef[] | null;
  /**
   * DX-562: las fechas que chocan en el 409 `APPOINTMENT_SERIES_CONFLICT` al
   * crear o mover una serie (vacío si fue una carrera sin fecha concreta).
   */
  public readonly seriesConflicts: readonly SeriesConflictRef[] | null;
  /**
   * DX-563: las citas que no caben en el 409 `APPOINTMENT_FAMILY_BLOCK_CONFLICT`
   * (vacío si se cruzó otra escritura: basta con repetir).
   */
  public readonly familyBlockConflicts: readonly FamilyBlockConflictRef[] | null;
  /** DX-562: las citas que cambiaron a la vez en el 409 `APPOINTMENT_SERIES_STALE`. */
  public readonly appointmentIds: readonly string[] | null;
  /** DX-465: los recalls que no existen en el 404 del registro de intentos en lote. */
  public readonly recallIds: readonly string[] | null;
  /**
   * DX-087: el request id de un 5xx de la API (`requestId` del cuerpo). El
   * servicio de errores del navegador lo pone como etiqueta, el mismo que la
   * API usó en su log y en su evento.
   */
  public readonly requestId: string | null;

  constructor(
    public readonly status: number,
    message: string,
    details: {
      messages?: readonly string[];
      retryAfterSeconds?: number | null;
      code?: string | null;
      field?: string | null;
      locationId?: string | null;
      holidayId?: string | null;
      line?: number | null;
      canOverride?: boolean | null;
      existingPatientId?: string | null;
      existingPatient?: ExistingPatientRef | null;
      affectedAppointments?: AffectedAppointmentsRef | null;
      mergedIntoId?: string | null;
      position?: number | null;
      lineId?: string | null;
      lockedThrough?: string | null;
      sessionToken?: string | null;
      contact?: SedeContactRef | null;
      existingRecord?: ExistingRecordRef | null;
      candidates?: readonly CandidateRef[] | null;
      seriesConflicts?: readonly SeriesConflictRef[] | null;
      familyBlockConflicts?: readonly FamilyBlockConflictRef[] | null;
      appointmentIds?: readonly string[] | null;
      recallIds?: readonly string[] | null;
      requestId?: string | null;
    } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.messages = details.messages ?? (message ? [message] : []);
    this.retryAfterSeconds = details.retryAfterSeconds ?? null;
    this.code = details.code ?? null;
    this.field = details.field ?? null;
    this.locationId = details.locationId ?? null;
    this.holidayId = details.holidayId ?? null;
    this.line = details.line ?? null;
    this.canOverride = details.canOverride ?? null;
    this.existingPatientId = details.existingPatientId ?? null;
    this.existingPatient = details.existingPatient ?? null;
    this.affectedAppointments = details.affectedAppointments ?? null;
    this.mergedIntoId = details.mergedIntoId ?? null;
    this.position = details.position ?? null;
    this.lineId = details.lineId ?? null;
    this.lockedThrough = details.lockedThrough ?? null;
    this.sessionToken = details.sessionToken ?? null;
    this.contact = details.contact ?? null;
    this.existingRecord = details.existingRecord ?? null;
    this.candidates = details.candidates ?? null;
    this.seriesConflicts = details.seriesConflicts ?? null;
    this.familyBlockConflicts = details.familyBlockConflicts ?? null;
    this.appointmentIds = details.appointmentIds ?? null;
    this.recallIds = details.recallIds ?? null;
    this.requestId = details.requestId ?? null;
  }
}

/**
 * `fetch` no llegó a tener respuesta: sin red, DNS, CORS o conexión cortada
 * (revisión D-2). Lo lanza SOLO `client.ts`, envolviendo el rechazo de `fetch`,
 * para que «No hay conexión» no se diga ante cualquier `TypeError` de
 * programación. `cause` guarda el error original para depurar.
 */
export class NetworkError extends Error {
  constructor(public readonly cause: unknown) {
    super('Network request failed');
    this.name = 'NetworkError';
  }
}

/**
 * DX-538-bis: la API rechazó la petición (4xx: solape, permiso, estado que ya
 * cambió…). Repetirla daría el mismo rechazo: no se ofrece «Reintentar».
 * Un 5xx o un fallo de red, sí.
 */
export function isRejection(err: unknown): boolean {
  return err instanceof ApiError && err.status >= 400 && err.status < 500;
}
