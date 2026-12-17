-- Migration 32: PWA Push Subscriptions & Priority Alert Logs
-- Enables background phone push notifications (via Service Worker) and
-- deduplicated WhatsApp/SMS/Webhook alert logging for Priority bookings.

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (user_id, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subscriptions_own_all" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_own_all"
  ON public.push_subscriptions
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.priority_alert_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  channel VARCHAR(30) NOT NULL CHECK (channel IN ('whatsapp', 'sms', 'webhook', 'web_push')),
  recipient TEXT NOT NULL,
  status VARCHAR(40) NOT NULL,
  error_message TEXT,
  dedupe_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_priority_alert_logs_apt
  ON public.priority_alert_logs(appointment_id);

ALTER TABLE public.priority_alert_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "priority_alert_logs_admin_read" ON public.priority_alert_logs;
CREATE POLICY "priority_alert_logs_admin_read"
  ON public.priority_alert_logs
  FOR SELECT
  USING (public.is_admin_or_super());
