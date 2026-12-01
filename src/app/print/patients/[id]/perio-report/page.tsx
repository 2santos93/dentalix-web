'use client';
import { Suspense, useEffect } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAuthStore } from '@/lib/auth/auth-store';
import { useSessionBootstrap } from '@/lib/auth/use-session-bootstrap';
import { PerioReportPrintView } from '@/components/perio/perio-report-print-view';

const copy = {
  checkingSession: 'Verificando sesión…',
};

/**
 * Informe del periodontograma para el paciente (DX-066): `?exam=<id>` de un
 * examen FINAL. Fuera del grupo `(app)` como la receta: sin raíl ni pestañas,
 * solo el documento A4. Lo abren los roles clínicos (los del periodontograma).
 */
export default function PerioReportPrintPage() {
  return (
    <Suspense fallback={null}>
      <PerioReportPrintRoute />
    </Suspense>
  );
}

function PerioReportPrintRoute() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);
  // Pestaña nueva: la sesión se recupera de la cookie HttpOnly (DX-062).
  useSessionBootstrap();

  useEffect(() => {
    if (hasHydrated && !accessToken) router.replace('/login');
  }, [accessToken, hasHydrated, router]);

  if (!hasHydrated) {
    return (
      <p role="status" className="px-4 py-8 text-center text-sm text-muted">
        {copy.checkingSession}
      </p>
    );
  }
  if (!accessToken) return null;

  return <PerioReportPrintView token={accessToken} patientId={params.id} examId={searchParams.get('exam') ?? ''} />;
}
