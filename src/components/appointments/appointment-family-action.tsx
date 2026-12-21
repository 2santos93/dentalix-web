'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { listFamilyMembers } from '@/lib/appointments/family-block-api';
import { Button } from '@/components/ui/button';

export const appointmentFamilyActionCopy = {
  label: 'Agendar también a…',
};

/**
 * DX-563: «Agendar también a…» en el panel de una cita pendiente. Solo si el
 * paciente tiene familia registrada; si no carga, el botón no aparece (la
 * ficha del paciente lo ofrece igual). El diálogo lo abre la agenda, con el
 * panel ya cerrado: dos capas modales a la vez se pelean el foco.
 */
export function AppointmentFamilyAction({
  token,
  patientId,
  onOpen,
}: {
  token: string;
  patientId: string;
  onOpen: () => void;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let cancelled = false;
    listFamilyMembers(token, patientId).then(
      (members) => {
        if (!cancelled) setShow(members.length > 0);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [token, patientId]);

  if (!show) return null;
  return (
    <Button type="button" variant="secondary" className="w-full sm:w-auto sm:self-start" onClick={onOpen}>
      <Users aria-hidden />
      {appointmentFamilyActionCopy.label}
    </Button>
  );
}
