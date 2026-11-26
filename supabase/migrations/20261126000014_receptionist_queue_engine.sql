-- ==============================================================================
-- MIGRATION 14: CareConnect Phase 7 — Receptionist & Queue Management Engine
-- Target: Development Supabase PostgreSQL (syuqjwowzhcrifmcsjaq)
-- ==============================================================================

-- 1. Prevent duplicate queue check-in for the same appointment
CREATE UNIQUE INDEX IF NOT EXISTS idx_queue_entries_unique_appointment
  ON public.queue_entries(appointment_id)
  WHERE appointment_id IS NOT NULL;

-- 2. RLS Policies for queue_sessions & queue_entries (clinic-scoped)
DROP POLICY IF EXISTS "queue_sessions_manage_staff" ON public.queue_sessions;
CREATE POLICY "queue_sessions_manage_staff" ON public.queue_sessions
  FOR ALL
  USING (
    clinic_id IN (SELECT clinic_id FROM public.clinic_members WHERE user_id = auth.uid() AND is_active = true)
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    clinic_id IN (SELECT clinic_id FROM public.clinic_members WHERE user_id = auth.uid() AND is_active = true)
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_admin_or_super()
  );

DROP POLICY IF EXISTS "queue_entries_select" ON public.queue_entries;
CREATE POLICY "queue_entries_select" ON public.queue_entries
  FOR SELECT
  USING (
    patient_id = auth.uid()
    OR queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.practitioners p ON p.id = qs.practitioner_id
      WHERE p.user_id = auth.uid()
    )
    OR queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinic_members cm ON cm.clinic_id = qs.clinic_id
      WHERE cm.user_id = auth.uid() AND cm.is_active = true
    )
    OR queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinics c ON c.id = qs.clinic_id
      WHERE c.owner_id = auth.uid()
    )
    OR public.is_admin_or_super()
  );

DROP POLICY IF EXISTS "queue_entries_manage_staff" ON public.queue_entries;
CREATE POLICY "queue_entries_manage_staff" ON public.queue_entries
  FOR ALL
  USING (
    queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinic_members cm ON cm.clinic_id = qs.clinic_id
      WHERE cm.user_id = auth.uid() AND cm.is_active = true
    )
    OR queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinics c ON c.id = qs.clinic_id
      WHERE c.owner_id = auth.uid()
    )
    OR queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.practitioners p ON p.id = qs.practitioner_id
      WHERE p.user_id = auth.uid()
    )
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinic_members cm ON cm.clinic_id = qs.clinic_id
      WHERE cm.user_id = auth.uid() AND cm.is_active = true
    )
    OR queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.clinics c ON c.id = qs.clinic_id
      WHERE c.owner_id = auth.uid()
    )
    OR queue_session_id IN (
      SELECT qs.id FROM public.queue_sessions qs
      JOIN public.practitioners p ON p.id = qs.practitioner_id
      WHERE p.user_id = auth.uid()
    )
    OR public.is_admin_or_super()
  );

-- 3. RPC: check_in_appointment
-- Clinic-scoped, duplicate-safe check-in from confirmed appointment -> queue_sessions + queue_entries + appointment_status_history
CREATE OR REPLACE FUNCTION public.check_in_appointment(
  p_appointment_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_jwt_role TEXT;
  v_apt RECORD;
  v_session_id UUID;
  v_session_date DATE;
  v_next_seq INTEGER;
  v_entry_id UUID;
BEGIN
  v_auth_uid := auth.uid();
  v_jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');

  IF v_auth_uid IS NULL AND v_jwt_role <> 'service_role' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Lock appointment
  SELECT * INTO v_apt
  FROM public.appointments
  WHERE id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found';
  END IF;

  -- Clinic-scoped authorization check
  IF v_auth_uid IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.clinic_members
      WHERE clinic_id = v_apt.clinic_id AND user_id = v_auth_uid AND is_active = true
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinics
      WHERE id = v_apt.clinic_id AND owner_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.practitioners
      WHERE id = v_apt.practitioner_id AND user_id = v_auth_uid
    ) AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Unauthorized: You are not authorized to check in patients for this clinic';
    END IF;
  END IF;

  -- Prevent duplicate check-in
  IF v_apt.appointment_status = 'checked_in' OR EXISTS (
    SELECT 1 FROM public.queue_entries WHERE appointment_id = p_appointment_id
  ) THEN
    RAISE EXCEPTION 'Patient is already checked in for appointment %', v_apt.appointment_reference;
  END IF;

  IF v_apt.appointment_status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only confirmed appointments can be checked in (current status: %)', v_apt.appointment_status;
  END IF;

  -- Get IST date for session
  v_session_date := (timezone('Asia/Kolkata', v_apt.scheduled_start_utc))::DATE;

  -- Find or create queue_session for (practitioner, clinic, date)
  SELECT id INTO v_session_id
  FROM public.queue_sessions
  WHERE practitioner_id = v_apt.practitioner_id
    AND clinic_id = v_apt.clinic_id
    AND session_date = v_session_date
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.queue_sessions (
      practitioner_id, clinic_id, session_date, start_time_utc, status
    ) VALUES (
      v_apt.practitioner_id, v_apt.clinic_id, v_session_date, timezone('utc', now()), 'active'
    )
    RETURNING id INTO v_session_id;
  ELSE
    UPDATE public.queue_sessions SET status = 'active' WHERE id = v_session_id AND status = 'scheduled';
  END IF;

  -- Chronological arrival sequence (commercial tier NEVER overtakes checked-in patients)
  SELECT COALESCE(MAX(sequence_number), 0) + 1 INTO v_next_seq
  FROM public.queue_entries
  WHERE queue_session_id = v_session_id;

  INSERT INTO public.queue_entries (
    queue_session_id,
    appointment_id,
    patient_id,
    token_number,
    tier,
    status,
    check_in_time_utc,
    sequence_number
  ) VALUES (
    v_session_id,
    v_apt.id,
    v_apt.patient_id,
    v_apt.token_number,
    v_apt.tier,
    'checked_in',
    timezone('utc', now()),
    v_next_seq
  ) RETURNING id INTO v_entry_id;

  UPDATE public.queue_sessions
  SET total_checked_in = total_checked_in + 1
  WHERE id = v_session_id;

  UPDATE public.appointments
  SET
    appointment_status = 'checked_in',
    check_in_time_utc = timezone('utc', now()),
    updated_at = timezone('utc', now())
  WHERE id = v_apt.id;

  INSERT INTO public.appointment_status_history (
    appointment_id, previous_status, new_status, changed_by, change_reason
  ) VALUES (
    v_apt.id,
    v_apt.appointment_status,
    'checked_in',
    COALESCE(v_auth_uid, v_apt.patient_id),
    'Checked in at clinic reception (Seq #' || v_next_seq || ')'
  );

  RETURN jsonb_build_object(
    'success', true,
    'queue_session_id', v_session_id,
    'queue_entry_id', v_entry_id,
    'token_number', v_apt.token_number,
    'sequence_number', v_next_seq
  );
END;
$$;

-- 4. RPC: advance_queue_entry
-- Updates queue entry status, syncs linked appointment status & status history, and enforces clinical triage rules
CREATE OR REPLACE FUNCTION public.advance_queue_entry(
  p_queue_entry_id UUID,
  p_new_status queue_entry_status_type,
  p_triage_notes TEXT DEFAULT NULL,
  p_triage_severity VARCHAR(20) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_jwt_role TEXT;
  v_entry RECORD;
  v_session RECORD;
  v_apt RECORD;
  v_apt_next_status appointment_status_type;
BEGIN
  v_auth_uid := auth.uid();
  v_jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');

  IF v_auth_uid IS NULL AND v_jwt_role <> 'service_role' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_entry
  FROM public.queue_entries
  WHERE id = p_queue_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Queue entry not found';
  END IF;

  SELECT * INTO v_session
  FROM public.queue_sessions
  WHERE id = v_entry.queue_session_id
  FOR UPDATE;

  -- Clinic-scoped authorization check
  IF v_auth_uid IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.clinic_members
      WHERE clinic_id = v_session.clinic_id AND user_id = v_auth_uid AND is_active = true
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinics
      WHERE id = v_session.clinic_id AND owner_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.practitioners
      WHERE id = v_session.practitioner_id AND user_id = v_auth_uid
    ) AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Unauthorized: You cannot manage this clinic queue';
    END IF;

    -- Clinical triage override restricted to practitioners or admins
    IF p_new_status = 'triage_override' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.practitioners WHERE id = v_session.practitioner_id AND user_id = v_auth_uid
      ) AND NOT public.is_admin_or_super() THEN
        RAISE EXCEPTION 'Unauthorized: Only licensed practitioners or admins can invoke clinical triage override';
      END IF;
    END IF;
  END IF;

  UPDATE public.queue_entries
  SET
    status = p_new_status,
    is_triage_override = CASE WHEN p_new_status = 'triage_override' THEN true ELSE is_triage_override END,
    triage_notes = COALESCE(p_triage_notes, triage_notes),
    triage_severity = COALESCE(p_triage_severity, triage_severity),
    triage_approved_by = CASE WHEN p_new_status = 'triage_override' THEN COALESCE(v_auth_uid, triage_approved_by) ELSE triage_approved_by END,
    called_at_utc = CASE WHEN p_new_status IN ('called', 'in_room') AND called_at_utc IS NULL THEN timezone('utc', now()) ELSE called_at_utc END,
    consultation_completed_at_utc = CASE WHEN p_new_status = 'completed' THEN timezone('utc', now()) ELSE consultation_completed_at_utc END
  WHERE id = p_queue_entry_id;

  IF p_new_status IN ('called', 'in_room') THEN
    UPDATE public.queue_sessions SET current_token_number = v_entry.token_number WHERE id = v_session.id;
  ELSIF p_new_status = 'completed' THEN
    UPDATE public.queue_sessions SET total_completed = total_completed + 1 WHERE id = v_session.id;
  END IF;

  -- Sync linked appointment status & audit trail
  IF v_entry.appointment_id IS NOT NULL THEN
    SELECT * INTO v_apt FROM public.appointments WHERE id = v_entry.appointment_id FOR UPDATE;
    IF FOUND THEN
      v_apt_next_status := CASE
        WHEN p_new_status IN ('called', 'in_room') THEN 'in_consultation'::appointment_status_type
        WHEN p_new_status = 'completed' THEN 'completed'::appointment_status_type
        WHEN p_new_status = 'skipped' THEN 'no_show'::appointment_status_type
        ELSE NULL
      END;

      IF v_apt_next_status IS NOT NULL AND v_apt.appointment_status <> v_apt_next_status THEN
        UPDATE public.appointments
        SET
          appointment_status = v_apt_next_status,
          consultation_start_utc = CASE WHEN v_apt_next_status = 'in_consultation' AND consultation_start_utc IS NULL THEN timezone('utc', now()) ELSE consultation_start_utc END,
          consultation_end_utc = CASE WHEN v_apt_next_status = 'completed' THEN timezone('utc', now()) ELSE consultation_end_utc END,
          updated_at = timezone('utc', now())
        WHERE id = v_apt.id;

        INSERT INTO public.appointment_status_history (
          appointment_id, previous_status, new_status, changed_by, change_reason
        ) VALUES (
          v_apt.id,
          v_apt.appointment_status,
          v_apt_next_status,
          COALESCE(v_auth_uid, v_apt.patient_id),
          'Queue progressed to ' || p_new_status::TEXT
        );
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'queue_entry_id', p_queue_entry_id,
    'new_status', p_new_status,
    'token_number', v_entry.token_number
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_in_appointment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_in_appointment(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.advance_queue_entry(UUID, queue_entry_status_type, TEXT, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_queue_entry(UUID, queue_entry_status_type, TEXT, VARCHAR) TO authenticated, service_role;
