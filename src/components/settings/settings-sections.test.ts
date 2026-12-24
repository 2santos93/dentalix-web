import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { ClinicRole } from '@/lib/me/me-api';
import { SETTINGS_SECTIONS, visibleSettingsSections } from './settings-sections';

const hrefsFor = (role: ClinicRole | null) =>
  visibleSettingsSections(role).flatMap((section) => section.entries.map((entry) => entry.href));

// Las pantallas que se abren para todos los roles: las lee cualquiera y solo
// ADMIN las cambia (la pantalla y la API lo deciden, no el índice).
// DX-379: «Presupuestos» (la validez) también: la leen todos.
const FOR_EVERYONE = [
  '/settings/profile',
  '/settings/sedes',
  '/settings/horarios',
  '/settings/presupuestos',
  '/settings/privacidad',
];

describe('Índice de Ajustes (DX-282)', () => {
  it('agrupa por tema, en este orden', () => {
    expect(visibleSettingsSections('ADMIN').map((section) => section.title)).toEqual([
      'Tu cuenta',
      'Clínica y sedes',
      'Agenda',
      'Cobro',
      'Historia clínica',
      'Datos y seguridad',
      'Herramientas y registros',
    ]);
  });

  it('ADMIN ve las 53 pantallas de ajustes (Mi perfil incluido), cada una una sola vez', () => {
    const hrefs = hrefsFor('ADMIN');
    expect(hrefs).toHaveLength(53);
    expect(new Set(hrefs).size).toBe(53);
  });

  it('DX-066: «Periodontograma» (umbrales) solo para ADMIN', () => {
    expect(hrefsFor('ADMIN')).toContain('/settings/periodontograma');
    for (const role of ['DENTIST', 'ASSISTANT', 'RECEPTION'] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/periodontograma');
    }
  });

  it('la entrada de Historia clínica dice también el plazo de conservación (DX-330)', () => {
    const section = visibleSettingsSections('ADMIN').find((s) => s.id === 'historia');
    const entry = section?.entries.find((e) => e.href === '/settings/historia-clinica');
    expect(entry?.description).toBe('Vigencia de la anamnesis, conservación de la historia clínica y aviso de registro profesional.');
  });

  it('las herramientas y los registros van aparte de las políticas', () => {
    const tools = visibleSettingsSections('ADMIN').find((section) => section.id === 'herramientas');
    expect(tools?.entries.map((entry) => entry.label)).toEqual([
      'Importar pacientes',
      'Exportar datos',
      'Integraciones',
      'Implantes',
      'Accesos de soporte',
      'Auditoría',
    ]);
  });

  it('ADMIN sees «Nombres de documentos» right after «Mayoría de edad»; other roles do not', () => {
    const clinic = visibleSettingsSections('ADMIN').find((section) => section.id === 'clinica');
    const labels = clinic?.entries.map((entry) => entry.label) ?? [];
    expect(labels.indexOf('Nombres de documentos')).toBe(labels.indexOf('Mayoría de edad') + 1);
    expect(hrefsFor('ADMIN')).toContain('/settings/tipos-de-documento');
    for (const role of ['DENTIST', 'ASSISTANT', 'RECEPTION', null] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/tipos-de-documento');
    }
  });

  it('settings index lists Calendario de la sede only for ADMIN', () => {
    const clinic = visibleSettingsSections('ADMIN').find((section) => section.id === 'clinica');
    const labels = clinic?.entries.map((entry) => entry.label) ?? [];
    // Justo después de «Sedes» (DX-316, spec §7.1).
    expect(labels.indexOf('Calendario de la sede')).toBe(labels.indexOf('Sedes') + 1);
    expect(hrefsFor('ADMIN')).toContain('/settings/calendario');
    for (const role of ['DENTIST', 'ASSISTANT', 'RECEPTION', null] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/calendario');
    }
  });

  it('Recetas is ADMIN only and reads «Plantillas y datos que imprime la receta.»', () => {
    const entry = SETTINGS_SECTIONS.flatMap((section) => section.entries).find(
      (e) => e.href === '/settings/recetas',
    );
    expect(entry?.label).toBe('Recetas');
    expect(entry?.description).toBe('Plantillas y datos que imprime la receta.');
    expect(hrefsFor('ADMIN')).toContain('/settings/recetas');
    for (const role of ['DENTIST', 'ASSISTANT', 'RECEPTION', null] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/recetas');
    }
  });

  it('settings index lists Mayoría de edad only for ADMIN', () => {
    const clinic = visibleSettingsSections('ADMIN').find((section) => section.id === 'clinica');
    expect(clinic?.entries.map((entry) => entry.label)).toContain('Mayoría de edad');
    expect(hrefsFor('ADMIN')).toContain('/settings/mayoria-de-edad');
    for (const role of ['DENTIST', 'ASSISTANT', 'RECEPTION', null] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/mayoria-de-edad');
    }
  });

  it('DX-497: Idiomas de los pacientes solo para ADMIN', () => {
    expect(hrefsFor('ADMIN')).toContain('/settings/idiomas-de-pacientes');
    for (const role of ['DENTIST', 'ASSISTANT', 'RECEPTION', null] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/idiomas-de-pacientes');
    }
  });

  it('no deja ninguna pantalla de /settings sin entrada', () => {
    // El índice es el mapa completo (B6): Mi perfil en «Tu cuenta». Cualquier
    // carpeta nueva en /settings tiene que salir en el índice: si no, la
    // pantalla existe pero no se llega a ella.
    const dir = path.join(process.cwd(), 'src/app/(app)/settings');
    const pages = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `/settings/${entry.name}`)
      .sort();
    const all = SETTINGS_SECTIONS.flatMap((section) => section.entries.map((entry) => entry.href));
    expect([...all].sort()).toEqual(pages);
  });

  it.each(['DENTIST', 'ASSISTANT', 'RECEPTION'] as const)(
    '%s solo ve Mi perfil, Sedes, Horarios, Presupuestos y Privacidad de datos',
    (role) => {
      expect(hrefsFor(role)).toEqual(FOR_EVERYONE);
      // Las secciones que se quedan vacías no se pintan.
      expect(visibleSettingsSections(role).map((section) => section.title)).toEqual([
        'Tu cuenta',
        'Clínica y sedes',
        'Agenda',
        'Cobro',
        'Datos y seguridad',
      ]);
    },
  );

  it('sin rol legible (token de plataforma o basura) no enseña nada de administración', () => {
    expect(hrefsFor(null)).toEqual(FOR_EVERYONE);
  });
});

describe('Monedas (DX-517)', () => {
  it('solo ADMIN la ve, en Cobro, justo tras «Tasa de cambio»', () => {
    const cobro = visibleSettingsSections('ADMIN').find((section) => section.id === 'cobro');
    const labels = cobro?.entries.map((entry) => entry.label) ?? [];
    expect(labels.indexOf('Monedas')).toBe(labels.indexOf('Tasa de cambio') + 1);
    for (const role of ['RECEPTION', 'DENTIST', 'ASSISTANT'] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/monedas');
    }
  });
});

describe('Resumen semanal (DX-568)', () => {
  it('solo ADMIN la ve, al final de «Clínica y sedes»', () => {
    const clinic = visibleSettingsSections('ADMIN').find((section) => section.id === 'clinica');
    expect(clinic?.entries.at(-1)).toMatchObject({ href: '/settings/resumen-semanal', label: 'Resumen semanal' });
    for (const role of ['RECEPTION', 'DENTIST', 'ASSISTANT', null] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/resumen-semanal');
    }
  });
});

describe('Mensajes (DX-565)', () => {
  it('solo ADMIN la ve, en «Clínica y sedes», justo tras «Idiomas de los pacientes»', () => {
    const clinic = visibleSettingsSections('ADMIN').find((section) => section.id === 'clinica');
    const labels = clinic?.entries.map((entry) => entry.label) ?? [];
    expect(labels.indexOf('Mensajes')).toBe(labels.indexOf('Idiomas de los pacientes') + 1);
    for (const role of ['RECEPTION', 'DENTIST', 'ASSISTANT', null] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/mensajes');
    }
  });
});

describe('Datos de la clínica (DX-019)', () => {
  it('primera entrada de «Clínica y sedes», solo para ADMIN', () => {
    const clinic = SETTINGS_SECTIONS.find((s) => s.id === 'clinica')!;
    expect(clinic.entries[0]).toMatchObject({ href: '/settings/clinica', label: 'Datos de la clínica' });
    for (const role of ['RECEPTION', 'DENTIST', 'ASSISTANT'] as const) {
      expect(hrefsFor(role)).not.toContain('/settings/clinica');
    }
  });
});

describe('Presupuestos (DX-379)', () => {
  it('en Cobro, tras «Listas de precios», para todos los roles', () => {
    const cobro = visibleSettingsSections('ADMIN').find((section) => section.id === 'cobro');
    const labels = cobro?.entries.map((entry) => entry.label) ?? [];
    expect(labels.indexOf('Presupuestos')).toBe(labels.indexOf('Listas de precios') + 1);
    for (const role of ['RECEPTION', 'DENTIST', 'ASSISTANT', null] as const) {
      const own = visibleSettingsSections(role).find((section) => section.id === 'cobro');
      expect(own?.entries.map((entry) => entry.label)).toEqual(['Presupuestos']);
    }
  });
});
