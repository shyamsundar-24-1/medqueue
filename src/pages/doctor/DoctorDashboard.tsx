import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import { supabase } from '../../lib/supabaseClient';
import {
  fetchDoctorWorkspace,
  fetchProviderAppointments,
  fetchDoctorSlots,
  fetchOwnedClinicsManagement,
  OwnedClinicManagementItem,
  updateAppointmentProgress,
  respondToClinicInvitation,
  ProviderAppointmentItem,
  DoctorSlotItem,
} from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { StatusIndicator } from '../../components/ui/StatusIndicator';
import { sortQueueAppointments } from '../../utils/queueOrder';
import {
  isPushSupported,
  isSubscribedToPriorityPush,
  subscribeToPriorityPush,
  unsubscribeFromPriorityPush,
} from '../../services/pushNotificationService';
import {
  Stethoscope,
  CheckCircle,
  Calendar,
  Clock,
  Building2,
  XCircle,
  Loader2,
  UserCheck,
  Lock,
  Search,
  Users,
  Phone,
  BellRing,
} from 'lucide-react';

interface DoctorDashboardProps {
  onNavigate?: (path: string) => void;
}

export const DoctorDashboard: React.FC<DoctorDashboardProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [doctor, setDoctor] = useState<any>(null);
  const [appointments, setAppointments] = useState<ProviderAppointmentItem[]>([]);
  const [slots, setSlots] = useState<DoctorSlotItem[]>([]);
  const [selectedWeekDate, setSelectedWeekDate] = useState<string>(() =>
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  );
  const [weekTierFilter, setWeekTierFilter] = useState<'all' | 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours'>('all');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [tab, setTab] = useState<'today' | 'upcoming' | 'completed' | 'cancelled'>('today');
  const [selectedClinicFilter, setSelectedClinicFilter] = useState<string>('all');
  const [patientSearch, setPatientSearch] = useState<string>('');
  const [ownedClinicsSummary, setOwnedClinicsSummary] = useState<OwnedClinicManagementItem[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPushEnabled, setIsPushEnabled] = useState(false);
  const [isUpdatingPush, setIsUpdatingPush] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<{ id: string; title: string; message: string; type: string; metadata?: any }[]>([]);

  const loadWorkspace = async (showLoader = false) => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    if (showLoader) setIsLoading(true);
    const { data: ws } = await fetchDoctorWorkspace(user.id);
    if (ws) {
      setDoctor(ws);
      const [apts, docSlots, notifRes, ownedRes] = await Promise.all([
        fetchProviderAppointments({ practitionerId: ws.id }),
        fetchDoctorSlots(ws.id),
        supabase
          .from('notifications')
          .select('id, title, message, type, metadata')
          .eq('user_id', user.id)
          .eq('is_read', false)
          .order('created_at', { ascending: false })
          .limit(5),
        fetchOwnedClinicsManagement(user.id),
      ]);
      setAppointments(apts);
      setSlots(docSlots);

      const ownedClinics = ownedRes.data || [];
      setOwnedClinicsSummary(ownedClinics);
      const rawNotifs = (notifRes.data || []) as { id: string; title: string; message: string; type: string; metadata?: any }[];
      const resolvedIds: string[] = [];
      const activeNotifs = rawNotifs.filter((n) => {
        const clinicId = n.metadata?.clinic_id;
        if (n.type === 'staff_join_request') {
          const hasPendingStaff = ownedClinics.some(
            (c) => (!clinicId || c.id === clinicId) && c.staff.some((s) => s.approval_status === 'pending')
          );
          if (!hasPendingStaff) {
            resolvedIds.push(n.id);
            return false;
          }
        } else if (n.type === 'clinic_join_request') {
          const hasPendingDoc = ownedClinics.some(
            (c) => (!clinicId || c.id === clinicId) && c.doctors.some((d) => d.invitation_status === 'pending')
          );
          if (!hasPendingDoc) {
            resolvedIds.push(n.id);
            return false;
          }
        } else if (n.type === 'clinic_join_approved') {
          const hasSlotsForClinic = clinicId
            ? docSlots.some((s) => s.clinic_id === clinicId)
            : docSlots.length > 0;
          if (hasSlotsForClinic) {
            resolvedIds.push(n.id);
            return false;
          }
        } else if (n.type === 'practitioner_verified' && docSlots.length > 0) {
          resolvedIds.push(n.id);
          return false;
        }
        return true;
      });

      if (resolvedIds.length > 0) {
        supabase
          .from('notifications')
          .update({ is_read: true, read_at: new Date().toISOString() })
          .in('id', resolvedIds)
          .then(() => {});
      }

      setNotifications(activeNotifs);
    }
    if (showLoader) setIsLoading(false);
  };

  const handleDismissNotification = async (notifId: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notifId));
    await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', notifId);
  };

  useEffect(() => {
    loadWorkspace(true);
    isSubscribedToPriorityPush().then(setIsPushEnabled);
  }, [user?.id]);

  const handleProgress = async (
    aptId: string,
    status: 'checked_in' | 'in_consultation' | 'completed' | 'cancelled_by_doctor' | 'no_show'
  ) => {
    setActionError(null);
    const { error } = await updateAppointmentProgress(aptId, status);
    if (error) {
      setActionError(error);
    } else {
      await loadWorkspace();
    }
  };

  if (isLoading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
        Loading Doctor Workspace...
      </div>
    );
  }

  // If authenticated user has a live practitioner record
  if (user && doctor && !doctor.is_verified) {
    const isRejected = doctor.verification_status === 'rejected';
    return (
      <Card
        className={`max-w-xl mx-auto text-center py-10 px-6 space-y-3 ${
          isRejected ? 'border-rose-200 bg-rose-50/70' : 'border-amber-200 bg-amber-50/70'
        }`}
      >
        <Lock className={`w-8 h-8 mx-auto ${isRejected ? 'text-rose-600' : 'text-amber-600'}`} />
        <h3 className={`text-base font-bold ${isRejected ? 'text-rose-950' : 'text-amber-950'}`}>
          {isRejected
            ? 'Verification Rejected'
            : `Verification Pending (${doctor.verification_status})`}
        </h3>
        <p className={`text-xs leading-relaxed ${isRejected ? 'text-rose-900' : 'text-amber-900'}`}>
          {isRejected
            ? 'Your doctor registration could not be approved. Please review your profile details or contact support.'
            : 'Your doctor account is registered and awaiting offline verification & Admin approval. Once approved, you will receive a notification and can configure weekly rules, generate slots, and start serving patients.'}
        </p>
      </Card>
    );
  }

  if (user && doctor) {
    const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const toIstDate = (utc: string) => new Date(utc).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const acceptedClinics = (doctor.practitioner_clinics || []).filter(
      (pc: any) => pc.invitation_status === 'accepted' && pc.clinics
    );

    const clinicScopedApts =
      selectedClinicFilter === 'all'
        ? appointments
        : appointments.filter((a) => a.clinic_id === selectedClinicFilter);

    const todayApts = sortQueueAppointments(
      clinicScopedApts.filter(
        (a) =>
          toIstDate(a.scheduled_start_utc) === todayIst &&
          !['completed', 'cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status)
      )
    );
    const upcomingApts = sortQueueAppointments(
      clinicScopedApts.filter(
        (a) =>
          toIstDate(a.scheduled_start_utc) > todayIst &&
          !['completed', 'cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status)
      )
    );
    const completedApts = clinicScopedApts.filter((a) => a.appointment_status === 'completed');
    const cancelledApts = clinicScopedApts.filter(
      (a) =>
        ['cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status) ||
        (toIstDate(a.scheduled_start_utc) < todayIst && a.appointment_status !== 'completed')
    );

    const baseList =
      tab === 'today' ? todayApts : tab === 'upcoming' ? upcomingApts : tab === 'completed' ? completedApts : cancelledApts;

    const searchQ = patientSearch.trim().toLowerCase();
    const visibleList = searchQ
      ? baseList.filter(
          (a) =>
            a.patient_name.toLowerCase().includes(searchQ) ||
            a.token_number.toLowerCase().includes(searchQ) ||
            a.appointment_reference.toLowerCase().includes(searchQ) ||
            a.clinic_name.toLowerCase().includes(searchQ)
        )
      : baseList;

    const spotlightApt =
      todayApts.find((a) => a.appointment_status === 'in_consultation') ||
      todayApts.find((a) => a.appointment_status === 'checked_in') ||
      todayApts.find((a) => a.appointment_status === 'confirmed') ||
      null;

    const totalOwnedStaff = ownedClinicsSummary.reduce(
      (sum, c) => sum + c.staff.filter((s) => s.approval_status === 'accepted').length,
      0
    );
    const totalOwnedPending = ownedClinicsSummary.reduce(
      (sum, c) =>
        sum +
        c.doctors.filter((d) => d.invitation_status === 'pending').length +
        c.staff.filter((s) => s.approval_status === 'pending').length,
      0
    );

    const pendingInvites = (doctor.practitioner_clinics || []).filter((pc: any) => pc.invitation_status === 'pending');

    // Compute profile completion %
    const checkedInCount = todayApts.filter((a) =>
      ['checked_in', 'in_consultation'].includes(a.appointment_status)
    ).length;

    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      const diff = d.getDay() === 0 ? -6 : 1 - d.getDay();
      d.setDate(d.getDate() + diff + i);
      const dateKey = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const daySlots = slots.filter((s) => toIstDate(s.slot_start_utc) === dateKey && s.status !== 'blocked');
      return {
        label: d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
        date: d.getDate(),
        dateKey,
        isToday: dateKey === todayIst,
        slotCount: daySlots.length,
      };
    });

    const selectedDaySlots = slots.filter(
      (s) =>
        toIstDate(s.slot_start_utc) === selectedWeekDate &&
        (weekTierFilter === 'all' || s.tier === weekTierFilter)
    );

    return (
      <div className="space-y-4 text-xs">
        {/* Wireframe Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-teal-700">Doctor Workspace</p>
            <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">
              Good day, {doctor.title} {doctor.profiles?.first_name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Your clinic activity · {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isPushSupported() && (
              <Button
                variant={isPushEnabled ? 'primary' : 'outline'}
                size="sm"
                disabled={isUpdatingPush}
                onClick={async () => {
                  if (!user?.id) return;
                  setIsUpdatingPush(true);
                  setPushMessage(null);
                  if (isPushEnabled) {
                    const { error } = await unsubscribeFromPriorityPush(user.id);
                    setIsUpdatingPush(false);
                    if (!error) setIsPushEnabled(false);
                    return;
                  }
                  const res = await subscribeToPriorityPush(user.id);
                  setIsUpdatingPush(false);
                  if (res.error) {
                    setActionError(res.error);
                  } else {
                    setIsPushEnabled(res.subscribed);
                    if (res.message) setPushMessage(res.message);
                  }
                }}
              >
                <BellRing className="w-3.5 h-3.5" />
                {isPushEnabled ? 'Phone Alerts On' : 'Enable Phone Alerts'}
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => onNavigate?.('/doctor/schedule')}
            >
              + Add availability
            </Button>
          </div>
        </div>

        {pushMessage && (
          <Card className="p-3 bg-teal-50 border-teal-200 text-teal-900 flex items-center justify-between gap-2">
            <span className="text-xs font-medium">{pushMessage}</span>
            <button
              type="button"
              onClick={() => setPushMessage(null)}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Dismiss
            </button>
          </Card>
        )}

        {/* Approval / In-App Notifications */}
        {notifications.map((n) => (
          <Card key={n.id} className="p-4 bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-emerald-950 text-sm">{n.title}</p>
                <p className="text-emerald-800 text-xs mt-0.5">{n.message}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {(n.type === 'staff_join_request' || n.type === 'clinic_join_request') && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    handleDismissNotification(n.id);
                    onNavigate?.('/doctor/clinics');
                  }}
                >
                  Review in My Clinic →
                </Button>
              )}
              {(n.type === 'practitioner_verified' || n.type === 'clinic_join_approved') &&
                doctor.is_verified && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      handleDismissNotification(n.id);
                      onNavigate?.('/doctor/schedule');
                    }}
                  >
                    Set Slots Now →
                  </Button>
                )}
              <Button variant="outline" size="sm" onClick={() => handleDismissNotification(n.id)}>
                Dismiss
              </Button>
            </div>
          </Card>
        ))}

        {/* 4 Stat Cards (from doctor.html wireframe) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-medium">Today&apos;s appointments</p>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{todayApts.length}</p>
            <p className="text-[11px] text-slate-500 mt-1">Scheduled for today</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-medium">Checked in</p>
            <p className="text-2xl font-extrabold text-teal-700 mt-1">{checkedInCount}</p>
            <p className="text-[11px] text-slate-500 mt-1">Waiting / in consult</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-medium">Upcoming</p>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{upcomingApts.length}</p>
            <p className="text-[11px] text-slate-500 mt-1">Confirmed bookings</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 font-medium">Estimated earnings</p>
            <p className="text-2xl font-extrabold text-emerald-700 mt-1">
              ₹
              {completedApts.reduce(
                (sum, a) =>
                  sum + (a.tier === 'priority_reserved' ? doctor.priority_fee_paise : doctor.regular_fee_paise) / 100,
                0
              )}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {completedApts.length} completed • {cancelledApts.length} cancelled
            </p>
          </Card>
        </div>

        {/* Pending Clinic Invitations (Module G) */}
        {pendingInvites.length > 0 && (
          <Card className="border-indigo-200 bg-indigo-50/50 space-y-3">
            <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-600" />
              Pending Clinic Association Invitations ({pendingInvites.length})
            </h3>
            {pendingInvites.map((inv: any) => (
              <div key={inv.id} className="flex items-center justify-between bg-white p-3 rounded-lg border border-indigo-200">
                <div>
                  <p className="font-bold text-slate-900">{inv.clinics?.name}</p>
                  <p className="text-slate-500">
                    {inv.clinics?.locality} • Caps: {inv.regular_capacity_per_day} Reg / {inv.priority_capacity_per_day} Prio
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" onClick={() => respondToClinicInvitation(inv.id, 'accepted').then(() => loadWorkspace())}>
                    Accept
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => respondToClinicInvitation(inv.id, 'rejected').then(() => loadWorkspace())}>
                    Reject
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}

        {actionError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800">{actionError}</div>
        )}

        {/* Current / Next Patient Spotlight */}
        {spotlightApt && (
          <Card className="p-4 border-teal-200 bg-teal-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
                  {spotlightApt.appointment_status === 'in_consultation'
                    ? 'In Consultation Now'
                    : spotlightApt.appointment_status === 'checked_in'
                    ? 'Next Patient Checked In'
                    : 'Next Scheduled Today'}
                </span>
                <Badge variant={spotlightApt.tier === 'priority_reserved' ? 'amber' : 'teal'} size="sm">
                  #{spotlightApt.token_number} • {spotlightApt.tier.replace('_', ' ')}
                </Badge>
              </div>
              <p className="text-sm font-bold text-slate-900">
                {spotlightApt.patient_name}{' '}
                <span className="font-normal text-xs text-slate-600">
                  • {spotlightApt.clinic_name} •{' '}
                  {new Date(spotlightApt.scheduled_start_utc).toLocaleTimeString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                {spotlightApt.patient_phone && (
                  <a
                    href={`tel:${spotlightApt.patient_phone}`}
                    className="inline-flex items-center gap-1 ml-2 text-xs font-semibold text-teal-700 hover:underline"
                  >
                    <Phone className="w-3 h-3" />
                    {spotlightApt.patient_phone}
                  </a>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {spotlightApt.appointment_status === 'confirmed' && (
                <>
                  <Button variant="outline" size="sm" onClick={() => handleProgress(spotlightApt.id, 'checked_in')}>
                    Check In
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => handleProgress(spotlightApt.id, 'in_consultation')}>
                    Start Consult
                  </Button>
                </>
              )}
              {spotlightApt.appointment_status === 'checked_in' && (
                <Button variant="primary" size="sm" onClick={() => handleProgress(spotlightApt.id, 'in_consultation')}>
                  Start Consult
                </Button>
              )}
              {spotlightApt.appointment_status === 'in_consultation' && (
                <Button variant="primary" size="sm" onClick={() => handleProgress(spotlightApt.id, 'completed')}>
                  Complete Consult
                </Button>
              )}
            </div>
          </Card>
        )}

        {/* Clinic & Staff Quick Summary (for clinic owners) */}
        {ownedClinicsSummary.length > 0 && (
          <Card className="p-3.5 bg-slate-50/70 border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <Users className="w-4 h-4 text-teal-600 shrink-0" />
              <span className="font-semibold text-slate-800">
                Owned Clinics: {ownedClinicsSummary.length}
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-600">Active Staff: <strong>{totalOwnedStaff}</strong></span>
              {totalOwnedPending > 0 && (
                <>
                  <span className="text-slate-400">•</span>
                  <Badge variant="amber" size="sm">{totalOwnedPending} pending approval</Badge>
                </>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate?.('/doctor/clinics')}>
              Manage My Clinic →
            </Button>
          </Card>
        )}

        {/* Appointment Schedule & Progress (Module H) */}
        <Card className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600" />
              Appointments & Consultation Progress
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  placeholder="Search patient, token, ref..."
                  className="pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white w-44 sm:w-52"
                />
              </div>

              {acceptedClinics.length > 1 && (
                <select
                  value={selectedClinicFilter}
                  onChange={(e) => setSelectedClinicFilter(e.target.value)}
                  aria-label="Filter by clinic"
                  className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white font-medium text-slate-700"
                >
                  <option value="all">All Clinics ({acceptedClinics.length})</option>
                  {acceptedClinics.map((pc: any) => (
                    <option key={pc.clinic_id} value={pc.clinic_id}>
                      {pc.clinics?.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex gap-1">
                {(['today', 'upcoming', 'completed', 'cancelled'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`px-3 py-1 rounded-lg font-medium capitalize cursor-pointer ${
                      tab === t ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {visibleList.length === 0 ? (
            <p className="py-8 text-center text-slate-500">No appointments in this category.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleList.map((apt) => (
                <div key={apt.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">#{apt.token_number}</span>
                      <StatusIndicator status={apt.appointment_status as any} />
                      <Badge variant={apt.tier === 'priority_reserved' ? 'amber' : 'teal'} size="sm">
                        {apt.tier.replace('_', ' ')}
                      </Badge>
                      {apt.booking_source && apt.booking_source !== 'app' && (
                        <Badge variant="slate" size="sm">
                          {apt.booking_source === 'walk_in' ? 'Walk-In' : 'Phone'}
                        </Badge>
                      )}
                      <span className="font-mono text-[10px] text-slate-400">{apt.appointment_reference}</span>
                    </div>
                    <p className="font-semibold text-slate-800 flex items-center gap-2 flex-wrap">
                      <span>
                        {apt.patient_name} • <span className="text-slate-500 font-normal">{apt.clinic_name}</span>
                      </span>
                      {apt.patient_phone && (
                        <a
                          href={`tel:${apt.patient_phone}`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                        >
                          <Phone className="w-3 h-3" />
                          {apt.patient_phone}
                        </a>
                      )}
                      {apt.tier === 'priority_reserved' && (
                        <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                          ⚡ Paid Priority — Handle First
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {apt.appointment_status === 'confirmed' && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => handleProgress(apt.id, 'checked_in')}>
                          <UserCheck className="w-3.5 h-3.5 mr-1" /> Check In
                        </Button>
                        <Button variant="primary" size="sm" onClick={() => handleProgress(apt.id, 'in_consultation')}>
                          Start Consult
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => handleProgress(apt.id, 'no_show')}>
                          No-Show
                        </Button>
                        <Button variant="outline" size="sm" className="text-rose-700" onClick={() => handleProgress(apt.id, 'cancelled_by_doctor')}>
                          <XCircle className="w-3.5 h-3.5 mr-1" /> Cancel
                        </Button>
                      </>
                    )}
                    {apt.appointment_status === 'checked_in' && (
                      <Button variant="primary" size="sm" onClick={() => handleProgress(apt.id, 'in_consultation')}>
                        Start Consultation
                      </Button>
                    )}
                    {apt.appointment_status === 'in_consultation' && (
                      <Button variant="primary" size="sm" onClick={() => handleProgress(apt.id, 'completed')}>
                        <CheckCircle className="w-3.5 h-3.5 mr-1" /> Mark Completed
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Interactive Availability · This week */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Availability · This week</h3>
              <p className="text-[11px] text-slate-500">
                Regular ₹{doctor.regular_fee_paise / 100} • Priority ₹{doctor.priority_fee_paise / 100} •{' '}
                {doctor.offers_sunday ? 'Sunday enabled' : 'Mon–Sat'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate?.('/doctor/schedule')}>
              Manage Schedule →
            </Button>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {weekDays.map((wd) => {
              const isSelected = wd.dateKey === selectedWeekDate;
              return (
                <button
                  key={wd.dateKey}
                  type="button"
                  onClick={() => setSelectedWeekDate(wd.dateKey)}
                  className={`text-center py-2 px-1 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-teal-600 text-white border-teal-600 font-bold shadow-xs'
                      : wd.isToday
                      ? 'bg-teal-50 text-teal-900 border-teal-200 font-semibold hover:bg-teal-100'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div>{wd.label}</div>
                  <div className="text-sm font-extrabold mt-0.5">{wd.date}</div>
                  <div className={`text-[10px] mt-0.5 ${isSelected ? 'text-teal-100' : 'text-slate-400'}`}>
                    {wd.slotCount} slots
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            {[
              { id: 'all', label: 'All' },
              { id: 'regular', label: 'Regular' },
              { id: 'priority_reserved', label: 'Priority' },
              { id: 'sunday_holiday', label: 'Sunday & Holiday' },
              { id: 'after_hours', label: 'After-Hours' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setWeekTierFilter(f.id as any)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  weekTierFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="pt-1">
            {selectedDaySlots.length === 0 ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 text-slate-500">
                <span>No slots generated for {selectedWeekDate}.</span>
                <Button variant="primary" size="sm" onClick={() => onNavigate?.('/doctor/schedule')}>
                  + Generate Slots
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {selectedDaySlots.map((slot) => {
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
                  const tierLabel =
                    slot.tier === 'priority_reserved'
                      ? 'Priority'
                      : slot.tier === 'sunday_holiday'
                      ? 'Sunday'
                      : slot.tier === 'after_hours'
                      ? 'After-Hours'
                      : 'Regular';

                  return (
                    <div
                      key={slot.id}
                      className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                        slot.status === 'blocked'
                          ? 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                          : 'bg-slate-50 text-slate-800 border-slate-200'
                      }`}
                    >
                      <span className="font-semibold flex items-center gap-1.5 whitespace-nowrap">
                        <Clock className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                        {startLabel} – {endLabel}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge
                          variant={slot.tier === 'priority_reserved' ? 'navy' : slot.tier === 'sunday_holiday' ? 'amber' : 'teal'}
                          size="sm"
                        >
                          {tierLabel}
                        </Badge>
                        <span className="text-[11px] font-semibold text-slate-600">
                          {slot.booked_count}/{slot.capacity}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      </div>
    );
  }

  // Signed-in user without a practitioner profile yet
  if (user && !doctor) {
    return (
      <Card className="max-w-lg mx-auto text-center py-10 space-y-3">
        <Stethoscope className="w-8 h-8 text-teal-600 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">Complete Your Doctor Profile</h3>
        <p className="text-xs text-slate-500">
          Your account does not have a practitioner registration yet. Submit your medical council details to manage availability and slots.
        </p>
        <Button variant="primary" size="sm" onClick={() => onNavigate?.('/doctor/profile')}>
          Register as Doctor
        </Button>
      </Card>
    );
  }

  return (
    <Card className="p-8 text-center max-w-lg mx-auto space-y-3">
      <Stethoscope className="w-10 h-10 text-teal-600 mx-auto" />
      <h2 className="text-lg font-bold text-slate-900">Doctor Sign-In Required</h2>
      <p className="text-xs text-slate-600">
        Please sign in with your registered doctor account to view today&apos;s consultation queue and appointments.
      </p>
    </Card>
  );
};
