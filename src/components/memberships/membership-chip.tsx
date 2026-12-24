import { IdCard } from 'lucide-react';
import { membershipChipText, type MembershipFlag } from '@/lib/memberships/membership-flag';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

/**
 * «Socio · al día / en mora» (DX-206) en la ficha, la cita y «En clínica». En
 * mora avisa (ámbar): ni lo incluido ni el descuento se aplican hasta pagar.
 */
export function MembershipChip({
  flag,
  className,
  compact = false,
}: {
  flag: MembershipFlag | null | undefined;
  className?: string;
  /** En la tarjeta de la agenda: una línea, sin icono. */
  compact?: boolean;
}) {
  const text = membershipChipText(flag);
  if (!flag || !text) return null;
  return (
    <Badge
      variant={flag.status === 'PAST_DUE' ? 'warning' : 'neutral'}
      data-testid="membership-chip"
      title={`${text} · ${flag.planName}`}
      className={cn(className)}
    >
      {compact ? null : <IdCard aria-hidden className="size-3.5 shrink-0" />}
      <span className="min-w-0 truncate">{text}</span>
    </Badge>
  );
}
