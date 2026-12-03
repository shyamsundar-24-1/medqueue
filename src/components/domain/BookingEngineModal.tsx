import React, { useState, useEffect } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { 
  createSlotHold, 
  confirmAppointmentFromHold, 
  releaseSlotHold, 
  SlotHoldResponse, 
  AppointmentConfirmationResponse 
} from '../../services/bookingService';
import { launchRazorpayCheckout } from '../../services/paymentService';
import { DoctorSearchResult } from '../../services/marketplaceService';
import { 
  Clock, 
  AlertCircle, 
  CheckCircle2, 
  ShieldCheck, 
  Building2, 
  Calendar, 
  DollarSign, 
  AlertTriangle,
  Loader2,
  ArrowRight,
  Phone
} from 'lucide-react';

interface BookingEngineModalProps {
  isOpen: boolean;
  onClose: () => void;
  doctor: DoctorSearchResult;
  slot: {
    id: string;
    slot_start_utc: string;
    slot_end_utc: string;
    tier: 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours';
    status: string;
    clinic_id: string;
  };
  clinic: {
    id: string;
    name: string;
    locality: string;
    address_line1?: string;
  };
  patientId: string;
  onBookingSuccess: (appointment: AppointmentConfirmationResponse) => void;
}

export const BookingEngineModal: React.FC<BookingEngineModalProps> = ({
  isOpen,
  onClose,
  doctor,
  slot,
  clinic,
  patientId,
  onBookingSuccess,
}) => {
  const [step, setStep] = useState<'holding' | 'review' | 'confirming' | 'confirmed' | 'error'>('holding');
  const [holdData, setHoldData] = useState<SlotHoldResponse | null>(null);
  const [confirmedData, setConfirmedData] = useState<AppointmentConfirmationResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(300); // 5 mins
  const [isExpired, setIsExpired] = useState<boolean>(false);
  const [paymentStatus, setPaymentStatus] = useState<'unpaid' | 'initiating' | 'verifying' | 'paid' | 'failed'>('unpaid');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [verifiedPaymentId, setVerifiedPaymentId] = useState<string | null>(null);

  // 1. Trigger slot hold on modal open
  useEffect(() => {
    if (!isOpen || !slot?.id) return;

    let isMounted = true;
    setStep('holding');
    setErrorMessage(null);
    setIsExpired(false);

    createSlotHold(slot.id, patientId, 5).then(({ data, error }) => {
      if (!isMounted) return;

      if (error || !data) {
        setErrorMessage(error || 'Could not reserve slot capacity. Please try again.');
        setStep('error');
      } else {
        setHoldData(data);
        // Calculate remaining seconds
        const expiresAt = new Date(data.expires_at_utc).getTime();
        const now = Date.now();
        const diffSecs = Math.max(0, Math.floor((expiresAt - now) / 1000));
        setSecondsRemaining(diffSecs > 0 ? diffSecs : 300);
        setStep('review');
      }
    });

    return () => {
      isMounted = false;
    };
  }, [isOpen, slot?.id, patientId]);

  // 2. Countdown timer
  useEffect(() => {
    if (step !== 'review' || !holdData) return;

    const interval = setInterval(() => {
      setSecondsRemaining(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          setIsExpired(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [step, holdData]);

  // 3. Confirm appointment from hold
  const handleConfirm = async () => {
    if (!holdData?.hold_id || isExpired) return;

    setStep('confirming');
    setErrorMessage(null);

    const { data, error } = await confirmAppointmentFromHold(holdData.hold_id);

    if (error || !data) {
      setErrorMessage(error || 'Failed to confirm booking. Hold may have expired.');
      setStep('error');
    } else {
      setConfirmedData(data);
      setPaymentStatus(data.payment_status === 'captured' ? 'paid' : 'unpaid');
      setPaymentError(null);
      setStep('confirmed');
    }
  };

  const handlePayNow = async () => {
    if (!confirmedData?.appointment_id) return;
    if (paymentStatus === 'initiating' || paymentStatus === 'verifying' || paymentStatus === 'paid') return;

    setPaymentStatus('initiating');
    setPaymentError(null);

    await launchRazorpayCheckout({
      appointmentId: confirmedData.appointment_id,
      description: `Consultation: ${holdData?.doctor_name || doctor.first_name} (${confirmedData.appointment_reference})`,
      onVerifying: () => {
        setPaymentError(null);
        setPaymentStatus('verifying');
      },
      onSuccess: (res) => {
        setPaymentError(null);
        setVerifiedPaymentId(res.payment_id);
        setPaymentStatus('paid');
        setConfirmedData((prev) => prev ? { ...prev, payment_status: 'captured' } : prev);
      },
      onFailure: (msg) => {
        setPaymentError(msg);
        setPaymentStatus('failed');
      },
      onDismiss: () => {
        setPaymentStatus((prev) => (prev === 'initiating' ? 'unpaid' : prev));
      },
    });
  };

  // 4. Cancel / Close and voluntarily release hold
  const handleClose = () => {
    if (holdData?.hold_id && step === 'review') {
      releaseSlotHold(holdData.hold_id);
    }
    onClose();
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const formatIST = (utcStr: string) => {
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

  const tierLabel = (t: string) => {
    switch (t) {
      case 'priority_reserved':
        return 'Priority Reserved Pool';
      case 'sunday_holiday':
        return 'Sunday / Holiday Extended';
      case 'after_hours':
        return 'After-Hours Emergency OPD';
      default:
        return 'Regular OPD Capacity';
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={
        step === 'confirmed'
          ? 'Booking Confirmed'
          : step === 'holding'
          ? 'Securing Slot Capacity...'
          : 'Review & Confirm Appointment'
      }
    >
      {/* State: Acquiring Hold */}
      {step === 'holding' && (
        <div className="py-12 text-center space-y-4">
          <Loader2 className="w-10 h-10 text-teal-600 animate-spin mx-auto" />
          <h3 className="text-base font-bold text-slate-800">Verifying Real Slot Capacity in PostgreSQL...</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Acquiring server-side row lock (`SELECT FOR UPDATE`) to prevent concurrent double-booking.
          </p>
        </div>
      )}

      {/* State: Error */}
      {step === 'error' && (
        <div className="py-6 space-y-4">
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-rose-900">Booking Reservation Error</h4>
              <p className="text-xs text-rose-700">{errorMessage}</p>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            This slot may have been concurrently booked by another patient or your session may have expired. Please select another slot.
          </p>
          <div className="flex justify-end pt-2">
            <Button variant="outline" size="sm" onClick={handleClose}>
              Back to Doctor Directory
            </Button>
          </div>
        </div>
      )}

      {/* State: Review & 5-minute Countdown */}
      {(step === 'review' || step === 'confirming') && holdData && (
        <div className="space-y-4 text-xs">
          {/* 5-minute countdown banner */}
          <div className={`p-3 rounded-xl border flex items-center justify-between ${
            isExpired 
              ? 'bg-rose-50 border-rose-200 text-rose-900' 
              : secondsRemaining < 60 
              ? 'bg-amber-50 border-amber-200 text-amber-900' 
              : 'bg-teal-50 border-teal-200 text-teal-900'
          }`}>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 shrink-0" />
              <span className="font-semibold">
                {isExpired ? 'Hold Expired' : 'Slot Capacity Temporarily Held'}
              </span>
            </div>
            <div className="font-mono font-bold text-sm">
              {isExpired ? '0:00' : formatTimer(secondsRemaining)}
            </div>
          </div>

          {isExpired && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-[11px]">
              Your 5-minute capacity hold has expired. To prevent blocking other patients, please select the slot again.
            </div>
          )}

          {/* Doctor & Clinic Summary */}
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
            <div className="flex justify-between items-start">
              <div>
                <p className="font-bold text-slate-900 text-sm">{holdData.doctor_name}</p>
                <p className="text-teal-700 font-medium">{doctor.specialties[0]?.name || 'Specialist'}</p>
              </div>
              <Badge variant={holdData.tier === 'priority_reserved' ? 'amber' : 'teal'}>
                {tierLabel(holdData.tier)}
              </Badge>
            </div>

            <div className="pt-2 border-t border-slate-200/60 grid grid-cols-2 gap-2 text-[11px] text-slate-600">
              <div className="flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                <span>{holdData.clinic_name} ({holdData.clinic_locality})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>{formatIST(holdData.slot_start_utc)}</span>
              </div>
            </div>
          </div>

          {/* Server-Side Price Breakdown (Integer Paise) */}
          <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-2">
            <p className="font-bold text-slate-800 text-[11px] uppercase tracking-wide">
              Official Fee Breakdown (Server Verified)
            </p>

            <div className="space-y-1.5 text-slate-600">
              <div className="flex justify-between">
                <span>Base OPD Consultation:</span>
                <span className="font-medium text-slate-800">
                  ₹{holdData.pricing.base_fee_paise / 100}
                </span>
              </div>

              {holdData.pricing.priority_surcharge_paise > 0 && (
                <div className="flex justify-between text-indigo-700">
                  <span>Priority Reservation Surcharge:</span>
                  <span className="font-medium">
                    +₹{holdData.pricing.priority_surcharge_paise / 100}
                  </span>
                </div>
              )}

              {holdData.pricing.holiday_surcharge_paise > 0 && (
                <div className="flex justify-between text-teal-700">
                  <span>Sunday / Holiday Extension Fee:</span>
                  <span className="font-medium">
                    +₹{holdData.pricing.holiday_surcharge_paise / 100}
                  </span>
                </div>
              )}

              <div className="flex justify-between text-slate-500">
                <span>Platform Convenience Fee:</span>
                <span>₹{holdData.pricing.platform_fee_paise / 100}</span>
              </div>

              <div className="flex justify-between text-slate-400 text-[10px]">
                <span>Applicable GST (Exempt under Sec 12):</span>
                <span>₹0.00</span>
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm font-bold text-slate-900">
                <span>Total Amount Payable:</span>
                <span className="text-teal-700 text-base">
                  ₹{holdData.pricing.total_payable_paise / 100}
                </span>
              </div>
            </div>
          </div>

          {/* Fair Queue Notice */}
          {/* Action Buttons */}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={handleClose} disabled={step === 'confirming'}>
              Release Hold & Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirm}
              disabled={isExpired || step === 'confirming'}
            >
              {step === 'confirming' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                  Confirming with PostgreSQL...
                </>
              ) : (
                'Confirm Appointment Booking'
              )}
            </Button>
          </div>
        </div>
      )}

      {/* State: Confirmed — Complete Payment with Razorpay */}
      {step === 'confirmed' && confirmedData && (
        <div className="py-5 text-center space-y-4 text-xs">
          <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto ${
            paymentStatus === 'paid' ? 'bg-teal-100 text-teal-600' : 'bg-indigo-100 text-indigo-600'
          }`}>
            <CheckCircle2 className="w-7 h-7" />
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {paymentStatus === 'paid' ? 'Booking Confirmed & Paid!' : 'Appointment Reserved — Complete Payment'}
            </h3>
            <p className="text-slate-500 text-xs">
              {paymentStatus === 'paid'
                ? 'Your payment has been cryptographically verified by the CareConnect server.'
                : 'Your appointment token is reserved. Complete Razorpay checkout below to pay online.'}
            </p>
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-left max-w-sm mx-auto space-y-2">
            <div className="flex justify-between items-center pb-2 border-b border-slate-200">
              <span className="text-slate-500">Queue Token:</span>
              <span className="font-mono font-black text-sm text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                #{confirmedData.token_number}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Reference:</span>
              <span className="font-mono font-bold text-slate-800">{confirmedData.appointment_reference}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Consultation Center:</span>
              <span className="font-medium text-slate-800">{confirmedData.clinic_name || clinic.name}</span>
            </div>
            {(confirmedData.reception_phone || confirmedData.clinic_phone || holdData?.reception_phone || holdData?.clinic_phone) && (
              <div className="flex justify-between items-center">
                <span className="text-slate-500">Reception / Clinic Phone:</span>
                <a
                  href={`tel:${confirmedData.reception_phone || confirmedData.clinic_phone || holdData?.reception_phone || holdData?.clinic_phone}`}
                  className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                >
                  <Phone className="w-3 h-3" />
                  {confirmedData.reception_phone || confirmedData.clinic_phone || holdData?.reception_phone || holdData?.clinic_phone}
                </a>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">Total Payable:</span>
              <span className="font-bold text-slate-900">
                ₹{((confirmedData.pricing?.total_payable_paise ?? holdData?.pricing?.total_payable_paise ?? 0) / 100).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Payment Status:</span>
              <Badge variant={paymentStatus === 'paid' ? 'teal' : paymentStatus === 'failed' ? 'rose' : 'amber'} size="sm">
                {paymentStatus === 'paid'
                  ? 'Paid (Verified)'
                  : paymentStatus === 'verifying'
                  ? 'Verifying...'
                  : paymentStatus === 'failed'
                  ? 'Payment Failed'
                  : 'Payment Pending'}
              </Badge>
            </div>
            {verifiedPaymentId && (
              <div className="flex justify-between text-[11px] pt-1 border-t border-slate-200">
                <span className="text-slate-500">Payment Ref:</span>
                <span className="font-mono text-slate-700">{verifiedPaymentId}</span>
              </div>
            )}
          </div>

          {paymentError && paymentStatus !== 'paid' && (
            <div className="max-w-sm mx-auto p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-left text-[11px]">
              <strong>Payment Error:</strong> {paymentError}
            </div>
          )}

          <div className="pt-2 flex flex-wrap justify-center gap-2">
            {paymentStatus !== 'paid' && (
              <Button
                variant="primary"
                size="sm"
                onClick={handlePayNow}
                disabled={paymentStatus === 'initiating' || paymentStatus === 'verifying'}
              >
                {paymentStatus === 'initiating' || paymentStatus === 'verifying' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                    {paymentStatus === 'verifying' ? 'Verifying Signature...' : 'Opening Razorpay...'}
                  </>
                ) : paymentStatus === 'failed' ? (
                  'Retry Payment'
                ) : (
                  `Pay Now ₹${((confirmedData.pricing?.total_payable_paise ?? holdData?.pricing?.total_payable_paise ?? 0) / 100).toFixed(0)}`
                )}
              </Button>
            )}
            <Button
              variant={paymentStatus === 'paid' ? 'primary' : 'outline'}
              size="sm"
              onClick={() => onBookingSuccess(confirmedData)}
            >
              View Appointment Slip <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
