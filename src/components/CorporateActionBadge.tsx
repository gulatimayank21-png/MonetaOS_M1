import React from 'react';
import { CalendarClock } from 'lucide-react';
import { CorporateActionAlertItem } from '../types';
import { formatCorporateActionExLabel } from '../utils/corporateActionsFeed';

interface CorporateActionBadgeProps {
  alerts?: CorporateActionAlertItem[];
  compact?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}

const TYPE_STYLES: Record<CorporateActionAlertItem['actionType'], string> = {
  SPLIT: 'bg-amber-100 text-amber-950 border-amber-300',
  BONUS: 'bg-violet-100 text-violet-950 border-violet-300',
  DEMERGER: 'bg-orange-100 text-orange-950 border-orange-300',
  MERGER: 'bg-sky-100 text-sky-950 border-sky-300',
  OTHER: 'bg-slate-100 text-slate-800 border-slate-300',
};

export const CorporateActionBadge: React.FC<CorporateActionBadgeProps> = ({
  alerts,
  compact = false,
  onClick,
}) => {
  if (!alerts || alerts.length === 0) return null;

  const primary = alerts[0];
  const exLabel = formatCorporateActionExLabel(primary);
  const styleClass = TYPE_STYLES[primary.actionType] || TYPE_STYLES.OTHER;
  const tooltipLines = alerts
    .map(
      (a) =>
        `${a.actionType} (Ex: ${a.exDate || a.exDateIso || 'TBD'}${
          a.recordDate ? `, Rec: ${a.recordDate}` : ''
        }): ${a.subject}`
    )
    .join('\n');

  const labelText = compact
    ? `${primary.actionType} ${exLabel}`
    : `${primary.actionType} • Ex ${exLabel}${alerts.length > 1 ? ` (+${alerts.length - 1})` : ''}`;

  return (
    <span
      onClick={onClick}
      title={tooltipLines}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-mono font-bold leading-none shrink-0 ${styleClass} ${
        onClick ? 'cursor-pointer hover:opacity-85 transition-opacity' : ''
      }`}
    >
      <CalendarClock className="w-2.5 h-2.5 shrink-0" />
      <span>{labelText}</span>
    </span>
  );
};
