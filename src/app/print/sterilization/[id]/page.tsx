'use client';
import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/auth/auth-store';
import { useSessionBootstrap } from '@/lib/auth/use-session-bootstrap';
import { getTokenRole } from '@/lib/auth/token-role';
import { canUseSterilization } from '@/lib/sterilization/sterilization-api';
import { LoadLabelPrintView } from '@/components/sterilization/load-label-print-view';

const copy = {
  checkingSession: 'Verificando sesión…',
};

/**
 * La etiqueta imprimible de una carga de autoclave (DX-192): fuera del grupo
 * `(app)`, como el resto de documentos. Hoja normal (sin impresora térmica):
 * varias copias por hoja, una por paquete, para recortar y pegar.
 */
export default function SterilizationLabelPrintPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);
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

  return (
    <LoadLabelPrintView
      token={accessToken}
      loadId={params.id}
      allowed={canUseSterilization(getTokenRole(accessToken))}
    />
  );
}
