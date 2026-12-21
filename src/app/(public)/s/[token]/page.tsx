import type { Metadata } from 'next';
import { PublicSurveyView } from '@/components/satisfaction-surveys/public-survey-view';

// Página PÚBLICA de la encuesta de satisfacción (DX-171), fuera de `(app)`:
// sin sesión ni shell. La clínica sale del host (el cliente HTTP manda
// `X-Tenant-Host`). La ruta es corta porque viaja en un WhatsApp.
export const metadata: Metadata = {
  title: 'Encuesta de satisfacción',
  // El token viaja en la URL: que no se indexe ni salga en el Referer (el
  // enlace de reseña lleva a un dominio de terceros).
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// `params` es una Promise en esta versión de Next.
export default async function SatisfactionSurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicSurveyView linkToken={token} />;
}
