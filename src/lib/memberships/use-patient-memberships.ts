'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { MembershipFlag } from './membership-flag';
import { currentMembership, listPatientMemberships, type PatientMembership } from './memberships-api';

export interface PatientMembershipsState {
  /** `null` mientras no se han leído nunca. */
  data: PatientMembership[] | null;
  error: string | null;
  reload: () => void;
  /** La marca de la cabecera; `null` si no es socio o no se sabe. */
  flag: MembershipFlag | null;
}

const LOAD_ERROR = 'No pudimos cargar el plan de la clínica del paciente.';

/** Las altas del paciente (DX-206): una lectura para la cabecera y para su bloque. */
export function usePatientMemberships(token: string | null, patientId: string): PatientMembershipsState {
  const [state, setState] = useState<{ key: string; data: PatientMembership[] | null; error: string | null } | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    listPatientMemberships(token, patientId)
      .then((data) => {
        if (!cancelled) setState({ key: patientId, data, error: null });
      })
      .catch((err: unknown) => {
        // La relectura que falla lo dice, pero no borra lo que ya se veía.
        if (!cancelled)
          setState((prev) => ({
            key: patientId,
            data: prev?.key === patientId ? prev.data : null,
            error: apiErrorMessage(err, LOAD_ERROR),
          }));
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, version]);

  // Al pasar a otra ficha, lo del paciente anterior no se enseña ni un instante.
  const own = state?.key === patientId ? state : null;
  const current = currentMembership(own?.data ?? null);
  return {
    data: own?.data ?? null,
    error: own?.error ?? null,
    reload,
    flag:
      current && current.status !== 'ENDED' ? { planName: current.planName, status: current.status } : null,
  };
}
