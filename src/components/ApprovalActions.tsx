import { Eye, UserCheck, UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/hooks/useI18n';
import type { GuestRole } from '@/types';

interface ApprovalActionsProps {
  guestId: string;
  guestName: string;
  compact?: boolean;
  onApprove: (guestId: string, role: GuestRole) => void;
  onDeny: (guestId: string) => void;
}

/**
 * Shared Host approval actions. Uses Primer accent blue (not green) to preserve
 * the single green primary action rule for Run.
 */
export function ApprovalActions({
  guestId,
  guestName,
  compact = false,
  onApprove,
  onDeny,
}: ApprovalActionsProps) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <Button variant="accent" size="sm" onClick={() => onApprove(guestId, 'editor')}>
        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{compact ? t('approval.editShort') : t('approval.approveEdit')}</span>
      </Button>
      <Button variant="default" size="sm" onClick={() => onApprove(guestId, 'viewer')}>
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{compact ? t('approval.viewShort') : t('approval.viewOnly')}</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onDeny(guestId)}
        aria-label={`${t('approval.deny')} ${guestName}`}
        className="text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
      >
        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
        {!compact && <span>{t('approval.deny')}</span>}
      </Button>
    </div>
  );
}
