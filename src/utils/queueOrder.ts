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

/**
 * Orders active same-day appointments so that:
 * 1. Currently in-consultation patient stays first.
 * 2. Checked-in Priority Reserved patients are served ahead of checked-in Regular OPD patients.
 * 3. Scheduled (not yet checked in) patients follow, ordered by slot time then priority.
 */
export function sortQueueAppointments<T extends QueueSortableAppointment>(appointments: T[]): T[] {
  return [...appointments].sort((a, b) => {
    const statusA = STATUS_RANK[a.appointment_status] ?? 3;
    const statusB = STATUS_RANK[b.appointment_status] ?? 3;
    if (statusA !== statusB) return statusA - statusB;

    if (statusA === 1) {
      const prioA = a.tier === 'priority_reserved' ? 0 : 1;
      const prioB = b.tier === 'priority_reserved' ? 0 : 1;
      if (prioA !== prioB) return prioA - prioB;
    }

    const timeA = new Date(a.scheduled_start_utc).getTime();
    const timeB = new Date(b.scheduled_start_utc).getTime();
    if (timeA !== timeB) return timeA - timeB;

    if (statusA === 2) {
      const prioA = a.tier === 'priority_reserved' ? 0 : 1;
      const prioB = b.tier === 'priority_reserved' ? 0 : 1;
      if (prioA !== prioB) return prioA - prioB;
    }

    return a.token_number.localeCompare(b.token_number);
  });
}
