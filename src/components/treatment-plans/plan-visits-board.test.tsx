import { render, screen, waitFor } from "@testing-library/react";
import { clearSessionStore } from '@/lib/session/session-store';
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { PlanVisitsBoard, moveLabels } from "./plan-visits-board";
import { listLocations } from "@/lib/locations/locations-api";
import { clinicLocation } from "@/lib/test/locations";
import { regionalFormat } from "@/lib/format/regional-format";
import {
  getPlanVisits,
  updatePlanVisits,
} from "@/lib/treatment-plans/plan-visits-api";
import type { TreatmentPlan } from "@/lib/treatment-plans/treatment-plans-api";
jest.mock("../../lib/treatment-plans/plan-visits-api", () => ({
  getPlanVisits: jest.fn(),
  updatePlanVisits: jest.fn(),
}));
jest.mock("../../lib/locations/locations-api", () => ({ listLocations: jest.fn() }));
jest.mock("./schedule-visit-dialog", () => ({
  ScheduleVisitDialog: () => null,
}));
/** DX-283-bis: el nombre del procedimiento de cada ítem (en la app sale del catálogo). */
const NAMES: Record<string, string> = {
  a: "Endodoncia",
  b: "Corona",
  "new-item": "Endodoncia",
  fee: "Cargo por inasistencia",
};
const procedureOf = (item: { id: string }) => NAMES[item.id] ?? "Procedimiento";
async function violations(element: Element) {
  const results = await axe.run(element, {
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
  });
  return results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.html) }));
}
const plan = {
  id: "plan1",
  patientId: "patient1",
  status: "ACCEPTED",
  visitIntervals: { "2": 90 },
  items: [
    {
      id: "a",
      visit: 1,
      visitLabel: "Cirugía",
      toothNumber: "46",
      status: "ACCEPTED",
    },
    {
      id: "b",
      visit: 2,
      visitLabel: "Corona",
      toothNumber: "46",
      status: "ACCEPTED",
    },
  ],
} as unknown as TreatmentPlan;
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(listLocations).mockResolvedValue([clinicLocation()]);
  jest.mocked(getPlanVisits).mockResolvedValue({
    planId: "plan1",
    items: [],
    visitIntervals: { "2": 90 },
    visits: [
      {
        number: 1,
        label: "Cirugía",
        minimumDate: "2027-01-01T00:00:00Z",
        minimumDay: "2027-01-01",
        minDaysAfterPrevious: 0,
        planItemIds: ["a"],
        planItems: [],
      },
      {
        number: 2,
        label: "Corona",
        minimumDate: "2027-04-01T00:00:00Z",
        minimumDay: "2027-04-01",
        minDaysAfterPrevious: 90,
        planItemIds: ["b"],
        planItems: [],
      },
    ],
  });
});
it("agrupa por visita y permite mover sin arrastrar a un odontólogo", async () => {
  const user = userEvent.setup();
  const changed = jest.fn();
  jest.mocked(updatePlanVisits).mockResolvedValue({
    planId: "plan1",
    items: [],
    visitIntervals: {},
    visits: [],
  });
  render(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={plan}
      role="DENTIST"
      onChanged={changed}
      renderItems={(items) => <p>{items.map((i) => i.id).join(",")}</p>}
    />,
  );
  expect(
    screen.getByRole("heading", { name: "Visita 1 · Cirugía" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Visita 2 · Corona" }),
  ).toBeInTheDocument();
  await user.selectOptions(
    screen.getByLabelText("Mover a visita: Endodoncia, diente 46"),
    "2",
  );
  await user.click(screen.getByRole("button", { name: "Guardar visitas" }));
  await waitFor(() =>
    expect(updatePlanVisits).toHaveBeenCalledWith(
      "token",
      "plan1",
      expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({ itemId: "a", visit: 2 }),
        ]),
      }),
    ),
  );
});
it("recepción puede agendar pero no cambiar visitas", async () => {
  render(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={plan}
      role="RECEPTION"
      onChanged={jest.fn()}
      renderItems={() => null}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Guardar visitas" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/Mover a visita/)).not.toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Agendar visita 2" }),
  ).toBeInTheDocument();
});
it("incorpora ítems nuevos y recarga la disponibilidad al aceptar sin recargar la página", async () => {
  const { rerender } = render(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={{ ...plan, status: "DRAFT" }}
      role="DENTIST"
      onChanged={jest.fn()}
      renderItems={(items) => <p>{items.map((i) => i.id).join(",")}</p>}
    />,
  );
  await waitFor(() => expect(getPlanVisits).toHaveBeenCalledTimes(1));
  const next = {
    ...plan,
    items: [
      ...(plan.items ?? []),
      { ...(plan.items ?? [])[0], id: "new-item", visit: 1 },
    ],
  };
  rerender(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={next}
      role="DENTIST"
      onChanged={jest.fn()}
      renderItems={(items) => <p>{items.map((i) => i.id).join(",")}</p>}
    />,
  );
  expect(screen.getByText("a,new-item")).toBeInTheDocument();
  await waitFor(() => expect(getPlanVisits).toHaveBeenCalledTimes(2));
});
it("al marcar DONE con la misma fecha del plan oculta la visita agotada y recarga sus ítems", async () => {
  const { rerender } = render(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={plan}
      role="DENTIST"
      onChanged={jest.fn()}
      renderItems={() => null}
    />,
  );
  await screen.findByRole("button", { name: "Agendar visita 2" });
  const done = {
    ...plan,
    items: (plan.items ?? []).map((i) => ({
      ...i,
      status: i.id === "b" ? ("DONE" as const) : ("ACCEPTED" as const),
    })),
  };
  rerender(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={done}
      role="DENTIST"
      onChanged={jest.fn()}
      renderItems={() => null}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Agendar visita 2" }),
  ).not.toBeInTheDocument();
  await waitFor(() => expect(getPlanVisits).toHaveBeenCalledTimes(2));
});
it("muestra el día civil autoritativo aunque el instante caiga en el día anterior del navegador", async () => {
  const data = await jest.mocked(getPlanVisits).getMockImplementation()!(
    "token",
    "plan1",
  );
  jest
    .mocked(getPlanVisits)
    .mockResolvedValue({
      ...data,
      visits: data.visits.map((v) =>
        v.number === 2
          ? {
              ...v,
              minimumDate: "2027-03-31T22:00:00Z",
              minimumDay: "2027-04-01",
            }
          : v,
      ),
    });
  render(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={plan}
      role="DENTIST"
      onChanged={jest.fn()}
      renderItems={() => null}
    />,
  );
  expect(await screen.findByText("01/04/2027")).toBeInTheDocument();
});
it("DX-354b: la fecha mínima sugerida sale con el formato de la sede (en-US, de-DE)", async () => {
  const data = await jest.mocked(getPlanVisits).getMockImplementation()!("token", "plan1");
  jest.mocked(getPlanVisits).mockResolvedValue({
    ...data,
    visits: data.visits.map((v) =>
      v.number === 2 ? { ...v, minimumDate: "2027-04-01T00:00:00Z", minimumDay: "2027-04-01" } : v,
    ),
  });
  for (const [locale, hourCycle] of [["en-US", "h12"], ["de-DE", "h23"]] as const) {
    jest.mocked(listLocations).mockResolvedValue([clinicLocation({ locale, hourCycle })]);
    const { unmount } = render(
      <PlanVisitsBoard token="token" procedureOf={procedureOf} plan={plan} role="DENTIST" onChanged={jest.fn()} renderItems={() => null} />,
    );
    expect(await screen.findByText(regionalFormat({ locale, hourCycle }).civilDate("2027-04-01"))).toBeInTheDocument();
    unmount();
    clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente
  }
});
it("DX-291: un ítem sin diente (cargo administrativo) se nombra solo con el procedimiento", () => {
  const feePlan = {
    ...plan,
    items: [{ id: "fee", visit: 1, visitLabel: null, toothNumber: "", status: "DONE" }],
  } as unknown as TreatmentPlan;
  render(
    <PlanVisitsBoard
      token="token" procedureOf={procedureOf}
      plan={feePlan}
      role="DENTIST"
      onChanged={jest.fn()}
      renderItems={() => null}
    />,
  );
  expect(screen.getByLabelText("Mover a visita: Cargo por inasistencia")).toBeInTheDocument();
});

describe("moveLabels (DX-283-bis)", () => {
  const items = [
    { id: "a", toothNumber: "46" },
    { id: "b", toothNumber: "" },
    { id: "c", toothNumber: "16" },
    { id: "d", toothNumber: "16" },
  ] as unknown as NonNullable<TreatmentPlan["items"]>;
  const names: Record<string, string> = { a: "Endodoncia", b: "Control", c: "Resina", d: "Resina" };
  it("procedimiento y diente; sin diente, solo el procedimiento; iguales, con su número de ítem", () => {
    expect([...moveLabels(items, (i) => names[i.id]).values()]).toEqual([
      "Mover a visita: Endodoncia, diente 46",
      "Mover a visita: Control",
      "Mover a visita: Resina, diente 16, ítem 3",
      "Mover a visita: Resina, diente 16, ítem 4",
    ]);
  });
});

it("DX-283-bis: «Mover a visita» dice el procedimiento, no «ítem n»", async () => {
  render(
    <PlanVisitsBoard token="token" procedureOf={procedureOf} plan={plan} role="DENTIST" onChanged={jest.fn()} renderItems={() => null} />,
  );
  expect(screen.getByLabelText("Mover a visita: Endodoncia, diente 46")).toBeInTheDocument();
  expect(screen.getByLabelText("Mover a visita: Corona, diente 46")).toBeInTheDocument();
  expect(screen.queryByText(/ítem \d/)).not.toBeInTheDocument();
  await screen.findByRole("button", { name: "Agendar visita 2" });
});

it("DX-283-bis: si las fechas no cargan, es un FieldError con reintento (escalón 2), no un aviso del guardado", async () => {
  const user = userEvent.setup();
  jest.mocked(getPlanVisits).mockRejectedValueOnce(new Error("red"));
  render(
    <PlanVisitsBoard token="token" procedureOf={procedureOf} plan={plan} role="DENTIST" onChanged={jest.fn()} renderItems={() => null} />,
  );
  const status = await screen.findByRole("status");
  expect(status).toHaveTextContent("Fechas no disponibles");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Reintentar cargar las fechas de las visitas" }));
  expect(await screen.findByRole("button", { name: "Agendar visita 2" })).toBeInTheDocument();
  expect(screen.queryByText("Fechas no disponibles")).not.toBeInTheDocument();
  expect(getPlanVisits).toHaveBeenCalledTimes(2);
});

it("DX-283-bis: la visita es una sección con filete, no una tarjeta anidada", async () => {
  render(
    <PlanVisitsBoard token="token" procedureOf={procedureOf} plan={plan} role="DENTIST" onChanged={jest.fn()} renderItems={() => null} />,
  );
  const visit = screen.getByRole("region", { name: "Visita 1 · Cirugía" });
  expect(visit).toHaveClass("border-t", "border-border-subtle");
  expect(visit).not.toHaveClass("rounded-xl");
  expect(visit).not.toHaveClass("bg-surface");
  await screen.findByRole("button", { name: "Agendar visita 2" });
});

it("DX-283-bis: axe limpio (sin contraste: lo mide la e2e) con las fechas y con su error", async () => {
  const { container, unmount } = render(
    <PlanVisitsBoard token="token" procedureOf={procedureOf} plan={plan} role="DENTIST" onChanged={jest.fn()} renderItems={() => null} />,
  );
  await screen.findByRole("button", { name: "Agendar visita 2" });
  expect(await violations(container)).toEqual([]);
  unmount();
  jest.mocked(getPlanVisits).mockRejectedValueOnce(new Error("red"));
  const failed = render(
    <PlanVisitsBoard token="token" procedureOf={procedureOf} plan={plan} role="DENTIST" onChanged={jest.fn()} renderItems={() => null} />,
  );
  await screen.findByText("Fechas no disponibles");
  expect(await violations(failed.container)).toEqual([]);
});
