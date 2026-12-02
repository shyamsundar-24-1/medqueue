export interface ScheduleRuleCandidate {
  id?: string;
  clinic_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  tier: string;
  is_active: boolean;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const TIER_LABELS: Record<string, string> = {
  regular: 'Regular',
  priority_reserved: 'Priority',
  sunday_holiday: 'Sunday / Holiday',
  after_hours: 'After-Hours',
};

const toMinutes = (timeStr: string) => {
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

const formatRuleTime = (hhmm: string) => {
  const [hStr, mStr] = hhmm.slice(0, 5).split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${mStr} ${period}`;
};

/**
 * Validates a new weekly rule against existing active rules across all clinics.
 * - Cross-clinic overlaps on the same day are always blocked.
 * - Within the same clinic, Regular and Priority Reserved are allowed in parallel;
 *   all other same-clinic overlaps are blocked.
 */
export function findAvailabilityRuleConflict(
  existingRules: ScheduleRuleCandidate[],
  candidate: Omit<ScheduleRuleCandidate, 'is_active'>,
  getClinicName: (clinicId: string) => string
): string | null {
  const startMins = toMinutes(candidate.start_time);
  const endMins = toMinutes(candidate.end_time);

  const crossClinicConflict = existingRules.find((r) => {
    if (r.clinic_id === candidate.clinic_id || r.day_of_week !== candidate.day_of_week || !r.is_active) {
      return false;
    }
    const rStart = toMinutes(r.start_time);
    const rEnd = toMinutes(r.end_time);
    return startMins < rEnd && endMins > rStart;
  });

  if (crossClinicConflict) {
    const clinicName = getClinicName(crossClinicConflict.clinic_id);
    const tierLabel = TIER_LABELS[crossClinicConflict.tier] || crossClinicConflict.tier.replace('_', ' ');
    return `Time conflict on ${DAYS[candidate.day_of_week]}: overlaps with your existing ${tierLabel} rule at ${clinicName} (${formatRuleTime(crossClinicConflict.start_time)} – ${formatRuleTime(crossClinicConflict.end_time)}).`;
  }

  const sameClinicConflict = existingRules.find((r) => {
    if (r.clinic_id !== candidate.clinic_id || r.day_of_week !== candidate.day_of_week || !r.is_active) {
      return false;
    }
    const isParallelRegularPriority =
      (candidate.tier === 'regular' && r.tier === 'priority_reserved') ||
      (candidate.tier === 'priority_reserved' && r.tier === 'regular');
    if (isParallelRegularPriority) return false;
    const rStart = toMinutes(r.start_time);
    const rEnd = toMinutes(r.end_time);
    return startMins < rEnd && endMins > rStart;
  });

  if (sameClinicConflict) {
    const tierLabel = TIER_LABELS[sameClinicConflict.tier] || sameClinicConflict.tier.replace('_', ' ');
    return `Time conflict on ${DAYS[candidate.day_of_week]}: overlaps with your existing ${tierLabel} rule at this clinic (${formatRuleTime(sameClinicConflict.start_time)} – ${formatRuleTime(sameClinicConflict.end_time)}). Choose a non-overlapping time window.`;
  }

  return null;
}
