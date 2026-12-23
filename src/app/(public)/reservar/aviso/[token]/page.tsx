import type { Metadata } from 'next';
import { PublicBookingView } from '@/components/online-booking/public-booking-view';

// Página PÚBLICA (DX-391): el enlace del aviso de recall. Es la reserva online
// con la sede y el tipo de cita ya elegidos y el paciente identificado por el
// enlace. Sin caché ni Referer (también en la respuesta, `/reservar` de `proxy.ts`).
export const metadata: Metadata = {
  title: 'Reserva tu cita',
  // El token viaja en la URL: que no se indexe ni salga en el Referer.
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function RecallBookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicBookingView recallToken={token} />;
}
