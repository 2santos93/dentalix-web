import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PatientRecordHeader } from './patient-record-header';
import type { Patient } from '@/lib/patients/patients-api';
import { retentionChip } from './patient-retention-section';
import { testStamp } from '@/lib/test/stamp';
import { FORMAT_ES } from '@/lib/test/document-regional';
import { act } from 'react';
import { setupUser } from '@/lib/test/user';
import { imagingExportMenuAction } from './imaging-export-dialog';

/** Hoy en la zona de la sede (DX-336-bis): la cabecera no lee el reloj del navegador. */
const TODAY = '2026-12-14';

function patient(overrides: Partial<Patient> = {}): Patient {
  return {
    id: 'p1',
    tenantId: 't1',
    patientCode: '1013',
    firstName: 'Carlos',
    lastName: 'Mejía',
    docType: 'NATIONAL_ID',
    docTypeLabel: null,
    docTypeName: 'ID local',
    docNumber: 'DOC-1002',
    birthDate: '1992-03-12T00:00:00.000Z',
    sex: 'M',
    phone: null,
    email: null,
    address: null,
    notes: null,
    dataConsentAccepted: false,
    dataConsentAt: null,
    dataConsentPolicyVersion: null,
    maritalStatus: null,
    occupation: null,
    physicianName: null,
    physicianPhone: null,
    emergencyContactName: null,
    emergencyContactRelationship: null,
    emergencyContactPhone: null,
    guardianName: null,
    guardianDocNumber: null,
    createdById: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('PatientRecordHeader', () => {
  it('pone el nombre del paciente en el h1 de la página', () => {
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Carlos Mejía');
  });

  it('saca edad, documento y teléfono a la cabecera, sin abrir ninguna pestaña', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ phone: '+58 412 000 0000' })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    const strip = screen.getByRole('list', { name: /datos de identificación/i });
    expect(strip).toHaveTextContent(/años/);
    expect(strip).toHaveTextContent('ID local DOC-1002');
    expect(strip).toHaveTextContent('Tel. +58 412 000 0000');
  });

  it('cuenta la edad con el «hoy» de la sede y la omite sin él, nunca con el del navegador (DX-336-bis)', () => {
    const born = patient({ birthDate: '1990-12-15T00:00:00.000Z' });
    const strip = () => screen.getByRole('list', { name: /datos de identificación/i });
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today="2026-12-14" patient={born} loading={false} onEdit={() => {}} />,
    );
    expect(strip()).toHaveTextContent('35 años');
    rerender(<PatientRecordHeader fmt={FORMAT_ES.fmt} today="2026-12-15" patient={born} loading={false} onEdit={() => {}} />);
    expect(strip()).toHaveTextContent('36 años');
    rerender(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={null} patient={born} loading={false} onEdit={() => {}} />);
    expect(strip()).not.toHaveTextContent(/años/);
  });

  it('shows the international phone of the API, or the stored one when it has none (DX-387)', () => {
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ phone: '0412-1234567', phoneInternational: '+58 412 1234567' })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByText('Tel. +58 412 1234567')).toBeInTheDocument();
    expect(screen.queryByText(/0412-1234567/)).not.toBeInTheDocument();
    rerender(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ phone: 'llamar por la tarde', phoneInternational: null })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByText('Tel. llamar por la tarde')).toBeInTheDocument();
  });

  it('a long phone wraps inside the strip instead of widening the header at 390 px (DX-387)', () => {
    const phone = '+58 412 1234567 ext. 123456';
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ phone: '04121234567x123456', phoneInternational: phone })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    const value = screen.getByText(`Tel. ${phone}`);
    expect(value).toHaveClass('[overflow-wrap:anywhere]');
    expect(value.parentElement).toHaveClass('min-w-0');
  });

  it('omite entero el dato que falta en vez de dejar un marcador vacío', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ birthDate: null, docNumber: null, phone: '+58 412 000 0000' })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    const strip = screen.getByRole('list', { name: /datos de identificación/i });
    expect(strip).toHaveTextContent('Tel. +58 412 000 0000');
    expect(strip).not.toHaveTextContent('—');
    expect(strip).not.toHaveTextContent(/años/);
    expect(strip).not.toHaveTextContent('ID local');
  });

  it('prints the docTypeName of the DTO, or the generic name when it is missing', () => {
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ docTypeLabel: 'Documento A', docTypeName: 'Documento A' })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    const strip = () => screen.getByRole('list', { name: /datos de identificación/i });
    expect(strip()).toHaveTextContent('Documento A DOC-1002');

    // API anterior en el hueco del despliegue: sin `docTypeName`, el genérico.
    rerender(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ docType: 'PASSPORT', docTypeLabel: undefined, docTypeName: undefined })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(strip()).toHaveTextContent('Pasaporte DOC-1002');
    expect(strip()).not.toHaveTextContent('PASSPORT');
  });

  it('no pinta la tira cuando no hay ni un dato que poner', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ birthDate: null, docNumber: null, phone: null })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.queryByRole('list', { name: /datos de identificación/i })).not.toBeInTheDocument();
  });

  it('afirma que la ficha es centralizada, también mientras carga', () => {
    // El alcance es una propiedad de la ficha, no del paciente que se esté
    // cargando: verificado en el backend, `listByPlan`/`listByPatient` NO
    // filtran por sede a propósito. La marca lo declara en vez de dejar que
    // el usuario lo deduzca.
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={null} loading onEdit={() => {}} />,
    );
    expect(screen.getByText(/ficha centralizada · todas las sedes/i)).toBeInTheDocument();

    rerender(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} />);
    expect(screen.getByText(/ficha centralizada · todas las sedes/i)).toBeInTheDocument();
  });

  it('mientras carga anuncia la carga y no ofrece editar', () => {
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={null} loading onEdit={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/cargando paciente/i);
    expect(screen.queryByRole('button', { name: /editar datos/i })).not.toBeInTheDocument();
  });

  it('deja un h1 real cuando el paciente no se pudo cargar', () => {
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={null} loading={false} onEdit={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Paciente');
  });

  it('«Editar datos» es la única acción primaria y vive en la cabecera', async () => {
    const onEdit = jest.fn();
    const user = userEvent.setup();
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={onEdit} />);

    await user.click(screen.getByRole('button', { name: /editar datos/i }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('D2: en una pestaña con primaria propia, «Editar datos» baja a secundaria', () => {
    const { rerender } = render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} />);
    expect(screen.getByRole('button', { name: /editar datos/i }).className).toMatch(/(^|\s)bg-primary(\s|$)/);
    rerender(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} editPrimary={false} />);
    const edit = screen.getByRole('button', { name: /editar datos/i });
    expect(edit.className).not.toMatch(/(^|\s)bg-primary(\s|$)/);
    expect(edit.className).toMatch(/border-border/);
  });

  it('mantiene la vuelta a la lista de pacientes', () => {
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} />);
    expect(screen.getByRole('link', { name: /volver a pacientes/i })).toHaveAttribute(
      'href',
      '/patients',
    );
  });
});

describe('PatientRecordHeader · saldo vencido (DX-150)', () => {
  it('muestra el chip con el importe que manda la API (ADMIN/RECEPTION)', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({
          balance: { hasOverdue: true, overdueDays: 75, amounts: [{ currency: 'USD', amount: 300000 }] },
        })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByTestId('overdue-chip').textContent?.replace(/\s/g, ' ')).toMatch(
      /^Saldo vencido · 75 días · 300\.000,00 USD/,
    );
  });

  it('sin importe para DENTIST/ASSISTANT y sin chip si no hay saldo vencido', () => {
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ balance: { hasOverdue: true, overdueDays: 5 } })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByTestId('overdue-chip')).toHaveTextContent(/^Saldo vencido · 5 días$/);
    rerender(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ balance: { hasOverdue: false, overdueDays: null } })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.queryByTestId('overdue-chip')).toBeNull();
  });
});

describe('PatientRecordHeader · cobertura vencida (DX-153)', () => {
  const coverage = (status: 'NONE' | 'ACTIVE' | 'EXPIRED' | 'NOT_STARTED') => ({
    status,
    payerName: 'Sanavida',
    planName: null,
    validTo: '2026-01-31',
  });

  it('muestra el chip con una cobertura vencida', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ coverage: coverage('EXPIRED') })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByTestId('coverage-chip')).toHaveTextContent('Cobertura vencida');
  });

  it.each(['ACTIVE', 'NONE', 'NOT_STARTED'] as const)('no lo muestra con %s', (status) => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ coverage: coverage(status) })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.queryByTestId('coverage-chip')).not.toBeInTheDocument();
  });

  it('convive con el chip de saldo vencido', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({
          coverage: coverage('EXPIRED'),
          balance: { hasOverdue: true, overdueDays: 10 },
        })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByTestId('coverage-chip')).toBeInTheDocument();
    expect(screen.getByTestId('overdue-chip')).toBeInTheDocument();
  });
});


describe('PatientRecordHeader · chip de convenio (DX-105)', () => {
  const agreement = (status: 'NONE' | 'ACTIVE' | 'EXPIRED' | 'NOT_STARTED' | 'INACTIVE') => ({
    status,
    agreementName: 'Sanavida 2026',
    payerName: 'Sanavida',
  });

  it('muestra «Convenio: nombre» con un convenio vigente', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ agreement: agreement('ACTIVE') })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByTestId('agreement-chip')).toHaveTextContent('Convenio: Sanavida 2026');
  });

  it.each(['NONE', 'EXPIRED', 'NOT_STARTED', 'INACTIVE'] as const)(
    'no lo muestra con %s',
    (status) => {
      render(
        <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
          patient={patient({ agreement: agreement(status) })}
          loading={false}
          onEdit={() => {}}
        />,
      );
      expect(screen.queryByTestId('agreement-chip')).not.toBeInTheDocument();
    },
  );

  it('convive con el chip de cobertura vencida', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({
          agreement: agreement('ACTIVE'),
          coverage: { status: 'EXPIRED', payerName: 'Sanavida', planName: null, validTo: '2026-01-31' },
        })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.getByTestId('agreement-chip')).toBeInTheDocument();
    expect(screen.getByTestId('coverage-chip')).toBeInTheDocument();
  });
});

describe('PatientRecordHeader: alerta médica (DX-247)', () => {
  const flags = {
    hasCriticalAlert: true,
    requiresPremedication: true,
    anamnesisStatus: 'CURRENT' as const,
    alerts: ['profilaxisAntibiotica' as const],
    anamnesisReviewedAt: '2026-09-01T00:00:00.000Z',
  };

  it('la cabecera (que encabeza el plan y el odontograma) muestra la alerta con su titular', async () => {
    const user = userEvent.setup();
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} medicalAlerts={flags} />);
    expect(screen.getByTestId('record-medical-alert')).toHaveTextContent('Requiere premedicación');
    await user.click(screen.getByRole('button', { name: 'Alertas médicas de Carlos Mejía' }));
    expect(screen.getByTestId('medical-alert-popover')).toHaveTextContent('Requiere profilaxis antibiótica');
  });

  it('sin anamnesis lo dice; al día y sin alertas no pinta nada', () => {
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient()}
        loading={false}
        onEdit={() => {}}
        medicalAlerts={{ ...flags, hasCriticalAlert: false, requiresPremedication: false, alerts: [], anamnesisStatus: 'MISSING' }}
      />,
    );
    expect(screen.getByTestId('record-medical-alert')).toHaveTextContent('Sin anamnesis');
    rerender(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient()}
        loading={false}
        onEdit={() => {}}
        medicalAlerts={{ ...flags, hasCriticalAlert: false, requiresPremedication: false, alerts: [] }}
      />,
    );
    expect(screen.queryByTestId('record-medical-alert')).not.toBeInTheDocument();
  });
});

describe('PatientRecordHeader: alertas sin comprobar (DX-247)', () => {
  it('mientras carga dice «Comprobando alertas…»; si falla, «Alertas sin comprobar» con reintento', async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} medicalAlerts={null} />,
    );
    expect(screen.getByText('Comprobando alertas…')).toBeInTheDocument();
    rerender(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient()}
        loading={false}
        onEdit={() => {}}
        medicalAlerts={null}
        medicalAlertsFailed
        onRetryMedicalAlerts={onRetry}
      />,
    );
    expect(screen.queryByText('Comprobando alertas…')).not.toBeInTheDocument();
    expect(screen.getByText('Alertas sin comprobar')).toBeInTheDocument();
    expect(screen.queryByTestId('record-medical-alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('PatientRecordHeader: insignia de asistencia (DX-279)', () => {
  const summary = (noShows: number, lateCancellations: number) => ({
    patientId: 'p1',
    since: '2025-10-23T00:00:00.000Z',
    until: '2026-10-23T00:00:00.000Z',
    totals: { appointments: 8, noShows, lateCancellations },
    byLocation: [],
  });

  it('muestra «2 inasistencias · 1 cancelación tardía (12 meses)»', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} attendance={summary(2, 1)} />,
    );
    expect(screen.getByTestId('attendance-badge')).toHaveTextContent(
      '2 inasistencias · 1 cancelación tardía (12 meses)',
    );
  });

  it('sin incidencias no hay insignia; mientras carga solo lo anuncia', () => {
    const { rerender } = render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} attendance={null} />,
    );
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Comprobando inasistencias…');
    rerender(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} attendance={summary(0, 0)} />,
    );
    expect(screen.queryByTestId('attendance-badge')).not.toBeInTheDocument();
    expect(screen.queryByText('Comprobando inasistencias…')).not.toBeInTheDocument();
  });

  it('si falla, «Asistencia sin comprobar» con reintento', async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient()}
        loading={false}
        onEdit={() => {}}
        attendance={null}
        attendanceFailed
        onRetryAttendance={onRetry}
      />,
    );
    expect(screen.getByText('Asistencia sin comprobar')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('PatientRecordHeader: cabecera compacta (UX v2 · K3)', () => {
  const critical = {
    hasCriticalAlert: true,
    requiresPremedication: false,
    anamnesisStatus: 'EXPIRED' as const,
    alerts: ['anticoagulantes' as const, 'alergiaLatex' as const],
    anamnesisReviewedAt: '2025-01-01T00:00:00.000Z',
  };

  it('cada alerta clínica es un chip a la vista, y la anamnesis caducada se dice aparte', () => {
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} medicalAlerts={critical} />);
    const lines = screen.getAllByTestId('record-alert-line');
    expect(lines).toHaveLength(2);
    expect(screen.getByRole('group', { name: 'Avisos del paciente' })).toHaveTextContent('Anamnesis caducada');
  });

  it('las acciones raras van en el menú «⋯», con su nombre accesible', async () => {
    const user = userEvent.setup();
    const onArchive = jest.fn();
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient()}
        loading={false}
        onEdit={() => {}}
        menuActions={[
          { label: 'Enviar anamnesis', onSelect: () => {} },
          { label: 'Archivar paciente', onSelect: onArchive, destructive: true, separatorBefore: true },
        ]}
      />,
    );
    expect(screen.queryByRole('menuitem', { name: 'Archivar paciente' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Más acciones' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archivar paciente' }));
    expect(onArchive).toHaveBeenCalled();
  });

  it('sin acciones de menú no hay «⋯»; «Editar datos» sigue siendo la acción primaria', () => {
    render(<PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient()} loading={false} onEdit={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Más acciones' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar datos' })).toBeInTheDocument();
  });

  it('la retención es un chip neutro al final de la fila', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient()}
        loading={false}
        onEdit={() => {}}
        retention={{ text: 'Retención hasta 28/02/2039', hint: 'Se conserva 20 años.' }}
      />,
    );
    expect(screen.getByTestId('record-retention')).toHaveTextContent('Retención hasta 28/02/2039');
  });

  it('el chip usa la ayuda del plazo de la clínica, o la del plazo anterior (DX-330)', () => {
    const base = patient({
      lastAttentionAt: '2024-02-29T15:00:00.000Z',
      retentionExtended: 'NONE',
      retentionUntil: '2044-02-28',
      underRetention: true,
      clinicRetentionYears: 20,
      retentionFromPreviousTerm: false,
    });
    expect(retentionChip(base, testStamp())?.hint).toBe(
      'Se conserva 20 años desde la última atención. Mientras dure, el paciente no se puede archivar.',
    );
    const previous = retentionChip({ ...base, retentionUntil: '2039-02-28', retentionFromPreviousTerm: true }, testStamp());
    expect(previous?.hint).toBe(
      'Se conserva hasta el 28/02/2039 por el plazo anterior de la clínica. Mientras dure, el paciente no se puede archivar.',
    );
    expect(previous?.hint).not.toMatch(/15 años|legal/);
  });
});

describe('PatientRecordHeader: código del paciente (DX-484)', () => {
  function mockClipboard(writeText: jest.Mock) {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  }

  it('muestra «Código 1042» y «Copiar» copia SOLO el código, con anuncio y marca ✓', async () => {
    const user = setupUser();
    const writeText = jest.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient({ patientCode: '1042' })} loading={false} onEdit={() => {}} />,
    );
    const code = screen.getByTestId('patient-code');
    expect(code).toHaveTextContent('1042');
    expect(code).toHaveClass('t-id');
    expect(code.parentElement).toHaveTextContent('Código1042');
    const status = screen.getByTestId('patient-code-status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toBeEmptyDOMElement();

    await user.click(screen.getByRole('button', { name: 'Copiar el código del paciente 1042' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith('1042');
    expect(status).toHaveTextContent('Código copiado');
  });

  it('la marca de «copiado» se va a los ~2 s', async () => {
    jest.useFakeTimers();
    try {
      const writeText = jest.fn().mockResolvedValue(undefined);
      mockClipboard(writeText);
      render(
        <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient({ patientCode: '1042' })} loading={false} onEdit={() => {}} />,
      );
      await act(async () => {
        screen.getByRole('button', { name: 'Copiar el código del paciente 1042' }).click();
      });
      expect(screen.getByText('Código copiado')).toBeInTheDocument();
      act(() => {
        jest.advanceTimersByTime(2000);
      });
      expect(screen.queryByText('Código copiado')).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('si el navegador no deja copiar, dice que se seleccione a mano y el código es seleccionable', async () => {
    const user = setupUser();
    mockClipboard(jest.fn().mockRejectedValue(new Error('denied')));
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY} patient={patient({ patientCode: '1042' })} loading={false} onEdit={() => {}} />,
    );
    const button = screen.getByRole('button', { name: 'Copiar el código del paciente 1042' });
    await user.click(button);
    const message = await screen.findByText(/selecciona el código y cópialo a mano/);
    expect(message).toHaveAttribute('aria-live', 'polite');
    expect(button).toHaveAccessibleDescription(/cópialo a mano/);
    expect(screen.getByTestId('patient-code')).toHaveClass('select-all');
  });

  it('el código no entra en la tira de identidad (que sigue sin pintarse vacía)', () => {
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient({ patientCode: '1042', birthDate: null, docNumber: null, phone: null })}
        loading={false}
        onEdit={() => {}}
      />,
    );
    expect(screen.queryByRole('list', { name: /datos de identificación/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('patient-code')).toHaveTextContent('1042');
  });
});

describe('PatientRecordHeader: «Datos para el software de imagen» en el «⋯» (DX-484)', () => {
  it.each(['DENTIST', 'ASSISTANT', 'ADMIN'] as const)('%s la ve en el menú, con icono', async (role) => {
    const user = setupUser();
    const onSelect = jest.fn();
    const action = imagingExportMenuAction(role, onSelect);
    render(
      <PatientRecordHeader fmt={FORMAT_ES.fmt} today={TODAY}
        patient={patient()}
        loading={false}
        onEdit={() => {}}
        menuActions={action ? [action] : []}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Más acciones' }));
    const item = await screen.findByRole('menuitem', { name: 'Datos para el software de imagen' });
    expect(item.querySelector('svg')).not.toBeNull();
    await user.click(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it.each(['RECEPTION', null] as const)('%s no la ve', (role) => {
    expect(imagingExportMenuAction(role, () => {})).toBeNull();
  });
});
