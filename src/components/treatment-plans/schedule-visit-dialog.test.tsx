import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type * as React from "react";
import { ScheduleVisitDialog } from "./schedule-visit-dialog";
import { getPatient, type Patient } from "@/lib/patients/patients-api";
import { listStaff } from "@/lib/appointments/staff-api";
import { listLocations } from "@/lib/locations/locations-api";
import { caracasSede } from "@/lib/test/sede-clock";
import { findOpenings } from "@/lib/appointments/waitlist-api";
jest.mock("../../lib/patients/patients-api", () => ({ getPatient: jest.fn() }));
jest.mock("../../lib/appointments/staff-api", () => ({ listStaff: jest.fn() }));
jest.mock("../../lib/locations/locations-api", () => ({
  listLocations: jest.fn(),
}));
jest.mock("../../lib/appointments/waitlist-api", () => ({
  findOpenings: jest.fn(),
}));
jest.mock("../appointments/appointment-form", () => ({
  AppointmentForm: ({
    defaultProviderId,
    defaultStartTime,
  }: {
    defaultProviderId?: string;
    defaultStartTime?: string;
  }) => (
    <p data-testid="appointment-slot">
      {defaultStartTime
        ? `${defaultProviderId} ${defaultStartTime}`
        : "Horario manual"}
    </p>
  ),
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(getPatient)
    .mockResolvedValue({
      id: "p1",
      firstName: "Ana",
      lastName: "Pérez",
    } as Patient);
  jest
    .mocked(listLocations)
    // DX-378: sede en Caracas (UTC−4) y 12 h; Jest corre con TZ=UTC.
    .mockResolvedValue([caracasSede({ id: "l1", name: "Principal" })]);
  jest.mocked(listStaff).mockResolvedValue([
    {
      userId: "reception",
      fullName: "Aarón Recepción",
      role: "RECEPTION",
      locationIds: null,
    },
    {
      userId: "outside",
      fullName: "Berta Fuera",
      role: "DENTIST",
      locationIds: ["l2"],
    },
    {
      userId: "doctor",
      fullName: "Clara Doctora",
      role: "DENTIST",
      locationIds: ["l1"],
    },
    {
      userId: "admin",
      fullName: "Dora Admin",
      role: "ADMIN",
      locationIds: null,
    },
  ]);
  jest
    .mocked(findOpenings)
    .mockResolvedValue({
      openings: [
        { start: "2027-04-01T09:00:00Z", end: "2027-04-01T09:30:00Z" },
      ],
      truncated: false, defaultHours: false,
    } as Awaited<ReturnType<typeof findOpenings>>);
});
type VisitItems = React.ComponentProps<typeof ScheduleVisitDialog>["visit"]["planItems"];
const ITEMS: VisitItems = [
  { id: "x", toothNumber: "36", surfaces: [], procedureName: "Endodoncia molar", durationMinutes: null },
  { id: "y", toothNumber: "", surfaces: [], procedureName: "Control", durationMinutes: null },
];
function mount(sessionCache = false, planItems: VisitItems = ITEMS) {
  const Wrapper = sessionCache
    ? ({ children }: { children: React.ReactNode }) => (
        <>{children}</>
      )
    : undefined;
  render(
    <ScheduleVisitDialog
      token="tok"
      patientId="p1"
      locationId="l1"
      visit={{
        number: 2,
        label: "Corona",
        minimumDate: "2027-04-01T05:00:00Z",
        minimumDay: "2027-04-01",
        minDaysAfterPrevious: 90,
        planItemIds: planItems.map((i) => i.id),
        planItems,
      }}
      onClose={jest.fn()}
      onCreated={jest.fn()}
    />,
    { wrapper: Wrapper },
  );
}
it("solo ofrece profesionales que atienden en la sede y elige el primero válido", async () => {
  mount();
  const select = await screen.findByLabelText("Profesional para buscar hueco");
  expect(
    screen.queryByRole("option", { name: "Aarón Recepción" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("option", { name: "Berta Fuera" }),
  ).not.toBeInTheDocument();
  expect(select).toHaveValue("doctor");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Buscar hueco" }));
  await waitFor(() =>
    expect(findOpenings).toHaveBeenCalledWith(
      "tok",
      expect.objectContaining({
        providerId: "doctor",
        locationId: "l1",
        from: "2027-04-01",
      }),
    ),
  );
});
it("cambiar profesional limpia el hueco y los resultados anteriores", async () => {
  mount();
  const user = userEvent.setup();
  const select = await screen.findByLabelText("Profesional para buscar hueco");
  await user.click(screen.getByRole("button", { name: "Buscar hueco" }));
  await user.click(await screen.findByRole("button", { name: /jue, 1 abr ·/ }));
  expect(screen.getByTestId("appointment-slot")).toHaveTextContent("doctor");
  await user.selectOptions(select, "admin");
  expect(screen.getByTestId("appointment-slot")).toHaveTextContent(
    "Horario manual",
  );
  expect(
    screen.queryByRole("region", { name: "Huecos disponibles" }),
  ).not.toBeInTheDocument();
});

it("DX-378: los huecos y la hora propuesta van en el reloj de la sede, no en el del navegador", async () => {
  mount();
  const user = userEvent.setup();
  await screen.findByLabelText("Profesional para buscar hueco");
  expect(screen.getByText(/Fecha mínima sugerida: 01\/04\/2027/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Buscar hueco" }));
  // 09:00 UTC son las 5:00 a. m. en Caracas.
  const slot = await screen.findByRole("button", { name: "jue, 1 abr · 5:00 a. m. – 5:30 a. m." });
  await user.click(slot);
  expect(screen.getByTestId("appointment-slot")).toHaveTextContent("doctor 05:00");
});

it("DX-283: cada tratamiento se nombra con su diente y procedimiento", async () => {
  mount();
  expect(await screen.findByRole("checkbox", { name: "36 · Endodoncia molar" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Control" })).toBeChecked();
  expect(screen.queryByText(/Tratamiento 1 de la visita/)).not.toBeInTheDocument();
});

it("DX-283: los huecos se buscan con la duración elegida y cambiarla descarta los anteriores", async () => {
  const user = userEvent.setup();
  mount();
  const duration = await screen.findByLabelText("Duración del hueco");
  await user.click(screen.getByRole("button", { name: "Buscar hueco" }));
  await waitFor(() =>
    expect(findOpenings).toHaveBeenLastCalledWith(
      "tok",
      expect.objectContaining({ durationMinutes: 30 }),
    ),
  );
  expect(await screen.findByRole("region", { name: "Huecos disponibles" })).toBeInTheDocument();
  await user.selectOptions(duration, "90");
  expect(screen.queryByRole("region", { name: "Huecos disponibles" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Buscar hueco" }));
  await waitFor(() =>
    expect(findOpenings).toHaveBeenLastCalledWith(
      "tok",
      expect.objectContaining({ durationMinutes: 90 }),
    ),
  );
});

it("DX-283: abrir el diálogo pide una vez paciente, personal y sedes, aunque se fije la sede", async () => {
  mount(true);
  await screen.findByRole("checkbox", { name: "36 · Endodoncia molar" });
  expect(getPatient).toHaveBeenCalledTimes(1);
  expect(listStaff).toHaveBeenCalledTimes(1);
  expect(listLocations).toHaveBeenCalledTimes(1);
});

it("DX-283-bis: las caras van en la etiqueta del tratamiento", async () => {
  mount(false, [
    { id: "x", toothNumber: "16", surfaces: ["OCCLUSAL", "MESIAL"], procedureName: "Resina", durationMinutes: null },
  ]);
  expect(await screen.findByRole("checkbox", { name: "16 · Resina · Mesial, Oclusal" })).toBeChecked();
});

it("DX-283-bis: sin duración en los procedimientos, 30 min y sin aviso de sugerida", async () => {
  mount();
  const duration = await screen.findByLabelText("Duración del hueco");
  expect(duration).toHaveValue("30");
  expect(screen.queryByText("Sugerida según los procedimientos")).not.toBeInTheDocument();
  expect(Array.from((duration as HTMLSelectElement).options).map((o) => o.value)).toEqual([
    "30", "45", "60", "90", "120",
  ]);
});

it("DX-283-bis: sugiere la suma de los procedimientos, redondeada hacia arriba, y la recalcula al desmarcar", async () => {
  const user = userEvent.setup();
  mount(false, [
    { id: "x", toothNumber: "46", surfaces: [], procedureName: "Endodoncia", durationMinutes: 60 },
    { id: "y", toothNumber: "46", surfaces: [], procedureName: "Corona", durationMinutes: 20 },
    { id: "z", toothNumber: "", surfaces: [], procedureName: "Control", durationMinutes: null },
  ]);
  const duration = await screen.findByLabelText("Duración del hueco");
  expect(duration).toHaveValue("90");
  expect(screen.getByText("Sugerida según los procedimientos")).toBeInTheDocument();
  expect(duration).toHaveAccessibleDescription("Sugerida según los procedimientos");
  await user.click(screen.getByRole("button", { name: "Buscar hueco" }));
  await waitFor(() =>
    expect(findOpenings).toHaveBeenLastCalledWith("tok", expect.objectContaining({ durationMinutes: 90 })),
  );
  await user.click(screen.getByRole("checkbox", { name: "46 · Endodoncia" }));
  expect(duration).toHaveValue("30");
  // La duración cambió: los huecos de antes ya no valen.
  expect(screen.queryByRole("region", { name: "Huecos disponibles" })).not.toBeInTheDocument();
});

it("DX-283-bis: pasada de 120 amplía las opciones hasta 240 y se queda en el tope", async () => {
  mount(false, [
    { id: "x", toothNumber: "46", surfaces: [], procedureName: "Cirugía", durationMinutes: 180 },
    { id: "y", toothNumber: "47", surfaces: [], procedureName: "Cirugía", durationMinutes: 120 },
  ]);
  const duration = await screen.findByLabelText("Duración del hueco");
  expect(duration).toHaveValue("240");
  expect(Array.from((duration as HTMLSelectElement).options).map((o) => o.value)).toEqual([
    "30", "45", "60", "90", "120", "150", "180", "210", "240",
  ]);
});

it("DX-283-bis: la sugerida se puede cambiar y entonces deja de decir que es sugerida", async () => {
  const user = userEvent.setup();
  mount(false, [
    { id: "x", toothNumber: "46", surfaces: [], procedureName: "Endodoncia", durationMinutes: 45 },
    { id: "y", toothNumber: "47", surfaces: [], procedureName: "Resina", durationMinutes: 30 },
  ]);
  const duration = await screen.findByLabelText("Duración del hueco");
  expect(duration).toHaveValue("90");
  await user.selectOptions(duration, "60");
  expect(duration).toHaveValue("60");
  expect(screen.queryByText("Sugerida según los procedimientos")).not.toBeInTheDocument();
  // Elegida a mano, desmarcar no la cambia.
  await user.click(screen.getByRole("checkbox", { name: "47 · Resina" }));
  expect(duration).toHaveValue("60");
});

it("DX-283-bis: axe limpio en el diálogo con la duración sugerida (sin contraste: lo mide la e2e)", async () => {
  mount(false, [
    { id: "x", toothNumber: "46", surfaces: ["OCCLUSAL"], procedureName: "Endodoncia", durationMinutes: 90 },
  ]);
  await screen.findByText("Sugerida según los procedimientos");
  const results = await axe.run(screen.getByRole("dialog"), {
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
  });
  expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.html) }))).toEqual([]);
});
