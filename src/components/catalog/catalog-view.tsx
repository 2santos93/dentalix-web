'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { ApiError } from '@/lib/api/api-error';
import { listNoteTemplates, type NoteTemplate } from '@/lib/clinical-notes/note-templates-api';
import { FieldError } from '@/components/errors/field-error';
import { getTokenRole } from '@/lib/auth/token-role';
import {
  canWriteCatalog,
  listCatalogDirectory,
  listCatalogItems,
  createCatalogItem,
  updateCatalogItem,
  type DentalCatalogItem,
  type CreateCatalogItemInput,
} from '@/lib/odontogram/catalog-api';
import { Plus, Pencil, Eye, EyeOff, History, TrendingUp } from 'lucide-react';
import { PriceChangeWizard } from '@/components/catalog/price-change-wizard';
import { PriceHistoryDialog } from '@/components/catalog/price-history-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { NativeSelect } from '@/components/ui/native-select';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { Textarea } from '@/components/ui/textarea';
import { FormField, fieldErrorId } from '@/components/shared/form-field';
import { MoneyInput } from '@/components/shared/money-input';
import { moneyInputText, parseMoneyInput } from '@/lib/format/money';
import { FormModal } from '@/components/shared/form-modal';
import {
  PatientDescriptionField,
  patientDescriptionFieldId,
  usePatientDescriptionEditor,
} from './patient-description-field';
import {
  isPatientDescriptionMessage,
  languageForApiError,
  PATIENT_DESCRIPTION_MESSAGES,
  patientDescriptionError,
  patientDescriptionTooLarge,
} from '@/lib/odontogram/patient-description';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { Pagination } from '@/components/shared/pagination';
import { PageHeader } from '@/components/shared/page-header';
import type { RowAction } from '@/components/shared/row-actions';
import { ListToolbar, ResultCount } from '@/components/shared/list-toolbar';
import { notifyError } from '@/components/errors/notify';
import { ClinicWideNote } from '@/components/locations/clinic-wide-note';
import { NO_SEDE_FORMAT } from '@/lib/format/sede-number';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { clinicBaseCurrency, hasActiveLocationWithoutCurrency } from '@/lib/locations/location-settings';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { useSedeStamp, type SedePainters } from '@/lib/locations/sede-stamp';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';

type CatalogKind = 'PROCEDURE' | 'DIAGNOSIS';

// Copy as constants (i18n-ready) — es first, matches the rest of the app's
// copy convention (staff-view.tsx / treatment-plans-tab.tsx) until next-intl
// wiring lands.
const copy = {
  // Titulo y descripcion viven aqui, no en `page.tsx`: la accion primaria va
  // dentro de la barra de la lista y el estado que la abre es de la vista.
  title: 'Catálogo',
  description:
    'Procedimientos y diagnósticos reutilizables de tu clínica. Los procedimientos habilitan los ítems de los planes de tratamiento.',
  clinicWideNote:
    'El catálogo es de toda la clínica: estos procedimientos y diagnósticos son los mismos en todas las sedes.',
  addToggle: 'Agregar ítem',
  // DX-205: subir precios en bloque e historial de precios (solo ADMIN).
  priceChange: 'Actualizar precios',
  priceHistoryAction: 'Historial de precios',
  createTitle: 'Agregar ítem',
  editTitle: 'Editar ítem',
  // La descripción dice QUÉ crea esta pantalla; la distinción entre los dos
  // tipos es de `kindHint` y solo de él. Antes se repartía entre los dos textos
  // —y decía además que los diagnósticos iban «en el odontograma» y los
  // procedimientos en los planes, como si fueran sitios excluyentes, que no lo
  // son: `tooth-record-panel.tsx` monta el picker sin filtrar por `kind`.
  formDescription:
    'Crea un procedimiento o diagnóstico reutilizable en toda la clínica.',
  nameLabel: 'Nombre',
  kindLabel: 'Tipo',
  // El tipo era el ÚNICO campo del formulario sin ayuda, y es el que decide
  // dónde acaba el ítem: un tratamiento creado como diagnóstico no se podrá
  // presupuestar nunca, y un hallazgo creado como procedimiento aparecerá como
  // cobrable. Elegir mal no da error — el ítem simplemente no aparece donde se
  // le espera, que es la peor forma de fallar. La pregunta que lo resuelve
  // —«¿esto se lo cobro al paciente?»— va delante, en vez de nombrar la
  // distinción y darla por obvia.
  //
  // Sin ejemplos aquí a propósito: ya viven en las opciones del desplegable, a
  // un centímetro. Repetirlos alarga el hint hasta donde deja de leerse.
  kindHint:
    'Procedimiento: lo que le haces al paciente y le cobras. Diagnóstico: lo que le encuentras en el diente. Los dos van al odontograma; solo los procedimientos entran en un plan de tratamiento.',
  codeLabel: 'Código',
  codeHint:
    'Código corto único dentro de la clínica (ej. PROF, RESINA, DX-CARIES).',
  priceLabel: 'Precio por defecto',
  priceHint:
    'Opcional. Se usa para prellenar el precio al agregarlo a un plan.',
  colorLabel: 'Color',
  colorHint: 'Se usa para distinguirlo en el odontograma.',
  categoryLabel: 'Categoría',
  categoryHint: 'Opcional (ej. Preventiva, Restauradora, Endodoncia).',
  allowDiscountLabel: 'Admite descuentos',
  allowDiscountHint:
    'Si lo desmarcas, este procedimiento no recibe descuentos de convenio ni descuentos en el plan: se cobra al precio que corresponda.',
  // DX-566: el control postoperatorio (una llamada al paciente N días hábiles después).
  postOpCheckLabel: 'Pide control postoperatorio',
  postOpCheckHint:
    'Al marcarlo hecho, aparece en «Controles postoperatorios» para llamar al paciente y preguntarle cómo sigue.',
  postOpDaysLabel: 'Días después',
  postOpDaysHint: 'Días hábiles de la sede entre el procedimiento y la llamada (de 1 a 30).',
  postOpDaysInvalid: 'Escribe un número de días entre 1 y 30.',
  // DX-283-bis: la duración del procedimiento; «Agendar visita» suma la de sus ítems.
  durationLabel: 'Duración (min)',
  durationHint:
    'Opcional. Lo que suele tomar, en múltiplos de 5 (de 5 a 480). Al agendar una visita se suma la de sus procedimientos.',
  durationInvalid: 'Escribe un múltiplo de 5 entre 5 y 480, o déjalo vacío.',
  // DX-217: la garantía del procedimiento, desde el día en que se realiza.
  warrantyLabel: 'Garantía (meses)',
  warrantyHint: 'Opcional, hasta 120. Mientras esté vigente, repetir el tratamiento no se cobra.',
  warrantyInvalid: 'Escribe un número entero de meses entre 0 y 120, o déjalo vacío.',
  warrantyConditionsLabel: 'Condiciones de la garantía',
  warrantyConditionsHint: 'Opcional. Se ven en la ficha del paciente junto a la garantía. Hasta 600 caracteres.',
  submit: 'Crear',
  editSubmit: 'Guardar',
  retry: 'Reintentar',
  loading: 'Cargando catálogo…',
  tableLabel: 'Catálogo dental',
  genericLoadError: 'No pudimos cargar el catálogo.',
  genericCreateError:
    'No pudimos crear el ítem del catálogo. Intenta de nuevo.',
  genericUpdateError: 'No pudimos guardar los cambios. Intenta de nuevo.',
  // Escalón 3 (segundo plano): sin "Intenta de nuevo." — el toast trae acción.
  genericToggleError: 'No pudimos cambiar el estado del ítem.',
  empty: 'El catálogo todavía está vacío.',
  emptyHint:
    'Agrega tu primer procedimiento para poder usarlo en los planes de tratamiento.',
  emptyHintReadOnly: 'Lo prepara el administrador de la clínica.',
  searchLabel: 'Buscar por nombre, código o categoría',
  searchPlaceholder: 'Buscar…',
  filterKindLabel: 'Filtrar por tipo',
  filterStatusLabel: 'Filtrar por estado',
  filterAll: 'Todos los tipos',
  filterAllStatuses: 'Todos los estados',
  filterActive: 'Solo activos',
  filterInactive: 'Solo inactivos',
  countNoun: 'ítem',
  countNounPlural: 'ítems',
  actionsFor: (name: string) => `Acciones de ${name}`,
  noMatches: 'Ningún ítem coincide con la búsqueda.',
  noMatchesHint: 'Prueba con otro término o quita los filtros.',
  clearFilters: 'Limpiar filtros',
  colName: 'Nombre',
  colKind: 'Tipo',
  colCode: 'Código',
  colPrice: 'Precio',
  colStatus: 'Estado',
  editAction: 'Editar',
  deactivate: 'Desactivar',
  activate: 'Activar',
  inactive: 'Inactivo',
  // Un procedimiento sin precio entra en un plan a 0: se señala en warning. Un
  // diagnóstico no se cobra, así que su «sin precio» es lo normal y va en «—».
  noPrice: 'Sin precio',
  priceFallback: '—',
  // DX-455: la plantilla que se sugiere al marcar hecho el procedimiento.
  templateLabel: 'Plantilla de evolución',
  templateHint: 'Opcional. Al marcar hecho este procedimiento en un plan, la evolución se abre con esta plantilla.',
  templateNone: 'Sin plantilla',
  templateInactive: (name: string) => `${name} (desactivada)`,
  templateMissing: 'Plantilla no disponible',
  templateInactiveHint: (name: string) =>
    `«${name}» está desactivada: no se sugiere al marcar hecho. Actívala en Ajustes → Plantillas de evolución o elige otra.`,
  templatesLoading: 'Cargando plantillas…',
  templatesError: 'Plantillas no disponibles',
};

/**
 * ¿El 400/404 de la API es de la plantilla ligada? Va junto a su campo. La API
 * no manda código para estos: se reconoce su texto en español (el que ya
 * filtra `apiErrorMessage`), que siempre nombra la plantilla.
 */
/** DX-566: el 400 de la API sobre el control postoperatorio (los días o el tipo). */
function isPostOpCheckError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 400 && /control postoperatorio/i.test(apiErrorMessage(err, ''));
}

/** DX-566: los días del control, entero de 1 a 30; null si no lo es. */
function parsePostOpDays(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= 30 ? n : null;
}

/** DX-283-bis: el 400 de la API sobre la duración. */
function isDurationError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 400 && /duración/i.test(apiErrorMessage(err, ''));
}

/**
 * DX-283-bis: la duración en minutos, múltiplo de 5 de 5 a 480; `null` si va
 * vacía; `undefined` si no es válida.
 */
export function parseDurationMinutes(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d{1,3}$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return n >= 5 && n <= 480 && n % 5 === 0 ? n : undefined;
}

/** DX-217: el 400 de la API sobre los meses de garantía. */
function isWarrantyError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 400 && /garantía/i.test(apiErrorMessage(err, ''));
}

/** DX-217: los meses de garantía, de 0 a 120; `null` si va vacía o es 0; `undefined` si no es válida. */
export function parseWarrantyMonths(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d{1,3}$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return n > 120 ? undefined : n || null;
}

function isTemplateLinkError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 400 || err.status === 404) &&
    /plantilla/i.test(apiErrorMessage(err, ''))
  );
}

/**
 * `label` es el nombre a secas: sirve para el filtro de la barra y para la
 * etiqueta de la fila, donde la columna ya dice «Tipo» y un ejemplo sobraría.
 *
 * `example` solo se usa en el desplegable del formulario, que es el único sitio
 * donde hay que ELEGIR entre los dos sin conocerlos. Un ejemplo concreto
 * («resina, corona») resuelve la duda más rápido que cualquier definición.
 */
const KIND_OPTIONS: { value: CatalogKind; label: string; example: string }[] = [
  { value: 'PROCEDURE', label: 'Procedimiento', example: 'resina, corona, profilaxis' },
  { value: 'DIAGNOSIS', label: 'Diagnóstico', example: 'caries, fractura, gingivitis' },
];

const KIND_LABELS: Record<CatalogKind, string> = {
  PROCEDURE: 'Procedimiento',
  DIAGNOSIS: 'Diagnóstico',
};

// Brand teal (DESIGN.md "The Clinical Record") as the default swatch, so the
// required `color` field never blocks a quick "just add a procedure" flow.
const DEFAULT_COLOR = '#0E7490';

/**
 * Precio por defecto en la moneda base de la clínica (DX-063 / FE-014: antes,
 * siempre en USD). Mientras no se sabe la moneda — cargando, o si las sedes no
 * cargaron — el importe va sin símbolo: nunca con una moneda que no es la suya.
 */
function formatPrice(price: number, currency: string | null | undefined, stamp: SedePainters): string {
  if (currency) return stamp.money(price, currency);
  return stamp.fmt ? stamp.fmt.number(price, { min: 2, max: 2 }) : NO_SEDE_FORMAT;
}

/** La celda de precio: importe, «Sin precio» (procedimiento) o nada (diagnóstico). */
function PriceCell({
  item,
  currency,
  stamp,
  fallback,
}: {
  item: DentalCatalogItem;
  currency: string | null;
  stamp: SedePainters;
  fallback: React.ReactNode;
}) {
  if (item.defaultPrice != null) return <>{formatPrice(item.defaultPrice, currency, stamp)}</>;
  if (item.kind === 'PROCEDURE') return <Badge variant="warning">{copy.noPrice}</Badge>;
  return <>{fallback}</>;
}

type KindFilter = 'ALL' | CatalogKind;
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

const PAGE_SIZE = 20;
// Corto para no notarse al teclear, largo para no lanzar una petición por
// tecla. Mismo valor que `StaffView` e `InventoryView`.
const SEARCH_DEBOUNCE_MS = 300;

interface CatalogViewProps {
  token: string;
  /** DX-212: ítem a abrir en edición al llegar (`/catalog?item=<id>`). */
  initialItemId?: string | null;
}

/**
 * Catalog management screen — list of dental catalog items + a create/edit
 * modal + per-row activate/deactivate. Mirrors `StaffView`'s shape (list via
 * `AsyncSection` + `FormModal` + `refreshInPlace` after mutation), since both
 * are the same "clinic-config list you manage" pattern.
 *
 * This screen exists to unblock the odontogram/treatment plans: their pickers
 * only render when the catalog is non-empty. The backend already exposes
 * `POST`/`PATCH /catalog/items`; there is no DELETE, so "removing" an item means
 * deactivating it (`{ active: false }`) — it disappears from the pickers but the
 * history in `ToothRecord` / plan items that reference it is preserved.
 */
export function CatalogView({ token, initialItemId = null }: CatalogViewProps) {
  // DX-064: Odontólogo y Asistente leen el catálogo; escribir es de ADMIN, como en la API.
  const canWrite = canWriteCatalog(getTokenRole(token));
  const stamp = useSedeStamp(token);
  // Moneda del catálogo (DX-502-ter). La API la manda con cada página, igual para
  // todos los roles: la que fijó la clínica en Ajustes o, sin ella, la común de
  // sus sedes activas (`null` si no se sabe). Hasta que llega la primera página
  // (`undefined`) rige la regla de antes: la común de las sedes activas
  // (GLOBAL-G1). Con sedes en monedas distintas, el importe va sin símbolo. Si
  // las sedes no cargaron o alguna no tiene moneda tampoco lleva símbolo, y
  // además se dice con `SedeConfigError`: nunca una moneda de reserva.
  const locationsState = useLocationsState(token);
  const [serverCurrency, setServerCurrency] = useState<string | null | undefined>(undefined);
  const sedesCurrency = locationsState.status === 'ready' ? clinicBaseCurrency(locationsState.locations) : null;
  const currency = serverCurrency !== undefined ? serverCurrency : sedesCurrency;
  const currencyUnknown =
    currency === null &&
    (locationsState.status === 'error' ||
      (locationsState.status === 'ready' && hasActiveLocationWithoutCurrency(locationsState.locations)));
  const [items, setItems] = useState<DentalCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [showForm, setShowForm] = useState(false);
  // null = create mode; a DentalCatalogItem = editing that item.
  const [editingItem, setEditingItem] = useState<DentalCatalogItem | null>(
    null,
  );
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CatalogKind>('PROCEDURE');
  const [code, setCode] = useState('');
  const [price, setPrice] = useState('');
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [category, setCategory] = useState('');
  const [allowDiscount, setAllowDiscount] = useState(true);
  // DX-566: control postoperatorio; los días se escriben como texto (1–30).
  const [requiresPostOpCheck, setRequiresPostOpCheck] = useState(false);
  const [postOpDays, setPostOpDays] = useState('1');
  const [postOpCheckError, setPostOpCheckError] = useState<string | null>(null);
  const [postOpDaysError, setPostOpDaysError] = useState<string | null>(null);
  const postOpDaysRef = React.useRef<HTMLInputElement>(null);
  // DX-283-bis: duración del procedimiento en minutos, como texto ('' = sin duración).
  const [duration, setDuration] = useState('');
  const [durationError, setDurationError] = useState<string | null>(null);
  const durationRef = React.useRef<HTMLInputElement>(null);
  // DX-217: garantía en meses, como texto ('' = sin garantía), y sus condiciones.
  const [warranty, setWarranty] = useState('');
  const [warrantyConditions, setWarrantyConditions] = useState('');
  const [warrantyError, setWarrantyError] = useState<string | null>(null);
  const warrantyRef = React.useRef<HTMLInputElement>(null);
  // DX-455: '' = sin plantilla.
  const [templateLink, setTemplateLink] = useState('');
  const [templateError, setTemplateError] = useState<string | null>(null);
  const templateSelectRef = React.useRef<HTMLSelectElement>(null);
  // Todas las plantillas (también las desactivadas, para nombrar la ligada).
  const [noteTemplates, setNoteTemplates] = useState<NoteTemplate[] | null>(null);
  const [noteTemplatesFailed, setNoteTemplatesFailed] = useState(false);
  const [noteTemplatesKey, setNoteTemplatesKey] = useState(0);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // DX-560: «Descripción para el paciente», un texto por idioma (solo procedimientos).
  const description = usePatientDescriptionEditor(showForm ? token : null);
  const [formError, setFormError] = useState<string | null>(null);

  // Per-row activate/deactivate: the id being toggled, to disable its button.
  // A failure surfaces as a background toast (escalón 3) — the table stays
  // correct and on screen, so nothing needs to block it.
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // DX-205: asistente «Actualizar precios» e historial de precios de un ítem.
  const [priceChangeOpen, setPriceChangeOpen] = useState(false);
  const [historyItem, setHistoryItem] = useState<DentalCatalogItem | null>(null);

  // Búsqueda y filtros del SERVIDOR (`GET /catalog/items/directory`). Antes se
  // filtraba en memoria sobre el catálogo entero, lo cual funcionaba mientras
  // "el catálogo entero" fueran cien filas; en cuanto una clínica grande carga
  // su nomenclador, traerlo completo en cada visita para descartar el 95% en el
  // cliente deja de ser gratis. Ahora la página, el conteo y el filtro los
  // decide la base.
  //
  // `searchInput` es lo que se teclea, `search` lo que se consulta: separarlos
  // es lo que permite el debounce sin que el campo se sienta lento.
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  // `hasAny` distingue "el catálogo está vacío" de "la búsqueda no encuentra
  // nada", que necesitan mensajes distintos. Con filtrado en servidor no se
  // puede mirar `items.length`: en una búsqueda sin resultados vale 0 en los
  // dos casos. Se recuerda que alguna vez hubo filas.
  const [hasAny, setHasAny] = useState(false);

  const isFiltering =
    search !== '' || kindFilter !== 'ALL' || statusFilter !== 'ALL';

  function clearFilters() {
    setSearchInput('');
    setSearch('');
    setKindFilter('ALL');
    setStatusFilter('ALL');
    setPage(1);
  }

  useEffect(() => {
    const next = searchInput.trim();
    // Sin búsqueda nueva no hay nada que aplicar. Sin esta guarda, el debounce
    // que arranca al montar (y al teclear y borrar lo mismo) devolvía a la
    // página 1 a quien ya había pulsado «Siguiente».
    if (next === search) return;
    const debounce = setTimeout(() => {
      setSearch(next);
      // Toda búsqueda nueva vuelve a la página 1: quedarse en la 3 de un
      // resultado que ahora tiene una sola deja la tabla vacía sin motivo.
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(debounce);
  }, [searchInput, search]);

  // Los filtros de la UI ('ALL') y los de la API (parámetro ausente) no son la
  // misma cosa; la traducción vive aquí, en un solo sitio, para que el efecto y
  // el refresco no puedan discrepar.
  const queryParams = React.useMemo(
    () => ({
      ...(search ? { query: search } : {}),
      ...(kindFilter !== 'ALL' ? { kind: kindFilter } : {}),
      ...(statusFilter !== 'ALL'
        ? { activeOnly: statusFilter === 'ACTIVE' }
        : {}),
      page,
      pageSize: PAGE_SIZE,
    }),
    [search, kindFilter, statusFilter, page],
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listCatalogDirectory(token, queryParams);
        if (cancelled) return;
        setItems(data.items);
        setTotal(data.total);
        setServerCurrency(data.catalogCurrency);
        // El backend acota `pageSize`: se lee de la respuesta, no se asume.
        setPageSize(data.pageSize);
        // Una sola fila devuelta alguna vez basta para saber que el catálogo no
        // está vacío, aunque la búsqueda de ahora no encuentre nada.
        if (data.total > 0) setHasAny(true);
        setLoadError(null);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          apiErrorMessage(err, copy.genericLoadError),
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, queryParams, reloadKey]);

  /**
   * Recarga la página actual SIN pasar por el esqueleto, tras crear, editar o
   * activar/desactivar. El `loading` no se toca a propósito: la tabla ya es
   * correcta en pantalla, y hacerla parpadear a esqueleto por un cambio de una
   * fila es peor que dejarla quieta medio segundo.
   */
  function refreshInPlace(): Promise<void> {
    if (!token) return Promise.resolve();
    return listCatalogDirectory(token, queryParams)
      .then((data) => {
        setItems(data.items);
        setTotal(data.total);
        setServerCurrency(data.catalogCurrency);
        setPageSize(data.pageSize);
        if (data.total > 0) setHasAny(true);
        setLoadError(null);
      })
      .catch((err) => {
        setLoadError(
          apiErrorMessage(err, copy.genericLoadError),
        );
      });
  }

  // DX-455: las plantillas se piden al abrir el formulario (solo ADMIN lo abre).
  useEffect(() => {
    if (!showForm || !token) return;
    let cancelled = false;
    listNoteTemplates(token, { includeInactive: true })
      .then((data) => {
        if (cancelled) return;
        setNoteTemplates(data);
        setNoteTemplatesFailed(false);
      })
      .catch(() => {
        if (!cancelled) setNoteTemplatesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [showForm, token, noteTemplatesKey]);

  function resetForm() {
    setTemplateLink('');
    setTemplateError(null);
    setName('');
    setKind('PROCEDURE');
    setCode('');
    setPrice('');
    setColor(DEFAULT_COLOR);
    setCategory('');
    setPriceError(null);
    setAllowDiscount(true);
    setRequiresPostOpCheck(false);
    setPostOpDays('1');
    setPostOpCheckError(null);
    setPostOpDaysError(null);
    setDuration('');
    setDurationError(null);
    setWarranty('');
    setWarrantyConditions('');
    setWarrantyError(null);
    description.reset([]);
  }

  function openCreate() {
    resetForm();
    setEditingItem(null);
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(item: DentalCatalogItem) {
    setName(item.labelEs);
    setKind(item.kind);
    setCode(item.code);
    setPrice(item.defaultPrice == null ? '' : moneyInputText(item.defaultPrice));
    setColor(item.color);
    setCategory(item.category ?? '');
    setAllowDiscount(item.allowDiscount ?? true);
    setRequiresPostOpCheck(item.requiresPostOpCheck ?? false);
    setPostOpDays(String(item.postOpCheckAfterDays ?? 1));
    setPostOpCheckError(null);
    setPostOpDaysError(null);
    setDuration(item.durationMinutes == null ? '' : String(item.durationMinutes));
    setDurationError(null);
    setWarranty(item.warrantyMonths ? String(item.warrantyMonths) : '');
    setWarrantyConditions(item.warrantyConditions ?? '');
    setWarrantyError(null);
    setTemplateLink(item.clinicalNoteTemplateId ?? '');
    setTemplateError(null);
    description.reset(item.patientDescription);
    setEditingItem(item);
    setFormError(null);
    setShowForm(true);
  }

  // DX-212: `/catalog?item=<id>` abre ese ítem en edición una vez cargado.
  const [openedInitial, setOpenedInitial] = useState(false);
  useEffect(() => {
    if (!initialItemId || openedInitial || !token || !canWrite) return;
    let cancelled = false;
    listCatalogItems(token)
      .then((all) => {
        if (cancelled) return;
        setOpenedInitial(true);
        const item = all.find((i) => i.id === initialItemId);
        if (item) openEdit(item);
      })
      .catch(() => {
        // Sin el ítem, la pantalla sigue igual: el usuario lo busca a mano.
        if (!cancelled) setOpenedInitial(true);
      });
    return () => {
      cancelled = true;
    };
    // `openEdit` solo usa setters estables (`description.reset` es un useCallback sin dependencias).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canWrite, initialItemId, openedInitial, token]);

  // Builds the shared payload from the current form fields. Empty optional
  // fields are omitted (so a blank price/category doesn't send anything) — a
  // known v1 limitation for edit: you can't clear an existing price/category
  // from the UI (the backend partial DTO rejects null for those).
  function buildPayload(
    defaultPrice: number | undefined,
    afterDays: number | null,
    durationMinutes: number | null,
    warrantyMonths: number | null,
  ): CreateCatalogItemInput {
    const trimmedCategory = category.trim();
    return {
      code: code.trim(),
      kind,
      labelEs: name.trim(),
      color,
      // DX-105-bis: la casilla solo existe en los procedimientos; un diagnóstico no la manda.
      ...(kind === 'PROCEDURE' ? { allowDiscount } : {}),
      // DX-566: solo procedimientos; los días, solo con la casilla marcada. Un
      // ítem que pasa a diagnóstico pierde el control en la API.
      ...(kind === 'PROCEDURE' ? { requiresPostOpCheck } : {}),
      ...(kind === 'PROCEDURE' && requiresPostOpCheck && afterDays !== null ? { postOpCheckAfterDays: afterDays } : {}),
      ...durationPatch(durationMinutes),
      ...warrantyPatch(warrantyMonths),
      ...(defaultPrice !== undefined ? { defaultPrice } : {}),
      ...(trimmedCategory ? { category: trimmedCategory } : {}),
      ...templateLinkPatch(),
      // DX-560: la lista ENTERA (los retirados sin tocar), solo si cambió; un diagnóstico no la manda.
      ...(kind === 'PROCEDURE' && description.changed() ? { patientDescription: description.payload() } : {}),
    };
  }

  /**
   * DX-283-bis: la duración solo la lleva un procedimiento; en el alta, si se
   * escribió; en la edición, si cambió (`null` la quita).
   */
  function durationPatch(durationMinutes: number | null): { durationMinutes?: number | null } {
    if (kind !== 'PROCEDURE') return {};
    if (!editingItem) return durationMinutes === null ? {} : { durationMinutes };
    const stored = editingItem.durationMinutes ?? null;
    return durationMinutes === stored ? {} : { durationMinutes };
  }

  /**
   * DX-217: como la duración: en el alta, si se escribió; en la edición, si
   * cambió (`null` la quita). Sin meses no hay condiciones que guardar.
   */
  function warrantyPatch(months: number | null): Pick<CreateCatalogItemInput, 'warrantyMonths' | 'warrantyConditions'> {
    if (kind !== 'PROCEDURE') return {};
    const conditions = months === null ? null : warrantyConditions.trim() || null;
    const storedMonths = editingItem?.warrantyMonths || null;
    const storedConditions = editingItem?.warrantyConditions ?? null;
    return {
      ...(months === storedMonths ? {} : { warrantyMonths: months }),
      ...(conditions === storedConditions ? {} : { warrantyConditions: conditions }),
    };
  }

  /**
   * DX-455: la plantilla solo se manda si cambió (una ligada que se desactivó
   * después daría 400 al volver a mandarla). Un diagnóstico no lleva: si el
   * ítem pasa a diagnóstico, se desliga.
   */
  function templateLinkPatch(): { clinicalNoteTemplateId?: string | null } {
    const stored = editingItem?.clinicalNoteTemplateId ?? null;
    const wanted = kind === 'PROCEDURE' && templateLink !== '' ? templateLink : null;
    return wanted === stored ? {} : { clinicalNoteTemplateId: wanted };
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setPriceError(null);
    setTemplateError(null);
    setPostOpCheckError(null);
    setPostOpDaysError(null);
    setDurationError(null);
    const durationMinutes = kind === 'PROCEDURE' ? parseDurationMinutes(duration) : null;
    if (durationMinutes === undefined) {
      setDurationError(copy.durationInvalid);
      durationRef.current?.focus();
      return;
    }
    setWarrantyError(null);
    const warrantyMonths = kind === 'PROCEDURE' ? parseWarrantyMonths(warranty) : null;
    if (warrantyMonths === undefined) {
      setWarrantyError(copy.warrantyInvalid);
      warrantyRef.current?.focus();
      return;
    }
    const afterDays = kind === 'PROCEDURE' && requiresPostOpCheck ? parsePostOpDays(postOpDays) : null;
    if (kind === 'PROCEDURE' && requiresPostOpCheck && afterDays === null) {
      setPostOpDaysError(copy.postOpDaysInvalid);
      postOpDaysRef.current?.focus();
      return;
    }
    // DX-560: la misma validación que la API, junto al campo de su idioma.
    if (kind === 'PROCEDURE') {
      const localErrors: Record<string, string> = {};
      for (const language of description.offered) {
        const problem = patientDescriptionError(description.texts[language] ?? '');
        if (problem) localErrors[language] = problem;
      }
      description.setErrors(localErrors);
      const firstInvalid = description.offered.find((language) => localErrors[language]);
      if (firstInvalid) {
        document.getElementById(patientDescriptionFieldId(firstInvalid))?.focus();
        return;
      }
      if (patientDescriptionTooLarge(description.payload())) {
        setFormError(PATIENT_DESCRIPTION_MESSAGES.tooLarge);
        return;
      }
    }
    // DX-241: la lectura común de los campos de dinero, en la moneda de la
    // clínica (la de los precios del catálogo).
    const parsedPrice = price.trim() === '' ? null : parseMoneyInput(price, currency ?? '');
    if (parsedPrice && !parsedPrice.ok) {
      setPriceError(parsedPrice.message);
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload(parsedPrice?.ok ? parsedPrice.value : undefined, afterDays, durationMinutes, warrantyMonths);
      if (editingItem) {
        await updateCatalogItem(token, editingItem.id, payload);
      } else {
        await createCatalogItem(token, payload);
      }
      resetForm();
      setEditingItem(null);
      setShowForm(false);
      await refreshInPlace();
    } catch (err) {
      // El 409 en español de la API («Ya existe un ítem del catálogo con ese
      // código») se conserva; un 400 técnico se dice en español.
      const fallback = editingItem
        ? copy.genericUpdateError
        : copy.genericCreateError;
      if (isTemplateLinkError(err)) {
        // DX-455: el error de la plantilla va junto a su campo, con el foco.
        setTemplateError(apiErrorMessage(err, fallback));
        templateSelectRef.current?.focus();
      } else if (kind === 'PROCEDURE' && isDurationError(err)) {
        // DX-283-bis: el 400 de la duración va junto a su campo.
        setDurationError(apiErrorMessage(err, fallback));
        durationRef.current?.focus();
      } else if (kind === 'PROCEDURE' && isWarrantyError(err)) {
        // DX-217: el 400 de la garantía va junto a su campo.
        setWarrantyError(apiErrorMessage(err, fallback));
        warrantyRef.current?.focus();
      } else if (isPostOpCheckError(err)) {
        // DX-566: el 400 del control va junto a su campo (los días o la casilla).
        const message = apiErrorMessage(err, fallback);
        if (/días/i.test(message) && requiresPostOpCheck) {
          setPostOpDaysError(message);
          postOpDaysRef.current?.focus();
        } else {
          setPostOpCheckError(message);
        }
      } else if (kind === 'PROCEDURE' && isPatientDescriptionMessage(apiErrorMessage(err, fallback))) {
        // DX-560: el 400 de la descripción, junto al campo de su idioma si se sabe cuál.
        const message = apiErrorMessage(err, fallback);
        const language = languageForApiError(
          message,
          description.payload(),
          description.offered,
          description.clinicLanguages,
        );
        if (language) {
          description.setErrors({ [language]: message });
          document.getElementById(patientDescriptionFieldId(language))?.focus();
        } else {
          setFormError(message);
        }
      } else {
        setFormError(apiErrorMessage(err, fallback));
      }
    } finally {
      setSaving(false);
    }
  }

  function handleFormOpenChange(next: boolean) {
    setShowForm(next);
    if (!next) {
      setFormError(null);
      setEditingItem(null);
      resetForm();
    }
  }

  async function handleToggleActive(item: DentalCatalogItem) {
    setTogglingId(item.id);
    try {
      await updateCatalogItem(token, item.id, { active: !item.active });
      await refreshInPlace();
    } catch (err) {
      notifyError(
        apiErrorMessage(err, copy.genericToggleError),
        {
          onRetry: () => handleToggleActive(item),
        },
      );
    } finally {
      setTogglingId(null);
    }
  }

  const isEditing = editingItem !== null;

  // Línea de soporte bajo el nombre = la categoría (la especialidad), siempre;
  // el tipo vive solo en su columna. En el teléfono: nombre y precio en la
  // línea 1; categoría · tipo · «Inactivo» en la 2; el código queda en la ficha.
  const columns: DataListColumn<DentalCatalogItem>[] = [
    {
      id: 'name',
      header: copy.colName,
      mobile: 'primary',
      cell: (item) => (
        <span className="flex flex-col">
          {item.labelEs}
          {item.category ? (
            <span className="t-caption font-normal text-muted">{item.category}</span>
          ) : null}
        </span>
      ),
      mobileCell: (item) => item.labelEs,
    },
    {
      id: 'kind',
      header: copy.colKind,
      cell: (item) => KIND_LABELS[item.kind],
      // En la tarjeta la categoría no tiene línea propia: va delante del tipo.
      mobileCell: (item) =>
        item.category ? `${item.category} · ${KIND_LABELS[item.kind]}` : KIND_LABELS[item.kind],
      cellClassName: 'text-muted',
    },
    {
      id: 'code',
      header: copy.colCode,
      mobile: 'hidden',
      cell: (item) => <span className="t-id text-muted">{item.code}</span>,
    },
    {
      id: 'price',
      header: copy.colPrice,
      numeric: true,
      mobile: 'trailing',
      cell: (item) => <PriceCell item={item} currency={currency} stamp={stamp} fallback={copy.priceFallback} />,
      mobileCell: (item) =>
        item.defaultPrice == null && item.kind === 'DIAGNOSIS' ? null : (
          <PriceCell item={item} currency={currency} stamp={stamp} fallback={null} />
        ),
    },
    {
      id: 'status',
      header: copy.colStatus,
      // Solo lo anómalo lleva chip: un «Activo» verde en cada fila es ruido.
      cell: (item) => (item.active ? null : <Badge variant="neutral">{copy.inactive}</Badge>),
    },
  ];

  function rowActions(item: DentalCatalogItem): RowAction[] {
    return [
      {
        label: copy.editAction,
        icon: <Pencil />,
        onSelect: () => openEdit(item),
      },
      {
        label: copy.priceHistoryAction,
        icon: <History />,
        onSelect: () => setHistoryItem(item),
      },
      {
        // No hay DELETE en el catálogo a propósito: un ítem referenciado por un
        // odontograma o un plan no puede desaparecer sin romper esa historia.
        // Desactivar lo saca de los selectores y conserva el registro; por eso
        // no va marcado como destructivo.
        label: item.active ? copy.deactivate : copy.activate,
        icon: item.active ? <EyeOff /> : <Eye />,
        separatorBefore: true,
        disabled: togglingId === item.id,
        onSelect: () => void handleToggleActive(item),
      },
    ];
  }

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        meta={<ClinicWideNote>{copy.clinicWideNote}</ClinicWideNote>}
      />

      {/* Un solo bloque apretado (12px) para filtrar → contar → leer: los tres
          pasos son el mismo gesto. La separación grande de la página es la que
          hay sobre él, contra la cabecera. El `FormModal` vive dentro sin
          alterar el ritmo: cerrado no pinta nada y abierto se va a un portal, así
          que no ocupa hueco en la columna. */}
      <div className="flex flex-col gap-3">
        <ListToolbar
          searchLabel={copy.searchLabel}
          searchPlaceholder={copy.searchPlaceholder}
          value={searchInput}
          onChange={setSearchInput}
          action={
            canWrite ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={() => setPriceChangeOpen(true)}>
                  <TrendingUp /> {copy.priceChange}
                </Button>
                <Button type="button" onClick={openCreate}>
                  <Plus /> {copy.addToggle}
                </Button>
              </div>
            ) : undefined
          }
        >
          <NativeSelect
            aria-label={copy.filterKindLabel}
            value={kindFilter}
            onChange={(e) => {
              setKindFilter(e.target.value as KindFilter);
              setPage(1);
            }}
            className="sm:w-48"
          >
            <option value="ALL">{copy.filterAll}</option>
            {KIND_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label={copy.filterStatusLabel}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter);
              setPage(1);
            }}
            className="sm:w-48"
          >
            <option value="ALL">{copy.filterAllStatuses}</option>
            <option value="ACTIVE">{copy.filterActive}</option>
            <option value="INACTIVE">{copy.filterInactive}</option>
          </NativeSelect>
        </ListToolbar>

        <FormModal
          open={showForm}
          onOpenChange={handleFormOpenChange}
          title={isEditing ? copy.editTitle : copy.createTitle}
          // Solo al crear: al editar, «Crea un procedimiento…» describía otra cosa.
          description={isEditing ? undefined : copy.formDescription}
          onSubmit={handleSubmit}
          submitLabel={isEditing ? copy.editSubmit : copy.submit}
          submitting={saving}
          error={formError}
          size="lg"
          touchTargets
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField htmlFor="catalog-name" label={copy.nameLabel}>
              <Input
                id="catalog-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </FormField>
            <FormField
              htmlFor="catalog-kind"
              label={copy.kindLabel}
              hint={copy.kindHint}
            >
              <NativeSelect
                id="catalog-kind"
                required
                value={kind}
                onChange={(e) => setKind(e.target.value as CatalogKind)}
              >
                {KIND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} ({opt.example})
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              htmlFor="catalog-code"
              label={copy.codeLabel}
              hint={copy.codeHint}
            >
              <Input
                id="catalog-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </FormField>
            <FormField
              htmlFor="catalog-price"
              label={copy.priceLabel}
              hint={copy.priceHint}
              error={priceError}
            >
              <MoneyInput
                money={stamp.money}
                id="catalog-price"
                currency={currency ?? ''}
                value={price}
                onValueChange={(text) => {
                  setPrice(text);
                  setPriceError(null);
                }}
                aria-invalid={priceError ? true : undefined}
                aria-describedby={priceError ? fieldErrorId('catalog-price') : undefined}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              htmlFor="catalog-category"
              label={copy.categoryLabel}
              hint={copy.categoryHint}
            >
              <Input
                id="catalog-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </FormField>
            <FormField
              htmlFor="catalog-color"
              label={copy.colorLabel}
              hint={copy.colorHint}
            >
              <Input
                id="catalog-color"
                type="color"
                required
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-10 w-16 cursor-pointer p-1"
              />
            </FormField>
          </div>

          {/* DX-283-bis: la duración solo la tiene un procedimiento (lo que se agenda). */}
          {kind === 'PROCEDURE' ? (
            <FormField
              htmlFor="catalog-duration"
              label={copy.durationLabel}
              hint={copy.durationHint}
              error={durationError}
              className="sm:max-w-56"
            >
              <Input
                ref={durationRef}
                id="catalog-duration"
                // Sin min/max/step nativos: el aviso es el nuestro, en español y junto al campo.
                type="number"
                inputMode="numeric"
                value={duration}
                onChange={(e) => {
                  setDuration(e.target.value);
                  setDurationError(null);
                }}
                aria-invalid={durationError ? true : undefined}
                className="tabular-nums"
              />
            </FormField>
          ) : null}

          {/* DX-217: la garantía; las condiciones, solo con meses escritos. */}
          {kind === 'PROCEDURE' ? (
            <FormField
              htmlFor="catalog-warranty"
              label={copy.warrantyLabel}
              hint={copy.warrantyHint}
              error={warrantyError}
              className="sm:max-w-56"
            >
              <Input
                ref={warrantyRef}
                id="catalog-warranty"
                // Sin min/max nativos: el aviso es el nuestro, en español y junto al campo.
                type="number"
                inputMode="numeric"
                value={warranty}
                onChange={(e) => {
                  setWarranty(e.target.value);
                  setWarrantyError(null);
                }}
                aria-invalid={warrantyError ? true : undefined}
                className="tabular-nums"
              />
            </FormField>
          ) : null}
          {kind === 'PROCEDURE' && parseWarrantyMonths(warranty) ? (
            <FormField
              htmlFor="catalog-warranty-conditions"
              label={copy.warrantyConditionsLabel}
              hint={copy.warrantyConditionsHint}
            >
              <Textarea
                id="catalog-warranty-conditions"
                maxLength={600}
                value={warrantyConditions}
                onChange={(e) => setWarrantyConditions(e.target.value)}
              />
            </FormField>
          ) : null}

          {/* DX-105-bis: un diagnóstico no tiene precio: nada que descontar. */}
          {kind === 'PROCEDURE' ? (
            <Checkbox
              id="catalog-allow-discount"
              checked={allowDiscount}
              onChange={(e) => setAllowDiscount(e.target.checked)}
              label={copy.allowDiscountLabel}
              description={copy.allowDiscountHint}
            />
          ) : null}
          {kind === 'PROCEDURE' ? (
            <div className="flex flex-col gap-3">
              <Checkbox
                id="catalog-post-op-check"
                checked={requiresPostOpCheck}
                onChange={(e) => {
                  setRequiresPostOpCheck(e.target.checked);
                  setPostOpCheckError(null);
                  setPostOpDaysError(null);
                }}
                label={copy.postOpCheckLabel}
                description={copy.postOpCheckHint}
                error={postOpCheckError}
              />
              {requiresPostOpCheck ? (
                <FormField
                  htmlFor="catalog-post-op-days"
                  label={copy.postOpDaysLabel}
                  hint={copy.postOpDaysHint}
                  error={postOpDaysError}
                  className="sm:max-w-56 sm:pl-7"
                >
                  <Input
                    ref={postOpDaysRef}
                    id="catalog-post-op-days"
                    // Sin min/max nativos: el aviso fuera de rango es el nuestro, en español y junto al campo.
                    type="number"
                    inputMode="numeric"
                    value={postOpDays}
                    onChange={(e) => {
                      setPostOpDays(e.target.value);
                      setPostOpDaysError(null);
                    }}
                    aria-invalid={postOpDaysError ? true : undefined}
                    className="tabular-nums"
                  />
                </FormField>
              ) : null}
            </div>
          ) : null}
          {kind === 'PROCEDURE' ? (
            <TemplateLinkField
              templates={noteTemplates}
              failed={noteTemplatesFailed}
              onRetry={() => {
                setNoteTemplatesFailed(false);
                setNoteTemplates(null);
                setNoteTemplatesKey((k) => k + 1);
              }}
              value={templateLink}
              onChange={(next) => {
                setTemplateLink(next);
                setTemplateError(null);
              }}
              error={templateError}
              selectRef={templateSelectRef}
            />
          ) : null}
          {kind === 'PROCEDURE' ? <PatientDescriptionField editor={description} /> : null}
        </FormModal>

        {canWrite ? (
          <>
            <PriceChangeWizard
              open={priceChangeOpen}
              onOpenChange={setPriceChangeOpen}
              token={token}
              currency={currency}
              stamp={stamp}
              onApplied={() => void refreshInPlace()}
            />
            <PriceHistoryDialog
              open={historyItem !== null}
              onOpenChange={(next) => {
                if (!next) setHistoryItem(null);
              }}
              token={token}
              item={historyItem}
              currency={currency}
              stamp={stamp}
            />
          </>
        ) : null}

        {currencyUnknown ? (
          // Los precios siguen siendo correctos (sin símbolo): una nota, no una sección rota.
          <SedeConfigError kind="currency" variant="note" onRetry={locationsState.retry} />
        ) : null}
        <SedeStampNote stamp={stamp} />

        {!loading && !loadError && hasAny ? (
          <ResultCount
            total={total}
            noun={copy.countNoun}
            nounPlural={copy.countNounPlural}
          />
        ) : null}

        <AsyncSection
          loading={loading}
          error={loadError}
          onRetry={() => setReloadKey((k) => k + 1)}
          retryLabel={copy.retry}
          // "Todavía no hay catálogo" y "la búsqueda no encuentra nada" son
          // situaciones distintas y solo la segunda tiene remedio desde aquí, así
          // que solo esa ofrece limpiar los filtros.
          isEmpty={items.length === 0}
          emptyTitle={isFiltering ? copy.noMatches : copy.empty}
          emptyDescription={isFiltering ? copy.noMatchesHint : canWrite ? copy.emptyHint : copy.emptyHintReadOnly}
          emptyAction={
            isFiltering ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={clearFilters}
              >
                {copy.clearFilters}
              </Button>
            ) : undefined
          }
          skeleton={<TableSkeleton rows={5} />}
        >
          <DataList
            label={copy.tableLabel}
            rows={items}
            columns={columns}
            getRowKey={(item) => item.id}
            onRowClick={canWrite ? openEdit : undefined}
            leading={(item) => (
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-full ring-1 ring-inset ring-border"
                style={{ backgroundColor: item.color }}
              />
            )}
            rowActions={canWrite ? rowActions : undefined}
            getRowLabel={(item) => item.labelEs}
          />
        </AsyncSection>

        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          disabled={loading}
        />
      </div>
    </>
  );
}

/**
 * DX-455: «Plantilla de evolución» del procedimiento: las activas y «Sin
 * plantilla». Si la ligada se desactivó, se sigue viendo («… (desactivada)»,
 * no elegible) para que la administración entienda por qué no se sugiere.
 */
function TemplateLinkField({
  templates,
  failed,
  onRetry,
  value,
  onChange,
  error,
  selectRef,
}: {
  templates: NoteTemplate[] | null;
  failed: boolean;
  onRetry: () => void;
  value: string;
  onChange: (next: string) => void;
  error: string | null;
  selectRef: React.Ref<HTMLSelectElement>;
}) {
  const id = 'catalog-note-template';
  const active = (templates ?? [])
    .filter((t) => t.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const linked = value ? (templates ?? []).find((t) => t.id === value) ?? null : null;
  const linkedUnavailable = value !== '' && templates !== null && (!linked || !linked.active);
  const hint =
    linkedUnavailable && linked ? copy.templateInactiveHint(linked.name) : copy.templateHint;

  if (failed) {
    return (
      <FormField htmlFor={id} label={copy.templateLabel}>
        <FieldError label={copy.templatesError} onRetry={onRetry} retryId={id} className="h-11 sm:h-10" />
      </FormField>
    );
  }
  if (templates === null) {
    return (
      <FormField htmlFor={id} label={copy.templateLabel}>
        <p id={id} role="status" className="flex h-11 items-center text-sm text-muted sm:h-10">
          {copy.templatesLoading}
        </p>
      </FormField>
    );
  }
  return (
    <FormField htmlFor={id} label={copy.templateLabel} hint={hint} error={error}>
      <NativeSelect
        id={id}
        ref={selectRef}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{copy.templateNone}</option>
        {linkedUnavailable ? (
          <option value={value} disabled>
            {linked ? copy.templateInactive(linked.name) : copy.templateMissing}
          </option>
        ) : null}
        {active.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </NativeSelect>
    </FormField>
  );
}
