'use client';
import { useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Input } from '@/components/ui/input';

const copy = {
  onceTitle: 'Cópialo ahora: no se podrá volver a ver',
  copied: 'Copiado.',
  copyFailed: 'No pudimos copiarlo: selecciónalo y cópialo a mano.',
};

/** Una clave o un secreto recién creado: se ve una sola vez (DX-578). */
export function SecretOnce({ label, value, hint, copyLabel }: { label: string; value: string; hint: string; copyLabel: string }) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      inputRef.current?.select();
      setState('failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Callout tone="warning" title={copy.onceTitle}>
        {hint}
      </Callout>
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="t-label text-ink">
          {label}
        </label>
        <Input
          id={inputId}
          ref={inputRef}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className="font-mono text-xs"
          data-testid="integration-secret"
        />
        <Button type="button" variant="secondary" onClick={() => void handleCopy()} className="w-full sm:w-auto sm:self-start">
          {state === 'copied' ? <Check aria-hidden /> : <Copy aria-hidden />} {copyLabel}
        </Button>
        <p role="status" aria-live="polite" className="text-xs text-muted empty:hidden">
          {state === 'copied' ? copy.copied : state === 'failed' ? copy.copyFailed : ''}
        </p>
      </div>
    </div>
  );
}
