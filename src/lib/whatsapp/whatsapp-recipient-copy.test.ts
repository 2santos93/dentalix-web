import { noticesHolder, responsibleWithoutMobile } from './whatsapp-recipient-copy';

describe('copy del destinatario de WhatsApp (DX-126-ter, DX-565-quater)', () => {
  it('nombra a quien recibe los avisos, con o sin nombre', () => {
    expect(noticesHolder('María')).toBe('María, quien recibe los avisos del paciente');
    expect(noticesHolder(null)).toBe('quien recibe los avisos del paciente');
  });

  it('sin móvil del responsable: el mismo texto de DX-126-ter', () => {
    expect(responsibleWithoutMobile('Carmen')).toBe(
      'Carmen, quien recibe los avisos del paciente, no tiene un móvil válido para abrir WhatsApp. Añádelo en la ficha del paciente, en Responsables.',
    );
    expect(responsibleWithoutMobile(null)).toBe(
      'Quien recibe los avisos del paciente no tiene un móvil válido para abrir WhatsApp. Añádelo en la ficha del paciente, en Responsables.',
    );
  });
});
