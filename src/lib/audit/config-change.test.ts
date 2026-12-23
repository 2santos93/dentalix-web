import {
  configChangeItems as items_,
  configChangeText,
  fieldLabel,
} from "./config-change";
import { regionalFormat } from "@/lib/format/regional-format";
import { staffNameMap } from "@/lib/audit/audit-labels";

// Una sede de Madrid: coma decimal («2,5»).
const fmt = regionalFormat({ locale: "es-ES", hourCycle: "h23" });
const configChangeItems = (metadata: Parameters<typeof items_>[0]) =>
  items_(metadata, fmt);

describe("configChangeItems (DX-360)", () => {
  it("DX-561: el seguimiento automático de presupuestos, con los días y la franja con el reloj de la sede", () => {
    const items = configChangeItems({
      reason: "QUOTE_FOLLOW_UP_SETTINGS_UPDATED",
      configChange: {
        before: { enabled: false, offsetsDays: [3, 10, 21], sendFromHour: 9, sendUntilHour: 19 },
        after: { enabled: true, offsetsDays: [2, 7], sendFromHour: 8, sendUntilHour: 24 },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Seguimiento automático activado: No → Sí · Días de los avisos: 3, 10, 21 días → 2, 7 días · Desde: 09:00 → 08:00 · Hasta: 19:00 → medianoche",
    );
  });

  it("DX-391: los avisos automáticos de recall, con sus unidades y la franja", () => {
    const items = configChangeItems({
      reason: "RECALL_NOTICE_SETTINGS_UPDATED",
      configChange: {
        before: { sendUntilHour: 19, daysBefore: 14, enabled: false, repeatEveryDays: 60, maxMonthsOverdue: 24 },
        after: { sendUntilHour: 24, daysBefore: 7, enabled: true, repeatEveryDays: 30, maxMonthsOverdue: 12 },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Avisos automáticos de recall activados: No → Sí · Primer aviso: 14 → 7 días antes · Repetir cada: 60 → 30 días · Dejar de avisar a los: 24 → 12 meses · Hasta: 19:00 → medianoche",
    );
  });

  it("DX-568: el resumen semanal, con día, hora y cuántos destinatarios (no sus ids)", () => {
    const items = configChangeItems({
      reason: "WEEKLY_DIGEST_SETTINGS",
      changedFields: ["enabled", "hour", "recipientMembershipIds", "weekday"],
      configChange: {
        before: { enabled: false, weekday: 1, hour: 7, recipientMembershipIds: [] },
        after: { enabled: true, weekday: 5, hour: 18, recipientMembershipIds: ["m1", "m2"] },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Resumen semanal activado: No → Sí · Día del envío: lunes → viernes · Hora del envío: 07:00 → 18:00 · Destinatarios: Nadie → 2 personas",
    );
  });

  it("DX-568: sin formato de la sede, la hora sale «7 h»; «enabled» de otro ajuste conserva su etiqueta", () => {
    const digest = items_(
      {
        reason: "WEEKLY_DIGEST_SETTINGS",
        configChange: { before: { hour: 7 }, after: { hour: 8 } },
      },
      null,
    );
    expect(configChangeText(digest!)).toBe("Hora del envío: 7 h → 8 h");
    const reminders = configChangeItems({
      reason: "REMINDER_SETTINGS_UPDATED",
      configChange: { before: { enabled: false }, after: { enabled: true } },
    });
    expect(configChangeText(reminders!)).toBe("Recordatorios activados: No → Sí");
  });

  it("DX-497: la lista de idiomas de los pacientes, con el nombre de cada idioma", () => {
    const items = configChangeItems({
      reason: "PATIENT_LANGUAGES_SETTINGS",
      changedFields: ["patientLanguages"],
      configChange: {
        before: { patientLanguages: ["es"] },
        after: { patientLanguages: ["es", "en", "ca"] },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Idiomas de los pacientes: Español (es) → Español (es), English (en), Català (ca)",
    );
  });

  it("DX-497: el idioma del paciente; null es «Idioma de la clínica»", () => {
    const items = configChangeItems({
      reason: "COMMUNICATION_PREFERENCES_CHANGED",
      changedFields: ["preferredLanguage"],
      configChange: {
        before: { preferredLanguage: null },
        after: { preferredLanguage: "en" },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Idioma de los mensajes: Idioma de la clínica → English (en)",
    );
  });

  it("DX-015-bis: la edición de un tipo de recall dice el intervalo en meses y el grupo de exclusión", () => {
    const items = configChangeItems({
      reason: "RECALL_TYPE_UPDATED",
      changedFields: ["defaultIntervalMonths", "exclusionGroup"],
      configChange: {
        before: { defaultIntervalMonths: 6, exclusionGroup: null },
        after: { defaultIntervalMonths: 4, exclusionGroup: "G_AB12CD34" },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Intervalo por defecto: 6 → 4 meses · Grupo de exclusión: — → G_AB12CD34",
    );
  });

  it("DX-015-bis: el cambio de disparadores es un evento de configuración", () => {
    const items = configChangeItems({
      reason: "RECALL_TYPE_TRIGGERS_UPDATED",
      changedFields: ["catalogItemIds"],
      configChange: { before: { catalogItemIds: [] }, after: { catalogItemIds: ["c-1"] } },
    });
    expect(items?.[0]).toMatchObject({ label: "Procedimientos que lo reinician", before: "—", after: "c-1" });
  });

  it("edición: solo lo que cambió, con su antes y su después, en un orden fijo (nombre y duración primero)", () => {
    const items = configChangeItems({
      reason: "APPOINTMENT_TYPE_UPDATED",
      changedFields: ["color", "durationMinutes"],
      configChange: {
        // La API ordena por nombre de campo; la pantalla, por importancia.
        before: { color: "#0E7490", durationMinutes: 60 },
        after: { color: "#B45309", durationMinutes: 75 },
      },
    });
    expect(items).toEqual([
      {
        field: "durationMinutes",
        label: "Duración",
        kind: "changed",
        before: "60",
        after: "75 min",
      },
      {
        field: "color",
        label: "Color",
        kind: "changed",
        before: "#0E7490",
        after: "#B45309",
      },
    ]);
    expect(configChangeText(items!)).toBe(
      "Duración: 60 → 75 min · Color: #0E7490 → #B45309",
    );
  });

  it("DX-564: indicaciones previas: los idiomas con su nombre y el texto solo como «cambió»", () => {
    const items = configChangeItems({
      reason: "APPOINTMENT_TYPE_UPDATED",
      changedFields: ["preVisitInstructionLanguages", "preVisitInstructions"],
      configChange: {
        before: { preVisitInstructionLanguages: ["es"] },
        after: { preVisitInstructionLanguages: ["es", "en"] },
      },
    });
    expect(items).toEqual([
      {
        field: "preVisitInstructionLanguages",
        label: "Indicaciones previas (idiomas)",
        kind: "changed",
        before: "Español (es)",
        after: "Español (es), English (en)",
      },
      { field: "preVisitInstructions", label: "Indicaciones previas", kind: "hidden" },
    ]);
  });

  it("alta: solo los valores nuevos; retiro: solo los anteriores", () => {
    expect(
      configChangeItems({
        reason: "PAYER_CREATED",
        configChange: {
          after: { name: "Sanavida", type: "INSURER", active: true },
        },
      }),
    ).toEqual([
      { field: "name", label: "Nombre", kind: "added", value: "Sanavida" },
      { field: "type", label: "Tipo", kind: "added", value: "Aseguradora" },
      { field: "active", label: "Activo", kind: "added", value: "Sí" },
    ]);
    expect(
      configChangeItems({
        reason: "APPOINTMENT_TYPE_DELETED",
        configChange: { before: { name: "Urgencia", isUrgent: false } },
      }),
    ).toEqual([
      { field: "name", label: "Nombre", kind: "removed", value: "Urgencia" },
      { field: "isUrgent", label: "Urgencia", kind: "removed", value: "No" },
    ]);
  });

  it("null como «—», booleanos como Sí/No, listas cortas unidas por comas", () => {
    expect(
      configChangeItems({
        reason: "REMINDER_SETTINGS_UPDATED",
        changedFields: ["enabled", "leadHours"],
        configChange: {
          before: { enabled: false, leadHours: [] },
          after: { enabled: true, leadHours: [24, 2] },
        },
      }),
    ).toEqual([
      {
        field: "enabled",
        label: "Recordatorios activados",
        kind: "changed",
        before: "No",
        after: "Sí",
      },
      {
        field: "leadHours",
        label: "Antelación",
        kind: "changed",
        before: "—",
        after: "24, 2 h",
      },
    ]);
    expect(
      configChangeItems({
        reason: "INVENTORY_ITEM_UPDATED",
        changedFields: ["sku"],
        configChange: { before: { sku: null }, after: { sku: "GUA-01" } },
      }),
    ).toEqual([
      {
        field: "sku",
        label: "SKU",
        kind: "changed",
        before: "—",
        after: "GUA-01",
      },
    ]);
  });

  it("valores con código: tipo de pagador y de movimiento, estado del dominio, reloj; hash abreviado", () => {
    expect(
      configChangeItems({
        reason: "INVENTORY_MOVEMENT_RECORDED",
        configChange: { after: { type: "OUT", quantity: 2.5 } },
      }),
    ).toEqual([
      { field: "type", label: "Tipo", kind: "added", value: "Salida" },
      { field: "quantity", label: "Cantidad", kind: "added", value: "2,5" },
    ]);
    expect(
      configChangeItems({
        reason: "DOMAIN_REGISTERED",
        configChange: {
          after: { host: "citas.sonrisa.co", status: "PENDING" },
        },
      }),
    ).toEqual([
      {
        field: "host",
        label: "Dominio",
        kind: "added",
        value: "citas.sonrisa.co",
      },
      { field: "status", label: "Estado", kind: "added", value: "Pendiente" },
    ]);
    const policy = configChangeItems({
      reason: "PRIVACY_POLICY_PUBLISHED",
      changedFields: ["marketingText"],
      configChange: {
        before: { version: 1, contentHash: "a".repeat(64) },
        after: { version: 2, contentHash: "b".repeat(64) },
      },
    });
    expect(policy).toEqual([
      {
        field: "version",
        label: "Versión",
        kind: "changed",
        before: "1",
        after: "2",
      },
      {
        field: "contentHash",
        label: "Huella del contenido",
        kind: "changed",
        before: "aaaaaaaaaaaa…",
        after: "bbbbbbbbbbbb…",
      },
      // El texto no se guarda: se dice que cambió.
      {
        field: "marketingText",
        label: "Casilla «Comunicaciones comerciales»",
        kind: "hidden",
      },
    ]);
    expect(
      configChangeItems({
        reason: "LOCATION_CREATED",
        configChange: {
          after: { name: "Centro", hourCycle: "h23", phone: null },
        },
      }),
    ).toEqual([
      { field: "name", label: "Nombre", kind: "added", value: "Centro" },
      { field: "hourCycle", label: "Reloj", kind: "added", value: "24 horas" },
      { field: "phone", label: "Teléfono", kind: "added", value: "—" },
    ]);
  });

  it("un texto que solo figura en changedFields (cuerpo, notas) se dice que cambió, sin valor", () => {
    const items = configChangeItems({
      reason: "CONSENT_TEMPLATE_UPDATED",
      changedFields: ["body", "version"],
      configChange: { before: { version: 3 }, after: { version: 4 } },
    });
    expect(items).toEqual([
      {
        field: "version",
        label: "Versión",
        kind: "changed",
        before: "3",
        after: "4",
      },
      { field: "body", label: "Texto", kind: "hidden" },
    ]);
    expect(configChangeText(items!)).toBe("Versión: 3 → 4 · Texto: cambió");
    // Solo cambió el texto: no hay configChange, pero sí qué cambió.
    expect(
      configChangeItems({
        reason: "PRESCRIPTION_TEMPLATE_UPDATED",
        changedFields: ["items", "notes"],
      }),
    ).toEqual([
      { field: "items", label: "Medicamentos", kind: "hidden" },
      { field: "notes", label: "Notas", kind: "hidden" },
    ]);
  });

  it("un campo sin etiqueta se lee igual, con su nombre en palabras", () => {
    expect(fieldLabel("maxDailySlots")).toBe("Max daily slots");
    expect(
      configChangeItems({
        reason: "PAYER_UPDATED",
        configChange: {
          before: { maxDailySlots: 3 },
          after: { maxDailySlots: 4 },
        },
      }),
    ).toEqual([
      {
        field: "maxDailySlots",
        label: "Max daily slots",
        kind: "changed",
        before: "3",
        after: "4",
      },
    ]);
  });

  it("sin configChange ni un cambio de configuración: null (no añade nada a otros eventos)", () => {
    expect(configChangeItems({})).toBeNull();
    expect(
      configChangeItems({
        reason: "STAFF_UPDATED",
        changedFields: ["fullName"],
      }),
    ).toBeNull();
    expect(
      configChangeItems({ reason: "LOCATION_SCHEDULE_REPLACED" }),
    ).toBeNull();
    expect(
      configChangeItems({ configChange: { before: {}, after: {} } }),
    ).toBeNull();
  });
});

it('DX-515: el nº de factura externa y la leyenda del recibo con su antes y después', () => {
  const items = configChangeItems(
    {
      reason: 'EXTERNAL_INVOICE_NUMBER',
      configChange: { before: { externalInvoiceNumber: null }, after: { externalInvoiceNumber: 'F-0001' } },
    },
  );
  expect(items).toEqual([expect.objectContaining({ field: 'externalInvoiceNumber', label: 'Nº de factura externa' })]);
  const legend = configChangeItems(
    {
      reason: 'RECEIPT_LEGEND',
      configChange: {
        before: { receiptLegendOverride: false, receiptLegend: null },
        after: { receiptLegendOverride: true, receiptLegend: 'De la sede' },
      },
    },
  );
  expect(legend?.map((i) => i.label)).toEqual(['Leyenda propia de la sede', 'Leyenda del recibo']);
});

describe("DX-516: ajustes por medio de pago", () => {
  it("pinta el tipo y el cálculo en palabras y el antes y el después", () => {
    const items = configChangeItems(
      {
        reason: "PAYMENT_METHOD_ADJUSTMENT_UPDATED",
        changedFields: ["adjustmentLabel", "percent"],
        configChange: {
          before: { adjustmentLabel: "Impuesto 3 %", percent: 3 },
          after: { adjustmentLabel: "Impuesto 10 %", percent: 10 },
        },
      },
    );
    expect(items?.map((i) => i.label)).toEqual(["Ajuste", "Porcentaje"]);
    const created = configChangeItems(
      {
        reason: "PAYMENT_METHOD_ADJUSTMENT_CREATED",
        configChange: { after: { adjustmentType: "SURCHARGE", calculation: "FIXED" } },
      },
    );
    expect(configChangeText(created ?? [])).toBe("Tipo de ajuste: Recargo · Cálculo: Importe fijo");
  });
});

describe("plazo de conservación (DX-330)", () => {
  it("se lee en español, con antes, después y unidad", () => {
    const list = configChangeItems({
      reason: "CLINICAL_RECORD_RETENTION_SETTINGS",
      configChange: {
        before: { clinicalRecordRetentionYears: 25 },
        after: { clinicalRecordRetentionYears: 15 },
      },
    });
    expect(configChangeText(list!)).toBe(
      "Plazo de conservación de la historia clínica: 25 → 15 años",
    );
  });
});

describe("texto de las monedas en la auditoría (DX-517)", () => {
  it("pinta el antes y el después de cada moneda", () => {
    const items = configChangeItems({
      reason: "CURRENCY_TEXTS",
      changedFields: ["currencyTexts"],
      configChange: {
        before: { currencyTexts: [] },
        after: { currencyTexts: ["EUR=€", "VES=Bs."] },
      },
    });
    expect(items).toHaveLength(1);
    const item = items![0];
    expect(item).toMatchObject({ field: "currencyTexts", label: "Texto de las monedas", kind: "changed" });
    expect(item.kind === "changed" ? item.after : "").toContain("VES=Bs.");
  });
});

describe("moneda del catálogo en la auditoría (DX-502-bis)", () => {
  it("la nombra y pinta el antes y el después", () => {
    const items = configChangeItems({
      reason: "CLINIC_PROFILE",
      changedFields: ["catalogCurrency"],
      configChange: {
        before: { catalogCurrency: null },
        after: { catalogCurrency: "USD" },
      },
    });
    expect(items).toHaveLength(1);
    const item = items![0];
    expect(item).toMatchObject({ field: "catalogCurrency", label: "Moneda del catálogo", kind: "changed" });
    expect(item.kind === "changed" ? item.after : "").toBe("USD");
  });
});

describe("datos de la clínica en la auditoría (DX-019)", () => {
  it("pinta el antes y el después del identificador fiscal y del logo", () => {
    const items = configChangeItems({
      reason: "CLINIC_PROFILE",
      changedFields: ["taxId", "taxIdLabel"],
      configChange: {
        before: { taxId: null, taxIdLabel: null },
        after: { taxId: "J-123", taxIdLabel: "ID fiscal" },
      },
    });
    expect(items?.map((i) => i.label)).toEqual(["Identificador fiscal", "Nombre del identificador fiscal"]);
    const logo = configChangeItems({
      reason: "CLINIC_LOGO",
      changedFields: ["logo"],
      configChange: { before: { logo: null }, after: { logo: "logos/x-0123456789abcdef.png" } },
    });
    expect(logo?.[0]).toMatchObject({ field: "logo", label: "Logo" });
  });
});

describe("DX-384: plazo de la última tasa manual", () => {
  it("lo dice en español, con su unidad", () => {
    const list = configChangeItems({
      reason: "EXCHANGE_RATE_MAX_AGE",
      configChange: {
        before: { manualRateMaxAgeDays: 3 },
        after: { manualRateMaxAgeDays: 0 },
      },
    });
    expect(configChangeText(list!)).toBe(
      "Días de validez de la última tasa manual: 3 → 0 días",
    );
  });
});

describe("DX-448: ajustes de la oferta de hueco", () => {
  it("lo dice en español; sin elegir antes, «Por defecto»", () => {
    const list = configChangeItems(
      {
        reason: "SLOT_OFFER_SETTINGS",
        changedFields: ["expiryLeadMinutes", "minLeadMinutes"],
        configChange: {
          before: { expiryLeadMinutes: null, minLeadMinutes: 20 },
          after: { expiryLeadMinutes: 60, minLeadMinutes: 30 },
        },
      },
    );
    expect(configChangeText(list!)).toBe(
      "Caducidad del enlace de la oferta de hueco: Por defecto → 60 min antes del hueco · Antelación mínima para ofrecer un hueco: 20 → 30 min",
    );
  });
});

describe("DX-172: «¿Cómo nos conoció?» en la auditoría", () => {
  it("la captación de un paciente: la fuente por su nombre, sin ids; el referente y el profesional, solo que cambiaron", () => {
    const items = configChangeItems({
      reason: "PATIENT_ACQUISITION_CHANGED",
      changedFields: ["referredByName", "referredByPatientId", "source", "sourceId"],
      configChange: {
        before: { source: "Recomendación de paciente", sourceId: "s-1", referredByPatientId: "p-9" },
        after: { source: "Profesional externo", sourceId: "s-2", referredByPatientId: null },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Cómo nos conoció: Recomendación de paciente → Profesional externo · Paciente que lo recomendó: cambió · Profesional que lo derivó: cambió",
    );
  });

  it("el catálogo: alta con su tipo y desactivación", () => {
    expect(
      configChangeText(
        configChangeItems({
          reason: "PATIENT_SOURCE_CREATED",
          configChange: { after: { name: "Valla en la avenida", kind: "CHANNEL", isActive: true } },
        })!,
      ),
    ).toBe("Nombre: Valla en la avenida · Tipo: Canal · Activa: Sí");
    expect(
      configChangeText(
        configChangeItems({
          reason: "PATIENT_SOURCE_UPDATED",
          changedFields: ["isActive"],
          configChange: { before: { isActive: true }, after: { isActive: false } },
        })!,
      ),
    ).toBe("Activa: Sí → No");
  });

  it("DX-557: la inversión en captación, con su fuente, mes e importe", () => {
    expect(
      configChangeText(
        configChangeItems({
          reason: "ACQUISITION_SPEND_SAVED",
          changedFields: ["acquisitionSpend"],
          configChange: {
            before: { acquisitionSpend: "Instagram · 2026-10 · 300.00 USD" },
            after: { acquisitionSpend: "Instagram · 2026-10 · 350.00 USD" },
          },
        })!,
      ),
    ).toBe("Inversión en captación: Instagram · 2026-10 · 300.00 USD → Instagram · 2026-10 · 350.00 USD");
  });
});

describe("configChangeItems: sillones y edición de sede (DX-512)", () => {
  const ANA = "6F0C2B1E-4A7D-4C1B-9E55-0A1B2C3D4E5F";
  const LUIS = "0b9f8e7d-6c5b-4a39-8271-605f4e3d2c1b";
  const RETIRED = "11111111-2222-4333-8444-555555555555";
  const staff = staffNameMap([
    { userId: ANA.toLowerCase(), fullName: "Ana Pérez" },
    { userId: LUIS, fullName: "Luis Gómez" },
  ]);
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-/i;

  it("el alta de un sillón, con el nombre del profesional por defecto", () => {
    const items = items_(
      {
        reason: "CHAIR_CREATED",
        configChange: { after: { name: "Sillón Caracas 1", sortOrder: 2, defaultProviderId: ANA, active: true } },
      },
      fmt,
      staff,
    );
    expect(configChangeText(items!)).toBe(
      "Nombre: Sillón Caracas 1 · Activo: Sí · Profesional por defecto: Ana Pérez · Orden: 2",
    );
  });

  it("la edición: el profesional antes y después; nunca el id, aunque ya no esté o el personal no cargara", () => {
    const metadata = {
      reason: "CHAIR_UPDATED",
      changedFields: ["defaultProviderId", "name"],
      configChange: {
        before: { name: "Sillón 1", defaultProviderId: LUIS },
        after: { name: "Sillón Maracaibo", defaultProviderId: null },
      },
    };
    expect(configChangeText(items_(metadata, fmt, staff)!)).toBe(
      "Nombre: Sillón 1 → Sillón Maracaibo · Profesional por defecto: Luis Gómez → Ninguno",
    );
    const retired = items_(
      { ...metadata, configChange: { before: { defaultProviderId: RETIRED }, after: { defaultProviderId: ANA } } },
      fmt,
      staff,
    );
    expect(configChangeText(retired!)).toBe("Profesional por defecto: profesional retirado → Ana Pérez · Nombre: cambió");
    const unloaded = configChangeText(items_(metadata, fmt, null)!);
    expect(unloaded).toBe("Nombre: Sillón 1 → Sillón Maracaibo · Profesional por defecto: un profesional → Ninguno");
    expect(unloaded).not.toMatch(uuid);
  });

  it("desactivar, reactivar y ordenar", () => {
    expect(
      configChangeText(
        configChangeItems({
          reason: "CHAIR_DEACTIVATED",
          changedFields: ["active"],
          configChange: { before: { active: true }, after: { active: false } },
        })!,
      ),
    ).toBe("Activo: Sí → No");
    expect(
      configChangeText(
        configChangeItems({
          reason: "CHAIR_ORDER",
          changedFields: ["order"],
          configChange: { before: { order: ["Sillón 1", "Sillón 2"] }, after: { order: ["Sillón 2", "Sillón 1"] } },
        })!,
      ),
    ).toBe("Orden: Sillón 1, Sillón 2 → Sillón 2, Sillón 1");
    // Más de 50 sillones: la API solo deja el nombre del campo.
    expect(configChangeText(configChangeItems({ reason: "CHAIR_ORDER", changedFields: ["order"] })!)).toBe(
      "Orden: cambió",
    );
  });

  it("la edición de una sede, en español, con lo oculto solo por nombre", () => {
    const items = configChangeItems({
      reason: "LOCATION_UPDATED",
      changedFields: ["address", "currency", "docTypeNameNationalId", "name", "regionalSettingsReviewedAt"],
      configChange: {
        before: { name: "Sede Centro", currency: "VES", docTypeNameNationalId: null },
        after: { name: "Sede Chacao", currency: "USD", docTypeNameNationalId: "Cédula de identidad" },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Nombre: Sede Centro → Sede Chacao · Moneda: VES → USD · " +
        "Nombre del documento «Documento nacional»: — → Cédula de identidad · Dirección: cambió · " +
        "Valores regionales revisados: cambió",
    );
  });

  it("los cinco nombres de documento tienen etiqueta en español", () => {
    expect(fieldLabel("docTypeNamePassport")).toBe("Nombre del documento «Pasaporte»");
    expect(fieldLabel("docTypeNameResidencePermit")).toBe("Nombre del documento «Permiso de residencia»");
    expect(fieldLabel("docTypeNameTaxId")).toBe("Nombre del documento «Identificación fiscal»");
    expect(fieldLabel("docTypeNameOther")).toBe("Nombre del documento «Otro documento»");
  });

  it("solo la dirección: el evento sigue diciendo que cambió", () => {
    expect(configChangeText(configChangeItems({ reason: "LOCATION_UPDATED", changedFields: ["address"] })!)).toBe(
      "Dirección: cambió",
    );
  });

  it("el nº de registro sanitario no se repite cuando ya trae su bloque", () => {
    const healthRegistration = {
      before: { number: null, shown: false },
      after: { number: "MPPS-4521", shown: true },
    };
    expect(
      configChangeItems({
        reason: "LOCATION_UPDATED",
        changedFields: ["healthRegistrationNumber", "showHealthRegistrationNumber"],
        healthRegistration,
      }),
    ).toBeNull();
    expect(
      configChangeText(
        configChangeItems({
          reason: "LOCATION_UPDATED",
          changedFields: ["healthRegistrationNumber", "phone"],
          configChange: { before: { phone: "+58 212 555 0101" }, after: { phone: "+58 212 555 0199" } },
          healthRegistration,
        })!,
      ),
    ).toBe("Teléfono: +58 212 555 0101 → +58 212 555 0199");
    // Sin el bloque (p. ej. un evento recortado), el nombre sí sale.
    expect(
      configChangeText(configChangeItems({ reason: "LOCATION_UPDATED", changedFields: ["healthRegistrationNumber"] })!),
    ).toBe("Nº de registro sanitario: cambió");
  });

  it("los eventos antiguos del interceptor (`params`, sin reason) no ganan líneas de cambio", () => {
    expect(
      configChangeItems({ params: { id: "c-1" }, changedFields: ["name", "address"] }),
    ).toBeNull();
    expect(configChangeItems({ reason: "CHAIR_DEACTIVATED", params: { id: "c-1" } })).toBeNull();
  });

  it("DX-575: el asistente de WhatsApp, con opciones, días y horas en palabras y sin el texto de la bienvenida", () => {
    const items = configChangeItems({
      reason: "WHATSAPP_ASSISTANT_SETTINGS_UPDATED",
      changedFields: ["assistantEnabled", "assistantOptions", "assistantDays", "assistantUntilMinute", "assistantWelcomeText"],
      configChange: {
        before: { assistantEnabled: false, assistantOptions: ["CONFIRM"], assistantDays: [1, 2], assistantUntilMinute: 1110 },
        after: { assistantEnabled: true, assistantOptions: ["CONFIRM", "BOOK"], assistantDays: [1, 6], assistantUntilMinute: 1440 },
      },
    });
    expect(configChangeText(items!)).toBe(
      "Asistente activado: No → Sí · Opciones del asistente: Confirmar mi cita → Confirmar mi cita, Pedir una cita · Días en que atiende recepción: lunes, martes → lunes, sábado · Recepción atiende hasta: 18:30 → medianoche · Bienvenida del asistente: cambió",
    );
  });
});
