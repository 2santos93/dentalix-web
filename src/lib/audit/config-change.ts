import type { AuditEvent } from "@/lib/audit/audit-api";
import { payerTypeLabel } from "@/components/payers/payer-labels";
import { CLINIC_LANGUAGE_LABEL, languageName } from "@/lib/patients/patient-languages";
import { MOVEMENT_TYPE_LABELS } from "@/components/inventory/movement-format";
import {
  ASSISTANT_OPTION_LABELS,
  assistantClock,
  type WhatsappAssistantOption,
} from "@/lib/whatsapp/whatsapp-api";
import { weekdayName, type RegionalFormat } from "@/lib/format/regional-format";
import { windowHourLabel } from "@/lib/format/window-hour";
import { sedeNumber } from "@/lib/format/sede-number";
import { FORMER_PROVIDER, type StaffNames } from "@/lib/audit/audit-labels";
import { DOC_TYPES, genericDocTypeName } from "@/lib/patients/doc-type";
import {
  PAYMENT_ADJUSTMENT_CALCULATION_LABELS as ADJUSTMENT_CALCULATION_LABELS,
  PAYMENT_ADJUSTMENT_TYPE_LABELS as ADJUSTMENT_TYPE_LABELS,
} from "@/lib/payments/payment-adjustments";

type AuditMetadata = AuditEvent["metadata"];
type ConfigSide = NonNullable<
  NonNullable<AuditMetadata["configChange"]>["after"]
>;
type ConfigValue = ConfigSide[string];

/**
 * DX-360: un campo de un cambio de configuración, ya en palabras. Una edición
 * lleva el antes y el después; un alta, el valor nuevo; un retiro, el que
 * tenía; un texto que la API no guarda (cuerpo, notas), solo que cambió.
 */
export type ConfigChangeItem = { field: string; label: string } & (
  | { kind: "changed"; before: string; after: string }
  | { kind: "added" | "removed"; value: string }
  | { kind: "hidden" }
);

/**
 * Etiqueta de cada campo conocido. El orden de este mapa es el orden en
 * pantalla: lo que identifica el recurso primero (la API ordena por nombre).
 */
const FIELD_LABELS: Record<string, string> = {
  name: "Nombre",
  // DX-557: «Instagram · 2026-10 · 300.00 USD».
  acquisitionSpend: "Inversión en captación",
  title: "Título",
  // DX-421-bis: los que espera una plantilla de consentimiento, por su nombre.
  procedures: "Procedimientos",
  host: "Dominio",
  durationMinutes: "Duración",
  color: "Color",
  isUrgent: "Urgencia",
  // DX-564: el texto no entra en la auditoría; solo qué idiomas tienen indicaciones.
  preVisitInstructionLanguages: "Indicaciones previas (idiomas)",
  preVisitInstructions: "Indicaciones previas",
  type: "Tipo",
  quantity: "Cantidad",
  sku: "SKU",
  unit: "Unidad",
  minStock: "Stock mínimo",
  itemCount: "Nº de medicamentos",
  items: "Medicamentos",
  version: "Versión",
  contentHash: "Huella del contenido",
  enabled: "Recordatorios activados",
  leadHours: "Antelación",
  // DX-126: WhatsApp de la sede y canal de la clínica (los secretos, solo por nombre).
  whatsappEnabled: "Recordatorios por WhatsApp activados",
  whatsappLeadHours: "Antelación por WhatsApp",
  whatsappMonthlyCap: "Tope mensual de WhatsApp",
  phoneNumberId: "Número de WhatsApp (ID)",
  businessAccountId: "Cuenta de WhatsApp Business",
  displayPhone: "Número de la clínica",
  templateName: "Plantilla de WhatsApp",
  templateLanguage: "Idioma de la plantilla",
  utilityRateUsd: "Tarifa por mensaje",
  accessToken: "Token de acceso",
  appSecret: "App secret",
  verifyToken: "Verify token",
  status: "Estado",
  active: "Activo",
  country: "País",
  currency: "Moneda",
  timeZone: "Zona horaria",
  locale: "Formato regional",
  hourCycle: "Reloj",
  phone: "Teléfono",
  defaultPhoneRegion: "Región telefónica",
  // DX-512: la edición de una sede (la dirección y la revisión, solo por nombre).
  address: "Dirección",
  regionalSettingsReviewedAt: "Valores regionales revisados",
  healthRegistrationNumber: "Nº de registro sanitario",
  showHealthRegistrationNumber: "Nº de registro en los documentos",
  // DX-512: sillones (el orden va como la lista de nombres).
  defaultProviderId: "Profesional por defecto",
  order: "Orden",
  body: "Texto",
  notes: "Notas",
  policyText: "Texto completo de la política",
  generalText: "Casilla «Datos personales»",
  sensitiveHealthText: "Casilla «Datos sensibles de salud»",
  marketingText: "Casilla «Comunicaciones comerciales»",
  // DX-515: recibo no fiscal.
  receiptTitle: "Título del recibo",
  receiptLegendOverride: "Leyenda propia de la sede",
  receiptLegend: "Leyenda del recibo",
  externalInvoiceNumber: "Nº de factura externa",
  // DX-516: ajustes por medio de pago.
  adjustmentLabel: "Ajuste",
  adjustmentType: "Tipo de ajuste",
  calculation: "Cálculo",
  percent: "Porcentaje",
  fixedAmount: "Importe fijo",
  fixedCurrency: "Moneda del importe fijo",
  // DX-330: plazo de conservación de la historia clínica.
  clinicalRecordRetentionYears: "Plazo de conservación de la historia clínica",
  // DX-448: oferta de hueco por enlace.
  expiryLeadMinutes: "Caducidad del enlace de la oferta de hueco",
  minLeadMinutes: "Antelación mínima para ofrecer un hueco",
  // DX-384: hasta cuántos días vale la última tasa manual registrada.
  manualRateMaxAgeDays: "Días de validez de la última tasa manual",
  // DX-517: «VES=Bs.», una moneda por elemento.
  currencyTexts: "Texto de las monedas",
  // DX-502-bis: moneda del catálogo de precios de la clínica.
  catalogCurrency: "Moneda del catálogo",
  // DX-019: datos de la clínica.
  legalName: "Razón social",
  taxId: "Identificador fiscal",
  taxIdLabel: "Nombre del identificador fiscal",
  fiscalAddress: "Dirección fiscal",
  contactEmail: "Email de contacto",
  contactPhone: "Teléfono de contacto",
  primaryColor: "Color de la marca",
  logo: "Logo",
  // DX-015-bis: tipos de recall (los disparadores van en su propio evento).
  defaultIntervalMonths: "Intervalo por defecto",
  sortOrder: "Orden",
  exclusionGroup: "Grupo de exclusión",
  catalogItemIds: "Procedimientos que lo reinician",
  // DX-497: idiomas de los pacientes (Ajustes) e idioma de un paciente (ficha).
  patientLanguages: "Idiomas de los pacientes",
  preferredLanguage: "Idioma de los mensajes",
  // DX-559: plantillas de plan de tratamiento.
  lineCount: "Nº de procedimientos",
  visitCount: "Nº de visitas",
  // DX-172: «¿Cómo nos conoció?» del paciente y su catálogo (Ajustes › Origen de pacientes).
  source: "Cómo nos conoció",
  referredByPatientId: "Paciente que lo recomendó",
  referredByName: "Profesional que lo derivó",
  kind: "Tipo",
  isActive: "Activa",
  // DX-217: la garantía de un procedimiento del catálogo.
  warrantyMonths: "Garantía",
  warrantyConditions: "Condiciones de la garantía",
  // DX-575: el asistente de WhatsApp de una sede.
  assistantEnabled: "Asistente activado",
  assistantOptions: "Opciones del asistente",
  assistantDays: "Días en que atiende recepción",
  assistantFromMinute: "Recepción atiende desde",
  assistantUntilMinute: "Recepción atiende hasta",
  assistantWelcomeText: "Bienvenida del asistente",
};
const FIELD_ORDER = Object.keys(FIELD_LABELS);

/** Unidad que sigue al valor (una sola vez, tras el después). */
const FIELD_UNITS: Record<string, string> = {
  durationMinutes: "min",
  leadHours: "h",
  whatsappLeadHours: "h",
  clinicalRecordRetentionYears: "años",
  manualRateMaxAgeDays: "días",
  expiryLeadMinutes: "min antes del hueco",
  minLeadMinutes: "min",
  defaultIntervalMonths: "meses",
  warrantyMonths: "meses",
  daysBefore: "días antes",
  repeatEveryDays: "días",
  maxMonthsOverdue: "meses",
};

/** Lo que dice un `null` que no es «sin valor» (DX-448: el de la instalación). */
const NULL_LABELS: Record<string, string> = {
  expiryLeadMinutes: "Por defecto",
  // DX-497: sin preferencia, el paciente recibe el idioma de la clínica.
  preferredLanguage: CLINIC_LANGUAGE_LABEL,
  // DX-512: un sillón sin profesional asignado.
  defaultProviderId: "Ninguno",
};

/** DX-497: campos cuyo valor es una etiqueta de idioma (BCP 47). */
const LANGUAGE_FIELDS = new Set(["patientLanguages", "preferredLanguage", "preVisitInstructionLanguages"]);

const DOMAIN_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  VERIFIED: "Verificado",
  DISABLED: "Desactivado",
};
const HOUR_CYCLE_LABELS: Record<string, string> = {
  h12: "12 horas",
  h23: "24 horas",
  h24: "24 horas",
};

/**
 * DX-568: el resumen semanal comparte nombres de campo genéricos (`enabled`,
 * `hour`) con otros ajustes; sus etiquetas y valores van por su `reason`.
 */
const WEEKLY_DIGEST_REASON = "WEEKLY_DIGEST_SETTINGS";
const WEEKLY_DIGEST_LABELS: Record<string, string> = {
  enabled: "Resumen semanal activado",
  weekday: "Día del envío",
  hour: "Hora del envío",
  recipientMembershipIds: "Destinatarios",
};
const WEEKLY_DIGEST_ORDER = Object.keys(WEEKLY_DIGEST_LABELS);

/** El valor de un campo del resumen semanal en palabras; `null` si no es suyo. */
function weeklyDigestValue(
  field: string,
  value: ConfigValue | undefined,
  fmt: RegionalFormat | null,
): string | null {
  if (field === "weekday" && typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6)
    return weekdayName(value);
  if (field === "hour" && typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23)
    return fmt ? fmt.clock(value, 0) : `${value} h`;
  // Los ids de las membresías no se leen: cuántas personas.
  if (field === "recipientMembershipIds" && Array.isArray(value))
    return value.length === 0 ? "Nadie" : value.length === 1 ? "1 persona" : `${value.length} personas`;
  return null;
}

/**
 * DX-561: el seguimiento automático de presupuestos (`enabled`, los días y la
 * franja). También comparte `enabled` con otros ajustes: va por su `reason`.
 */
const QUOTE_FOLLOW_UP_REASON = "QUOTE_FOLLOW_UP_SETTINGS_UPDATED";
const QUOTE_FOLLOW_UP_LABELS: Record<string, string> = {
  enabled: "Seguimiento automático activado",
  offsetsDays: "Días de los avisos",
  sendFromHour: "Desde",
  sendUntilHour: "Hasta",
};
const QUOTE_FOLLOW_UP_ORDER = Object.keys(QUOTE_FOLLOW_UP_LABELS);

/** DX-391: los avisos automáticos de recall de una sede; también por su `reason`. */
const RECALL_NOTICE_REASON = "RECALL_NOTICE_SETTINGS_UPDATED";
const RECALL_NOTICE_LABELS: Record<string, string> = {
  enabled: "Avisos automáticos de recall activados",
  daysBefore: "Primer aviso",
  repeatEveryDays: "Repetir cada",
  maxNotices: "Tope de avisos",
  maxMonthsOverdue: "Dejar de avisar a los",
  sendFromHour: "Desde",
  sendUntilHour: "Hasta",
};
const RECALL_NOTICE_ORDER = Object.keys(RECALL_NOTICE_LABELS);

/** Una hora de la franja de envío (0–24) en palabras; `null` si no es suya. */
function windowHourValue(field: string, value: ConfigValue | undefined, fmt: RegionalFormat | null): string | null {
  if (field !== "sendFromHour" && field !== "sendUntilHour") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 24) return null;
  return windowHourLabel(value, fmt);
}

function quoteFollowUpValue(
  field: string,
  value: ConfigValue | undefined,
  fmt: RegionalFormat | null,
): string | null {
  if (field === "offsetsDays" && Array.isArray(value))
    return value.length === 0 ? null : `${value.join(", ")} días`;
  return windowHourValue(field, value, fmt);
}

/** DX-575: las opciones, los días y las horas del asistente en palabras; `null` si no es suyo. */
function assistantValue(field: string, value: ConfigValue | undefined, fmt: RegionalFormat | null): string | null {
  if (field === "assistantDays" && Array.isArray(value)) return value.map((d) => weekdayName(Number(d))).join(", ");
  if (field === "assistantOptions" && Array.isArray(value))
    return (
      value.map((o) => ASSISTANT_OPTION_LABELS[o as WhatsappAssistantOption] ?? String(o)).join(", ") ||
      "Solo hablar con recepción"
    );
  if ((field === "assistantFromMinute" || field === "assistantUntilMinute") && typeof value === "number")
    return fmt ? assistantClock(value, fmt) : NONE;
  return null;
}

/** DX-172: el tipo de una fuente de «¿Cómo nos conoció?». */
const PATIENT_SOURCE_KIND_LABELS: Record<string, string> = {
  CHANNEL: "Canal",
  PATIENT: "Recomendación de un paciente",
  EXTERNAL_PROFESSIONAL: "Profesional externo",
};

/**
 * DX-172: en la captación de un paciente los ids no se leen. `sourceId` sobra
 * (va `source`, el nombre); del referente solo se dice que cambió.
 */
const ACQUISITION_REASON = "PATIENT_ACQUISITION_CHANGED";
const ACQUISITION_DROPPED = new Set(["sourceId"]);
const ACQUISITION_ID_FIELDS = new Set(["referredByPatientId"]);

/**
 * DX-512: el profesional por defecto de un sillón llega como id de usuario; se
 * lee su nombre. Sin la lista del personal (no cargó) no se nombra a nadie y
 * nunca se enseña el id.
 */
const PROVIDER_FIELDS = new Set(["defaultProviderId"]);
const UNNAMED_PROVIDER = "un profesional";

function providerName(value: ConfigValue | undefined, staff: StaffNames | null): string | null {
  if (typeof value !== "string") return null;
  if (!staff) return UNNAMED_PROVIDER;
  return staff.get(value.toLowerCase()) ?? FORMER_PROVIDER;
}

/**
 * DX-512: el nº de registro sanitario y si sale en los documentos tienen su
 * propia línea (DX-319, `metadata.healthRegistration`); con ella, sus nombres
 * en `changedFields` no se repiten como «cambió».
 */
const HEALTH_REGISTRATION_FIELDS = new Set(["healthRegistrationNumber", "showHealthRegistrationNumber"]);

/** Eventos de configuración de DX-360 (también los que solo traen `changedFields`). */
const CONFIG_REASON =
  /^(LOCATION_CREATED|LOCATION_UPDATED|CHAIR_(CREATED|UPDATED|DEACTIVATED|REACTIVATED|ORDER)|DOMAIN_REGISTERED|PRIVACY_POLICY_PUBLISHED|REMINDER_SETTINGS_UPDATED|WHATSAPP_REMINDER_SETTINGS_UPDATED|WHATSAPP_ASSISTANT_SETTINGS_UPDATED|WHATSAPP_CHANNEL_(UPDATED|REMOVED)|INVENTORY_MOVEMENT_RECORDED|RECALL_TYPE_TRIGGERS_UPDATED|(APPOINTMENT_TYPE|RECALL_TYPE|PAYER|CONSENT_TEMPLATE|PRESCRIPTION_TEMPLATE|INVENTORY_ITEM)_(CREATED|UPDATED|DELETED))$/;

const NONE = "—";

/**
 * DX-512: los nombres de documento de una sede (`docTypeName` + el tipo en
 * PascalCase), con el nombre genérico del tipo, el mismo de Ajustes. Se derivan
 * de `DOC_TYPES` (DX-327: un solo resolvedor, sin las claves escritas a mano).
 */
function docTypeNameLabel(field: string): string | null {
  const match = /^docTypeName([A-Z][A-Za-z]*)$/.exec(field);
  if (!match) return null;
  const code = match[1].replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase();
  const type = DOC_TYPES.find((t) => t === code);
  return type ? `Nombre del documento «${genericDocTypeName(type)}»` : null;
}

/** Un campo sin etiqueta, legible: `maxDailySlots` → «Max daily slots». */
export function fieldLabel(field: string): string {
  const known = FIELD_LABELS[field] ?? docTypeNameLabel(field);
  if (known) return known;
  const words = field
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function scalar(
  field: string,
  value: string | number,
  fmt: RegionalFormat | null,
): string {
  // Con los separadores de la sede de la pantalla (DX-378), como el resto del registro.
  if (typeof value === "number") return sedeNumber(value, fmt);
  if (field === "type")
    return (
      MOVEMENT_TYPE_LABELS[value as keyof typeof MOVEMENT_TYPE_LABELS] ??
      payerTypeLabel(value)
    );
  if (field === "status") return DOMAIN_STATUS_LABELS[value] ?? value;
  if (field === "kind") return PATIENT_SOURCE_KIND_LABELS[value] ?? value;
  if (LANGUAGE_FIELDS.has(field)) return languageName(value);
  if (field === "hourCycle") return HOUR_CYCLE_LABELS[value] ?? value;
  if (field === "adjustmentType")
    return ADJUSTMENT_TYPE_LABELS[value as keyof typeof ADJUSTMENT_TYPE_LABELS] ?? value;
  if (field === "calculation")
    return ADJUSTMENT_CALCULATION_LABELS[value as keyof typeof ADJUSTMENT_CALCULATION_LABELS] ?? value;
  // El hash entero (64 hex) no se lee y desbordaría la tarjeta: basta el inicio.
  if (field === "contentHash" && value.length > 12)
    return `${value.slice(0, 12)}…`;
  return value;
}

/** El valor en palabras, sin unidad; `null` si no hay valor («—»). */
function bare(
  field: string,
  value: ConfigValue | undefined,
  fmt: RegionalFormat | null,
): string | null {
  if (value === null && NULL_LABELS[field]) return NULL_LABELS[field];
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (Array.isArray(value))
    return value.length === 0
      ? null
      : value.map((v) => scalar(field, v, fmt)).join(", ");
  return scalar(field, value, fmt);
}

function withUnit(field: string, text: string | null): string {
  if (text === null) return NONE;
  if (text === NULL_LABELS[field]) return text;
  const unit = FIELD_UNITS[field];
  return unit ? `${text} ${unit}` : text;
}

function byOrder(order: readonly string[]) {
  return (a: string, b: string): number => {
    const rank = (f: string) => {
      const i = order.indexOf(f);
      return i === -1 ? order.length : i;
    };
    return rank(a) - rank(b);
  };
}
const byDigestOrder = byOrder(WEEKLY_DIGEST_ORDER);
const byQuoteFollowUpOrder = byOrder(QUOTE_FOLLOW_UP_ORDER);
const byRecallNoticeOrder = byOrder(RECALL_NOTICE_ORDER);

function byScreenOrder(a: string, b: string): number {
  const rank = (f: string) => {
    const i = FIELD_ORDER.indexOf(f);
    return i === -1 ? FIELD_ORDER.length : i;
  };
  return rank(a) - rank(b);
}

/**
 * DX-360: qué cambió en un evento de configuración (`metadata.configChange`),
 * campo a campo, con los números en el formato de la sede. null si el evento no es un cambio de configuración: así no
 * añade nada a los demás eventos.
 */
export function configChangeItems(
  metadata: AuditMetadata,
  fmt: RegionalFormat | null,
  staff: StaffNames | null = null,
): ConfigChangeItem[] | null {
  const change = metadata.configChange;
  const isConfig =
    change !== undefined ||
    (metadata.reason !== undefined && CONFIG_REASON.test(metadata.reason));
  if (!isConfig) return null;
  const before = change?.before;
  const after = change?.after;
  const digest = metadata.reason === WEEKLY_DIGEST_REASON;
  const followUp = metadata.reason === QUOTE_FOLLOW_UP_REASON;
  const recallNotice = metadata.reason === RECALL_NOTICE_REASON;
  const order = digest
    ? byDigestOrder
    : followUp
      ? byQuoteFollowUpOrder
      : recallNotice
        ? byRecallNoticeOrder
        : byScreenOrder;
  const acquisition = metadata.reason === ACQUISITION_REASON;
  const fields = [
    ...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]),
  ]
    .filter((f) => !(acquisition && ACQUISITION_DROPPED.has(f)))
    .sort(order);
  const valueOf = (field: string, value: ConfigValue | undefined) =>
    (PROVIDER_FIELDS.has(field) ? providerName(value, staff) : null) ??
    (digest ? weeklyDigestValue(field, value, fmt) : null) ??
    (followUp ? quoteFollowUpValue(field, value, fmt) : null) ??
    (recallNotice ? windowHourValue(field, value, fmt) : null) ??
    assistantValue(field, value, fmt) ??
    bare(field, value, fmt);
  const labelOf = (field: string) =>
    (digest
      ? WEEKLY_DIGEST_LABELS[field]
      : followUp
        ? QUOTE_FOLLOW_UP_LABELS[field]
        : recallNotice
          ? RECALL_NOTICE_LABELS[field]
          : undefined) ??
    fieldLabel(field);

  const items: ConfigChangeItem[] = fields.map((field) => {
    const label = labelOf(field);
    if (acquisition && ACQUISITION_ID_FIELDS.has(field)) return { field, label, kind: "hidden" };
    if (before && after) {
      const from = valueOf(field, before[field]);
      const to = valueOf(field, after[field]);
      // La unidad va una sola vez, tras el después («60 → 75 min»).
      return {
        field,
        label,
        kind: "changed",
        before: from === null || to === null ? withUnit(field, from) : from,
        after: withUnit(field, to),
      };
    }
    const side = (after ?? before) as ConfigSide;
    return {
      field,
      label,
      kind: after ? "added" : "removed",
      value: withUnit(field, valueOf(field, side[field])),
    };
  });

  // Lo que la API no guarda (texto libre o largo) figura solo en changedFields.
  const hidden = (metadata.changedFields ?? [])
    .filter((f) => !fields.includes(f) && !(acquisition && ACQUISITION_DROPPED.has(f)))
    .filter((f) => !(metadata.healthRegistration && HEALTH_REGISTRATION_FIELDS.has(f)))
    .sort(order);
  for (const field of hidden)
    items.push({ field, label: labelOf(field), kind: "hidden" });

  return items.length > 0 ? items : null;
}

/** El valor de un campo como se lee: «60 → 75 min», «Salud Plena», «cambió». */
export function configChangeValue(item: ConfigChangeItem): string {
  if (item.kind === "changed") return `${item.before} → ${item.after}`;
  if (item.kind === "hidden") return "cambió";
  return item.value;
}

/** Todo el cambio en una línea: «Duración: 60 → 75 min · Color: #0E7490 → #B45309». */
export function configChangeText(items: readonly ConfigChangeItem[]): string {
  return items
    .map((item) => `${item.label}: ${configChangeValue(item)}`)
    .join(" · ");
}
