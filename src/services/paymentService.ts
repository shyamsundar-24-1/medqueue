import { supabase } from '../lib/supabaseClient';

export interface CreatePaymentOrderResponse {
  success: boolean;
  order_id: string;
  amount_paise: number;
  currency: string;
  key_id: string;
  appointment_id: string;
  appointment_reference: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
}

export interface VerifyPaymentResponse {
  success: boolean;
  is_idempotent?: boolean;
  payment_id: string;
  appointment_id: string;
  payment_status: string;
  reconciliation_status?: string;
  reconciliation_notes?: string;
}

export interface RefundResponse {
  success: boolean;
  is_idempotent?: boolean;
  refund_id: string;
  gateway_refund_id: string;
  status: string;
  amount_paise: number;
}

export interface PaymentRecordSummary {
  id: string;
  appointment_id: string;
  gateway: string;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  amount_paise: number;
  currency: string;
  status: 'unpaid' | 'authorized' | 'captured' | 'refund_pending' | 'refunded' | 'failed';
  order_status?: string;
  signature_verified?: boolean;
  failure_reason?: string | null;
  captured_at_utc?: string | null;
  created_at: string;
}

declare global {
  interface Window {
    Razorpay?: any;
  }
}

/**
 * Dynamically loads Razorpay Checkout script if not already available
 */
export function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(false);
      return;
    }
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

async function extractEdgeFunctionError(error: any, fallback: string): Promise<string> {
  if (error?.context && typeof error.context.json === 'function') {
    try {
      const body = await error.context.json();
      if (body?.error) return body.error;
    } catch {
      // ignore json parse failure
    }
  }
  return error?.message || fallback;
}

/**
 * Calls Edge Function `create-payment-order` (server reads immutable price snapshot)
 */
export async function createPaymentOrder(
  appointmentId: string
): Promise<{ data: CreatePaymentOrderResponse | null; error: string | null }> {
  try {
    const { data, error } = await supabase.functions.invoke('create-payment-order', {
      body: { appointment_id: appointmentId },
    });

    if (error) {
      return { data: null, error: await extractEdgeFunctionError(error, 'Failed to create Razorpay order') };
    }
    if (data?.error) {
      return { data: null, error: data.error };
    }
    return { data: data as CreatePaymentOrderResponse, error: null };
  } catch (err: any) {
    return { data: null, error: err?.message || 'Network error creating payment order' };
  }
}

/**
 * Calls Edge Function `verify-payment` for cryptographic signature & server verification
 */
export async function verifyRazorpayPayment(payload: {
  appointment_id: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<{ data: VerifyPaymentResponse | null; error: string | null }> {
  try {
    const { data, error } = await supabase.functions.invoke('verify-payment', {
      body: payload,
    });

    if (error) {
      return { data: null, error: await extractEdgeFunctionError(error, 'Payment verification failed') };
    }
    if (data?.error) {
      return { data: null, error: data.error };
    }
    return { data: data as VerifyPaymentResponse, error: null };
  } catch (err: any) {
    return { data: null, error: err?.message || 'Network error verifying payment' };
  }
}

/**
 * Calls Edge Function `initiate-refund` for cancelled appointments with captured payments
 */
export async function initiateRefund(
  appointmentId: string,
  reason?: string
): Promise<{ data: RefundResponse | null; error: string | null }> {
  try {
    const { data, error } = await supabase.functions.invoke('initiate-refund', {
      body: { appointment_id: appointmentId, reason },
    });

    if (error) {
      return { data: null, error: await extractEdgeFunctionError(error, 'Failed to initiate refund') };
    }
    if (data?.error) {
      return { data: null, error: data.error };
    }
    return { data: data as RefundResponse, error: null };
  } catch (err: any) {
    return { data: null, error: err?.message || 'Network error initiating refund' };
  }
}

/**
 * Fetches payment records for an appointment (read-only via RLS)
 */
export async function fetchAppointmentPayments(
  appointmentId: string
): Promise<PaymentRecordSummary[]> {
  try {
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .eq('appointment_id', appointmentId)
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    return data as PaymentRecordSummary[];
  } catch {
    return [];
  }
}

/**
 * Full Razorpay Checkout orchestration:
 * 1. Load checkout.js
 * 2. Create order on backend
 * 3. Open Razorpay modal
 * 4. Verify signature on backend before reporting success
 */
export async function launchRazorpayCheckout(params: {
  appointmentId: string;
  description: string;
  onVerifying?: () => void;
  onSuccess: (res: VerifyPaymentResponse) => void;
  onFailure: (message: string) => void;
  onDismiss?: () => void;
}) {
  const scriptLoaded = await loadRazorpayCheckoutScript();
  if (!scriptLoaded || !window.Razorpay) {
    params.onFailure('Unable to load Razorpay Checkout SDK. Please check your internet connection.');
    return;
  }

  const { data: orderData, error: orderErr } = await createPaymentOrder(params.appointmentId);
  if (orderErr || !orderData) {
    params.onFailure(orderErr || 'Could not initialize payment order.');
    return;
  }

  const options = {
    key: orderData.key_id, // Public Key ID only
    amount: orderData.amount_paise,
    currency: orderData.currency,
    name: 'CareConnect Indore',
    description: params.description,
    order_id: orderData.order_id,
    prefill: orderData.prefill,
    theme: {
      color: '#0f766e',
    },
    handler: async (response: {
      razorpay_payment_id: string;
      razorpay_order_id: string;
      razorpay_signature: string;
    }) => {
      params.onVerifying?.();
      const { data: verifyRes, error: verifyErr } = await verifyRazorpayPayment({
        appointment_id: params.appointmentId,
        razorpay_order_id: response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature: response.razorpay_signature,
      });

      if (verifyErr || !verifyRes?.success) {
        params.onFailure(verifyErr || 'Server signature verification failed.');
        return;
      }

      params.onSuccess(verifyRes);
    },
    modal: {
      ondismiss: () => {
        params.onDismiss?.();
      },
    },
  };

  const rzp = new window.Razorpay(options);
  rzp.on('payment.failed', (resp: any) => {
    params.onFailure(resp?.error?.description || 'Payment failed at Razorpay gateway.');
  });
  rzp.open();
}

export function formatPaymentStatusLabel(status?: string): {
  label: string;
  variant: 'amber' | 'teal' | 'rose' | 'navy' | 'slate';
} {
  switch (status) {
    case 'captured':
      return { label: 'Paid', variant: 'teal' };
    case 'authorized':
      return { label: 'Payment Processing', variant: 'navy' };
    case 'failed':
      return { label: 'Payment Failed', variant: 'rose' };
    case 'refund_pending':
      return { label: 'Refund Pending', variant: 'amber' };
    case 'refunded':
      return { label: 'Refunded', variant: 'slate' };
    case 'unpaid':
    default:
      return { label: 'Payment Pending', variant: 'amber' };
  }
}
