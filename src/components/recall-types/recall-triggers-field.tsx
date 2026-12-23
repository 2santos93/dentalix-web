'use client';
import * as React from 'react';
import type { RecallTypeTrigger } from '@/lib/recall/recall-api';
import { CatalogProceduresField, catalogProceduresCopy } from '@/components/shared/catalog-procedures-field';

export const recallTriggersCopy = {
  ...catalogProceduresCopy,
  legend: 'Procedimientos que lo reinician',
  hint: 'Al marcar realizado uno de estos, el plazo vuelve a contar desde ese día.',
};

/** DX-015-bis (D12): los procedimientos del catálogo que reinician un tipo de recall. */
export function RecallTriggersField(props: {
  token: string;
  /** Los disparadores que el tipo tiene hoy (con su código y nombre). */
  current: readonly RecallTypeTrigger[];
  value: readonly string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <CatalogProceduresField
      id="rt-triggers"
      legend={recallTriggersCopy.legend}
      hint={recallTriggersCopy.hint}
      {...props}
    />
  );
}
