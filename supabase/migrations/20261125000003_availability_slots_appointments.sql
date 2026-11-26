-- ==============================================================================
-- MIGRATION 03: Availability, Slots, Slot Holds, Appointments & Price Snapshots
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

-- 1. Appointment Types & Status Enums (Separating appointment status from payment status)
CREATE TYPE appointment_tier_type AS ENUM (
  'regular',
  'priority_reserved',
  'sunday_holiday',
  'after_hours',
  'home_visit',
  'teleconsult'
);

CREATE TYPE appointment_status_type AS ENUM (
  'pending_payment',
  'confirmed',
  'checked_in',
  'in_consultation',
  'completed',
  'cancelled_by_patient',
  'cancelled_by_doctor',
  'no_show'
);

CREATE TYPE payment_status_type AS ENUM (
  'unpaid',
  'authorized',
  'captured',
  'refund_pending',
  'refunded',
  'failed'
);

CREATE TYPE slot_status_type AS ENUM (
  'available',
  'held',
  'booked',
  'blocked'
);

-- 2. Availability Rules (Recurring weekly patterns)
CREATE TABLE IF NOT EXISTS public.availability_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Sunday, 6=Saturday
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  tier appointment_tier_type NOT NULL DEFAULT 'regular',
  slot_duration_minutes INTEGER NOT NULL DEFAULT 15,
  max_capacity INTEGER NOT NULL DEFAULT 20,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CHECK (start_time < end_time)
);

-- 3. Availability Exceptions (Specific date overrides, holidays, leaves)
CREATE TABLE IF NOT EXISTS public.availability_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
  exception_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  is_available BOOLEAN NOT NULL DEFAULT false, -- false = on leave / holiday closure
  reason VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. Appointment Slots (Individual bookable slots with UTC timestamps and Asia/Kolkata convenience view)
CREATE TABLE IF NOT EXISTS public.appointment_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  slot_start_utc TIMESTAMPTZ NOT NULL,
  slot_end_utc TIMESTAMPTZ NOT NULL,
  tier appointment_tier_type NOT NULL DEFAULT 'regular',
  status slot_status_type NOT NULL DEFAULT 'available',
  capacity INTEGER NOT NULL DEFAULT 1,
  booked_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CHECK (slot_start_utc < slot_end_utc)
);

-- 5. Slot Holds (Concurrency lock during 10-minute checkout checkout)
CREATE TABLE IF NOT EXISTS public.slot_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id UUID NOT NULL REFERENCES public.appointment_slots(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at_utc TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc', now()) + INTERVAL '10 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 6. Appointments
CREATE TABLE IF NOT EXISTS public.appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_reference VARCHAR(20) UNIQUE NOT NULL, -- e.g. "MQ-IND-202611-9871"
  patient_id UUID NOT NULL REFERENCES public.profiles(id),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id),
  slot_id UUID REFERENCES public.appointment_slots(id),
  
  -- Time tracking (UTC stored)
  scheduled_start_utc TIMESTAMPTZ NOT NULL,
  scheduled_end_utc TIMESTAMPTZ NOT NULL,
  
  -- Status separation
  appointment_status appointment_status_type NOT NULL DEFAULT 'confirmed',
  payment_status payment_status_type NOT NULL DEFAULT 'unpaid',
  tier appointment_tier_type NOT NULL DEFAULT 'regular',
  
  -- Token and check-in tracking
  token_number VARCHAR(20) NOT NULL, -- e.g., "REG-012" or "PRIO-003"
  check_in_time_utc TIMESTAMPTZ,
  consultation_start_utc TIMESTAMPTZ,
  consultation_end_utc TIMESTAMPTZ,
  
  -- Clinical integrity flags
  is_clinical_triage_override BOOLEAN NOT NULL DEFAULT false,
  triage_reason TEXT,
  triage_flagged_by UUID REFERENCES public.profiles(id),
  
  chief_complaint TEXT,
  patient_notes TEXT,
  cancellation_reason TEXT,
  cancelled_at_utc TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 7. Appointment Price Snapshots (Immutable financial audit record in integer paise)
CREATE TABLE IF NOT EXISTS public.appointment_price_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL UNIQUE REFERENCES public.appointments(id) ON DELETE CASCADE,
  base_consultation_fee_paise INTEGER NOT NULL, -- in paise
  priority_tier_surcharge_paise INTEGER NOT NULL DEFAULT 0,
  holiday_surcharge_paise INTEGER NOT NULL DEFAULT 0,
  platform_fee_paise INTEGER NOT NULL DEFAULT 0,
  gst_tax_paise INTEGER NOT NULL DEFAULT 0,
  total_patient_payable_paise INTEGER NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  captured_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 8. Appointment Status History (Full audit trail of transitions)
CREATE TABLE IF NOT EXISTS public.appointment_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  previous_status appointment_status_type,
  new_status appointment_status_type NOT NULL,
  changed_by UUID NOT NULL REFERENCES public.profiles(id),
  change_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 9. Helper View: Asia/Kolkata Appointments Display View (Requirement #6)
CREATE OR REPLACE VIEW public.v_appointments_kolkata AS
SELECT 
  a.id,
  a.appointment_reference,
  a.token_number,
  a.patient_id,
  p.first_name || ' ' || p.last_name AS patient_name,
  a.practitioner_id,
  doc.title || ' ' || dp.first_name || ' ' || dp.last_name AS doctor_name,
  c.name AS clinic_name,
  c.locality AS clinic_locality,
  a.tier,
  a.appointment_status,
  a.payment_status,
  a.is_clinical_triage_override,
  -- Explicit Asia/Kolkata conversions:
  timezone('Asia/Kolkata', a.scheduled_start_utc) AS start_time_ist,
  timezone('Asia/Kolkata', a.scheduled_end_utc) AS end_time_ist,
  timezone('Asia/Kolkata', a.check_in_time_utc) AS check_in_ist,
  to_char(timezone('Asia/Kolkata', a.scheduled_start_utc), 'HH12:MI AM') AS slot_time_formatted,
  to_char(timezone('Asia/Kolkata', a.scheduled_start_utc), 'DD Mon YYYY') AS appointment_date_formatted
FROM public.appointments a
JOIN public.profiles p ON p.id = a.patient_id
JOIN public.practitioners doc ON doc.id = a.practitioner_id
JOIN public.profiles dp ON dp.id = doc.user_id
JOIN public.clinics c ON c.id = a.clinic_id;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_slots_practitioner ON public.appointment_slots(practitioner_id, slot_start_utc);
CREATE INDEX IF NOT EXISTS idx_slots_clinic ON public.appointment_slots(clinic_id, slot_start_utc);
CREATE INDEX IF NOT EXISTS idx_slots_status ON public.appointment_slots(status);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON public.appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_practitioner ON public.appointments(practitioner_id, scheduled_start_utc);
CREATE INDEX IF NOT EXISTS idx_appointments_clinic ON public.appointments(clinic_id, scheduled_start_utc);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON public.appointments(appointment_status);
CREATE INDEX IF NOT EXISTS idx_appointments_ref ON public.appointments(appointment_reference);

-- Row Level Security (RLS)
ALTER TABLE public.availability_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.availability_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slot_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_price_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_status_history ENABLE ROW LEVEL SECURITY;

-- Policies:
CREATE POLICY "availability_rules_read" ON public.availability_rules FOR SELECT USING (true);
CREATE POLICY "appointment_slots_read" ON public.appointment_slots FOR SELECT USING (true);

-- Appointments RLS: Patient, Practitioner, Clinic Staff or Admin
CREATE POLICY "appointments_select_authorized" ON public.appointments
  FOR SELECT
  USING (
    patient_id = auth.uid() OR
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid()) OR
    clinic_id IN (SELECT clinic_id FROM public.clinic_members WHERE user_id = auth.uid()) OR
    public.is_admin_or_super()
  );

CREATE POLICY "appointments_insert_patient" ON public.appointments
  FOR INSERT
  WITH CHECK (patient_id = auth.uid());

CREATE POLICY "appointments_update_authorized" ON public.appointments
  FOR UPDATE
  USING (
    patient_id = auth.uid() OR
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid()) OR
    clinic_id IN (SELECT clinic_id FROM public.clinic_members WHERE user_id = auth.uid()) OR
    public.is_admin_or_super()
  );

CREATE POLICY "price_snapshots_read_authorized" ON public.appointment_price_snapshots
  FOR SELECT
  USING (
    appointment_id IN (
      SELECT id FROM public.appointments WHERE patient_id = auth.uid()
    ) OR public.is_admin_or_super()
  );
