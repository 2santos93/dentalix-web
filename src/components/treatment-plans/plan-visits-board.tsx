"use client";
import * as React from "react";
import { useEffect, useState } from "react";
import type {
  TreatmentPlan,
  TreatmentPlanItem,
} from "@/lib/treatment-plans/treatment-plans-api";
import type { ClinicRole } from "@/lib/me/me-api";
import {
  getPlanVisits,
  updatePlanVisits,
  type PlanVisits,
  type VisitAssignment,
} from "@/lib/treatment-plans/plan-visits-api";
import { useSedeStamp } from "@/lib/locations/sede-stamp";
import { apiErrorMessage } from "@/lib/api/error-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { InlineError } from "@/components/errors/inline-error";
import { FieldError } from "@/components/errors/field-error";
import { ScheduleVisitDialog } from "./schedule-visit-dialog";

/**
 * DX-283-bis: «Mover a visita: Endodoncia, diente 46». Sin diente (DX-291: un
 * cargo administrativo), solo el procedimiento. Si dos ítems se llamarían
 * igual, el número del ítem en el plan los distingue.
 */
export function moveLabels(
  items: readonly TreatmentPlanItem[],
  procedureOf: (item: TreatmentPlanItem) => string,
): Map<string, string> {
  const base = items.map((item) =>
    item.toothNumber
      ? `Mover a visita: ${procedureOf(item)}, diente ${item.toothNumber}`
      : `Mover a visita: ${procedureOf(item)}`,
  );
  const counts = new Map<string, number>();
  for (const label of base) counts.set(label, (counts.get(label) ?? 0) + 1);
  return new Map(
    items.map((item, i) => [
      item.id,
      (counts.get(base[i]) ?? 0) > 1 ? `${base[i]}, ítem ${i + 1}` : base[i],
    ]),
  );
}
export function PlanVisitsBoard({
  token,
  plan,
  role,
  onChanged,
  renderItems,
  primaryScheduling = false,
  onSchedulableChange,
  procedureOf,
}: {
  token: string;
  plan: TreatmentPlan;
  role: ClinicRole | null;
  onChanged: () => void | Promise<void>;
  /**
   * Los ítems de una visita. `visit` es su número (`null` sin visitas) y
   * `ordered`, todos los ítems en el orden en que se pintan (visita a visita):
   * lo que numere entre visitas (DX-343, «Cargo n de N») sigue la pantalla.
   */
  renderItems: (
    items: TreatmentPlanItem[],
    context: { visit: number | null; ordered: TreatmentPlanItem[] },
  ) => React.ReactNode;
  /**
   * D2: «Agendar visita N» de la PRIMERA visita con ítems sin cita es la
   * primaria de la vista (plan aceptado). Las demás visitas, secundario.
   */
  primaryScheduling?: boolean;
  /** Avisa si hay alguna visita por agendar (la pestaña elige la primaria). */
  onSchedulableChange?: (hasSchedulable: boolean) => void;
  /** DX-283-bis: el nombre del procedimiento del ítem (del catálogo), para «Mover a visita». */
  procedureOf: (item: TreatmentPlanItem) => string;
}) {
  // DX-354b: la fecha mínima sugerida con el formato de la sede; el aviso único es el de la pestaña del plan.
  const stamp = useSedeStamp(token);
  const editable =
    (role === "DENTIST" || role === "ADMIN") &&
    ["DRAFT", "PRESENTED", "ACCEPTED"].includes(plan.status);
  const [assignments, setAssignments] = useState<VisitAssignment[]>(() =>
    (plan.items ?? []).map((i) => ({
      itemId: i.id,
      visit: i.visit ?? 1,
      visitLabel: i.visitLabel ?? null,
    })),
  );
  const [intervals, setIntervals] = useState<Record<string, number>>(
    () => plan.visitIntervals ?? {},
  );
  const [schedule, setSchedule] = useState<PlanVisits | null>(null);
  const [error, setError] = useState<string | null>(null);
  // DX-283-bis: el fallo al cargar las fechas es de UN dato (escalón 2), no del guardado.
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [booking, setBooking] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const sourceSignature = JSON.stringify([
    (plan.items ?? []).map((i) => [i.id, i.visit ?? 1, i.visitLabel ?? null]),
    plan.visitIntervals ?? {},
  ]);
  const availabilityKey = JSON.stringify(
    (plan.items ?? []).map((i) => [i.id, i.status]),
  );
  const [loadedSignature, setLoadedSignature] = useState(sourceSignature);
  if (loadedSignature !== sourceSignature) {
    setLoadedSignature(sourceSignature);
    setAssignments(
      (plan.items ?? []).map((i) => ({
        itemId: i.id,
        visit: i.visit ?? 1,
        visitLabel: i.visitLabel ?? null,
      })),
    );
    setIntervals(plan.visitIntervals ?? {});
    setDirty(false);
  }

  useEffect(() => {
    let cancelled = false;
    getPlanVisits(token, plan.id)
      .then((data) => {
        if (!cancelled) {
          setSchedule(data);
          setLoadFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, plan.id, plan.status, plan.updatedAt, availabilityKey, reload]);
  function scheduledVisit(number: number) {
    const visit = schedule?.visits.find((v) => v.number === number);
    return visit
      ? {
          ...visit,
          planItemIds: visit.planItemIds.filter((id) =>
            (plan.items ?? []).some(
              (i) => i.id === id && i.status === "ACCEPTED",
            ),
          ),
        }
      : undefined;
  }
  const numbers = [...new Set(assignments.map((i) => i.visit))].sort(
    (a, b) => a - b,
  );
  const next = Math.max(0, ...numbers) + 1;
  const itemsOf = (number: number) =>
    (plan.items ?? []).filter((i) =>
      assignments.some((a) => a.visit === number && a.itemId === i.id),
    );
  const ordered = numbers.flatMap(itemsOf);
  const moveLabel = moveLabels(plan.items ?? [], procedureOf);
  // La primera visita con ítems pendientes sin cita (solo en ACCEPTED: la API
  // no devuelve `planItemIds` en otro estado).
  const firstSchedulable = numbers.find(
    (n) => (scheduledVisit(n)?.planItemIds.length ?? 0) > 0,
  );
  const hasSchedulable = firstSchedulable !== undefined;
  useEffect(() => {
    onSchedulableChange?.(hasSchedulable);
  }, [hasSchedulable, onSchedulableChange]);
  function move(itemId: string, visit: number) {
    setDirty(true);
    setAssignments((prev) =>
      prev.map((i) =>
        i.itemId === itemId
          ? {
              ...i,
              visit,
              visitLabel:
                prev.find((x) => x.visit === visit)?.visitLabel ?? null,
            }
          : i,
      ),
    );
  }
  function label(number: number, value: string) {
    setDirty(true);
    setAssignments((prev) =>
      prev.map((i) =>
        i.visit === number ? { ...i, visitLabel: value || null } : i,
      ),
    );
  }
  async function save() {
    setSaving(true);
    setError(null);
    try {
      await updatePlanVisits(token, plan.id, {
        items: assignments,
        visitIntervals: intervals,
      });
      setDirty(false);
      setReload((k) => k + 1);
      await onChanged();
    } catch (err) {
      setError(
        apiErrorMessage(
          err,
          "No pudimos guardar las visitas. Intenta de nuevo.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <section
      aria-label="Plan por visitas"
      className="flex min-w-0 flex-col gap-5 [&_button]:min-h-11 [&_button]:min-w-11 [&_select]:min-h-11"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="t-title text-ink">Plan por visitas</h3>
          <p className="mt-1 text-sm text-muted">
            Organiza qué se realiza en cada cita y cuánto esperar entre visitas.
          </p>
        </div>
        {editable ? (
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={saving || !dirty}
            onClick={() => void save()}
          >
            {saving ? "Guardando…" : "Guardar visitas"}
          </Button>
        ) : null}
      </div>
      {loadFailed ? (
        <FieldError
          label="Fechas no disponibles"
          retryLabel="Reintentar cargar las fechas de las visitas"
          onRetry={() => setReload((k) => k + 1)}
          className="h-11 self-start"
        />
      ) : null}
      {error ? (
        <InlineError>
          {error}{" "}
          <button
            type="button"
            className="min-h-11 font-medium underline"
            onClick={() => void save()}
          >
            Reintentar
          </button>
        </InlineError>
      ) : null}
      {numbers.length === 0 ? renderItems([], { visit: null, ordered }) : null}
      {/* La visita es una sección del plan separada por un filete, no una
          tarjeta dentro de otra (DESIGN.md: «No nested cards»). */}
      {numbers.map((number) => {
        const assignment = assignments.filter((i) => i.visit === number);
        const items = itemsOf(number);
        const visit = scheduledVisit(number);
        const title = `Visita ${number}${assignment[0]?.visitLabel ? " · " + assignment[0].visitLabel : ""}`;
        return (
          <section
            key={number}
            aria-label={title}
            className="flex min-w-0 flex-col gap-4 border-t border-border-subtle pt-5"
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="font-semibold text-ink">{title}</h4>
                {visit && visit.planItemIds.length > 0 ? (
                  <Button
                    type="button"
                    variant={
                      primaryScheduling && number === firstSchedulable
                        ? "default"
                        : "secondary"
                    }
                    className="min-h-11"
                    disabled={dirty}
                    onClick={() => setBooking(number)}
                  >
                    Agendar visita {number}
                  </Button>
                ) : null}
              </div>
              {editable ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                    Etiqueta de visita {number}
                    <Input
                      disabled={saving}
                      name={`visit-${number}-label`}
                      maxLength={60}
                      value={assignment[0]?.visitLabel ?? ""}
                      onChange={(e) => label(number, e.target.value)}
                    />
                  </label>
                  {number > 1 ? (
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                      Días desde la visita anterior
                      <Input
                        disabled={saving}
                        name={`visit-${number}-interval`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={3650}
                        value={intervals[String(number)] ?? 0}
                        onChange={(e) => {
                          setDirty(true);
                          setIntervals((prev) => ({
                            ...prev,
                            [String(number)]: Number(e.target.value),
                          }));
                        }}
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
              {number > 1 ? (
                <p className="text-sm text-muted">
                  Intervalo mínimo: {intervals[String(number)] ?? 0} días.
                </p>
              ) : null}
              {visit && plan.status === "ACCEPTED" ? (
                <p className="text-sm text-muted">
                  Fecha mínima sugerida:{" "}
                  <time dateTime={visit.minimumDate}>
                    {stamp.civilDate(visit.minimumDay)}
                  </time>
                </p>
              ) : null}
              {editable ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {items.map((item) => (
                    <label
                      key={item.id}
                      className="flex flex-col gap-1.5 text-sm text-ink"
                    >
                      {moveLabel.get(item.id)}
                      <NativeSelect
                        disabled={saving}
                        aria-label={moveLabel.get(item.id)}
                        name={`visit-item-${item.id}`}
                        value={number}
                        onChange={(e) => move(item.id, Number(e.target.value))}
                      >
                        {numbers.map((n) => (
                          <option key={n} value={n}>
                            Visita {n}
                          </option>
                        ))}
                        {next <= 1000 ? (
                          <option value={next}>Nueva visita {next}</option>
                        ) : null}
                      </NativeSelect>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
            {renderItems(items, { visit: number, ordered })}
          </section>
        );
      })}
      {booking !== null && schedule ? (
        <ScheduleVisitDialog
          token={token}
          patientId={plan.patientId}
          locationId={
            plan.acceptedLocationId ?? plan.presentedLocationId ?? undefined
          }
          visit={scheduledVisit(booking)!}
          onClose={() => setBooking(null)}
          onCreated={() => {
            setBooking(null);
            setReload((k) => k + 1);
            void onChanged();
          }}
        />
      ) : null}
    </section>
  );
}
