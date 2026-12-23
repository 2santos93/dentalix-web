import { regionalFormat } from '@/lib/format/regional-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import { canSignConsentInClinic, CONSENT_PROFESSIONAL_ROLES } from '@/lib/consents/consents-api';
import { eligibleProfessionals } from './signature-requests-api';
import { planOptionLabel, planProceduresSummary, type SignaturePlanOption } from './plan-option-label';

const plan: SignaturePlanOption = {
  id: 'plan-1',
  status: 'ACCEPTED',
  optionLabel: null,
  createdAt: '2026-09-01T15:00:00.000Z',
  procedures: ['Endodoncia', 'Corona', 'Implante dental'],
  mismatchedTemplateIds: [],
  procedureCount: 5,
  total: 810.49,
  currency: 'USD',
};

describe('planProceduresSummary (DX-421)', () => {
  it('los 3 primeros y «y N más» con el resto', () => {
    expect(planProceduresSummary(plan)).toBe('Endodoncia, Corona, Implante dental y 2 más');
  });
  it('sin resto, solo los nombres', () => {
    expect(planProceduresSummary({ procedures: ['Limpieza', 'Resina'], procedureCount: 2 })).toBe('Limpieza, Resina');
  });
  it('sin procedimientos lo dice', () => {
    expect(planProceduresSummary({ procedures: [], procedureCount: 0 })).toBe('Sin procedimientos');
  });
});

describe('planOptionLabel (DX-421)', () => {
  it('estado · fecha · procedimientos · total con el formato de la sede (es-VE, de-DE)', () => {
    for (const [locale, timeZone] of [
      ['es-VE', 'America/Caracas'],
      ['de-DE', 'Europe/Berlin'],
    ] as const) {
      const fmt = regionalFormat({ locale, hourCycle: 'h23' });
      const label = planOptionLabel(plan, {
        date: (iso) => fmt.date(new Date(iso), timeZone),
        amount: (amount, currency) => moneyWithCode(amount, currency, fmt),
      });
      expect(label).toBe(
        `Aceptado · ${fmt.date(new Date(plan.createdAt), timeZone)} · Endodoncia, Corona, Implante dental y 2 más · ${moneyWithCode(810.49, 'USD', fmt)}`,
      );
      expect(label).toContain('810,49');
    }
  });
  it('con nombre de alternativa, va delante', () => {
    const label = planOptionLabel({ ...plan, optionLabel: 'Opción A' }, { date: () => 'D', amount: () => 'M' });
    expect(label).toBe('Opción A · Aceptado · D · Endodoncia, Corona, Implante dental y 2 más · M');
  });
});

describe('profesional del consentimiento (DX-421)', () => {
  it('solo odontología y administración, igual en la clínica y a distancia', () => {
    expect(CONSENT_PROFESSIONAL_ROLES).toEqual(['DENTIST', 'ADMIN']);
    expect(canSignConsentInClinic('DENTIST')).toBe(true);
    expect(canSignConsentInClinic('ADMIN')).toBe(true);
    expect(canSignConsentInClinic('ASSISTANT')).toBe(false);
    expect(canSignConsentInClinic('RECEPTION')).toBe(false);
    expect(canSignConsentInClinic(null)).toBe(false);
    expect(
      eligibleProfessionals([
        { id: 'a', fullName: 'A', role: 'DENTIST' },
        { id: 'b', fullName: 'B', role: 'ASSISTANT' },
        { id: 'c', fullName: 'C', role: 'ADMIN' },
        { id: 'd', fullName: 'D', role: 'RECEPTION' },
      ]).map((p) => p.id),
    ).toEqual(['a', 'c']);
  });
});
