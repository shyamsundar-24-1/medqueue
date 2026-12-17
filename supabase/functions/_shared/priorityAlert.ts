import webpush from 'npm:web-push@3.6.7';

function normalizeIndianPhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length >= 10) return digits;
  return null;
}

async function recordAlertLog(
  supabaseAdmin: any,
  entry: {
    appointment_id: string;
    channel: 'whatsapp' | 'sms' | 'webhook' | 'web_push';
    recipient: string;
    status: string;
    error_message?: string | null;
    dedupe_key: string;
  }
) {
  await supabaseAdmin.from('priority_alert_logs').upsert(entry, {
    onConflict: 'dedupe_key',
    ignoreDuplicates: true,
  });
}

export async function dispatchPriorityAlertsForAppointment(
  supabaseAdmin: any,
  appointmentId: string
) {
  const { data: apt, error: aptErr } = await supabaseAdmin
    .from('appointments')
    .select(`
      id, appointment_reference, token_number, tier, scheduled_start_utc, appointment_status,
      practitioner_id, clinic_id, walkin_patient_name, walkin_patient_phone,
      practitioners:practitioner_id (user_id, title, profiles:user_id (first_name, last_name, phone)),
      clinics:clinic_id (id, name, phone, owner_id),
      profiles:patient_id (first_name, last_name, phone)
    `)
    .eq('id', appointmentId)
    .single();

  if (aptErr || !apt || apt.tier !== 'priority_reserved') {
    return { skipped: true, reason: 'not_priority_or_missing' };
  }

  const docInfo: any = apt.practitioners;
  const clinicInfo: any = apt.clinics;
  const patientProfile: any = apt.profiles;

  const patientName =
    apt.walkin_patient_name ||
    `${patientProfile?.first_name || ''} ${patientProfile?.last_name || ''}`.trim() ||
    'Patient';
  const patientPhone = apt.walkin_patient_phone || patientProfile?.phone || 'N/A';
  const doctorName = `${docInfo?.title || 'Dr.'} ${docInfo?.profiles?.first_name || ''} ${docInfo?.profiles?.last_name || ''}`.trim();
  const clinicName = clinicInfo?.name || 'Clinic';
  const timeIst = new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const messageText =
    `⚡ PRIORITY BOOKING (#${apt.token_number})\n` +
    `Patient: ${patientName} (${patientPhone})\n` +
    `Doctor: ${doctorName}\n` +
    `Clinic: ${clinicName}\n` +
    `Slot: ${timeIst} IST\n` +
    `Ref: ${apt.appointment_reference}`;

  // Fetch active receptionists for this clinic
  const { data: staffRows } = await supabaseAdmin
    .from('clinic_members')
    .select('user_id, profiles:user_id (phone)')
    .eq('clinic_id', apt.clinic_id)
    .eq('is_active', true)
    .eq('approval_status', 'accepted');

  const staffUserIds = new Set<string>();
  if (docInfo?.user_id) staffUserIds.add(docInfo.user_id);
  if (clinicInfo?.owner_id) staffUserIds.add(clinicInfo.owner_id);
  const phoneSet = new Set<string>();

  for (const row of staffRows || []) {
    if (row.user_id) staffUserIds.add(row.user_id);
    const p = normalizeIndianPhone(row.profiles?.phone);
    if (p) phoneSet.add(p);
  }
  const clinicPhone = normalizeIndianPhone(clinicInfo?.phone);
  if (clinicPhone) phoneSet.add(clinicPhone);
  const docPhone = normalizeIndianPhone(docInfo?.profiles?.phone);
  if (docPhone) phoneSet.add(docPhone);

  const phones = Array.from(phoneSet);
  const results: Record<string, unknown> = { phones_found: phones.length };

  // 1. WhatsApp / SMS / Webhook dispatch
  const webhookUrl = Deno.env.get('PRIORITY_ALERT_WEBHOOK_URL');
  const waToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN');
  const waPhoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
  const twilioSid = Deno.env.get('TWILIO_ACCOUNT_SID');
  const twilioAuth = Deno.env.get('TWILIO_AUTH_TOKEN');
  const twilioFrom = Deno.env.get('TWILIO_FROM_NUMBER');

  if (webhookUrl) {
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'priority_booking_confirmed',
          appointment_id: apt.id,
          token_number: apt.token_number,
          patient_name: patientName,
          patient_phone: patientPhone,
          doctor_name: doctorName,
          clinic_name: clinicName,
          scheduled_start_ist: `${timeIst} IST`,
          recipient_phones: phones,
          message: messageText,
        }),
      });
      await recordAlertLog(supabaseAdmin, {
        appointment_id: apt.id,
        channel: 'webhook',
        recipient: webhookUrl,
        status: resp.ok ? 'sent' : `failed_${resp.status}`,
        dedupe_key: `webhook:${apt.id}`,
      });
      results.webhook = resp.ok ? 'sent' : `failed_${resp.status}`;
    } catch (err: any) {
      await recordAlertLog(supabaseAdmin, {
        appointment_id: apt.id,
        channel: 'webhook',
        recipient: webhookUrl,
        status: 'error',
        error_message: err?.message || 'Webhook error',
        dedupe_key: `webhook:${apt.id}`,
      });
    }
  } else if (waToken && waPhoneId && phones.length > 0) {
    for (const phone of phones) {
      try {
        const resp = await fetch(`https://graph.facebook.com/v20.0/${waPhoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${waToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: phone,
            type: 'text',
            text: { body: messageText },
          }),
        });
        await recordAlertLog(supabaseAdmin, {
          appointment_id: apt.id,
          channel: 'whatsapp',
          recipient: phone,
          status: resp.ok ? 'sent' : `failed_${resp.status}`,
          dedupe_key: `whatsapp:${apt.id}:${phone}`,
        });
      } catch (err: any) {
        await recordAlertLog(supabaseAdmin, {
          appointment_id: apt.id,
          channel: 'whatsapp',
          recipient: phone,
          status: 'error',
          error_message: err?.message || 'WhatsApp error',
          dedupe_key: `whatsapp:${apt.id}:${phone}`,
        });
      }
    }
    results.whatsapp = 'attempted';
  } else if (twilioSid && twilioAuth && twilioFrom && phones.length > 0) {
    const authHeader = 'Basic ' + btoa(`${twilioSid}:${twilioAuth}`);
    for (const phone of phones) {
      try {
        const form = new URLSearchParams({
          From: twilioFrom,
          To: twilioFrom.startsWith('whatsapp:') ? `whatsapp:+${phone}` : `+${phone}`,
          Body: messageText,
        });
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
          {
            method: 'POST',
            headers: { Authorization: authHeader },
            body: form,
          }
        );
        await recordAlertLog(supabaseAdmin, {
          appointment_id: apt.id,
          channel: twilioFrom.startsWith('whatsapp:') ? 'whatsapp' : 'sms',
          recipient: phone,
          status: resp.ok ? 'sent' : `failed_${resp.status}`,
          dedupe_key: `twilio:${apt.id}:${phone}`,
        });
      } catch (err: any) {
        await recordAlertLog(supabaseAdmin, {
          appointment_id: apt.id,
          channel: twilioFrom.startsWith('whatsapp:') ? 'whatsapp' : 'sms',
          recipient: phone,
          status: 'error',
          error_message: err?.message || 'Twilio error',
          dedupe_key: `twilio:${apt.id}:${phone}`,
        });
      }
    }
    results.twilio = 'attempted';
  } else {
    await recordAlertLog(supabaseAdmin, {
      appointment_id: apt.id,
      channel: 'whatsapp',
      recipient: phones[0] || 'clinic',
      status: 'skipped_not_configured',
      dedupe_key: `whatsapp:${apt.id}:skipped`,
    });
    results.whatsapp = 'skipped_not_configured';
  }

  // 2. Background PWA Web Push dispatch
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@careconnect.in';

  const targetUserIds = Array.from(staffUserIds);
  if (vapidPublic && vapidPrivate && targetUserIds.length > 0) {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const { data: subs } = await supabaseAdmin
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
      .in('user_id', targetUserIds);

    const pushPayload = JSON.stringify({
      title: `Priority Booking #${apt.token_number}`,
      body: `${patientName} (${patientPhone}) • ${timeIst} IST at ${clinicName}`,
      url: '/receptionist',
      tag: `priority-${apt.id}`,
    });

    let sentPushCount = 0;
    for (const sub of subs || []) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          pushPayload
        );
        sentPushCount++;
        await recordAlertLog(supabaseAdmin, {
          appointment_id: apt.id,
          channel: 'web_push',
          recipient: sub.user_id,
          status: 'sent',
          dedupe_key: `web_push:${apt.id}:${sub.id}`,
        });
      } catch (err: any) {
        if (err?.statusCode === 410 || err?.statusCode === 404) {
          await supabaseAdmin.from('push_subscriptions').delete().eq('id', sub.id);
        }
        await recordAlertLog(supabaseAdmin, {
          appointment_id: apt.id,
          channel: 'web_push',
          recipient: sub.user_id,
          status: 'error',
          error_message: err?.message || 'Web push error',
          dedupe_key: `web_push:${apt.id}:${sub.id}`,
        });
      }
    }
    results.web_push_sent = sentPushCount;
  } else {
    results.web_push = 'skipped_not_configured';
  }

  return results;
}
