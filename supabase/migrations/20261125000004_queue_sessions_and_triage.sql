-- ==============================================================================
-- MIGRATION 04: Queue Sessions, Queue Entries & Clinical Triage Enforcement
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

-- 1. Queue Status Enums
CREATE TYPE queue_session_status_type AS ENUM (
  'scheduled',
  'active',
  'paused',
  'completed'
);

CREATE TYPE queue_entry_status_type AS ENUM (
  'waiting_checkin',
  'checked_in',
  'called',
  'in_room',
  'completed',
  'skipped',
  'triage_override'
);

-- 2. Queue Sessions (Daily OPD session per doctor per clinic)
CREATE TABLE IF NOT EXISTS public.queue_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  session_date DATE NOT NULL DEFAULT CURRENT_DATE,
  start_time_utc TIMESTAMPTZ NOT NULL,
  end_time_utc TIMESTAMPTZ,
  status queue_session_status_type NOT NULL DEFAULT 'scheduled',
  current_token_number VARCHAR(20),
  total_checked_in INTEGER NOT NULL DEFAULT 0,
  total_completed INTEGER NOT NULL DEFAULT 0,
  regular_capacity INTEGER NOT NULL DEFAULT 20,
  priority_capacity INTEGER NOT NULL DEFAULT 5,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE(practitioner_id, clinic_id, session_date)
);

-- 3. Queue Entries (Enforcing Check-in order and Triage rules)
-- Rule: Paid patients NEVER automatically overtake checked-in patients.
-- Queue sequence is locked at physical check-in timestamp.
-- Only is_triage_override can jump ahead for genuine medical emergencies.
CREATE TABLE IF NOT EXISTS public.queue_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_session_id UUID NOT NULL REFERENCES public.queue_sessions(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
  patient_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  
  -- Walk-in patient fallback (if unlinked to account)
  walkin_patient_name VARCHAR(150),
  walkin_patient_phone VARCHAR(20),
  
  token_number VARCHAR(20) NOT NULL, -- "REG-001", "PRIO-001", "EMG-001"
  tier appointment_tier_type NOT NULL DEFAULT 'regular',
  status queue_entry_status_type NOT NULL DEFAULT 'waiting_checkin',
  
  -- Check-in and sequencing
  check_in_time_utc TIMESTAMPTZ,
  sequence_number INTEGER NOT NULL, -- Chronological arrival sequence
  
  -- Clinical Triage Overrides
  is_triage_override BOOLEAN NOT NULL DEFAULT false,
  triage_severity VARCHAR(20), -- 'critical', 'urgent', 'routine'
  triage_notes TEXT,
  triage_approved_by UUID REFERENCES public.profiles(id),
  
  called_at_utc TIMESTAMPTZ,
  consultation_completed_at_utc TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE(queue_session_id, token_number)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_queue_sessions_doc_date ON public.queue_sessions(practitioner_id, session_date);
CREATE INDEX IF NOT EXISTS idx_queue_sessions_clinic ON public.queue_sessions(clinic_id, session_date);
CREATE INDEX IF NOT EXISTS idx_queue_entries_session ON public.queue_entries(queue_session_id, sequence_number);
CREATE INDEX IF NOT EXISTS idx_queue_entries_status ON public.queue_entries(status);
CREATE INDEX IF NOT EXISTS idx_queue_entries_triage ON public.queue_entries(is_triage_override);

-- Secure Server-Side Function: Check-in Patient (Requirement #12)
CREATE OR REPLACE FUNCTION public.check_in_patient(
  p_queue_session_id UUID,
  p_queue_entry_id UUID,
  p_receptionist_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_seq INTEGER;
  v_entry RECORD;
BEGIN
  -- Verify caller has receptionist, clinic_owner, or admin privileges
  IF NOT (
    public.has_role(p_receptionist_user_id, 'receptionist') OR
    public.has_role(p_receptionist_user_id, 'clinic_owner') OR
    public.is_admin_or_super()
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Only clinic staff can perform check-ins';
  END IF;

  -- Lock next sequence number for this queue session
  SELECT COALESCE(MAX(sequence_number), 0) + 1 INTO v_next_seq
  FROM public.queue_entries
  WHERE queue_session_id = p_queue_session_id AND status != 'waiting_checkin';

  -- Update entry with current timestamp and locked sequence
  UPDATE public.queue_entries
  SET 
    status = 'checked_in',
    check_in_time_utc = timezone('utc', now()),
    sequence_number = v_next_seq
  WHERE id = p_queue_entry_id
  RETURNING * INTO v_entry;

  -- Update queue session stats
  UPDATE public.queue_sessions
  SET total_checked_in = total_checked_in + 1
  WHERE id = p_queue_session_id;

  RETURN jsonb_build_object(
    'success', true,
    'token_number', v_entry.token_number,
    'sequence_number', v_next_seq,
    'message', 'Checked in successfully. Sequence locked at arrival order.'
  );
END;
$$;

-- Secure Server-Side Function: Clinical Triage Override (Requirement #12)
CREATE OR REPLACE FUNCTION public.apply_clinical_triage(
  p_queue_entry_id UUID,
  p_doctor_user_id UUID,
  p_triage_notes TEXT,
  p_severity VARCHAR(20)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Verify doctor or admin role
  IF NOT (
    public.has_role(p_doctor_user_id, 'doctor') OR
    public.is_admin_or_super()
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Only licensed practitioners or admins can invoke medical triage override';
  END IF;

  UPDATE public.queue_entries
  SET 
    is_triage_override = true,
    status = 'triage_override',
    triage_severity = p_severity,
    triage_notes = p_triage_notes,
    triage_approved_by = p_doctor_user_id
  WHERE id = p_queue_entry_id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Clinical emergency triage applied. Medical priority overrides all commercial tiers.'
  );
END;
$$;

-- Row Level Security (RLS)
ALTER TABLE public.queue_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.queue_entries ENABLE ROW LEVEL SECURITY;

-- Public can view active sessions & anonymous wait times
CREATE POLICY "queue_sessions_public_read" ON public.queue_sessions FOR SELECT USING (true);

-- Patients can view their own entries; staff and doctors can view all entries for their clinic
CREATE POLICY "queue_entries_select" ON public.queue_entries
  FOR SELECT
  USING (
    patient_id = auth.uid() OR
    queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.practitioners p ON p.id = qs.practitioner_id
      WHERE p.user_id = auth.uid()
    ) OR
    queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinic_members cm ON cm.clinic_id = qs.clinic_id
      WHERE cm.user_id = auth.uid()
    ) OR
    public.is_admin_or_super()
  );

CREATE POLICY "queue_entries_manage_staff" ON public.queue_entries
  FOR ALL
  USING (
    queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinic_members cm ON cm.clinic_id = qs.clinic_id
      WHERE cm.user_id = auth.uid()
    ) OR public.is_admin_or_super()
  )
  WITH CHECK (
    queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinic_members cm ON cm.clinic_id = qs.clinic_id
      WHERE cm.user_id = auth.uid()
    ) OR public.is_admin_or_super()
  );
