'use client';
import dynamic from 'next/dynamic';
import { useCallback } from 'react';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { sedeCivilDate } from '@/lib/format/sede-number';
import {
  getPatientDocumentUrl,
  isImageDocument,
  PATIENT_DOCUMENT_CATEGORY_LABELS,
  type PatientDocument,
} from '@/lib/patient-documents/patient-documents-api';
import { SignedFileViewerDialog } from '@/components/shared/signed-file-viewer-dialog';

// DX-008-bis: el visor de imágenes, solo al abrir una.
const ImageViewerDialog = dynamic(
  () => import('@/components/image-viewer/image-viewer-dialog').then((m) => m.ImageViewerDialog),
  { ssr: false },
);

interface DocumentViewerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  document: PatientDocument;
  /** Formato de la sede para la fecha de la imagen. */
  fmt: RegionalFormat | null;
}

/**
 * Visor de un documento de la ficha (DX-151). Una imagen se abre en el visor con
 * zoom y comparación (DX-008-bis); un PDF, en el de ficheros. El padre lo monta
 * con `key`.
 */
export function DocumentViewerDialog({ open, onOpenChange, token, document, fmt }: DocumentViewerDialogProps) {
  const { patientId, id } = document;
  const loadUrl = useCallback(() => getPatientDocumentUrl(token, patientId, id, 'inline'), [token, patientId, id]);
  if (isImageDocument(document)) {
    const category = PATIENT_DOCUMENT_CATEGORY_LABELS[document.category];
    return (
      <ImageViewerDialog
        open={open}
        onOpenChange={onOpenChange}
        token={token}
        patientId={patientId}
        image={{
          documentId: id,
          title: document.originalName,
          caption: document.clinicalDate ? `${sedeCivilDate(document.clinicalDate, fmt)} · ${category}` : category,
        }}
        fmt={fmt}
      />
    );
  }
  return (
    <SignedFileViewerDialog
      open={open}
      onOpenChange={onOpenChange}
      name={document.originalName}
      description={PATIENT_DOCUMENT_CATEGORY_LABELS[document.category]}
      image={false}
      loadUrl={loadUrl}
    />
  );
}
