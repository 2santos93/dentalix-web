import { render, screen } from '@testing-library/react';
import { PatientDataPanel } from './patient-data-panel';
import { STAMP_SEDES, testStamp } from '@/lib/test/stamp';
import { stampPainters } from '@/lib/locations/sede-stamp';
import { clinicLocation } from '@/lib/test/locations';
import type { Patient } from '@/lib/patients/patients-api';

function patient(overrides: Partial<Patient> = {}): Patient {
  return {
    id: 'p1',
    tenantId: 't1',
    patientCode: '1011',
    firstName: 'Carlos',
    lastName: 'Mejía',
    docType: 'NATIONAL_ID',
    docTypeLabel: null,
    docTypeName: 'Documento nacional',
    docNumber: '1002',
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

describe('PatientDataPanel', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('muestra identificación con la edad calculada', () => {
    // Edad fija: el test no puede depender del día en que corre.
    jest.useFakeTimers().setSystemTime(new Date('2026-08-01T12:00:00.000Z'));
    render(<PatientDataPanel stamp={testStamp()} patient={patient()} />);

    expect(screen.getByText('Documento nacional')).toBeInTheDocument();
    expect(screen.getByText('1002')).toBeInTheDocument();
    expect(screen.getByText(/34 años/)).toBeInTheDocument();
  });

  it("shows the clinic's name for the type, or the generic one, never the code", () => {
    const { rerender } = render(
      <PatientDataPanel
        stamp={testStamp()}
        patient={patient({ docType: 'RESIDENCE_PERMIT', docTypeLabel: 'Documento A', docTypeName: 'Documento A' })}
        docTypeNames={{ RESIDENCE_PERMIT: 'ID local' }}
      />,
    );
    // El nombre de la clínica para el tipo, no la etiqueta del paciente.
    expect(screen.getByText('ID local')).toBeInTheDocument();
    expect(screen.queryByText('RESIDENCE_PERMIT')).not.toBeInTheDocument();

    rerender(<PatientDataPanel stamp={testStamp()} patient={patient({ docType: 'TAX_ID' })} />);
    expect(screen.getByText('Identificación fiscal')).toBeInTheDocument();
    expect(screen.queryByText('TAX_ID')).not.toBeInTheDocument();
  });

  it('shows the document name only when there is one', () => {
    const { rerender } = render(
      <PatientDataPanel stamp={testStamp()} patient={patient({ docTypeLabel: 'Documento A', docTypeName: 'Documento A' })} />,
    );
    const term = screen.getByText('Nombre del documento');
    expect(term.tagName).toBe('DT');
    expect(term.nextElementSibling).toHaveTextContent('Documento A');
    expect(screen.getByText('Documento nacional')).toBeInTheDocument();

    rerender(<PatientDataPanel stamp={testStamp()} patient={patient({ docTypeLabel: null })} />);
    expect(screen.queryByText('Nombre del documento')).not.toBeInTheDocument();
  });

  it('formatea la fecha de nacimiento con día y mes en dos dígitos', () => {
    // `toLocaleDateString('es')` (la implementación anterior) no rellena con
    // cero: un 5 de enero se mostraba "5/1/1992" en vez de "05/01/1992".
    render(<PatientDataPanel stamp={testStamp()} patient={patient({ birthDate: '1992-01-05T00:00:00.000Z' })} />);
    expect(screen.getByText(/05\/01\/1992/)).toBeInTheDocument();
    expect(screen.queryByText(/(^|[^0])5\/1\/1992/)).not.toBeInTheDocument();
  });

  it('cuenta la edad con el «hoy» de la sede, no con el del sistema (DX-336-bis)', () => {
    // 2026-08-01 03:00 UTC: en el sistema (UTC) ya es 1 de agosto, pero en la sede
    // (Caracas, UTC-4) son las 23:00 del 31 de julio: nacido el 1 de agosto de 2000, aún 25.
    jest.useFakeTimers().setSystemTime(new Date('2026-08-01T03:00:00.000Z'));
    const born = patient({ birthDate: '2000-08-01T00:00:00.000Z' });
    const { rerender } = render(<PatientDataPanel stamp={testStamp([STAMP_SEDES.caracas])} patient={born} />);
    expect(screen.getByText(/25 años/)).toBeInTheDocument();
    expect(screen.queryByText(/26 años/)).not.toBeInTheDocument();
    // En una sede donde ya es 1 de agosto (Berlín), 26.
    rerender(<PatientDataPanel stamp={testStamp([STAMP_SEDES.berlin])} patient={born} />);
    expect(screen.getByText(/26 años/)).toBeInTheDocument();
  });

  it('sin reloj de sede no muestra edad (nunca la del navegador)', () => {
    render(<PatientDataPanel stamp={stampPainters(null)} patient={patient({ birthDate: '2000-08-01T00:00:00.000Z' })} />);
    expect(screen.queryByText(/años/)).not.toBeInTheDocument();
  });

  it('oculta por completo un bloque sin datos', () => {
    render(<PatientDataPanel stamp={testStamp()} patient={patient()} />);
    // Sin contacto de emergencia ni tutor cargados.
    expect(screen.queryByText(/^Emergencia$/)).not.toBeInTheDocument();
  });

  it('muestra el bloque de emergencia cuando hay datos', () => {
    render(
      <PatientDataPanel
        stamp={testStamp()}
        patient={patient({ emergencyContactName: 'Ana Pérez', emergencyContactRelationship: 'Madre' })}
       
      />,
    );
    expect(screen.getByText(/^Emergencia$/)).toBeInTheDocument();
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument();
  });

  it('muestra el consentimiento con su fecha cuando fue aceptado', () => {
    // El consentimiento no cuenta para decidir si el bloque se muestra (es
    // `alwaysShown`), así que necesita otro dato administrativo presente.
    render(
      <PatientDataPanel
        stamp={testStamp()}
        patient={patient({
          occupation: 'Docente',
          dataConsentAccepted: true,
          dataConsentAt: '2026-03-12T00:00:00.000Z',
        })}
       
      />,
    );
    expect(screen.getByText(/consentimiento/i)).toBeInTheDocument();
  });

  it('DX-354b: nacimiento y consentimiento con el formato de la sede (es-VE, en-US, de-DE); el consentimiento en su zona', () => {
    const sede = (locale: string, timeZone: string) => testStamp([clinicLocation({ locale, timeZone, hourCycle: 'h23' })]);
    const p = patient({
      birthDate: '1992-03-12T00:00:00.000Z',
      occupation: 'Docente',
      dataConsentAccepted: true,
      // 02:30Z del 13: en Caracas aún es el 12, en Berlín ya es el 13.
      dataConsentAt: '2026-03-13T02:30:00.000Z',
    });
    const { unmount } = render(<PatientDataPanel stamp={sede('es-VE', 'America/Caracas')} patient={p} />);
    expect(screen.getByText(/^12\/03\/1992 · /)).toBeInTheDocument();
    expect(screen.getByText(/Aceptado · 12\/03\/2026/)).toBeInTheDocument();
    unmount();
    const de = render(<PatientDataPanel stamp={sede('de-DE', 'Europe/Berlin')} patient={p} />);
    expect(screen.getByText(/^12\.03\.1992 · /)).toBeInTheDocument();
    expect(screen.getByText(/Aceptado · 13\.03\.2026/)).toBeInTheDocument();
    de.unmount();
    render(<PatientDataPanel stamp={sede('en-US', 'America/Caracas')} patient={p} />);
    expect(screen.getByText(/^03\/12\/1992 · /)).toBeInTheDocument();
  });

  it('muestra la versión de la política cuando el consentimiento la trae', () => {
    render(
      <PatientDataPanel
        stamp={testStamp()}
        patient={patient({
          occupation: 'Docente',
          dataConsentAccepted: true,
          dataConsentAt: '2026-03-12T00:00:00.000Z',
          dataConsentPolicyVersion: '2.1',
        })}
       
      />,
    );
    expect(screen.getByText(/v2\.1/)).toBeInTheDocument();
  });

  it('oculta el bloque administrativo aunque el consentimiento esté pendiente', () => {
    // El consentimiento siempre produce un valor ("Pendiente" o "Aceptado ·
    // fecha"), así que sin marcarlo `alwaysShown` el bloque nunca se ocultaría.
    render(<PatientDataPanel stamp={testStamp()} patient={patient()} />);
    expect(screen.queryByText(/^Administrativo$/)).not.toBeInTheDocument();
  });

  it('no lleva ninguna acción propia: «Editar» vive ahora en la cabecera', () => {
    // Era un botón secundario alineado a la derecha sobre el primer bloque,
    // dentro de una Card sin título. La acción es de la ficha entera, no de
    // esta pestaña, y su contrato está en `patient-record-header.test.tsx`.
    render(<PatientDataPanel stamp={testStamp()} patient={patient()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('PatientDataPanel · sin aseguradora en texto libre (DX-322)', () => {
  const coverage = (status: 'NONE' | 'ACTIVE' | 'EXPIRED' | 'NOT_STARTED') => ({
    status,
    payerName: null,
    planName: null,
    validTo: null,
  });

  it('patient data panel never shows a legacy insurer row', () => {
    // DX-322: el texto libre de aseguradora sale del contrato; aunque una
    // respuesta antigua lo traiga, la ficha no lo pinta.
    const stale = { ...patient({ occupation: 'Docente', coverage: coverage('NONE') }), legacyInsurerName: 'Sanavida' };
    render(<PatientDataPanel stamp={testStamp()} patient={stale} />);
    expect(screen.queryByText('Aseguradora (dato anterior)')).not.toBeInTheDocument();
    expect(screen.queryByText('Aseguradora / ' + 'EPS')).not.toBeInTheDocument();
    expect(screen.queryByText('Sanavida')).not.toBeInTheDocument();
  });
});

describe('paciente importado (DX-107)', () => {
  it('marca el origen y la autorización de datos como pendiente, aunque no tenga datos administrativos', () => {
    render(<PatientDataPanel stamp={testStamp()} patient={patient({ importBatchId: 'batch-1' })} />);
    expect(screen.getByText('Origen de la ficha')).toBeInTheDocument();
    expect(screen.getByText('Importado desde archivo')).toBeInTheDocument();
    expect(screen.getByText(/Pendiente · importado sin autorización/)).toBeInTheDocument();
  });

  it('un alta a mano no lleva la marca de importado', () => {
    render(<PatientDataPanel stamp={testStamp()} patient={patient({ importBatchId: null, occupation: 'Docente' })} />);
    expect(screen.queryByText('Importado desde archivo')).not.toBeInTheDocument();
    expect(screen.getByText('Pendiente')).toBeInTheDocument();
  });
});

describe('PatientDataPanel · teléfono (DX-387)', () => {
  it('shows the international phone of the API, or the stored one when it has none', () => {
    const { rerender } = render(
      <PatientDataPanel stamp={testStamp()} patient={patient({ phone: '0412-1234567', phoneInternational: '+58 412 1234567' })} />,
    );
    expect(screen.getByText('+58 412 1234567')).toBeInTheDocument();
    expect(screen.queryByText('0412-1234567')).not.toBeInTheDocument();
    rerender(<PatientDataPanel stamp={testStamp()} patient={patient({ phone: 'oficina 2', phoneInternational: null })} />);
    expect(screen.getByText('oficina 2')).toBeInTheDocument();
  });
});

describe('PatientDataPanel · maquetación', () => {
  it('un correo largo sin espacios parte la línea en vez de ensanchar la ficha a 390 px', () => {
    // jsdom no maqueta: se fija lo que lo hace posible. Sin `min-w-0` la celda
    // de la rejilla mide lo que el correo entero y `<main>` se desplaza en
    // horizontal en móvil (QA G2G3, DX-328).
    const email = 'nombre.apellido.consultorio@una-empresa-de-nombre-largo.example.com';
    render(<PatientDataPanel stamp={testStamp()} patient={patient({ email })} />);
    const value = screen.getByText(email);
    expect(value).toHaveClass('break-words');
    expect(value.parentElement).toHaveClass('min-w-0');
  });
});
