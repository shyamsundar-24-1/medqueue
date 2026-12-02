import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface TriageNoticeBannerProps {
  compact?: boolean;
}

export const TriageNoticeBanner: React.FC<TriageNoticeBannerProps> = ({ compact = false }) => {
  return (
    <div className={`triage-notice-banner bg-amber-50/90 border border-amber-200/90 rounded-lg text-amber-900 ${compact ? 'p-2.5 text-xs' : 'p-3.5 text-sm'} flex items-start gap-3`}>
      <AlertTriangle className={`text-amber-600 shrink-0 ${compact ? 'w-4 h-4 mt-0.5' : 'w-5 h-5 mt-0.5'}`} />
      <div>
        <p className="triage-notice-title font-semibold text-amber-950">Clinical Integrity & Fair Queue Notice</p>
        <p className="triage-notice-body text-amber-800 mt-0.5 leading-relaxed">
          Paid priority tokens guarantee reserved slots in separate capacity caps. They <strong>never automatically overtake already checked-in patients</strong>. Additionally, <strong>clinical emergency triage overrides all commercial booking tiers</strong>.
        </p>
      </div>
    </div>
  );
};
