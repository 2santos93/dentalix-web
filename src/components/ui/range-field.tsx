'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

export interface RangeFieldProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  className?: string;
}

/** Un valor continuo que se ajusta a ojo (brillo, contraste): `range` nativo con su etiqueta. */
export function RangeField({ id, label, value, min, max, step, onValueChange, className }: RangeFieldProps) {
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      <label htmlFor={id} className="shrink-0 text-sm text-ink">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onValueChange(Number(e.target.value))}
        className="h-8 w-full min-w-24 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text pointer-coarse:h-11"
      />
    </div>
  );
}
