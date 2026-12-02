import { createTransport, type Transport } from '@sentry/core';

/**
 * DX-087 (solo tests): transporte falso del servicio de errores. Guarda el
 * sobre (envelope) que habría salido, ya pasado por `beforeSend`, en vez de
 * mandarlo: nunca se habla con un servicio real.
 */
export const TEST_DSN = 'http://publickey@127.0.0.1:9/42';

export function captureTransport() {
  const raw: string[] = [];
  const transport = (options: Parameters<typeof createTransport>[0]): Transport =>
    createTransport(options, (request) => {
      raw.push(typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body));
      return Promise.resolve({ statusCode: 200 });
    });
  const events = (): Record<string, unknown>[] =>
    raw.flatMap((envelope) => {
      const lines = envelope.split('\n').filter(Boolean);
      const out: Record<string, unknown>[] = [];
      for (let i = 1; i + 1 < lines.length; i += 2) {
        if ((JSON.parse(lines[i]) as { type: string }).type === 'event') {
          out.push(JSON.parse(lines[i + 1]) as Record<string, unknown>);
        }
      }
      return out;
    });
  return { raw, transport, events };
}
