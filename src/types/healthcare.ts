export type UserRole = 
  | 'guest'
  | 'patient'
  | 'doctor'
  | 'clinic_owner'
  | 'receptionist'
  | 'admin'
  | 'super_admin';

export type AppointmentType = 
  | 'regular'
  | 'priority_reserved'
  | 'sunday_holiday'
  | 'after_hours'
  | 'home_visit_preview'
  | 'teleconsult_preview';

export type TokenStatus = 
  | 'booked'
  | 'checked_in'
  | 'in_consultation'
  | 'triage_override'
  | 'completed'
  | 'cancelled';

export interface Doctor {
  id: string;
  name: string;
  title: string;
  specialty: string;
  subSpecialties: string[];
  qualifications: string;
  experienceYears: number;
  clinicId: string;
  clinicName: string;
  locality: string; // Indore locality e.g. Vijay Nagar, Palasia
  rating: number;
  reviewCount: number;
  avatarUrl: string;
  registrationNumber: string;
  isVerified: boolean;
  offersSunday: boolean;
  offersAfterHours: boolean;
  regularFee: number;
  priorityFee: number;
  regularCapacityPerDay: number;
  priorityCapacityPerDay: number;
  availableRegularTokensToday: number;
  availablePriorityTokensToday: number;
}

export interface Clinic {
  id: string;
  name: string;
  locality: string;
  address: string;
  phone: string;
  isVerified: boolean;
  doctorsCount: number;
  totalRegularCapacity: number;
  totalPriorityCapacity: number;
  openSunday: boolean;
  openAfterHours: boolean;
}

export interface QueueToken {
  id: string;
  tokenNumber: string; // e.g. "REG-014", "PRIO-004", "EMG-001"
  patientName: string;
  patientPhone: string;
  patientAge: number;
  patientGender: 'M' | 'F' | 'Other';
  doctorId: string;
  doctorName: string;
  type: AppointmentType;
  status: TokenStatus;
  checkInTime?: string;
  slotTime: string;
  triagePriority: boolean;
  triageReason?: string;
  queueSequence: number; // Enforces check-in order: priority tickets cannot overtake checked-in patients
  notes?: string;
}

export interface IndoreLocality {
  id: string;
  name: string;
  popularClinicsCount: number;
}
