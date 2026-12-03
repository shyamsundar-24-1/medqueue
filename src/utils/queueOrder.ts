export interface QueueSortableAppointment {
  appointment_status: string;
  tier: string;
  scheduled_start_utc: string;
  token_number: string;
}

const STATUS_RANK: Record<string, number> = {
  in_consultation: 0,
  checked_in: 1,
  confirmed: 2,
};

const SLOT_WINDOW_MS = 30 * 60 * 1000;

/**
 * Orders active appointments consistently:
 * 1. Currently in-consultation patient stays first.
 * 2. Checked-in patients: grouped by 30-min slot window; within the same window,
 *    Priority Reserved patients go before Regular OPD (preventing far-future early arrivals
 *    from starving earlier checked-in Regular patients).
 * 3. Scheduled (confirmed, not yet arrived) patients: sorted by slot time, with Priority first at identical times.
 */
export function sortQueueAppointments<T extends QueueSortableAppointment>(appointments: T[]): T[] {
  return [...appointments].sort((a, b) => {
    const statusA = STATUS_RANK[a.appointment_status] ?? 3;
    const statusB = STATUS_RANK[b.appointment_status] ?? 3;
    if (statusA !== statusB) return statusA - statusB;

    const timeA = new Date(a.scheduled_start_utc).getTime();
    const timeB = new Date(b.scheduled_start_utc).getTime();

    if (statusA === 1) {
      const windowA = Math.floor(timeA / SLOT_WINDOW_MS);
      const windowB = Math.floor(timeB / SLOT_WINDOW_MS);
      if (windowA !== windowB) return windowA - windowB;

      const prioA = a.tier === 'priority_reserved' ? 0 : 1;
      const prioB = b.tier === 'priority_reserved' ? 0 : 1;
      if (prioA !== prioB) return prioA - prioB;
    }

    if (timeA !== timeB) return timeA - timeB;

    if (statusA === 2) {
      const prioA = a.tier === 'priority_reserved' ? 0 : 1;
      const prioB = b.tier === 'priority_reserved' ? 0 : 1;
      if (prioA !== prioB) return prioA - prioB;
    }

    return a.token_number.localeCompare(b.token_number);
  });
}
