'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuthStore } from '@/lib/auth/auth-store';
import { ACCEPT_PARAM } from '@/lib/treatment-plans/plan-presentation-href';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getPatient, replacePatientKeepingDerived, type Patient } from '@/lib/patients/patients-api';
import { mergedPatientCopy, mergedPatientHref } from '@/lib/patients/merged-patient';
import { toast } from 'sonner';
import { AnamnesisReviewLine } from '@/components/clinical/anamnesis-review-line';
import { usePatientMedicalAlerts } from '@/components/clinical/use-patient-medical-alerts';
import { usePatientAttendance } from '@/components/patients/use-patient-attendance';
import { canConfirmAnamnesis } from '@/lib/clinical/medical-alerts';
import {
  PatientDetailTabs,
  type PatientDetailTabKey,
} from '@/components/patients/patient-detail-tabs';
import { PatientDataPanel } from '@/components/patients/patient-data-panel';
import { useDocumentTypeNames } from '@/lib/patients/use-document-type-names';
import { PatientRecordHeader } from '@/components/patients/patient-record-header';
import { imagingExportMenuAction } from '@/components/patients/imaging-export-action';
import { patientAccessMenuAction } from '@/components/patient-access/patient-access-action';
import {
  PatientRetentionSection,
  retentionActionLabels,
  retentionChip,
  type RetentionDialog,
} from '@/components/patients/patient-retention-section';
import type { RowAction } from '@/components/shared/row-actions';
import { Archive, ClipboardList, Eraser, ShieldCheck } from 'lucide-react';
import { PatientCommunicationSection } from '@/components/patients/patient-communication-section';
import { PatientRecallSection } from '@/components/recall/patient-recall-section';
import { canManageRecall, canSetRecall } from '@/lib/recall/presentation';
import { PatientResponsiblePartiesSection } from '@/components/patients/patient-responsible-parties-section';
import { MajorityReviewBanner } from '@/components/patients/majority-review-banner';
import { canReviewMajority } from '@/lib/patients/majority-review-api';
import { usePatientMemberships } from '@/lib/memberships/use-patient-memberships';
import { PatientAgreementSection } from '@/components/patients/patient-agreement-section';
import { PatientCoverageSection } from '@/components/patients/patient-coverage-section';
import { canEditCommunication, withCommunication } from '@/lib/patients/communication-api';
import { SectionError } from '@/components/errors/section-error';
import { canManageCollections } from '@/lib/collections/presentation';
import { getTokenRole, getTokenUserId } from '@/lib/auth/token-role';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { patientTabAccess, resolvePatientTab } from '@/lib/patients/patient-tab-access';
import { SedeNoticeOwner } from '@/components/locations/sede-stamp-note';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { PatientTabPanel as TabPanel } from '@/components/patients/patient-tab-panel';
import { canRegisterImplants } from '@/lib/implants/implants-api';
import { PatientAnamnesisSection } from '@/components/anamnesis/patient-anamnesis-section';
import { canSeeAnamnesisInbox } from '@/lib/anamnesis/anamnesis-api';
// DX-117 (FE-021): todo lo que no es la pestaña «Datos» llega en su propio
// trozo de JS al abrir su pestaña (ver `patient-lazy-tabs`).
import {
  PatientMembershipSection,
  AccountStatementView,
  AnamnesisSendDialog,
  AuditLogView,
  ClinicalAlertBanner,
  ClinicalEntriesList,
  ClinicalRecordCopiesSection,
  DataConsentsTab,
  FamilyAccountStatementSection,
  ImagingExportDialog,
  MedicalHistoryPanel,
  MergeLeftoversBanner,
  OdontogramTab,
  PatientCollectionsSection,
  PatientConsentsTab,
  PatientDocumentsTab,
  PatientEditModal,
  PatientExternalOrdersTab,
  PatientLabOrdersTab,
  PatientImplantsTab,
  PatientPostOpDeliveries,
  PatientPackageUses,
  PatientPrescriptionsTab,
  PatientTasksTab,
  PatientRetentionDialogs,
  PatientAccessDialog,
  PatientAcquisitionSection,
  PatientCertificatesTab,
  OrthoTab,
  PerioTab,
  TreatmentPlansTab,
} from '@/components/patients/patient-lazy-tabs';
import { orthoEnabled, useOrthoSettings } from '@/lib/ortho/ortho-settings';
import { canWriteLabOrders } from '@/lib/lab-orders/lab-orders-roles';
import { canUseSterilization } from '@/lib/sterilization/sterilization-api';

// Copy as constants (i18n-ready) — es first, matches the rest of the copy
// until next-intl wiring lands.
const copy = {
  loading: 'Cargando paciente…',
  genericError: 'No pudimos cargar el paciente.',
  notFound: 'No se encontró el paciente: puede que se haya eliminado o que el enlace sea incorrecto.',
  tabData: 'Datos',
  tabClinicalHistory: 'Historia clínica',
  tabOdontogram: 'Odontograma',
  tabTreatmentPlans: 'Plan de tratamiento',
  tabAccountStatement: 'Estado de cuenta',
  tabDataConsents: 'Autorizaciones',
  tabConsents: 'Consentimientos',
  tabPerio: 'Periodontograma',
  tabOrtho: 'Ortodoncia',
  tabPrescriptions: 'Recetas',
  tabCertificates: 'Certificados',
  tabExternalOrders: 'Órdenes',
  tabLabOrders: 'Laboratorio',
  tabImplants: 'Implantes',
  tabDocuments: 'Documentos',
  tabTasks: 'Tareas',
  tabAccessLog: 'Accesos',
  anamnesisHeading: 'Anamnesis',
  entriesHeading: 'Evoluciones',
  postOpHeading: 'Indicaciones entregadas',
  sendAnamnesis: 'Enviar anamnesis',
};

const ANAMNESIS_HEADING_ID = 'patient-anamnesis-form-heading';

function fullName(patient: Patient): string {
  return `${patient.firstName} ${patient.lastName}`;
}

/**
 * `useSearchParams` opts the subtree into client-side rendering, which Next
 * requires to sit under a Suspense boundary. The page is `'use client'` and
 * fully data-driven anyway (nothing below renders before the session
 * bootstrap resolves), so the boundary costs nothing visible.
 */
export default function PatientDetailPage() {
  return (
    <Suspense fallback={null}>
      <PatientDetailView />
    </Suspense>
  );
}

function PatientDetailView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = useParams<{ id: string }>();
  const patientId = params.id;
  const accessToken = useAuthStore((s) => s.accessToken);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  // DX-266: el paciente (este id) se fusionó y se está abriendo la ficha del
  // conservado. Por id: al llegar a la otra ficha el componente sigue montado.
  const [mergedFrom, setMergedFrom] = useState<string | null>(null);
  const redirecting = mergedFrom === patientId;
  const [editing, setEditing] = useState(false);
  const [sharingAccess, setSharingAccess] = useState(false);
  // Menú «⋯» de la cabecera: modales de retención (ADMIN) y «Enviar anamnesis».
  const [retentionDialog, setRetentionDialog] = useState<RetentionDialog | null>(null);
  const [sendingAnamnesis, setSendingAnamnesis] = useState(false);
  // DX-484: «Datos para el software de imagen» (menú «⋯», roles clínicos).
  const [imagingExportOpen, setImagingExportOpen] = useState(false);
  // Sube al generar un enlace: el bloque de anamnesis de la pestaña se relee.
  const [anamnesisVersion, setAnamnesisVersion] = useState(0);
  // «Registrar en Historia clínica» desde «Datos»: al abrir la pestaña, el foco
  // va a la anamnesis y no al principio del panel.
  const focusAnamnesisForm = useRef(false);
  // DX-327 (pre-flight M15): nombres locales de la clínica para «Tipo de
  // documento»; si fallan, el panel pinta los genéricos.
  const docTypeNames = useDocumentTypeNames(accessToken);
  // DX-150: un abono (o su anulación) cambia el saldo vencido de la cabecera y
  // puede cumplir el compromiso del bloque «Cobranza»: los dos se releen.
  const [moneyVersion, setMoneyVersion] = useState(0);
  // DX-151: la cola de «Documentos» tiene archivos sin subir (o subiendo): su
  // panel sigue montado (oculto) al cambiar de pestaña para no perderlos.
  const [documentsPending, setDocumentsPending] = useState(false);
  // DX-206: el plan de la clínica, para la marca de la cabecera y su bloque.
  const memberships = usePatientMemberships(accessToken, patientId);
  const { reload: reloadMemberships } = memberships;
  const onMoneyChanged = useCallback(() => {
    setMoneyVersion((v) => v + 1);
    // DX-206: pagar una cuota lo pone al día.
    reloadMemberships();
    if (!accessToken) return;
    getPatient(accessToken, patientId)
      .then((fresh) => setPatient((prev) => (prev ? { ...prev, balance: fresh.balance } : prev)))
      .catch(() => {
        /* la cabecera conserva la marca leída; se corrige al recargar */
      });
  }, [accessToken, patientId, reloadMemberships]);
  // DX-153: guardar o quitar una cobertura cambia el resumen de la cabecera
  // («Cobertura vencida»): se relee y se copia solo `coverage`, como el saldo.
  const onCoverageChanged = useCallback(() => {
    if (!accessToken) return;
    getPatient(accessToken, patientId)
      .then((fresh) => setPatient((prev) => (prev ? { ...prev, coverage: fresh.coverage } : prev)))
      .catch(() => {
        /* la cabecera conserva el resumen leído; se corrige al recargar */
      });
  }, [accessToken, patientId]);
  // DX-105: asignar, cambiar o quitar el convenio cambia el chip «Convenio: X»:
  // se relee y se copia solo `agreement`.
  const onAgreementChanged = useCallback(() => {
    if (!accessToken) return;
    getPatient(accessToken, patientId)
      .then((fresh) => setPatient((prev) => (prev ? { ...prev, agreement: fresh.agreement } : prev)))
      .catch(() => {
        /* la cabecera conserva el resumen leído; se corrige al recargar */
      });
  }, [accessToken, patientId]);
  // DX-247: banderas médicas de la cabecera (también la del plan y del
  // odontograma) y de la línea de revisión de la anamnesis.
  // DX-354: el importe del chip «Saldo vencido» con el formato de la sede de la pantalla (sin token no pide nada).
  const sedeFormat = readyFormat(useSedeFormat(accessToken ?? ''));
  // DX-354b: las fechas de la ficha (nacimiento, consentimiento, retención) con el formato de la sede; el aviso lo da `SedeNoticeOwner`.
  const stamp = useSedeStamp(accessToken ?? '');
  const medicalAlerts = usePatientMedicalAlerts(accessToken, patientId);
  // DX-279: insignia de inasistencias y cancelaciones tardías (12 meses).
  const attendance = usePatientAttendance(accessToken, patientId);
  const panels = useRef(new Map<PatientDetailTabKey, HTMLDivElement>());
  const firstRender = useRef(true);

  // La pestaña abierta vive en la URL, no en `useState`: así se puede marcar,
  // compartir y comparar dos fichas en dos pestañas del navegador, el botón
  // Atrás vuelve a la pestaña anterior en vez de salir del paciente, y
  // recargar el móvil devuelve al usuario donde estaba. Un valor desconocido o
  // ausente cae en «Datos» sin romper nada.
  // Qué pestañas ve el rol: las que la API le deja leer (DX-057). Recepción no
  // ve las clínicas (historia, odontograma, plan de tratamiento ni
  // consentimientos), que le responderían 403; DENTIST/ASSISTANT no ven el
  // estado de cuenta. Un `?tab=` sin acceso (enlace compartido) cae en «Datos»,
  // igual que cualquier valor desconocido.
  const roleAccess = patientTabAccess(getTokenRole(accessToken));
  // DX-190: «Ortodoncia», además, solo si la clínica activó el módulo.
  const orthoSettings = useOrthoSettings(roleAccess.ortho ? accessToken : null);
  const access = { ...roleAccess, ortho: roleAccess.ortho && orthoEnabled(orthoSettings) };
  const activeTab = resolvePatientTab(searchParams.get('tab'), access);
  // El diente en foco también viaja en la URL: es el puente entre el
  // odontograma (diente seleccionado) y el plan de tratamiento (ítems de ese
  // diente resaltados). Solo se valida contra el formato FDI en cada consumidor.
  const focusedTooth = searchParams.get('tooth');

  /**
   * Reescribe los parámetros SIN navegar: `router.replace` mantiene una sola
   * entrada por cambio de pestaña en vez de llenar el historial, y
   * `scroll: false` evita el salto al principio de la página que haría una
   * navegación normal. Pasar `null` borra el parámetro.
   */
  const setParams = useCallback(
    (next: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(next)) {
        if (value === null) params.delete(key);
        else params.set(key, value);
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );

  const clearAcceptParam = useCallback(() => setParams({ [ACCEPT_PARAM]: null }), [setParams]);

  /**
   * La sección «Anamnesis» de «Historia clínica»: destino de «Registrar en
   * Historia clínica». DX-202-ter: `MedicalHistoryPanel` llega en su propio
   * trozo de JS, así que al abrir la pestaña su título puede no existir aún:
   * el foco espera en el panel (no se pierde en el `body`) y pasa al título en
   * cuanto se monta. Devuelve la limpieza del observador.
   */
  function focusAnamnesisHeading(): (() => void) | undefined {
    const heading = document.getElementById(ANAMNESIS_HEADING_ID);
    if (heading) {
      heading.focus();
      return undefined;
    }
    const panel = panels.current.get('clinical-history');
    if (!panel) return undefined;
    panel.focus();
    const observer = new MutationObserver(() => {
      const mounted = document.getElementById(ANAMNESIS_HEADING_ID);
      if (!mounted) return;
      observer.disconnect();
      // Solo si el usuario no se ha movido entretanto (sigue en el panel).
      if (document.activeElement === panel || document.activeElement === document.body) mounted.focus();
    });
    observer.observe(panel, { childList: true, subtree: true });
    return () => observer.disconnect();
  }

  function registerPanel(tab: PatientDetailTabKey, el: HTMLDivElement | null) {
    if (el) panels.current.set(tab, el);
    else panels.current.delete(tab);
  }

  // Activating a tab moves focus into its panel. The tabs use manual
  // activation (arrows move focus, Enter/Space select — see
  // `PatientDetailTabs`), so this only ever fires on a deliberate selection,
  // never while arrowing across the tablist. Without it, focus stays in the
  // tablist and a screen reader user has to hunt for the content that just
  // replaced what was on screen.
  useEffect(() => {
    // The page opening on "Datos" is not a tab change; stealing focus on first
    // paint would move it away from wherever the browser put it.
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (activeTab === 'clinical-history' && focusAnamnesisForm.current) {
      focusAnamnesisForm.current = false;
      return focusAnamnesisHeading();
    }
    panels.current.get(activeTab)?.focus();
  }, [activeTab]);

  useEffect(() => {
    // La sesión la decide `RequireSession` (layout): aquí siempre hay token.
    if (!accessToken) return;

    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await getPatient(accessToken as string, patientId);
        if (cancelled) return;
        setPatient(data);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        // DX-266: la ficha de un paciente absorbido por una fusión lleva a la
        // del que se conservó (replace: Atrás no vuelve a la ficha retirada).
        const merged = mergedPatientHref(err, window.location.search);
        if (merged) {
          setMergedFrom(patientId);
          toast.info(mergedPatientCopy.redirected);
          router.replace(merged);
          return;
        }
        setError(
          apiErrorMessage(err, { fallback: copy.genericError, byStatus: { 404: copy.notFound } }),
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();

    return () => {
      cancelled = true;
    };
  }, [accessToken, patientId, retryCount, router]);

  const role = getTokenRole(accessToken);
  const isAdmin = role === 'ADMIN';

  function registerAnamnesis() {
    if (activeTab === 'clinical-history') {
      focusAnamnesisHeading();
      return;
    }
    focusAnamnesisForm.current = true;
    setParams({ tab: 'clinical-history' });
  }

  // Lo que antes eran botones sueltos encima de las pestañas: el menú «⋯» de
  // la cabecera, con los mismos permisos (enviar: los cuatro roles; retención,
  // supresión y archivo: solo ADMIN, y la API lo vuelve a exigir).
  const menuActions: RowAction[] = [
    {
      label: copy.sendAnamnesis,
      icon: <ClipboardList aria-hidden />,
      onSelect: () => setSendingAnamnesis(true),
    },
  ];
  // DX-484: DENTIST, ASSISTANT y ADMIN (la API lo vuelve a exigir).
  const imagingAction = imagingExportMenuAction(role, () => setImagingExportOpen(true));
  if (imagingAction && patient) menuActions.push(imagingAction);
  // DX-101: ADMIN y recepción (enseña el saldo; la API lo vuelve a exigir).
  const accessAction = patientAccessMenuAction(role, () => setSharingAccess(true));
  if (accessAction && patient) menuActions.push(accessAction);
  if (isAdmin && patient) {
    menuActions.push({
      label: retentionActionLabels.retention,
      icon: <ShieldCheck aria-hidden />,
      separatorBefore: true,
      onSelect: () => setRetentionDialog('retention'),
    });
    if (patient.underRetention) {
      menuActions.push({
        label: retentionActionLabels.suppress,
        icon: <Eraser aria-hidden />,
        destructive: true,
        onSelect: () => setRetentionDialog('suppress'),
      });
    }
    menuActions.push({
      label: retentionActionLabels.archive,
      icon: <Archive aria-hidden />,
      destructive: true,
      onSelect: () => setRetentionDialog('archive'),
    });
  }

  const anamnesisStatus = medicalAlerts.data?.anamnesisStatus ?? null;
  function anamnesisBlock(context: 'data' | 'clinical-history') {
    if (!accessToken) return null;
    // La línea de revisión (al día / caducada, «Sin cambios hoy»): en
    // «Historia clínica» siempre; en «Datos», solo si caducó (es un aviso).
    const showReview =
      !!medicalAlerts.data &&
      anamnesisStatus !== 'MISSING' &&
      (context === 'clinical-history' || anamnesisStatus === 'EXPIRED');
    return (
      <PatientAnamnesisSection
        token={accessToken}
        patientId={patientId}
        canReview={canSeeAnamnesisInbox(role)}
        status={anamnesisStatus}
        onSend={() => setSendingAnamnesis(true)}
        onRegister={access['clinical-history'] ? registerAnamnesis : undefined}
        refreshKey={anamnesisVersion}
        reviewLine={
          showReview ? (
            <AnamnesisReviewLine
              token={accessToken}
              patientId={patientId}
              alerts={medicalAlerts.data}
              failed={false}
              onReload={medicalAlerts.reload}
              canConfirm={canConfirmAnamnesis(role)}
            />
          ) : null
        }
      />
    );
  }

  if (!accessToken) {
    return null;
  }

  return (
    <SedeNoticeOwner token={accessToken} className="mb-4">
    <div className="flex flex-1 flex-col">
      <PatientRecordHeader
        patient={loading ? null : patient}
        loading={loading}
        onEdit={() => setEditing(true)}
        editPrimary={activeTab === 'data'}
        menuActions={menuActions}
        retention={patient && !loading ? retentionChip(patient, stamp) : null}
        medicalAlerts={medicalAlerts.data}
        medicalAlertsFailed={medicalAlerts.failed}
        onRetryMedicalAlerts={medicalAlerts.reload}
        attendance={attendance.data}
        attendanceFailed={attendance.failed}
        onRetryAttendance={attendance.reload}
        membership={memberships.flag}
        fmt={sedeFormat}
        today={stamp.today()}
      />

      {loading || redirecting ? (
        // El texto ya se ve en el título de la cabecera; aquí solo queda el
        // anuncio para lectores de pantalla, que un `<h1>` no hace por sí solo.
        <p role="status" className="sr-only">
          {redirecting ? mergedPatientCopy.redirecting : copy.loading}
        </p>
      ) : error ? (
        <SectionError
          description={error}
          onRetry={() => {
            setLoading(true);
            setError(null);
            setRetryCount((c) => c + 1);
          }}
        />
      ) : patient ? (
        <div className="flex flex-col gap-6">
          {/* Las pestañas van justo después de la cabecera, en el primer
              viewport también en el móvil, y se quedan pegadas arriba al
              desplazarse (el `main` del shell es el contenedor de scroll). El
              fondo y el margen negativo tapan lo que pasa por debajo. `top`
              negativo = el padding superior del `main`: `sticky` cuenta desde
              su caja de contenido y, con `top-0`, dejaba una franja de 24/32px
              por la que asomaba el contenido. */}
          <div className="sticky -top-6 z-20 -mx-4 bg-canvas px-4 md:-top-8 md:-mx-8 md:px-8">
            <PatientDetailTabs
              activeTab={activeTab}
              onTabChange={(tab) => setParams({ tab })}
              tablistLabel={fullName(patient)}
              dataLabel={copy.tabData}
              clinicalHistoryLabel={access['clinical-history'] ? copy.tabClinicalHistory : undefined}
              odontogramLabel={access.odontogram ? copy.tabOdontogram : undefined}
              treatmentPlansLabel={access['treatment-plans'] ? copy.tabTreatmentPlans : undefined}
              accountStatementLabel={
                access['account-statement'] ? copy.tabAccountStatement : undefined
              }
              dataConsentsLabel={access['data-consents'] ? copy.tabDataConsents : undefined}
              consentsLabel={access.consents ? copy.tabConsents : undefined}
              perioLabel={access.perio ? copy.tabPerio : undefined}
              orthoLabel={access.ortho ? copy.tabOrtho : undefined}
              prescriptionsLabel={access.prescriptions ? copy.tabPrescriptions : undefined}
              certificatesLabel={access.certificates ? copy.tabCertificates : undefined}
              externalOrdersLabel={access['external-orders'] ? copy.tabExternalOrders : undefined}
              labOrdersLabel={access['lab-orders'] ? copy.tabLabOrders : undefined}
              implantsLabel={access.implants ? copy.tabImplants : undefined}
              documentsLabel={access.documents ? copy.tabDocuments : undefined}
              tasksLabel={access.tasks ? copy.tabTasks : undefined}
              accessLogLabel={access['access-log'] ? copy.tabAccessLog : undefined}
            />
          </div>

          {/* DX-099/DX-039: los diálogos del menú «⋯» viven fuera de las
              pestañas: se abren igual desde cualquiera. */}
          <AnamnesisSendDialog
            open={sendingAnamnesis}
            onOpenChange={setSendingAnamnesis}
            token={accessToken}
            patientId={patientId}
            onCreated={() => setAnamnesisVersion((v) => v + 1)}
          />
          {patient && imagingAction && imagingExportOpen ? (
            <ImagingExportDialog
              open={imagingExportOpen}
              onOpenChange={setImagingExportOpen}
              token={accessToken}
              patientId={patientId}
              patientCode={patient.patientCode}
            />
          ) : null}
          {patient && accessAction && sharingAccess ? (
            <PatientAccessDialog
              open={sharingAccess}
              onOpenChange={setSharingAccess}
              token={accessToken}
              patientId={patientId}
              onEditPatient={() => setEditing(true)}
            />
          ) : null}
          {isAdmin ? (
            <PatientRetentionDialogs
              patient={patient}
              token={accessToken}
              dialog={retentionDialog}
              onDialogChange={setRetentionDialog}
              onUpdated={(next) => setPatient((prev) => replacePatientKeepingDerived(prev, next))}
              onArchived={() => router.push('/patients')}
            />
          ) : null}

          <TabPanel
            tab="data"
            activeTab={activeTab}
            register={registerPanel}
            className="flex flex-col gap-6"
          >
            {/* DX-099/DX-247: «Sin anamnesis» como UN aviso con sus dos
                salidas, y el estado de los enlaces enviados. */}
            {/* DX-342: cumplió la mayoría de edad con un responsable de cuando
                era menor: sus avisos esperan la revisión de recepción o ADMIN. */}
            <MajorityReviewBanner
              key={`majority-${patientId}`}
              token={accessToken}
              patient={{ id: patient.id, fullName: fullName(patient) }}
              canReview={canReviewMajority(role)}
              stamp={stamp}
            />
            {/* DX-266-bis: lo que llegó tarde a una ficha fusionada con esta
                (solo ADMIN, que es quien fusiona). Al pasarlo, la ficha se
                vuelve a leer entera. */}
            {isAdmin ? (
              <MergeLeftoversBanner
                key={`merge-leftovers-${patientId}`}
                token={accessToken}
                patientId={patientId}
                stamp={stamp}
                onMoved={() => setRetryCount((c) => c + 1)}
              />
            ) : null}
            {anamnesisBlock('data')}
            <PatientDataPanel patient={patient} docTypeNames={docTypeNames} stamp={stamp} />
            {/* DX-172: cómo nos conoció, quién lo recomendó y a quién ha recomendado
                (trozo aparte; se relee tras «Editar»). */}
            <PatientAcquisitionSection
              key={`acquisition-${patient.updatedAt}`}
              token={accessToken}
              patientId={patientId}
              stamp={stamp}
            />
            {/* DX-128: canal de los recordatorios, móvil, opt-in y baja. Lo ven
                todos; lo cambian recepción y ADMIN. */}
            <PatientCommunicationSection
              // Se relee si la ficha cambia (p. ej. el teléfono en «Editar»).
              key={patient.updatedAt}
              token={accessToken}
              patientId={patientId}
              canEdit={canEditCommunication(getTokenRole(accessToken))}
              // Sin tocar `updatedAt`: la sección no se vuelve a montar.
              onChanged={(c) =>
                setPatient((prev) => (prev ? withCommunication(prev, c) : prev))
              }
            />
            {/* DX-015: cada cuánto vuelve y a quién se ha llamado. Lo ven todos;
                lo fija el clínico y los contactos los registra el mostrador. */}
            <PatientRecallSection
              key={`recall-${patientId}`}
              token={accessToken}
              patient={{ id: patient.id, fullName: fullName(patient) }}
              canSet={canSetRecall(getTokenRole(accessToken))}
              canContact={canManageRecall(getTokenRole(accessToken))}
            />
            {/* DX-203: quién paga y quién recibe los avisos, y de quién es
                responsable. Lo gestionan los 4 roles. */}
            <PatientResponsiblePartiesSection
              key={`responsibles-${patientId}`}
              token={accessToken}
              patientId={patientId}
              patientName={fullName(patient)}
            />
            {/* DX-153: pagador, plan y n.º de afiliado. Lo gestionan los 4
                roles; la cabecera se refresca vía `onChanged`. */}
            <PatientCoverageSection
              key={`coverage-${patientId}`}
              token={accessToken}
              patientId={patientId}
              onChanged={onCoverageChanged}
            />
            {/* DX-105: convenio con el que se presupuesta; chip en la cabecera
                vía `onChanged`. */}
            <PatientAgreementSection
              key={`agreement-${patientId}`}
              token={accessToken}
              patientId={patientId}
              onChanged={onAgreementChanged}
              role={getTokenRole(accessToken)}
            />
            {/* DX-206: plan de la clínica (socio): alta, baja, cuotas y lo que
                le queda incluido. */}
            <PatientMembershipSection
              key={`membership-${patientId}`}
              token={accessToken}
              patientId={patientId}
              role={role}
              memberships={memberships}
              onMoneyChanged={onMoneyChanged}
              accountHref={access['account-statement'] ? `${pathname}?tab=account-statement` : null}
            />
            {/* DX-039: retención (lo ven todos); los controles de ADMIN
                están en el menú «⋯» de la cabecera. */}
            <PatientRetentionSection patient={patient} stamp={stamp} />
          </TabPanel>

          <PatientEditModal
            open={editing}
            patient={patient}
            token={accessToken}
            docTypeNames={docTypeNames}
            onOpenChange={setEditing}
            // PATCH no trae la marca de saldo (DX-150) ni los resúmenes de cobertura
            // (DX-153) y convenio (DX-105): se conservan los leídos.
            onSaved={(updated) => setPatient((prev) => replacePatientKeepingDerived(prev, updated))}
          />

          {access['clinical-history'] ? (
            <TabPanel
              tab="clinical-history"
              activeTab={activeTab}
              register={registerPanel}
              className="flex flex-col gap-8"
            >
              <div className="flex flex-col gap-3">
                {anamnesisBlock('clinical-history')}
                {/* Las alertas con su detalle (alérgeno, semanas de embarazo):
                    la cabecera ya las lleva como chips en todas las pestañas.
                    «Sin anamnesis» ya lo dice el aviso de arriba. */}
                <ClinicalAlertBanner
                  key={medicalAlerts.version}
                  token={accessToken}
                  patientId={patientId}
                  hideNoHistory
                />
              </div>
              {/* Orden de trabajo: lo que el odontólogo viene a hacer (evolución)
                  primero; la anamnesis vigente como resumen y su formulario detrás
                  de «Actualizar anamnesis» (crea una versión nueva). */}
              <ClinicalEntriesList token={accessToken} patientId={patientId} heading={copy.entriesHeading} />
              <section className="flex flex-col gap-3">
                <h2 className="t-title text-ink">{copy.postOpHeading}</h2>
                <PatientPostOpDeliveries token={accessToken} patientId={patientId} />
              </section>
              {/* DX-192: lo esterilizado que se usó en sus citas (recepción no lo lee). */}
              {canUseSterilization(getTokenRole(accessToken)) ? (
                <PatientPackageUses token={accessToken} patientId={patientId} />
              ) : null}
              <MedicalHistoryPanel
                token={accessToken}
                patientId={patientId}
                headingId={ANAMNESIS_HEADING_ID}
                onSaved={medicalAlerts.reload}
              />
              {/* DX-456: copia de la historia clínica por período y secciones. */}
              <ClinicalRecordCopiesSection token={accessToken} patientId={patientId} />
            </TabPanel>
          ) : null}

          {access.odontogram ? (
            <TabPanel
              tab="odontogram"
              activeTab={activeTab}
              register={registerPanel}
              className="flex flex-col gap-4"
            >
              {/* El diente seleccionado se siembra desde `?tooth=` (así funciona
                «Ver en el odontograma» desde el plan) y se devuelve a la URL en
                cada selección, para que recargar o compartir el enlace vuelva
                al mismo diente. */}
              <OdontogramTab
                token={accessToken}
                patientId={patientId}
                initialTooth={focusedTooth}
                onToothChange={(tooth) => setParams({ tooth })}
                planHref={(tooth) => `${pathname}?tab=treatment-plans&tooth=${tooth}`}
                implantHref={
                  canRegisterImplants(getTokenRole(accessToken))
                    ? (tooth) => `${pathname}?tab=implants&registerTooth=${tooth}`
                    : undefined
                }
                // DX-151: los documentos (radiografías, fotos) de ese diente.
                documentsHref={
                  access.documents
                    ? (tooth) => `${pathname}?tab=documents&tooth=${tooth}&from=tooth`
                    : undefined
                }
              />
            </TabPanel>
          ) : null}

          {access.perio ? (
            <TabPanel tab="perio" activeTab={activeTab} register={registerPanel}>
              <PerioTab token={accessToken} patientId={patientId} />
            </TabPanel>
          ) : null}

          {access['treatment-plans'] ? (
            <TabPanel
              tab="treatment-plans"
              activeTab={activeTab}
              register={registerPanel}
              className="flex flex-col gap-4"
            >
              {/* Mismo puente en sentido contrario: el diente de `?tooth=` llega
                resaltado en la tabla de ítems y presembrado en «Agregar ítem»,
                y cada fila puede volver al odontograma con ese diente. */}
              <TreatmentPlansTab
                token={accessToken}
                patientId={patientId}
                focusedTooth={focusedTooth}
                initialPlanId={searchParams.get('planId')}
                // DX-560: «Elegir esta opción» en «Presentar» vuelve con la aceptación abierta.
                initialAccept={searchParams.get(ACCEPT_PARAM) === '1'}
                onInitialAcceptHandled={clearAcceptParam}
                odontogramHref={(tooth) => `${pathname}?tab=odontogram&tooth=${tooth}`}
                // DX-191: desde el ítem que se ejecuta, «Registrar implante»
                // con el diente y el ítem del plan puestos.
                implantHref={
                  access.implants && canRegisterImplants(getTokenRole(accessToken))
                    ? (item) =>
                        `${pathname}?tab=implants&registerTooth=${item.toothNumber}&planItem=${item.id}`
                    : undefined
                }
                // DX-017: «Orden de laboratorio» desde el ítem, con el diente y
                // la prestación precargados en la sección «Laboratorio».
                labOrderHref={
                  access['lab-orders'] && canWriteLabOrders(getTokenRole(accessToken))
                    ? (item) => `${pathname}?tab=lab-orders&labOrderPlanItem=${item.id}`
                    : undefined
                }
              />
            </TabPanel>
          ) : null}

          {/* DX-190: caso de ortodoncia. `orthoVisitAppointment` llega del
              «Registrar control» de la agenda y abre el control desde la cita;
              al cerrarlo se limpia de la URL. */}
          {access.ortho && orthoSettings.status === 'ready' ? (
            <TabPanel tab="ortho" activeTab={activeTab} register={registerPanel}>
              <OrthoTab
                token={accessToken}
                patientId={patientId}
                wireGauges={orthoSettings.settings.wireGauges}
                visitAppointmentId={searchParams.get('orthoVisitAppointment')}
                onShortcutConsumed={() => setParams({ orthoVisitAppointment: null })}
              />
            </TabPanel>
          ) : null}

          {access['account-statement'] ? (
            <TabPanel tab="account-statement" activeTab={activeTab} register={registerPanel}>
              <div className="flex flex-col gap-8">
                <AccountStatementView token={accessToken} patientId={patientId} onChanged={onMoneyChanged} />
                {/* DX-203: si es pagador principal de otros pacientes. */}
                <FamilyAccountStatementSection
                  token={accessToken}
                  patientId={patientId}
                  refreshKey={moneyVersion}
                />
                {/* DX-150: bloque «Cobranza» (ADMIN y RECEPTION). */}
                {canManageCollections(getTokenRole(accessToken)) && patient ? (
                  <PatientCollectionsSection
                    token={accessToken}
                    patient={{ id: patient.id, fullName: fullName(patient) }}
                    debtCurrencies={(patient.balance?.amounts ?? []).map((a) => a.currency)}
                    refreshKey={moneyVersion}
                  />
                ) : null}
              </div>
            </TabPanel>
          ) : null}

          {access['data-consents'] ? (
            <TabPanel tab="data-consents" activeTab={activeTab} register={registerPanel}>
              <DataConsentsTab token={accessToken} patientId={patientId} />
            </TabPanel>
          ) : null}
          {access.consents ? (
            <TabPanel tab="consents" activeTab={activeTab} register={registerPanel}>
              <PatientConsentsTab
                token={accessToken}
                patientId={patientId}
                role={getTokenRole(accessToken)}
                userId={getTokenUserId(accessToken)}
              />
            </TabPanel>
          ) : null}
          {access.prescriptions ? (
            <TabPanel tab="prescriptions" activeTab={activeTab} register={registerPanel}>
              <PatientPrescriptionsTab token={accessToken} patientId={patientId} />
            </TabPanel>
          ) : null}
          {/* DX-306: justificantes de asistencia y certificados de reposo. */}
          {access.certificates ? (
            <TabPanel tab="certificates" activeTab={activeTab} register={registerPanel}>
              <PatientCertificatesTab token={accessToken} patientId={patientId} />
            </TabPanel>
          ) : null}
          {/* DX-572: órdenes de estudios y referencias a especialistas externos. */}
          {access['external-orders'] ? (
            <TabPanel tab="external-orders" activeTab={activeTab} register={registerPanel}>
              <PatientExternalOrdersTab token={accessToken} patientId={patientId} />
            </TabPanel>
          ) : null}
          {/* DX-017: trabajos del laboratorio dental. `labOrderPlanItem` llega
              de «Orden de laboratorio» en el ítem del plan y abre «Nueva
              orden» desde él; al cerrar el formulario se limpia de la URL. */}
          {access['lab-orders'] ? (
            <TabPanel tab="lab-orders" activeTab={activeTab} register={registerPanel}>
              <PatientLabOrdersTab
                token={accessToken}
                patientId={patientId}
                planItemId={searchParams.get('labOrderPlanItem')}
                onShortcutConsumed={() => setParams({ labOrderPlanItem: null })}
              />
            </TabPanel>
          ) : null}
          {/* DX-191: implantes por diente y tarjeta imprimible. `registerTooth`
              (y `planItem`) llegan del acceso directo del odontograma o del
              plan y abren «Registrar implante» con el diente puesto; al cerrar
              el formulario se limpian de la URL. */}
          {access.implants ? (
            <TabPanel tab="implants" activeTab={activeTab} register={registerPanel}>
              <PatientImplantsTab
                token={accessToken}
                patientId={patientId}
                registerTooth={searchParams.get('registerTooth')}
                registerPlanItemId={searchParams.get('planItem')}
                onShortcutConsumed={() => setParams({ registerTooth: null, planItem: null })}
              />
            </TabPanel>
          ) : null}
          {/* DX-151: documentos del paciente. `?tooth=` llega como filtro
              inicial por diente; solo si se llegó con «Documentos del diente»
              (`from=tooth`) los archivos nuevos traen ese diente puesto. */}
          {access.documents ? (
            <TabPanel
              tab="documents"
              activeTab={activeTab}
              register={registerPanel}
              keepMounted={documentsPending}
            >
              <PatientDocumentsTab
                token={accessToken}
                patientId={patientId}
                initialTooth={focusedTooth}
                tagUploadsWithTooth={searchParams.get('from') === 'tooth'}
                onPendingChange={setDocumentsPending}
              />
            </TabPanel>
          ) : null}
          {/* DX-201: tareas internas del paciente (su trozo, al abrir la pestaña). */}
          {access.tasks ? (
            <TabPanel tab="tasks" activeTab={activeTab} register={registerPanel}>
              <PatientTasksTab token={accessToken} patient={{ id: patient.id, fullName: fullName(patient) }} />
            </TabPanel>
          ) : null}
          {/* Quién vio o cambió esta ficha (DX-009): solo ADMIN. */}
          {access['access-log'] ? (
            <TabPanel tab="access-log" activeTab={activeTab} register={registerPanel}>
              <AuditLogView token={accessToken} patientId={patientId} />
            </TabPanel>
          ) : null}
        </div>
      ) : null}
    </div>
    </SedeNoticeOwner>
  );
}
