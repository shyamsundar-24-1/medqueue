import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { dispatchPriorityAlertsForAppointment } from '../_shared/priorityAlert.ts';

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

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const { appointment_id } = await req.json();
    if (!appointment_id) {
      return jsonResponse({ error: 'appointment_id is required' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
    const { data: apt } = await supabaseAdmin
      .from('appointments')
      .select('id, patient_id, tier')
      .eq('id', appointment_id)
      .single();

    if (!apt || apt.patient_id !== user.id) {
      return jsonResponse({ error: 'Forbidden or appointment not found' }, 403);
    }

    const alertResult = await dispatchPriorityAlertsForAppointment(supabaseAdmin, appointment_id);
    return jsonResponse({ success: true, alert_result: alertResult });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Internal server error' }, 500);
  }
});
