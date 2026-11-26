-- ==============================================================================
-- MIGRATION 05: Payments, Refunds, Platform Fee Rules & Provider Payouts
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

-- 1. Financial Enums
CREATE TYPE payment_gateway_type AS ENUM (
  'razorpay',
  'stripe',
  'upi_qr',
  'cash_at_clinic'
);

CREATE TYPE payout_status_type AS ENUM (
  'pending',
  'processing',
  'completed',
  'failed',
  'on_hold'
);

-- 2. Platform Fee Rules (Configurable fee policies per tier / Indore pilot specials)
CREATE TABLE IF NOT EXISTS public.platform_fee_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tier appointment_tier_type NOT NULL,
  fee_type VARCHAR(20) NOT NULL DEFAULT 'percentage', -- 'flat' or 'percentage'
  fee_percentage NUMERIC(5, 2) DEFAULT 10.00, -- e.g. 10.00%
  flat_fee_paise INTEGER DEFAULT 0,
  min_fee_paise INTEGER DEFAULT 5000, -- 50 INR minimum
  max_fee_paise INTEGER DEFAULT 30000, -- 300 INR cap
  is_active BOOLEAN NOT NULL DEFAULT true,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  effective_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 3. Payments (Stored as integer paise, Requirement #4)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  payer_id UUID NOT NULL REFERENCES public.profiles(id),
  gateway payment_gateway_type NOT NULL DEFAULT 'razorpay',
  gateway_order_id VARCHAR(100),
  gateway_payment_id VARCHAR(100) UNIQUE,
  amount_paise INTEGER NOT NULL, -- e.g. 120000 = ₹1,200.00
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  status payment_status_type NOT NULL DEFAULT 'unpaid',
  payment_method VARCHAR(50), -- 'upi', 'card', 'netbanking', 'cash'
  error_code VARCHAR(100),
  error_description TEXT,
  receipt_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. Refunds (Handling cancellations & no-shows with integer paise accuracy)
CREATE TABLE IF NOT EXISTS public.refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  initiated_by UUID NOT NULL REFERENCES public.profiles(id),
  amount_paise INTEGER NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  reason VARCHAR(255) NOT NULL,
  gateway_refund_id VARCHAR(100) UNIQUE,
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- 'pending', 'processed', 'failed'
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 5. Provider Payouts (Remittances to Indore doctors and clinics)
CREATE TABLE IF NOT EXISTS public.provider_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id UUID REFERENCES public.practitioners(id),
  clinic_id UUID REFERENCES public.clinics(id),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  gross_consultations_paise INTEGER NOT NULL,
  platform_deductions_paise INTEGER NOT NULL,
  tds_deductions_paise INTEGER NOT NULL DEFAULT 0,
  net_payable_paise INTEGER NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  status payout_status_type NOT NULL DEFAULT 'pending',
  utr_number VARCHAR(100), -- Bank transfer reference
  payout_bank_account_last4 VARCHAR(4),
  processed_by UUID REFERENCES public.profiles(id),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_payments_appointment ON public.payments(appointment_id);
CREATE INDEX IF NOT EXISTS idx_payments_payer ON public.payments(payer_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(status);
CREATE INDEX IF NOT EXISTS idx_refunds_payment ON public.refunds(payment_id);
CREATE INDEX IF NOT EXISTS idx_payouts_doc ON public.provider_payouts(practitioner_id);
CREATE INDEX IF NOT EXISTS idx_payouts_clinic ON public.provider_payouts(clinic_id);

-- Row Level Security (RLS)
ALTER TABLE public.platform_fee_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_payouts ENABLE ROW LEVEL SECURITY;

-- Policies:
CREATE POLICY "platform_fee_rules_read" ON public.platform_fee_rules FOR SELECT USING (true);
CREATE POLICY "platform_fee_rules_admin" ON public.platform_fee_rules FOR ALL USING (public.is_admin_or_super());

CREATE POLICY "payments_select_own" ON public.payments
  FOR SELECT
  USING (
    payer_id = auth.uid() OR
    appointment_id IN (
      SELECT a.id FROM public.appointments a
      JOIN public.practitioners p ON p.id = a.practitioner_id
      WHERE p.user_id = auth.uid()
    ) OR
    appointment_id IN (
      SELECT a.id FROM public.appointments a
      JOIN public.clinic_members cm ON cm.clinic_id = a.clinic_id
      WHERE cm.user_id = auth.uid()
    ) OR
    public.is_admin_or_super()
  );

CREATE POLICY "payments_insert_payer" ON public.payments
  FOR INSERT
  WITH CHECK (payer_id = auth.uid());

CREATE POLICY "refunds_select_authorized" ON public.refunds
  FOR SELECT
  USING (
    initiated_by = auth.uid() OR
    payment_id IN (SELECT id FROM public.payments WHERE payer_id = auth.uid()) OR
    public.is_admin_or_super()
  );

CREATE POLICY "payouts_select_authorized" ON public.provider_payouts
  FOR SELECT
  USING (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid()) OR
    clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid()) OR
    public.is_admin_or_super()
  );
