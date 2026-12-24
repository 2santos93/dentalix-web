'use client';
import dynamic from 'next/dynamic';
import { SectionSkeleton } from '@/components/shared/async-section';

/*
 * DX-117 (FE-021): lo que la ficha del paciente NO necesita para pintar su
 * pestaña por defecto («Datos») llega en su propio trozo de JS, al abrir la
 * pestaña que lo usa. Antes todo iba en la primera carga de `/patients/[id]`
 * (164 KB gzip en la auditoría 2026-10-19).
 *
 * - Pestañas: cada panel (`PatientTabPanel`) solo monta su contenido cuando
 *   está activo, así que su trozo se pide al abrir la pestaña (o en la
 *   primera carga, si la URL ya trae `?tab=`). Mientras llega se pinta el
 *   esqueleto neutro de `AsyncSection`, el mismo que ve la pestaña mientras
 *   pide sus datos: no hay un segundo «salto» de geometría.
 * - Diálogos del menú «⋯» y «Editar»: siempre montados (cerrados), así que su
 *   trozo se pide justo después de pintar la ficha, fuera de la primera carga.
 *   Sin `loading`: cerrados no pintan nada.
 *
 * `ssr: false` como en el resto de la app (`clinical-entries-list`): la página
 * es `'use client'`, cuelga de `useSearchParams` bajo `Suspense` y no pinta
 * nada antes de tener sesión, así que en el servidor no había HTML que
 * perder. Las opciones van escritas en cada llamada: `next/dynamic` necesita
 * un objeto literal para generar su carga.
 */

// «Historia clínica». DX-202-ter: `MedicalHistoryPanel` también entra aquí.
// «Registrar en Historia clínica» enfoca su título (`ANAMNESIS_HEADING_ID`):
// la página deja el foco en el panel de la pestaña mientras llega el trozo y
// lo pasa al título en cuanto aparece (`focusWhenMounted` en la página).
export const MedicalHistoryPanel = dynamic(
  () => import('@/components/patients/medical-history-panel').then((m) => m.MedicalHistoryPanel),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const ClinicalEntriesList = dynamic(
  () => import('@/components/patients/clinical-entries-list').then((m) => m.ClinicalEntriesList),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
// DX-456: la copia de la historia clínica (listado y, al abrirlo, su diálogo).
export const ClinicalRecordCopiesSection = dynamic(
  () => import('@/components/patients/clinical-record-copies-section').then((m) => m.ClinicalRecordCopiesSection),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const PatientPostOpDeliveries = dynamic(
  () => import('@/components/postop/patient-postop-deliveries').then((m) => m.PatientPostOpDeliveries),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
// DX-192: paquetes esterilizados usados en las citas del paciente.
export const PatientPackageUses = dynamic(
  () => import('@/components/sterilization/patient-package-uses').then((m) => m.PatientPackageUses),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const ClinicalAlertBanner = dynamic(
  () => import('@/components/patients/clinical-alert-banner').then((m) => m.ClinicalAlertBanner),
  { ssr: false },
);

// DX-266-bis: lo que quedó en una ficha fusionada con esta (solo ADMIN; casi
// siempre no pinta nada, así que no pesa en la primera carga).
export const MergeLeftoversBanner = dynamic(
  () => import('@/components/patients/merge-leftovers-banner').then((m) => m.MergeLeftoversBanner),
  { ssr: false },
);

// DX-172: «Origen» de la pestaña Datos (su única petición sale al montarse).
export const PatientAcquisitionSection = dynamic(
  () => import('@/components/patients/patient-acquisition-section').then((m) => m.PatientAcquisitionSection),
  { ssr: false },
);

// «Convenio» de la pestaña Datos (DX-105): bajo demanda desde DX-206, por el presupuesto de la ficha.
export const PatientAgreementSection = dynamic(
  () => import('@/components/patients/patient-agreement-section').then((m) => m.PatientAgreementSection),
  { ssr: false, loading: () => <SectionSkeleton /> },
);

// DX-206: «Plan de la clínica» de la pestaña Datos.
export const PatientMembershipSection = dynamic(
  () => import('@/components/memberships/patient-membership-section').then((m) => m.PatientMembershipSection),
  { ssr: false, loading: () => <SectionSkeleton /> },
);

// Odontograma, periodontograma y plan de tratamiento.
export const OdontogramTab = dynamic(
  () => import('@/components/odontogram/odontogram-tab').then((m) => m.OdontogramTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const PerioTab = dynamic(() => import('@/components/perio/perio-tab').then((m) => m.PerioTab), {
  ssr: false,
  loading: () => <SectionSkeleton />,
});
// DX-190: «Ortodoncia» (sus diálogos llegan en trozos aparte, al abrirlos).
export const OrthoTab = dynamic(() => import('@/components/ortho/ortho-tab').then((m) => m.OrthoTab), {
  ssr: false,
  loading: () => <SectionSkeleton />,
});
export const TreatmentPlansTab = dynamic(
  () => import('@/components/treatment-plans/treatment-plans-tab').then((m) => m.TreatmentPlansTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);

// Estado de cuenta, grupo familiar y cobranza.
export const AccountStatementView = dynamic(
  () => import('@/components/account-statement/account-statement-view').then((m) => m.AccountStatementView),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const FamilyAccountStatementSection = dynamic(
  () =>
    import('@/components/account-statement/family-account-statement-section').then(
      (m) => m.FamilyAccountStatementSection,
    ),
  { ssr: false },
);
export const PatientCollectionsSection = dynamic(
  () => import('@/components/collections/patient-collections-section').then((m) => m.PatientCollectionsSection),
  { ssr: false },
);

// Autorizaciones, consentimientos con firma, recetas, implantes, documentos y accesos.
export const DataConsentsTab = dynamic(
  () => import('@/components/data-consents/data-consents-tab').then((m) => m.DataConsentsTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const PatientConsentsTab = dynamic(
  () => import('@/components/consents/patient-consents-tab').then((m) => m.PatientConsentsTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const PatientPrescriptionsTab = dynamic(
  () => import('@/components/prescriptions/patient-prescriptions-tab').then((m) => m.PatientPrescriptionsTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const PatientCertificatesTab = dynamic(
  () => import('@/components/certificates/patient-certificates-tab').then((m) => m.PatientCertificatesTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
// DX-572: órdenes de estudios y referencias externas (sus diálogos llegan
// aparte, al abrirse, desde la propia pestaña).
export const PatientExternalOrdersTab = dynamic(
  () => import('@/components/external-orders/patient-external-orders-tab').then((m) => m.PatientExternalOrdersTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const PatientImplantsTab = dynamic(
  () => import('@/components/implants/patient-implants-tab').then((m) => m.PatientImplantsTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const PatientDocumentsTab = dynamic(
  () => import('@/components/patient-documents/patient-documents-tab').then((m) => m.PatientDocumentsTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
// DX-201: «Tareas» del paciente (lista, detalle y «Nueva tarea»), al abrir la pestaña.
export const PatientTasksTab = dynamic(
  () => import('@/components/tasks/patient-tasks-tab').then((m) => m.PatientTasksTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);
export const AuditLogView = dynamic(() => import('@/components/audit/audit-log-view').then((m) => m.AuditLogView), {
  ssr: false,
  loading: () => <SectionSkeleton />,
});
// DX-017: «Laboratorio» (sus diálogos llegan en trozos aparte, al abrirlos).
export const PatientLabOrdersTab = dynamic(
  () => import('@/components/lab-orders/patient-lab-orders-tab').then((m) => m.PatientLabOrdersTab),
  { ssr: false, loading: () => <SectionSkeleton /> },
);

// Diálogos (cerrados al pintar la ficha).
export const PatientEditModal = dynamic(
  () => import('@/components/patients/patient-edit-modal').then((m) => m.PatientEditModal),
  { ssr: false },
);
// DX-202-bis: solo se abre desde el menú «⋯» (roles clínicos).
export const ImagingExportDialog = dynamic(
  () => import('@/components/patients/imaging-export-dialog').then((m) => m.ImagingExportDialog),
  { ssr: false },
);
export const AnamnesisSendDialog = dynamic(
  () => import('@/components/anamnesis/anamnesis-send-dialog').then((m) => m.AnamnesisSendDialog),
  { ssr: false },
);
// DX-202-ter: retención, supresión y archivo (solo ADMIN, desde el menú «⋯»).
export const PatientRetentionDialogs = dynamic(
  () => import('@/components/patients/patient-retention-dialogs').then((m) => m.PatientRetentionDialogs),
  { ssr: false },
);
// DX-101: «Compartir con el paciente» (ADMIN y recepción, desde el menú «⋯»).
// Se monta solo al abrirlo: su trozo no entra en la primera carga de la ficha.
export const PatientAccessDialog = dynamic(
  () => import('@/components/patient-access/patient-access-dialog').then((m) => m.PatientAccessDialog),
  { ssr: false },
);
