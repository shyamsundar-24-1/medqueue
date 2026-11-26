import React from 'react';
import { TokenStatus } from '../../types/healthcare';
import { Badge } from './Badge';

interface StatusIndicatorProps {
  status: TokenStatus;
  isTriage?: boolean;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({ status, isTriage }) => {
  if (isTriage || status === 'triage_override') {
    return (
      <Badge variant="rose" className="font-semibold animate-pulse">
        ● Clinical Triage Priority
      </Badge>
    );
  }

  switch (status) {
    case 'in_consultation':
      return <Badge variant="teal">● In Consultation</Badge>;
    case 'checked_in':
      return <Badge variant="emerald">● Checked In (In Clinic)</Badge>;
    case 'booked':
      return <Badge variant="slate">○ Confirmed (Waiting Arrival)</Badge>;
    case 'completed':
      return <Badge variant="navy">✓ Completed</Badge>;
    case 'cancelled':
      return <Badge variant="rose">✕ Cancelled</Badge>;
    default:
      return <Badge variant="slate">{status}</Badge>;
  }
};
