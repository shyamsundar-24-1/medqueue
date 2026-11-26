import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createRazorpayOrder } from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID');
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET');

    if (!razorpayKeyId || !razorpayKeySecret) {
      return jsonResponse(
        { error: 'Razorpay TEST MODE credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on Edge Function.' },
        503
      );
    }

    // 1. Authenticate caller
    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ error: 'Unauthorized: invalid or expired session' }, 401);
    }

    const body = await req.json();
    const appointmentId = body?.appointment_id;
    if (!appointmentId) {
      return jsonResponse({ error: 'appointment_id is required' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 2. Fetch appointment and verify ownership
    const { data: apt, error: aptErr } = await supabaseAdmin
      .from('appointments')
      .select('id, appointment_reference, patient_id, appointment_status, payment_status')
      .eq('id', appointmentId)
      .single();

    if (aptErr || !apt) {
      return jsonResponse({ error: 'Appointment not found' }, 404);
    }

    if (apt.patient_id !== user.id) {
      return jsonResponse({ error: 'Forbidden: appointment belongs to another patient' }, 403);
    }

    // 3. Verify appointment eligibility for payment
    if (['cancelled_by_patient', 'cancelled_by_doctor', 'completed', 'no_show'].includes(apt.appointment_status)) {
      return jsonResponse(
        { error: `Appointment cannot be paid in status: ${apt.appointment_status}` },
        400
      );
    }

    if (['captured', 'refund_pending', 'refunded'].includes(apt.payment_status)) {
      return jsonResponse(
        { error: `Appointment payment is already ${apt.payment_status}` },
        400
      );
    }

    // 4. Read immutable price snapshot from database (never trust frontend amount)
    const { data: snapshot, error: snapErr } = await supabaseAdmin
      .from('appointment_price_snapshots')
      .select('total_patient_payable_paise, currency')
      .eq('appointment_id', appointmentId)
      .single();

    if (snapErr || !snapshot || !snapshot.total_patient_payable_paise) {
      return jsonResponse({ error: 'Immutable price snapshot not found for appointment' }, 400);
    }

    const amountPaise = snapshot.total_patient_payable_paise;
    const currency = snapshot.currency || 'INR';

    // 5. Reuse existing active unpaid order if present to prevent duplicate orders
    const { data: existingOrder } = await supabaseAdmin
      .from('payments')
      .select('id, gateway_order_id, amount_paise, currency, status, order_status')
      .eq('appointment_id', appointmentId)
      .eq('status', 'unpaid')
      .eq('order_status', 'created')
      .eq('amount_paise', amountPaise)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let orderId = existingOrder?.gateway_order_id;

    if (!orderId) {
      // 6. Create Razorpay Order via server-side API
      const rzpOrder = await createRazorpayOrder({
        keyId: razorpayKeyId,
        keySecret: razorpayKeySecret,
        amountPaise,
        currency,
        receipt: apt.appointment_reference,
        notes: {
          appointment_id: apt.id,
          appointment_reference: apt.appointment_reference,
          patient_id: user.id,
        },
      });

      orderId = rzpOrder.id;

      // 7. Store order in public.payments
      const { error: insertErr } = await supabaseAdmin
        .from('payments')
        .insert({
          appointment_id: apt.id,
          payer_id: user.id,
          gateway: 'razorpay',
          gateway_order_id: orderId,
          amount_paise: amountPaise,
          currency,
          status: 'unpaid',
          order_status: 'created',
        });

      if (insertErr) {
        throw new Error(`Failed to persist payment order: ${insertErr.message}`);
      }
    }

    // Fetch patient profile for checkout prefill
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('first_name, last_name, email, phone')
      .eq('id', user.id)
      .maybeSingle();

    return jsonResponse({
      success: true,
      order_id: orderId,
      amount_paise: amountPaise,
      currency,
      key_id: razorpayKeyId, // Public Key ID only
      appointment_id: apt.id,
      appointment_reference: apt.appointment_reference,
      prefill: {
        name: profile ? `${profile.first_name} ${profile.last_name}`.trim() : '',
        email: profile?.email || user.email || '',
        contact: profile?.phone || '',
      },
    });
  } catch (err: any) {
    console.error('create-payment-order error:', err?.message || err);
    return jsonResponse({ error: err?.message || 'Internal server error' }, 500);
  }
});
