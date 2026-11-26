-- ==============================================================================
-- MIGRATION 11: CareConnect Phase 5 — Razorpay Payments, Webhooks, Refunds & Notifications
-- Target: Development Supabase PostgreSQL (syuqjwowzhcrifmcsjaq)
-- ==============================================================================

-- 1. Enhance public.payments for Razorpay verification, timestamps & reconciliation
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS order_status VARCHAR(30) NOT NULL DEFAULT 'created',
  ADD COLUMN IF NOT EXISTS signature_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verified_at_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS captured_at_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failed_at_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS reconciliation_status VARCHAR(30) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS reconciliation_notes TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payments_order_status_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_order_status_check
      CHECK (order_status IN ('created', 'attempted', 'paid', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payments_reconciliation_status_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_reconciliation_status_check
      CHECK (reconciliation_status IN ('none', 'pending_reconciliation', 'refund_required', 'reconciled'));
  END IF;
END $$;

-- Unique Razorpay order ID (non-null) and single captured payment per appointment
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_gateway_order_unique
  ON public.payments(gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_single_captured_per_appointment
  ON public.payments(appointment_id)
  WHERE status = 'captured';

CREATE INDEX IF NOT EXISTS idx_payments_reconciliation
  ON public.payments(reconciliation_status)
  WHERE reconciliation_status <> 'none';

-- Security: Drop direct client INSERT policy on payments; all writes must be server-side
DROP POLICY IF EXISTS "payments_insert_payer" ON public.payments;

-- 2. Enhance public.refunds to prevent duplicate refunds
ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS processed_at_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_refunds_unique_active_payment
  ON public.refunds(payment_id)
  WHERE status IN ('pending', 'processed');

-- 3. Create public.payment_webhook_events for idempotent webhook deduplication
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway payment_gateway_type NOT NULL DEFAULT 'razorpay',
  event_id VARCHAR(150) NOT NULL UNIQUE,
  event_type VARCHAR(100) NOT NULL,
  gateway_order_id VARCHAR(100),
  gateway_payment_id VARCHAR(100),
  payload JSONB NOT NULL,
  processing_status VARCHAR(30) NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  error_message TEXT,
  processed_at_utc TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_type ON public.payment_webhook_events(event_type);
CREATE INDEX IF NOT EXISTS idx_webhook_events_order ON public.payment_webhook_events(gateway_order_id);

ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "webhook_events_admin_only" ON public.payment_webhook_events;
CREATE POLICY "webhook_events_admin_only" ON public.payment_webhook_events
  FOR SELECT
  USING (public.is_admin_or_super());

-- 4. Ensure public.notifications & public.audit_logs exist (from Migration 06) and enhance for email delivery
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  channel VARCHAR(20) NOT NULL DEFAULT 'in_app',
  type VARCHAR(50) NOT NULL,
  metadata JSONB,
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
CREATE POLICY "notifications_own" ON public.notifications
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id),
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100) NOT NULL,
  entity_id UUID,
  old_data JSONB,
  new_data JSONB,
  ip_address VARCHAR(45),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_admin_only" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_only" ON public.audit_logs
  FOR SELECT
  USING (public.is_admin_or_super());

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS appointment_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(200),
  ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(30) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS provider_message_id VARCHAR(150),
  ADD COLUMN IF NOT EXISTS recipient_email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS error_message TEXT,
  ADD COLUMN IF NOT EXISTS sent_at_utc TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notifications_delivery_status_check'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_delivery_status_check
      CHECK (delivery_status IN ('pending', 'sent', 'failed', 'skipped_no_provider'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe_key
  ON public.notifications(dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_appointment
  ON public.notifications(appointment_id);

-- 5. Transactional RPC: record_verified_payment (called by Edge Functions using service_role)
CREATE OR REPLACE FUNCTION public.record_verified_payment(
  p_appointment_id UUID,
  p_gateway_order_id VARCHAR(100),
  p_gateway_payment_id VARCHAR(100),
  p_amount_paise INTEGER,
  p_payment_method VARCHAR(50) DEFAULT 'razorpay',
  p_signature_verified BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_apt RECORD;
  v_pay RECORD;
  v_existing_by_payment_id RECORD;
  v_snap RECORD;
  v_reconcile_status VARCHAR(30) := 'none';
  v_reconcile_notes TEXT := NULL;
BEGIN
  -- 1. Prevent same gateway_payment_id from being applied to another appointment
  SELECT * INTO v_existing_by_payment_id
  FROM public.payments
  WHERE gateway_payment_id = p_gateway_payment_id;

  IF FOUND AND v_existing_by_payment_id.appointment_id <> p_appointment_id THEN
    RAISE EXCEPTION 'Security violation: Payment ID % is already bound to a different appointment', p_gateway_payment_id;
  END IF;

  -- 2. Lock appointment
  SELECT * INTO v_apt
  FROM public.appointments
  WHERE id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found: %', p_appointment_id;
  END IF;

  -- 3. Lock payment row by gateway_order_id
  SELECT * INTO v_pay
  FROM public.payments
  WHERE gateway_order_id = p_gateway_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment order not found: %', p_gateway_order_id;
  END IF;

  IF v_pay.appointment_id <> p_appointment_id THEN
    RAISE EXCEPTION 'Order % does not belong to appointment %', p_gateway_order_id, p_appointment_id;
  END IF;

  -- 4. Idempotent return if already captured
  IF v_pay.status = 'captured' AND v_pay.gateway_payment_id = p_gateway_payment_id THEN
    RETURN jsonb_build_object(
      'success', true,
      'is_idempotent', true,
      'payment_id', v_pay.id,
      'appointment_id', v_apt.id,
      'payment_status', v_pay.status,
      'reconciliation_status', v_pay.reconciliation_status
    );
  END IF;

  -- 5. Verify amount matches immutable price snapshot
  SELECT * INTO v_snap
  FROM public.appointment_price_snapshots
  WHERE appointment_id = p_appointment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Price snapshot missing for appointment %', p_appointment_id;
  END IF;

  IF p_amount_paise <> v_snap.total_patient_payable_paise THEN
    RAISE EXCEPTION 'Amount mismatch: expected % paise, got % paise', v_snap.total_patient_payable_paise, p_amount_paise;
  END IF;

  -- 6. Handle late payment on cancelled appointment safely via reconciliation
  IF v_apt.appointment_status IN ('cancelled_by_patient', 'cancelled_by_doctor') THEN
    v_reconcile_status := 'refund_required';
    v_reconcile_notes := 'Verified payment captured after appointment was already cancelled (' || v_apt.appointment_status || ')';
  END IF;

  -- 7. Update payment record
  UPDATE public.payments
  SET
    gateway_payment_id = p_gateway_payment_id,
    status = 'captured',
    order_status = 'paid',
    payment_method = COALESCE(p_payment_method, payment_method),
    signature_verified = p_signature_verified,
    verified_at_utc = timezone('utc', now()),
    captured_at_utc = timezone('utc', now()),
    reconciliation_status = v_reconcile_status,
    reconciliation_notes = v_reconcile_notes,
    updated_at = timezone('utc', now())
  WHERE id = v_pay.id;

  -- 8. Update appointment payment_status ONLY (keep appointment_status & booked_count untouched)
  UPDATE public.appointments
  SET
    payment_status = 'captured',
    updated_at = timezone('utc', now())
  WHERE id = v_apt.id;

  RETURN jsonb_build_object(
    'success', true,
    'is_idempotent', false,
    'payment_id', v_pay.id,
    'appointment_id', v_apt.id,
    'payment_status', 'captured',
    'reconciliation_status', v_reconcile_status,
    'reconciliation_notes', v_reconcile_notes
  );
END;
$$;

-- 6. Transactional RPC: record_failed_payment (never downgrades captured payment)
CREATE OR REPLACE FUNCTION public.record_failed_payment(
  p_gateway_order_id VARCHAR(100),
  p_gateway_payment_id VARCHAR(100) DEFAULT NULL,
  p_error_code VARCHAR(100) DEFAULT NULL,
  p_error_description TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pay RECORD;
BEGIN
  SELECT * INTO v_pay
  FROM public.payments
  WHERE gateway_order_id = p_gateway_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Payment order not found');
  END IF;

  -- Never overwrite a captured or refunded payment with failed
  IF v_pay.status IN ('captured', 'refund_pending', 'refunded') THEN
    RETURN jsonb_build_object(
      'success', true,
      'ignored', true,
      'reason', 'Payment is already ' || v_pay.status
    );
  END IF;

  UPDATE public.payments
  SET
    gateway_payment_id = COALESCE(p_gateway_payment_id, gateway_payment_id),
    status = 'failed',
    order_status = 'failed',
    error_code = p_error_code,
    error_description = p_error_description,
    failure_reason = p_error_description,
    failed_at_utc = timezone('utc', now()),
    updated_at = timezone('utc', now())
  WHERE id = v_pay.id;

  UPDATE public.appointments
  SET
    payment_status = 'failed',
    updated_at = timezone('utc', now())
  WHERE id = v_pay.appointment_id
    AND payment_status NOT IN ('captured', 'refund_pending', 'refunded');

  RETURN jsonb_build_object(
    'success', true,
    'payment_id', v_pay.id,
    'appointment_id', v_pay.appointment_id,
    'payment_status', 'failed'
  );
END;
$$;

-- Restrict privileged payment recording RPCs to service_role only
REVOKE ALL ON FUNCTION public.record_verified_payment(UUID, VARCHAR, VARCHAR, INTEGER, VARCHAR, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_payment(UUID, VARCHAR, VARCHAR, INTEGER, VARCHAR, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.record_failed_payment(VARCHAR, VARCHAR, VARCHAR, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_failed_payment(VARCHAR, VARCHAR, VARCHAR, TEXT) TO service_role;
