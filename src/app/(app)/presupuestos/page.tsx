"use client";
import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuthStore } from "@/lib/auth/auth-store";
import { UnscheduledPlansView } from "@/components/treatment-plans/unscheduled-plans-view";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FollowUpScopeMarker,
  PendingFollowUpView,
} from "@/components/treatment-plans/pending-follow-up-view";
import { PageHeader } from "@/components/shared/page-header";

// «Presupuestos por seguir» (DX-040). Mismo guard de sesión que la caja. La
// cabecera (título + una línea + alcance) va PRIMERO y las pestañas debajo
// (UX v2: antes las pestañas iban encima del H1). Un rol sin acceso que llegue
// por URL ve el aviso de la propia vista (la API responde 403).
const copy = {
  title: "Presupuestos por seguir",
  description:
    "Presupuestos que esperan la respuesta del paciente o su cita: llámalo o escríbele antes de que se enfríen.",
  tabsLabel: "Seguimiento de presupuestos",
};

/** `useSearchParams` exige un límite de Suspense. */
export default function PresupuestosPage() {
  return (
    <Suspense fallback={null}>
      <PresupuestosRoute />
    </Suspense>
  );
}

function PresupuestosRoute() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // DX-283: la pestaña va en la URL (`?tab=aceptado`), para enlazarla y volver a ella.
  const tab = searchParams.get("tab") === "aceptado" ? "accepted" : "presented";
  const setTab = (next: string) =>
    router.replace(next === "accepted" ? `${pathname}?tab=aceptado` : pathname, { scroll: false });
  const accessToken = useAuthStore((s) => s.accessToken);
  // DX-283-bis: cada pestaña se monta la primera vez que se abre y después se
  // queda montada (oculta): volver a ella no vuelve a pedir la lista ni pierde
  // la sede, el filtro o la página elegidos.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set([tab]));
  if (!opened.has(tab)) setOpened(new Set([...opened, tab]));

  if (!accessToken) {
    return null;
  }

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        meta={<FollowUpScopeMarker token={accessToken} />}
      />
      <Tabs value={tab} onValueChange={setTab} className="flex flex-col">
        <TabsList aria-label={copy.tabsLabel}>
          <TabsTrigger value="presented">Presentado sin aceptar</TabsTrigger>
          <TabsTrigger value="accepted">Aceptado sin agendar</TabsTrigger>
        </TabsList>
        <TabsContent value="presented" forceMount className="data-[state=inactive]:hidden">
          {opened.has("presented") ? <PendingFollowUpView token={accessToken} /> : null}
        </TabsContent>
        <TabsContent value="accepted" forceMount className="data-[state=inactive]:hidden">
          {opened.has("accepted") ? <UnscheduledPlansView token={accessToken} /> : null}
        </TabsContent>
      </Tabs>
    </>
  );
}
