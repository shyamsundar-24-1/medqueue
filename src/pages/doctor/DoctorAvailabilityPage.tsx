import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import {
  fetchDoctorWorkspace,
  fetchDoctorAvailabilityRules,
  createAvailabilityRule,
  deleteAvailabilityRule,
  fetchAvailabilityExceptions,
  blockFullDayLeave,
  deleteAvailabilityException,
  generateSlotsFromRules,
  clearUnbookedSlots,
  fetchDoctorSlots,
  updateSlotCapacityOrStatus,
  createAndLinkClinicForDoctor,
  fetchAllSystemClinics,
  linkExistingClinicToDoctor,
  fetchOwnedClinicJoinRequests,
  reviewClinicJoinRequest,
  SystemClinicItem,
  ClinicJoinRequestItem,
  AvailabilityRuleItem,
  AvailabilityExceptionItem,
  DoctorSlotItem,
} from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useFeedbackToast } from '../../components/ui/Toast';
import { findAvailabilityRuleConflict } from '../../utils/ruleConflict';
import { Building2, Calendar, Clock, Plus, Trash2, Lock, Unlock, Loader2 } from 'lucide-react';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const TIER_LABELS: Record<string, string> = {
  regular: 'Regular',
  priority_reserved: 'Priority',
  sunday_holiday: 'Sunday / Holiday',
  after_hours: 'After-Hours',
};

const formatRuleTime = (hhmm: string) => {
  const [hStr, mStr] = hhmm.slice(0, 5).split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${mStr} ${period}`;
};

export const DoctorAvailabilityPage: React.FC = () => {
  const { user } = useAuth();
  const [doctor, setDoctor] = useState<any>(null);
  const [rules, setRules] = useState<AvailabilityRuleItem[]>([]);
  const [exceptions, setExceptions] = useState<AvailabilityExceptionItem[]>([]);
  const [slots, setSlots] = useState<DoctorSlotItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const setFeedback = useFeedbackToast();

  // Rule form
  const [clinicId, setClinicId] = useState('');
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('13:00');
  const [breakStart, setBreakStart] = useState('');
  const [breakEnd, setBreakEnd] = useState('');
  const [tier, setTier] = useState<'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours'>('regular');
  const [durationMins, setDurationMins] = useState(15);
  const [maxCapacity, setMaxCapacity] = useState(1);

  // Slot generator dates (IST)
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const nextWeek = new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [genStart, setGenStart] = useState(today);
  const [genEnd, setGenEnd] = useState(nextWeek);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isClearingSlots, setIsClearingSlots] = useState(false);

  // Leave exception form
  const [leaveDate, setLeaveDate] = useState(tomorrow);
  const [leaveReason, setLeaveReason] = useState('Personal Leave / Holiday');

  // Slot viewer filters
  const [selectedSlotDate, setSelectedSlotDate] = useState<string>('');
  const [selectedSlotTier, setSelectedSlotTier] = useState<string>('all');

  // Active rules filters
  const [ruleDayFilter, setRuleDayFilter] = useState<'all' | number>('all');
  const [ruleTierFilter, setRuleTierFilter] = useState<string>('all');
  const [showAllClinicRules, setShowAllClinicRules] = useState(false);

  // Inline Practice Clinic form (for doctors without an associated clinic yet)
  const [showAddClinic, setShowAddClinic] = useState(false);
  const [systemClinics, setSystemClinics] = useState<SystemClinicItem[]>([]);
  const [joinRequests, setJoinRequests] = useState<ClinicJoinRequestItem[]>([]);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [selectedExistingClinicId, setSelectedExistingClinicId] = useState('');
  const [newClinicName, setNewClinicName] = useState('');
  const [newClinicLocality, setNewClinicLocality] = useState('');
  const [newClinicAddress, setNewClinicAddress] = useState('');
  const [newClinicPhone, setNewClinicPhone] = useState('');
  const [isAddingClinic, setIsAddingClinic] = useState(false);

  const loadAll = async (showLoader = false) => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    if (showLoader) setIsLoading(true);
    const { data: ws } = await fetchDoctorWorkspace(user.id);
    if (ws) {
      setDoctor(ws);
      const clinics = (ws.practitioner_clinics || [])
        .filter((pc: any) => pc.invitation_status === 'accepted')
        .sort((a: any, b: any) => {
          const aOwned = a.clinics?.owner_id === user.id ? 1 : 0;
          const bOwned = b.clinics?.owner_id === user.id ? 1 : 0;
          return bOwned - aOwned;
        });
      if (clinics.length > 0 && !clinicId) {
        setClinicId(clinics[0].clinic_id);
      }
      const [r, e, s, allClinics, incomingReqs] = await Promise.all([
        fetchDoctorAvailabilityRules(ws.id),
        fetchAvailabilityExceptions(ws.id),
        fetchDoctorSlots(ws.id),
        fetchAllSystemClinics(),
        fetchOwnedClinicJoinRequests(user.id),
      ]);
      setRules(r);
      setExceptions(e);
      setSlots(s);
      setSystemClinics(allClinics);
      setJoinRequests(incomingReqs);
    }
    if (showLoader) setIsLoading(false);
  };

  useEffect(() => {
    loadAll(true);
  }, [user?.id]);

  const toMinutes = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctor || !clinicId) return;
    setFeedback(null);

    const startMins = toMinutes(startTime);
    const endMins = toMinutes(endTime);
    if (endMins <= startMins) {
      setFeedback({ type: 'error', text: 'End time must be after start time.' });
      return;
    }

    if ((breakStart && !breakEnd) || (!breakStart && breakEnd)) {
      setFeedback({ type: 'error', text: 'Please provide both Break Start and Break End times.' });
      return;
    }

    if (breakStart && breakEnd) {
      const bStart = toMinutes(breakStart);
      const bEnd = toMinutes(breakEnd);
      if (bEnd <= bStart || bStart <= startMins || bEnd >= endMins) {
        setFeedback({ type: 'error', text: 'Break window must fall strictly inside the rule start and end times.' });
        return;
      }
    }

    const conflictError = findAvailabilityRuleConflict(
      rules,
      {
        clinic_id: clinicId,
        day_of_week: dayOfWeek,
        start_time: startTime,
        end_time: endTime,
        tier,
      },
      (conflictClinicId) =>
        (doctor.practitioner_clinics || []).find((pc: any) => pc.clinic_id === conflictClinicId)?.clinics?.name ||
        systemClinics.find((sc) => sc.id === conflictClinicId)?.name ||
        'another clinic'
    );

    if (conflictError) {
      setFeedback({ type: 'error', text: conflictError });
      return;
    }

    const { error } = await createAvailabilityRule({
      practitioner_id: doctor.id,
      clinic_id: clinicId,
      day_of_week: dayOfWeek,
      start_time: startTime,
      end_time: endTime,
      break_start_time: breakStart || null,
      break_end_time: breakEnd || null,
      tier,
      slot_duration_minutes: durationMins,
      max_capacity: maxCapacity,
      is_active: true,
    });
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({ type: 'success', text: 'Availability rule saved.' });
      await loadAll();
    }
  };

  const handleGenerateSlots = async () => {
    if (!doctor || !clinicId) return;
    setIsGenerating(true);
    setFeedback(null);
    const { data, error } = await generateSlotsFromRules(doctor.id, clinicId, genStart, genEnd);
    setIsGenerating(false);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({ type: 'success', text: `Generated ${data?.created_slots_count ?? 0} new appointment slots.` });
      await loadAll();
    }
  };

  const handleClearUnbookedSlots = async () => {
    if (!doctor || !clinicId) return;
    setIsClearingSlots(true);
    setFeedback(null);
    const { data, error } = await clearUnbookedSlots(doctor.id, clinicId);
    setIsClearingSlots(false);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({
        type: 'success',
        text: `Cleared ${data?.deleted_slots_count ?? 0} unbooked slots. Booked slots were preserved.`,
      });
      await loadAll();
    }
  };

  const handleUpdateSlot = async (slot: DoctorSlotItem, newCap?: number, newStatus?: 'available' | 'blocked') => {
    setFeedback(null);
    const { error } = await updateSlotCapacityOrStatus(slot.id, newCap, newStatus);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setSlots((prev) =>
        prev.map((s) =>
          s.id === slot.id
            ? {
                ...s,
                capacity: newCap ?? s.capacity,
                status: newStatus ?? s.status,
              }
            : s
        )
      );
    }
  };

  const handleAddLeave = async () => {
    if (!doctor) return;
    setFeedback(null);
    const { data, error } = await blockFullDayLeave(
      doctor.id,
      clinicId || null,
      leaveDate,
      leaveReason
    );
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      const blockedCount = data?.blocked_slots_count ?? 0;
      const bookedCount = data?.existing_booked_count ?? 0;
      if (bookedCount > 0) {
        setFeedback({
          type: 'warning',
          text: `Leave set for ${leaveDate} (${blockedCount} unbooked slot${blockedCount === 1 ? '' : 's'} blocked). Warning: ${bookedCount} patient appointment${bookedCount === 1 ? ' is' : 's are'} already booked on this day — please contact/reschedule them from Dashboard.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Full day blocked for ${leaveDate} (${blockedCount} existing unbooked slot${blockedCount === 1 ? '' : 's'} blocked).`,
        });
      }
      await loadAll();
    }
  };

  const handleSelectExistingClinic = (selectedId: string) => {
    setSelectedExistingClinicId(selectedId);
    setFeedback(null);
    if (!selectedId) {
      setNewClinicName('');
      setNewClinicLocality('');
      setNewClinicAddress('');
      setNewClinicPhone('');
      return;
    }
    const found = systemClinics.find((c) => c.id === selectedId);
    if (found) {
      setNewClinicName(found.name);
      setNewClinicLocality(found.locality);
      setNewClinicAddress(found.address_line1);
      setNewClinicPhone((found.phone || '').replace(/\D/g, '').slice(-10));
    }
  };

  const handleAddClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || !doctor) return;
    setIsAddingClinic(true);
    setFeedback(null);

    const result = selectedExistingClinicId
      ? await linkExistingClinicToDoctor(doctor.id, selectedExistingClinicId)
      : await createAndLinkClinicForDoctor({
          userId: user.id,
          practitionerId: doctor.id,
          name: newClinicName,
          locality: newClinicLocality,
          addressLine1: newClinicAddress,
          phone: newClinicPhone,
          openSunday: Boolean(doctor.offers_sunday),
          openAfterHours: Boolean(doctor.offers_after_hours),
        });

    setIsAddingClinic(false);
    if (result.error || !result.data) {
      setFeedback({ type: 'error', text: result.error || 'Failed to add clinic location.' });
    } else {
      const isPendingApproval = 'status' in result && result.status === 'pending';
      if (!isPendingApproval) {
        setClinicId(result.data.id);
      }
      setSelectedExistingClinicId('');
      setNewClinicName('');
      setNewClinicLocality('');
      setNewClinicAddress('');
      setNewClinicPhone('');
      setShowAddClinic(false);
      setFeedback({
        type: 'success',
        text: isPendingApproval
          ? `Approval request sent to the owner of "${result.data.name}". You can configure slots once approved.`
          : `Clinic "${result.data.name}" linked. You can now add rules and generate slots.`,
      });
      await loadAll();
    }
  };

  const handleReviewJoinRequest = async (associationId: string, decision: 'accepted' | 'rejected') => {
    setBusyRequestId(associationId);
    setFeedback(null);
    const { error } = await reviewClinicJoinRequest(associationId, decision);
    setBusyRequestId(null);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({
        type: 'success',
        text:
          decision === 'accepted'
            ? 'Doctor approved and notified! They can now set schedules at your clinic.'
            : 'Doctor join request declined.',
      });
      await loadAll();
    }
  };

  if (!user || isLoading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500">
        {isLoading ? <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" /> : null}
        {user ? 'Loading availability & slots...' : 'Sign in as a doctor to configure availability.'}
      </div>
    );
  }

  if (!doctor) {
    return (
      <Card className="text-center py-8 text-xs text-slate-600">
        Please complete your Doctor Registration in Profile first before configuring availability.
      </Card>
    );
  }

  if (!doctor.is_verified) {
    return (
      <Card className="max-w-xl mx-auto text-center py-10 px-6 space-y-3 border-amber-200 bg-amber-50/70">
        <Lock className="w-8 h-8 text-amber-600 mx-auto" />
        <h3 className="text-base font-bold text-amber-950">
          Verification Pending ({doctor.verification_status})
        </h3>
        <p className="text-xs text-amber-900 leading-relaxed">
          Your doctor account is registered and awaiting offline verification &amp; Admin approval. Once approved, you will receive a notification and can configure weekly rules and generate bookable slots here.
        </p>
      </Card>
    );
  }

  const associatedClinics = (doctor.practitioner_clinics || [])
    .filter((pc: any) => pc.invitation_status === 'accepted')
    .sort((a: any, b: any) => {
      const aOwned = a.clinics?.owner_id === user.id ? 1 : 0;
      const bOwned = b.clinics?.owner_id === user.id ? 1 : 0;
      return bOwned - aOwned;
    });
  const pendingClinics = (doctor.practitioner_clinics || []).filter((pc: any) => pc.invitation_status === 'pending');
  const selectedClinicAssoc = associatedClinics.find((pc: any) => pc.clinic_id === clinicId) || associatedClinics[0];
  const activeClinicId = selectedClinicAssoc?.clinic_id || clinicId;
  const isSelectedClinicVerified = Boolean(selectedClinicAssoc?.clinics?.is_verified);
  const getClinicName = (id: string) => {
    const assoc = associatedClinics.find((pc: any) => pc.clinic_id === id);
    return (
      assoc?.clinics?.name ||
      systemClinics.find((sc) => sc.id === id)?.name ||
      'Selected Clinic'
    );
  };
  const selectedClinicName = activeClinicId ? getClinicName(activeClinicId) : '';
  const clinicScopedRules = showAllClinicRules || !activeClinicId
    ? rules
    : rules.filter((r) => r.clinic_id === activeClinicId);
  const clinicScopedExceptions = !activeClinicId
    ? exceptions
    : exceptions.filter((ex) => !ex.clinic_id || ex.clinic_id === activeClinicId);
  const clinicScopedSlots = !activeClinicId
    ? slots
    : slots.filter((s) => s.clinic_id === activeClinicId);

  return (
    <div className="space-y-6 text-xs">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Availability, Slot Generation & Capacity Control</h2>
        <p className="text-slate-500">
          Configure regular, priority-reserved, Sunday, and after-hours pools.
        </p>
      </div>

      {/* Pending Clinic Owner Approval (outgoing requests) */}
      {pendingClinics.length > 0 && (
        <Card className="p-3.5 border-amber-200 bg-amber-50/70 space-y-2">
          <p className="font-semibold text-amber-950 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-amber-600" />
            Pending Clinic Owner Approval ({pendingClinics.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {pendingClinics.map((pc: any) => {
              const info = pc.clinics || systemClinics.find((sc) => sc.id === pc.clinic_id);
              const label = info
                ? `${info.name}${info.locality ? ` (${info.locality})` : ''}`
                : 'Clinic';
              return (
                <div
                  key={pc.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-amber-200 text-xs text-amber-950"
                >
                  <span className="font-semibold">{label}</span>
                  <span className="text-[11px] text-amber-700">• Awaiting owner approval</span>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Incoming Doctor Join Requests (for clinics owned by this doctor) */}
      {joinRequests.length > 0 && (
        <Card className="p-4 border-teal-200 bg-teal-50/40 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-600" />
              Doctor Join Requests for Your Clinics ({joinRequests.length})
            </h3>
          </div>
          <div className="space-y-2">
            {joinRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {req.doctor_name}{' '}
                    <span className="font-normal text-slate-500">
                      ({req.registration_number} • {req.registration_council})
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Requested to practice at <strong>{req.clinic_name}</strong> ({req.clinic_locality}) • {req.doctor_email}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busyRequestId === req.id}
                    onClick={() => handleReviewJoinRequest(req.id, 'accepted')}
                  >
                    Approve
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyRequestId === req.id}
                    onClick={() => handleReviewJoinRequest(req.id, 'rejected')}
                  >
                    Decline
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Practice Clinic Setup (shown automatically if doctor has 0 clinics, or via toggle) */}
      {(associatedClinics.length === 0 || showAddClinic) && (
        <Card className="space-y-3 border-teal-200 bg-teal-50/30">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-600" />
              {associatedClinics.length === 0 ? 'Add Your Practice Clinic Location (Required for Slots)' : 'Add Another Clinic Location'}
            </h3>
            {associatedClinics.length > 0 && (
              <button type="button" onClick={() => setShowAddClinic(false)} className="text-slate-500 hover:text-slate-800">
                Close
              </button>
            )}
          </div>
          <form onSubmit={handleAddClinic} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="font-semibold text-slate-700 block mb-1">
                Select Existing Clinic (or create a new one below)
              </label>
              <select
                value={selectedExistingClinicId}
                onChange={(e) => handleSelectExistingClinic(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="">-- Create New Clinic --</option>
                {systemClinics.map((c) => {
                  const alreadyLinked = associatedClinics.some((ac: any) => ac.clinic_id === c.id);
                  const isPending = pendingClinics.some((pc: any) => pc.clinic_id === c.id);
                  const isOwned = c.owner_id === user.id;
                  const statusNote = alreadyLinked
                    ? ' — Already Linked'
                    : isPending
                    ? ' — Approval Pending'
                    : isOwned
                    ? ' — Your Clinic (Instant Link)'
                    : ' — Requires Owner Approval';
                  return (
                    <option key={c.id} value={c.id} disabled={alreadyLinked || isPending}>
                      {c.name} ({c.locality}){statusNote}
                    </option>
                  );
                })}
              </select>
            </div>
            <input
              required={!selectedExistingClinicId}
              disabled={Boolean(selectedExistingClinicId)}
              placeholder="Clinic Name *"
              value={newClinicName}
              onChange={(e) => setNewClinicName(e.target.value)}
              className={`border rounded-lg px-3 py-2 ${
                selectedExistingClinicId
                  ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                  : 'border-slate-300 bg-white'
              }`}
            />
            <input
              required={!selectedExistingClinicId}
              disabled={Boolean(selectedExistingClinicId)}
              placeholder="Area / Locality *"
              value={newClinicLocality}
              onChange={(e) => setNewClinicLocality(e.target.value)}
              className={`border rounded-lg px-3 py-2 ${
                selectedExistingClinicId
                  ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                  : 'border-slate-300 bg-white'
              }`}
            />
            <input
              required={!selectedExistingClinicId}
              disabled={Boolean(selectedExistingClinicId)}
              placeholder="Street Address *"
              value={newClinicAddress}
              onChange={(e) => setNewClinicAddress(e.target.value)}
              className={`border rounded-lg px-3 py-2 ${
                selectedExistingClinicId
                  ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                  : 'border-slate-300 bg-white'
              }`}
            />
            <div className="flex gap-2">
              <input
                type="tel"
                inputMode="numeric"
                required={!selectedExistingClinicId}
                disabled={Boolean(selectedExistingClinicId)}
                maxLength={10}
                pattern="[6-9][0-9]{9}"
                title="Enter a valid 10-digit mobile number"
                placeholder="10-digit Clinic Phone *"
                value={newClinicPhone}
                onChange={(e) => setNewClinicPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                className={`flex-1 border rounded-lg px-3 py-2 ${
                  selectedExistingClinicId
                    ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                    : 'border-slate-300 bg-white'
                }`}
              />
              <Button type="submit" variant="primary" size="sm" disabled={isAddingClinic}>
                {isAddingClinic
                  ? 'Saving...'
                  : selectedExistingClinicId
                  ? 'Link Clinic'
                  : 'Add Clinic'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Top-Level Active Clinic Switcher */}
      {associatedClinics.length > 0 && (
        <Card className="p-4 border-teal-200/80 bg-teal-50/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-600 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">Managing Schedule &amp; Slots For</h3>
                <p className="text-[11px] text-slate-500">
                  Rules, slot generation, leaves, and upcoming slots below apply to the selected clinic.
                </p>
              </div>
            </div>
            {!showAddClinic && (
              <Button type="button" variant="outline" size="sm" onClick={() => setShowAddClinic(true)}>
                + Add Clinic
              </Button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {associatedClinics.map((pc: any) => {
              const cId = pc.clinic_id;
              const isActive = cId === activeClinicId;
              const cInfo = pc.clinics || systemClinics.find((sc) => sc.id === cId);
              const cName = cInfo?.name || 'Clinic';
              const cLocality = cInfo?.locality;
              const isVerified = Boolean(cInfo?.is_verified);
              const isOwned = cInfo?.owner_id === user.id;
              return (
                <button
                  key={cId}
                  type="button"
                  onClick={() => {
                    setClinicId(cId);
                    setSelectedSlotDate('');
                    setRuleDayFilter('all');
                  }}
                  className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-teal-600 text-white border-teal-700 shadow-xs'
                      : 'bg-white text-slate-800 border-slate-200 hover:border-teal-400 hover:bg-teal-50/40'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs">{cName}</span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          isActive
                            ? 'bg-white/15 text-white'
                            : isOwned
                            ? 'bg-teal-50 text-teal-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isOwned ? 'Your Clinic' : 'Associated Clinic'}
                      </span>
                    </div>
                    {cLocality && (
                      <span className={`text-[10px] block mt-0.5 ${isActive ? 'text-teal-100' : 'text-slate-500'}`}>
                        {cLocality}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : isVerified
                        ? 'bg-teal-50 text-teal-700 border border-teal-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {isVerified ? 'Verified' : 'Pending Admin'}
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Weekly Availability Rule Builder */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-600" />
            Add Weekly Schedule Rule
          </h3>
          {selectedClinicName && (
            <Badge variant={isSelectedClinicVerified ? 'teal' : 'amber'} size="sm">
              For: {selectedClinicName}
            </Badge>
          )}
        </div>
        <form onSubmit={handleAddRule} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Day</label>
            <select value={dayOfWeek} onChange={(e) => setDayOfWeek(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-2 py-1.5">
              {DAYS.map((d, i) => (
                (i !== 0 || Boolean(doctor?.offers_sunday)) && (
                  <option key={d} value={i}>{d}</option>
                )
              ))}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Tier Category</label>
            <select value={tier} onChange={(e) => setTier(e.target.value as any)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5">
              <option value="regular">Regular OPD</option>
              <option value="priority_reserved">Priority Reserved</option>
              {Boolean(doctor?.offers_sunday) && (
                <option value="sunday_holiday">Sunday / Holiday</option>
              )}
              {Boolean(doctor?.offers_after_hours) && (
                <option value="after_hours">After-Hours</option>
              )}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Capacity / Slot</label>
            <input type="number" min={1} max={10} value={maxCapacity} onChange={(e) => setMaxCapacity(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Slot Duration (mins)</label>
            <input type="number" min={10} max={60} step={5} value={durationMins} onChange={(e) => setDurationMins(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Start Time</label>
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">End Time</label>
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Break Start (Opt.)</label>
            <input type="time" value={breakStart} onChange={(e) => setBreakStart(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Break End (Opt.)</label>
            <input type="time" value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div className="col-span-2 sm:col-span-4 flex justify-end items-center pt-1">
            <Button type="submit" variant="primary" size="sm" disabled={!activeClinicId}>
              <Plus className="w-3.5 h-3.5" /> Save Rule
            </Button>
          </div>
        </form>

        {/* Active Rules List */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          {associatedClinics.length > 1 && rules.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500">
                {showAllClinicRules
                  ? `Showing rules across all clinics (${rules.length})`
                  : `Showing rules for ${selectedClinicName} (${clinicScopedRules.length})`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowAllClinicRules((prev) => !prev);
                  setRuleDayFilter('all');
                }}
                className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
              >
                {showAllClinicRules ? `Only ${selectedClinicName}` : 'Show All Clinics'}
              </button>
            </div>
          )}

          {clinicScopedRules.length === 0 ? (
            <p className="text-xs text-slate-500 py-2 text-center">
              {selectedClinicName
                ? `No weekly rules set for ${selectedClinicName} yet.`
                : 'No weekly rules set yet.'}
            </p>
          ) : (() => {
            const availableDays = Array.from(new Set(clinicScopedRules.map((r) => r.day_of_week))).sort((a, b) => a - b);
            const availableTiers = Array.from(new Set(clinicScopedRules.map((r) => r.tier)));
            const filteredRules = clinicScopedRules.filter(
              (r) =>
                (ruleDayFilter === 'all' || r.day_of_week === ruleDayFilter) &&
                (ruleTierFilter === 'all' || r.tier === ruleTierFilter)
            );

            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRuleDayFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        ruleDayFilter === 'all'
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      All Days ({clinicScopedRules.length})
                    </button>
                    {availableDays.map((dayIdx) => (
                      <button
                        key={dayIdx}
                        type="button"
                        onClick={() => setRuleDayFilter(dayIdx)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                          ruleDayFilter === dayIdx
                            ? 'bg-teal-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {SHORT_DAYS[dayIdx]}
                      </button>
                    ))}
                  </div>

                  {availableTiers.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRuleTierFilter('all')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                          ruleTierFilter === 'all'
                            ? 'bg-slate-800 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        All Types
                      </button>
                      {availableTiers.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setRuleTierFilter(t)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                            ruleTierFilter === t
                              ? 'bg-slate-800 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {TIER_LABELS[t] || t.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {filteredRules.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 text-center">
                    No rules match the selected filter.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {filteredRules.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 bg-slate-50 rounded-xl border border-slate-200"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-900 text-xs">{DAYS[r.day_of_week]}</span>
                            <Badge variant={r.tier === 'priority_reserved' ? 'amber' : 'teal'} size="sm">
                              {TIER_LABELS[r.tier] || r.tier.replace('_', ' ')}
                            </Badge>
                          </div>
                          <p className="text-xs font-medium text-slate-700">
                            {formatRuleTime(r.start_time)} – {formatRuleTime(r.end_time)}
                            <span className="text-slate-400 mx-1.5">•</span>
                            <span className="text-slate-500">{r.slot_duration_minutes}m · Cap {r.max_capacity}</span>
                          </p>
                          {showAllClinicRules && (
                            <p className="text-[11px] text-teal-700 font-semibold truncate">
                              {getClinicName(r.clinic_id)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteAvailabilityRule(r.id).then(() => loadAll())}
                          title="Delete rule"
                          className="text-slate-400 hover:text-rose-600 p-1 rounded-lg hover:bg-rose-50 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </Card>

      {/* Generate Slots + Leaves */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600" />
              Generate Bookable Slots from Rules
            </h3>
            {selectedClinicName && (
              <span className="text-[11px] font-semibold text-teal-700">{selectedClinicName}</span>
            )}
          </div>
          {activeClinicId && !isSelectedClinicVerified && (
            <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-[11px]">
              Selected clinic is awaiting Admin verification. Bookable slots can be generated once Admin approves the clinic.
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">From Date</label>
              <input type="date" value={genStart} onChange={(e) => setGenStart(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">To Date</label>
              <input type="date" value={genEnd} onChange={(e) => setGenEnd(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
            </div>
          </div>
          <Button variant="primary" size="sm" onClick={handleGenerateSlots} disabled={isGenerating || !activeClinicId || !isSelectedClinicVerified}>
            {isGenerating ? 'Generating...' : 'Generate Slots'}
          </Button>
        </Card>

        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Leave & Holiday Exceptions</h3>
            {selectedClinicName && (
              <span className="text-[11px] font-semibold text-slate-500">{selectedClinicName}</span>
            )}
          </div>
          <div className="flex gap-2">
            <input type="date" value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} className="border border-slate-300 rounded-lg px-2 py-1.5" />
            <input placeholder="Reason" value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} className="flex-1 border border-slate-300 rounded-lg px-2 py-1.5" />
            <Button variant="outline" size="sm" onClick={handleAddLeave} disabled={!activeClinicId}>Add Leave</Button>
          </div>
          <div className="space-y-1.5">
            {clinicScopedExceptions.map((ex) => (
              <div key={ex.id} className="flex justify-between items-center p-2 bg-amber-50/60 border border-amber-200 rounded-lg">
                <span><strong>{ex.exception_date}</strong> — {ex.reason}</span>
                <button onClick={() => deleteAvailabilityException(ex.id).then(() => loadAll())} className="text-slate-400 hover:text-rose-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Slot Capacity & Blocking Table */}
      <Card className="space-y-3">
        {(() => {
          const slotsByDate: Record<string, DoctorSlotItem[]> = {};
          clinicScopedSlots
            .filter((s) => selectedSlotTier === 'all' || s.tier === selectedSlotTier)
            .forEach((s) => {
              const dateKey = new Date(s.slot_start_utc).toLocaleDateString('en-IN', {
                timeZone: 'Asia/Kolkata',
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              });
              if (!slotsByDate[dateKey]) slotsByDate[dateKey] = [];
              slotsByDate[dateKey].push(s);
            });
          const dateKeys = Object.keys(slotsByDate);
          const activeDateKey = dateKeys.includes(selectedSlotDate) ? selectedSlotDate : (dateKeys[0] || '');
          const daySlots = slotsByDate[activeDateKey] || [];

          return (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Upcoming Slots &amp; Capacity{selectedClinicName ? ` — ${selectedClinicName}` : ''}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {clinicScopedSlots.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isClearingSlots}
                      onClick={handleClearUnbookedSlots}
                    >
                      {isClearingSlots ? 'Clearing...' : 'Clear Unbooked Slots'}
                    </Button>
                  )}
                  <select
                    value={selectedSlotTier}
                    onChange={(e) => setSelectedSlotTier(e.target.value)}
                    aria-label="Filter slots by tier"
                    className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  >
                    <option value="all">All Booking Types</option>
                    <option value="regular">Regular</option>
                    <option value="priority_reserved">Priority Reserved</option>
                    {Boolean(doctor?.offers_sunday) && (
                      <option value="sunday_holiday">Sunday &amp; Holiday</option>
                    )}
                    {Boolean(doctor?.offers_after_hours) && (
                      <option value="after_hours">After-Hours</option>
                    )}
                  </select>
                </div>
              </div>

              {dateKeys.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  No upcoming slots match the selected filter.
                </p>
              ) : (
                <>
                  {/* Date Tabs */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-slate-100">
                    {dateKeys.map((dk) => (
                      <button
                        key={dk}
                        type="button"
                        onClick={() => setSelectedSlotDate(dk)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          activeDateKey === dk
                            ? 'bg-teal-600 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {dk}
                      </button>
                    ))}
                  </div>

                  {/* Clean Compact Rows for Selected Day */}
                  <div className="divide-y divide-slate-100">
                    {daySlots.map((slot) => {
                      const startLabel = new Date(slot.slot_start_utc).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      const endLabel = new Date(slot.slot_end_utc).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      return (
                        <div
                          key={slot.id}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-bold text-slate-900 min-w-[9.5rem] shrink-0">
                              {startLabel} – {endLabel}
                            </span>
                            <span className="capitalize px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                              {slot.tier.replace('_', ' ')}
                            </span>
                            <Badge
                              variant={slot.status === 'blocked' ? 'rose' : slot.status === 'booked' ? 'navy' : 'teal'}
                              size="sm"
                            >
                              {slot.status}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-3">
                            {slot.capacity > 1 ? (
                              <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                                <span className="text-[11px] text-slate-500 mr-1">Cap:</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateSlot(slot, Math.max(1, slot.capacity - 1))}
                                  className="w-5 h-5 rounded bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                  title="Decrease capacity"
                                >
                                  -
                                </button>
                                <span className="font-bold text-slate-900 min-w-[2.5rem] text-center">
                                  {slot.booked_count} / {slot.capacity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateSlot(slot, slot.capacity + 1)}
                                  className="w-5 h-5 rounded bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                  title="Increase capacity"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                {slot.booked_count} / {slot.capacity} booked
                              </span>
                            )}

                            {slot.status === 'blocked' ? (
                              <Button variant="outline" size="sm" onClick={() => handleUpdateSlot(slot, undefined, 'available')}>
                                <Unlock className="w-3 h-3 mr-1" /> Unblock
                              </Button>
                            ) : (
                              <Button variant="outline" size="sm" onClick={() => handleUpdateSlot(slot, undefined, 'blocked')}>
                                <Lock className="w-3 h-3 mr-1" /> Block
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          );
        })()}
      </Card>
    </div>
  );
};
