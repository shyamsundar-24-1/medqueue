import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { StatusIndicator } from '../../components/ui/StatusIndicator';
import { fetchAppointmentDetailById, cancelAppointment, fetchClinicReceptionContact } from '../../services/bookingService';
import { fetchClinicLiveQueueStatus, ClinicLiveQueueStatus } from '../../services/marketplaceService';
import {
  fetchAppointmentPayments,
  launchRazorpayCheckout,
  initiateRefund,
  formatPaymentStatusLabel,
  PaymentRecordSummary,
} from '../../services/paymentService';
import { 
  ArrowLeft, 
  MapPin, 
  Calendar, 
  Clock, 
  User, 
  Phone, 
  FileText, 
  CheckCircle, 
  AlertTriangle,
  XCircle,
  Loader2,
  ShieldAlert
} from 'lucide-react';

interface PatientAppointmentDetailPageProps {
  appointmentId: string;
  onBack: () => void;
}

export const PatientAppointmentDetailPage: React.FC<PatientAppointmentDetailPageProps> = ({
  appointmentId,
  onBack,
}) => {
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentRecordSummary[]>([]);
  const [receptionContact, setReceptionContact] = useState<{
    clinic_phone: string | null;
    reception_phone: string | null;
    reception_name: string | null;
  } | null>(null);
  const [liveQueue, setLiveQueue] = useState<ClinicLiveQueueStatus | null>(null);
  const [paymentActionState, setPaymentActionState] = useState<'idle' | 'processing' | 'verifying' | 'refunding'>('idle');
  const [paymentMsg, setPaymentMsg] = useState<string | null>(null);

  const loadDetails = async () => {
    setIsLoading(true);
    const [res, payList] = await Promise.all([
      fetchAppointmentDetailById(appointmentId),
      fetchAppointmentPayments(appointmentId),
    ]);
    setData(res);
    setPayments(payList);
    if (res?.clinic_id) {
      const [contact, queueStatus] = await Promise.all([
        fetchClinicReceptionContact(res.clinic_id),
        res.practitioner_id ? fetchClinicLiveQueueStatus(res.practitioner_id, res.clinic_id) : Promise.resolve(null),
      ]);
      setReceptionContact(contact);
      setLiveQueue(queueStatus);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadDetails();
  }, [appointmentId]);

  const handlePayNow = async () => {
    if (paymentActionState !== 'idle') return;
    setPaymentActionState('processing');
    setPaymentMsg(null);
    await launchRazorpayCheckout({
      appointmentId,
      description: `CareConnect Appointment ${data?.appointment_reference || appointmentId}`,
      onVerifying: () => setPaymentActionState('verifying'),
      onSuccess: async () => {
        setPaymentActionState('idle');
        setPaymentMsg('Payment verified and captured successfully.');
        await loadDetails();
      },
      onFailure: (msg) => {
        setPaymentActionState('idle');
        setPaymentMsg(msg);
      },
      onDismiss: () => {
        setPaymentActionState('idle');
      },
    });
  };

  const handleRequestRefund = async () => {
    if (paymentActionState !== 'idle') return;
    setPaymentActionState('refunding');
    setPaymentMsg(null);
    const { data: refRes, error } = await initiateRefund(appointmentId, data?.cancellation_reason || 'Patient cancelled appointment');
    setPaymentActionState('idle');
    if (error || !refRes) {
      setPaymentMsg(error || 'Could not initiate refund.');
    } else {
      setPaymentMsg(`Refund ${refRes.status} (Ref: ${refRes.gateway_refund_id}).`);
      await loadDetails();
    }
  };

  const handleCancel = async () => {
    if (!appointmentId) return;
    setIsCancelling(true);
    setErrorMsg(null);

    const { data: res, error } = await cancelAppointment(appointmentId, cancelReason || 'Patient cancelled from online portal');
    setIsCancelling(false);

    if (error) {
      setErrorMsg(error);
    } else {
      setIsCancelModalOpen(false);
      // Refresh details
      const updated = await fetchAppointmentDetailById(appointmentId);
      setData(updated);
    }
  };

  const isEligibleForCancellation = data && !['cancelled_by_patient', 'cancelled_by_doctor', 'checked_in', 'in_consultation', 'completed'].includes(data.appointment_status);

  const formatIST = (utcStr?: string) => {
    if (!utcStr) return 'N/A';
    try {
      return new Date(utcStr).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return utcStr;
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12 text-center space-y-4">
        <Loader2 className="w-8 h-8 text-teal-600 animate-spin mx-auto" />
        <p className="text-xs text-slate-500">Loading verified appointment slip from database...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-8 text-center space-y-4">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">Appointment Not Found</h2>
          <p className="text-sm text-slate-600">
            We could not find this appointment in your records, or you may not have permission to view it.
          </p>
          <div>
            <Button onClick={onBack}>Back to Appointments</Button>
          </div>
        </Card>
      </div>
    );
  }

  const apt = data;

  const priceSnapshot = apt.appointment_price_snapshots?.[0] || {
    base_consultation_fee_paise: apt.practitioners?.regular_fee_paise || 0,
    priority_tier_surcharge_paise: 0,
    platform_fee_paise: 0,
    total_patient_payable_paise: apt.practitioners?.regular_fee_paise || 0,
  };

  const doctorName = apt.practitioners
    ? `${apt.practitioners.title || 'Dr.'} ${apt.practitioners.profiles?.first_name || ''} ${apt.practitioners.profiles?.last_name || ''}`
    : 'Consultant Doctor';

  const clinicName = apt.clinics?.name || 'CareConnect Partner Clinic';
  const clinicLocality = apt.clinics?.locality || 'Clinic Area';
  const clinicAddress = apt.clinics?.address_line1 || 'Primary Clinic Address';
  const clinicPhone = apt.clinics?.phone || '+91 731 400 0000';

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-teal-700 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Appointments
      </button>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
              Verified Appointment Slip
            </span>
            <h1 className="text-xl font-bold text-slate-900 mt-1">
              Token #{apt.token_number}
            </h1>
            <p className="text-xs text-slate-500 font-mono">Reference: {apt.appointment_reference}</p>
          </div>

          <div className="text-right space-y-1">
            <StatusIndicator status={apt.appointment_status as any} />
            <div>
              <Badge variant={formatPaymentStatusLabel(apt.payment_status).variant} size="sm">
                {formatPaymentStatusLabel(apt.payment_status).label}
              </Badge>
            </div>
          </div>
        </div>

        {/* Doctor & Clinic Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
            <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wide block">Consulting Doctor</span>
            <p className="font-bold text-slate-900 text-sm">{doctorName}</p>
            <p className="text-teal-700 font-semibold">Specialist Physician</p>
            <p className="text-slate-500 text-[11px]">CareConnect Verified Provider</p>
          </div>

          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
            <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wide block">Clinic Location</span>
            <p className="font-bold text-slate-900 text-sm">{clinicName}</p>
            <p className="text-slate-600 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              {clinicAddress}, {clinicLocality}
            </p>
            <p className="text-slate-600 text-[11px] flex items-center gap-1.5 flex-wrap">
              <Phone className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span>Clinic:</span>
              <a href={`tel:${clinicPhone}`} className="font-semibold text-teal-700 hover:underline">
                {clinicPhone}
              </a>
              {receptionContact?.reception_phone && receptionContact.reception_phone !== clinicPhone && (
                <>
                  <span>•</span>
                  <span>
                    Reception{receptionContact.reception_name ? ` (${receptionContact.reception_name})` : ''}:
                  </span>
                  <a
                    href={`tel:${receptionContact.reception_phone}`}
                    className="font-semibold text-teal-700 hover:underline"
                  >
                    {receptionContact.reception_phone}
                  </a>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Appointment Timing & Category */}
        <div className="p-4 rounded-xl border border-teal-200 bg-teal-50/50 space-y-3 text-xs">
          <div className="flex justify-between items-center">
            <span className="font-semibold text-teal-950 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-teal-700" />
              Scheduled Time (Asia/Kolkata):
            </span>
            <span className="font-bold text-teal-950 text-sm">{formatIST(apt.scheduled_start_utc)}</span>
          </div>

          <div className="flex justify-between items-center">
            <span className="font-semibold text-teal-950 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-indigo-700" />
              Appointment Tier:
            </span>
            <span className="font-bold text-indigo-800 capitalize">
              {apt.tier ? apt.tier.replace('_', ' ') : 'Regular OPD'}
            </span>
          </div>

          {liveQueue &&
            (liveQueue.is_rush_fresh ||
              liveQueue.currently_serving_token ||
              liveQueue.waiting_checked_in_count > 0 ||
              liveQueue.upcoming_confirmed_count > 0) && (
              <div className="pt-2 border-t border-teal-200/80 flex flex-wrap justify-between items-center gap-2 text-[11px] text-teal-900">
                <span className="font-semibold">Live Clinic Queue Today:</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {liveQueue.is_rush_fresh && liveQueue.rush_level && (
                    <span className="px-2 py-0.5 rounded-full bg-white border border-teal-200 font-semibold">
                      Rush: {liveQueue.rush_level.toUpperCase()}
                      {liveQueue.external_waiting_count !== null
                        ? ` (~${liveQueue.external_waiting_count} waiting)`
                        : ''}
                    </span>
                  )}
                  {liveQueue.currently_serving_token && (
                    <span>
                      Now Serving <strong>#{liveQueue.currently_serving_token}</strong>
                    </span>
                  )}
                  {liveQueue.waiting_checked_in_count > 0 && (
                    <span>
                      {liveQueue.currently_serving_token ? '• ' : ''}
                      <strong>{liveQueue.waiting_checked_in_count}</strong> checked in
                    </span>
                  )}
                  {liveQueue.upcoming_confirmed_count > 0 && (
                    <span>
                      {liveQueue.currently_serving_token || liveQueue.waiting_checked_in_count > 0
                        ? '• '
                        : ''}
                      <strong>{liveQueue.upcoming_confirmed_count}</strong> booked on MedQueue
                    </span>
                  )}
                </span>
              </div>
            )}

          {/* Price Snapshot Breakdown */}
          <div className="pt-2 border-t border-teal-200/80 space-y-1 text-slate-700">
            <div className="flex justify-between text-[11px]">
              <span>Base Consultation Fee:</span>
              <span>₹{(priceSnapshot.base_consultation_fee_paise || 0) / 100}</span>
            </div>
            {priceSnapshot.priority_tier_surcharge_paise > 0 && (
              <div className="flex justify-between text-[11px] text-indigo-700">
                <span>Priority Surcharge:</span>
                <span>+₹{(priceSnapshot.priority_tier_surcharge_paise || 0) / 100}</span>
              </div>
            )}
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Platform Fee:</span>
              <span>₹{(priceSnapshot.platform_fee_paise || 0) / 100}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Applicable GST:</span>
              <span>₹{(priceSnapshot.gst_tax_paise || 0) / 100}</span>
            </div>
            <div className="flex justify-between items-center font-bold text-sm pt-1 border-t border-teal-200 text-teal-950">
              <span>Total Payable Amount:</span>
              <span>₹{(priceSnapshot.total_patient_payable_paise || 0) / 100} (Captured in Paise)</span>
            </div>
            {payments[0]?.gateway_payment_id && (
              <div className="flex justify-between text-[11px] text-slate-600 pt-1">
                <span>Payment Reference:</span>
                <span className="font-mono font-semibold">{payments[0].gateway_payment_id}</span>
              </div>
            )}
          </div>

          {paymentMsg && (
            <div className="p-2.5 rounded-lg bg-white border border-teal-200 text-xs text-slate-800">
              {paymentMsg}
            </div>
          )}

          {['unpaid', 'failed'].includes(apt.payment_status) && !['cancelled_by_patient', 'cancelled_by_doctor', 'completed', 'no_show'].includes(apt.appointment_status) && (
            <div className="pt-1 flex justify-end">
              <Button
                variant="primary"
                size="sm"
                onClick={handlePayNow}
                disabled={paymentActionState !== 'idle'}
              >
                {paymentActionState === 'verifying'
                  ? 'Verifying Payment...'
                  : paymentActionState === 'processing'
                  ? 'Opening Razorpay...'
                  : apt.payment_status === 'failed'
                  ? 'Retry Payment'
                  : 'Pay Now (Razorpay)'}
              </Button>
            </div>
          )}

          {['cancelled_by_patient', 'cancelled_by_doctor'].includes(apt.appointment_status) && apt.payment_status === 'captured' && (
            <div className="pt-1 flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={handleRequestRefund}
                disabled={paymentActionState !== 'idle'}
              >
                {paymentActionState === 'refunding' ? 'Initiating Refund...' : 'Request Full Refund'}
              </Button>
            </div>
          )}
        </div>

        {/* Cancellation Section */}
        {apt.appointment_status === 'cancelled_by_patient' ? (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs space-y-1">
            <div className="flex items-center gap-2 text-rose-800 font-bold">
              <XCircle className="w-4 h-4" />
              <span>Appointment Cancelled</span>
            </div>
            <p className="text-rose-700 text-[11px]">
              Reason: {apt.cancellation_reason || 'Cancelled by patient.'} Slot capacity was returned to the pool.
            </p>
          </div>
        ) : (
          isEligibleForCancellation && (
            <div className="pt-2 flex justify-between items-center border-t border-slate-100">
              <span className="text-xs text-slate-500">Need to reschedule or cancel?</span>
              <Button
                variant="outline"
                size="sm"
                className="text-rose-700 border-rose-300 hover:bg-rose-50 hover:border-rose-400"
                onClick={() => setIsCancelModalOpen(true)}
              >
                Cancel Appointment
              </Button>
            </div>
          )
        )}

        {/* Arrival & Queue Integrity Instructions */}
        <div className="space-y-2 text-xs text-slate-600">
          <h4 className="font-bold text-slate-900">Instructions for Clinic Arrival:</h4>
          <ul className="list-disc pl-4 space-y-1 text-slate-600">
            <li>Please arrive 15 minutes before your scheduled slot at reception.</li>
            <li>Present this token number ({apt.token_number}) to the receptionist to confirm physical check-in.</li>
            <li>Paid priority status guarantees reserved capacity but does not displace patients already checked in.</li>
          </ul>
        </div>
      </div>

      {/* Cancellation confirmation modal */}
      {isCancelModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center gap-3 text-rose-700">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-slate-900">Confirm Appointment Cancellation</h3>
            </div>
            
            <p className="text-xs text-slate-600">
              Are you sure you want to cancel appointment <strong>#{apt.token_number}</strong>? 
              This will safely release the slot capacity back to other patients.
            </p>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-700 block">
                Reason for cancellation (optional):
              </label>
              <textarea
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                placeholder="e.g. Schedule conflict, feeling better, or rescheduling"
                className="w-full text-xs p-2 border border-slate-300 rounded-lg focus:outline-teal-600"
                rows={2}
              />
            </div>

            {errorMsg && (
              <p className="text-xs text-rose-600 font-medium">{errorMsg}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsCancelModalOpen(false)}
                disabled={isCancelling}
              >
                Keep Appointment
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-rose-600 hover:bg-rose-700 text-white"
                onClick={handleCancel}
                disabled={isCancelling}
              >
                {isCancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                Confirm Cancellation
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
