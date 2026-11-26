-- ==============================================================================
-- MIGRATION 06: Notifications, Reviews, Consents, Support Tickets & Audit Logs
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

-- 1. Notifications (SMS/WhatsApp token alerts, queue updates)
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  channel VARCHAR(20) NOT NULL DEFAULT 'in_app', -- 'in_app', 'sms', 'whatsapp', 'email'
  type VARCHAR(50) NOT NULL, -- 'token_issued', 'upcoming_turn', 'triage_flag', 'slot_reminder'
  metadata JSONB,
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 2. Reviews (Verified Patient Feedback for Indore Specialists)
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL UNIQUE REFERENCES public.appointments(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.profiles(id),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  clinic_id UUID REFERENCES public.clinics(id),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  wait_time_rating SMALLINT CHECK (wait_time_rating BETWEEN 1 AND 5),
  bedside_manner_rating SMALLINT CHECK (bedside_manner_rating BETWEEN 1 AND 5),
  comment TEXT,
  is_verified_consultation BOOLEAN NOT NULL DEFAULT true,
  is_published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 3. Consents (Telehealth, Data Sharing, Emergency Triage Disclaimer)
CREATE TABLE IF NOT EXISTS public.consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  consent_type VARCHAR(100) NOT NULL, -- 'terms_of_service', 'data_privacy', 'clinical_triage_waiver'
  version VARCHAR(20) NOT NULL,
  ip_address VARCHAR(45),
  user_agent TEXT,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. Support Tickets (Disputes, Queue Assistance, Clinic Inquiries)
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number VARCHAR(20) UNIQUE NOT NULL, -- e.g. "TKT-2026-11-091"
  user_id UUID NOT NULL REFERENCES public.profiles(id),
  appointment_id UUID REFERENCES public.appointments(id),
  subject VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'open', -- 'open', 'in_progress', 'resolved', 'closed'
  priority VARCHAR(20) NOT NULL DEFAULT 'medium', -- 'low', 'medium', 'high', 'urgent'
  assigned_to UUID REFERENCES public.profiles(id),
  resolution_notes TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 5. Audit Logs (Immutable compliance trail for all privileged actions)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id),
  action VARCHAR(100) NOT NULL, -- 'role_assigned', 'triage_override_invoked', 'payout_approved'
  entity_type VARCHAR(100) NOT NULL,
  entity_id UUID,
  old_data JSONB,
  new_data JSONB,
  ip_address VARCHAR(45),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_reviews_practitioner ON public.reviews(practitioner_id);
CREATE INDEX IF NOT EXISTS idx_reviews_rating ON public.reviews(rating);
CREATE INDEX IF NOT EXISTS idx_consents_user ON public.consents(user_id);
CREATE INDEX IF NOT EXISTS idx_tickets_user ON public.support_tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.support_tickets(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action);

-- Row Level Security (RLS)
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Notifications: User only
CREATE POLICY "notifications_own" ON public.notifications
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Reviews: Public read published; Patient insert own verified
CREATE POLICY "reviews_public_read" ON public.reviews
  FOR SELECT
  USING (is_published = true OR patient_id = auth.uid() OR public.is_admin_or_super());

CREATE POLICY "reviews_insert_patient" ON public.reviews
  FOR INSERT
  WITH CHECK (patient_id = auth.uid());

-- Consents: User own or admin
CREATE POLICY "consents_manage_own" ON public.consents
  FOR ALL
  USING (user_id = auth.uid() OR public.is_admin_or_super())
  WITH CHECK (user_id = auth.uid());

-- Support Tickets:
CREATE POLICY "support_tickets_select" ON public.support_tickets
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin_or_super());

CREATE POLICY "support_tickets_insert" ON public.support_tickets
  FOR INSERT
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "support_tickets_update" ON public.support_tickets
  FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin_or_super());

-- Audit Logs: Append-only by server triggers/functions. Read strictly restricted to Admin/SuperAdmin
CREATE POLICY "audit_logs_admin_only" ON public.audit_logs
  FOR SELECT
  USING (public.is_admin_or_super());

CREATE POLICY "audit_logs_insert_system" ON public.audit_logs
  FOR INSERT
  WITH CHECK (true);
