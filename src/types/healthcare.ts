export type UserRole =
  | 'guest'
  | 'patient'
  | 'doctor'
  | 'clinic_owner'
  | 'receptionist'
  | 'admin'
  | 'super_admin';

export type TokenStatus =
  | 'booked'
  | 'checked_in'
  | 'in_consultation'
  | 'triage_override'
  | 'completed'
  | 'cancelled';

export interface IndoreLocality {
  id: string;
  name: string;
  popularClinicsCount: number;
}
