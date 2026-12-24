'use client';
import { useEffect, useState } from 'react';
import { IdCard, Lock, Pencil, Plus } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { clinicBaseCurrency } from '@/lib/locations/location-settings';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { listMembershipPlans, type MembershipPlan } from '@/lib/memberships/memberships-api';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { AsyncSection } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { MembershipPlanFormModal } from './membership-plan-form-modal';
import { feeText, includedText, monthsText } from './plan-terms';

export const plansCopy = {
  forbiddenTitle: 'Solo administración define los planes de la clínica',
  forbiddenHint: 'Recepción da de alta a los pacientes desde su ficha.',
  newPlan: 'Nuevo plan',
  count: (n: number) => (n === 1 ? '1 plan' : `${n} planes`),
  loadError: 'No pudimos cargar los planes.',
  empty: 'Todavía no hay planes',
  emptyHint: 'Crea uno para ofrecer, por ejemplo, dos limpiezas al año y un descuento a cambio de una cuota.',
  table: 'Planes de la clínica',
  colName: 'Plan',
  colFee: 'Cuota',
  colIncluded: 'Incluye',
  colMembers: 'Socios',
  colStatus: 'Estado',
  signup: (amount: string) => `Alta: ${amount}`,
  percent: (text: string) => `${text} en lo demás`,
  term: (text: string) => `Permanencia: ${text}`,
  members: (n: number) => (n === 1 ? '1 socio' : `${n} socios`),
  active: 'Activo',
  inactive: 'Desactivado',
  edit: 'Editar',
  saved: (name: string) => `Plan «${name}» guardado.`,
};
const copy = plansCopy;

interface MembershipPlansManagerProps {
  token: string;
  /** Solo ADMIN (la API exige el rol). */
  allowed: boolean;
  locations: ClinicLocation[];
}

/** Ajustes › Planes de la clínica (DX-206): lo que ofrece la clínica a sus socios. */
export function MembershipPlansManager({ token, allowed, locations }: MembershipPlansManagerProps) {
  if (!allowed) {
    return <EmptyState role="status" icon={<Lock aria-hidden />} title={copy.forbiddenTitle} description={copy.forbiddenHint} />;
  }
  return <PlansList token={token} locations={locations} />;
}

function PlansList({ token, locations }: { token: string; locations: ClinicLocation[] }) {
  const stamp = useSedeStamp(token);
  const [rows, setRows] = useState<MembershipPlan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [modal, setModal] = useState<{ open: boolean; key: number; plan: MembershipPlan | null }>({
    open: false,
    key: 0,
    plan: null,
  });

  useEffect(() => {
    let cancelled = false;
    listMembershipPlans(token, { includeInactive: true })
      .then((plans) => {
        if (cancelled) return;
        setRows(plans);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  const openModal = (plan: MembershipPlan | null) => setModal((m) => ({ open: true, key: m.key + 1, plan }));
  const percentText = (p: MembershipPlan) =>
    p.discountPercent > 0 && stamp.fmt ? copy.percent(stamp.fmt.percent(p.discountPercent, 2)) : null;
  const included = (p: MembershipPlan) => [includedText(p.benefits), percentText(p)].filter(Boolean).join(' · ') || '—';

  const columns: DataListColumn<MembershipPlan>[] = [
    {
      id: 'name',
      header: copy.colName,
      mobile: 'primary',
      cell: (p) => <span className="break-words font-medium">{p.name}</span>,
    },
    {
      id: 'fee',
      header: copy.colFee,
      cell: (p) => (
        <span className="flex flex-col tabular-nums">
          <span>{feeText(p, stamp.money)}</span>
          {p.signupFee > 0 ? (
            <span className="t-caption text-muted">{copy.signup(stamp.money(p.signupFee, p.currency))}</span>
          ) : null}
          {p.minimumTermMonths > 0 ? (
            <span className="t-caption text-muted">{copy.term(monthsText(p.minimumTermMonths))}</span>
          ) : null}
        </span>
      ),
      mobileCell: (p) => feeText(p, stamp.money),
    },
    { id: 'included', header: copy.colIncluded, cell: included },
    {
      id: 'members',
      header: copy.colMembers,
      numeric: true,
      cell: (p) => p.activeMembers,
      mobileCell: (p) => copy.members(p.activeMembers),
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (p) => (
        <Badge variant={p.active ? 'success' : 'neutral'} dot>
          {p.active ? copy.active : copy.inactive}
        </Badge>
      ),
    },
  ];

  const newPlan = (
    <Button type="button" onClick={() => openModal(null)}>
      <Plus aria-hidden /> {copy.newPlan}
    </Button>
  );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <SedeStampNote stamp={stamp} />
      {rows && rows.length > 0 ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted tabular-nums">{copy.count(rows.length)}</p>
          {newPlan}
        </div>
      ) : null}
      <AsyncSection
        loading={rows === null && error === null}
        error={error}
        onRetry={() => {
          setError(null);
          setReloadKey((k) => k + 1);
        }}
        isEmpty={rows?.length === 0}
        emptyTitle={copy.empty}
        emptyDescription={copy.emptyHint}
        emptyIcon={<IdCard aria-hidden />}
        emptyAction={newPlan}
      >
        <DataList
          label={copy.table}
          rows={rows ?? []}
          columns={columns}
          getRowKey={(p) => p.id}
          getRowLabel={(p) => p.name}
          rowActions={(p) => [{ label: copy.edit, icon: <Pencil />, onSelect: () => openModal(p) }]}
        />
      </AsyncSection>
      <MembershipPlanFormModal
        key={modal.key}
        open={modal.open}
        onOpenChange={(open) => setModal((m) => ({ ...m, open }))}
        token={token}
        plan={modal.plan}
        defaultCurrency={clinicBaseCurrency(locations) ?? ''}
        money={stamp.money}
        onSaved={(saved) => {
          setRows((prev) =>
            prev?.some((p) => p.id === saved.id)
              ? prev.map((p) => (p.id === saved.id ? saved : p))
              : [...(prev ?? []), saved],
          );
          setAnnouncement(copy.saved(saved.name));
        }}
      />
    </div>
  );
}
