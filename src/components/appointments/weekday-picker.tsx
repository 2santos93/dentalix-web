'use client';
import * as React from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { WEEKDAY_LABELS } from '@/lib/locations/schedule-api';

/** Lunes primero, como la semana de la agenda (0 = domingo). */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

interface WeekdayPickerProps {
  id: string;
  legend: string;
  hint?: string;
  value: number[];
  onChange: (next: number[]) => void;
  invalid?: boolean;
}

/**
 * DX-471: días de la semana de un reservado recurrente. Casillas nativas (Tab
 * y Espacio), con el nombre completo del día como etiqueta y en rejilla para
 * que quepan a 390 px.
 */
export function WeekdayPicker({ id, legend, hint, value, onChange, invalid = false }: WeekdayPickerProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <fieldset id={id} className="sm:col-span-2" aria-describedby={hintId} aria-invalid={invalid || undefined}>
      <legend className="mb-1.5 text-sm font-medium text-ink">{legend}</legend>
      {hint ? (
        <p id={hintId} className="mb-2 text-xs text-muted">
          {hint}
        </p>
      ) : null}
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        {WEEK_ORDER.map((weekday) => (
          <li key={weekday}>
            <Checkbox
              checked={value.includes(weekday)}
              label={WEEKDAY_LABELS[weekday]}
              onChange={(e) =>
                onChange(
                  e.target.checked ? [...value, weekday].sort((a, b) => a - b) : value.filter((d) => d !== weekday),
                )
              }
            />
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
