import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import {
  fetchReceptionistWorkspace,
  fetchProviderAppointments,
  generateSlotsFromRules,
  updateSlotCapacityOrStatus,
  updateAppointmentProgress,
  AvailabilityRuleItem,
  AvailabilityExceptionItem,
  DoctorSlotItem,
  ProviderAppointmentItem,
} from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { StatusIndicator } from '../../components/ui/StatusIndicator';
import { sortQueueAppointments } from '../../utils/queueOrder';
import { useFeedbackToast } from '../../components/ui/Toast';
import {
  Building2,
  Calendar,
  Clock,
  CheckCircle,
  XCircle,
  UserCheck,
  Lock,
  Unlock,
  Loader2,
  AlertCircle,
  Stethoscope,
  Search,
  Phone,
} from 'lucide-react';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface ReceptionistDashboardProps {
  section?: 'queue' | 'slots' | 'schedule';
}

export const ReceptionistDashboard: React.FC<ReceptionistDashboardProps> = ({ section = 'queue' }) => {
  const { user } = useAuth();
  const [clinic, setClinic] = useState<any>(null);
  const [activeClinics, setActiveClinics] = useState<any[]>([]);
  const [pendingClinicName, setPendingClinicName] = useState<string | null>(null);
  const [pendingClinicNames, setPendingClinicNames] = useState<string[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [rules, setRules] = useState<AvailabilityRuleItem[]>([]);
  const [exceptions, setExceptions] = useState<AvailabilityExceptionItem[]>([]);
  const [slots, setSlots] = useState<DoctorSlotItem[]>([]);
  const [appointments, setAppointments] = useState<ProviderAppointmentItem[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [aptFilter, setAptFilter] = useState<'today' | 'upcoming' | 'completed' | 'cancelled'>('today');
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedSlotDate, setSelectedSlotDate] = useState<string>('');
  const [selectedSlotTier, setSelectedSlotTier] = useState<string>('all');
  const [ruleDayFilter, setRuleDayFilter] = useState<'all' | number>('all');
  const [ruleTierFilter, setRuleTierFilter] = useState<string>('all');

  const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const nextWeek = new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [genStart, setGenStart] = useState(tomorrow);
  const [genEnd, setGenEnd] = useState(nextWeek);
  const [isGenerating, setIsGenerating] = useState(false);

  const setFeedback = useFeedbackToast();

  const loadWorkspace = async (showLoader = false, preferredClinicId?: string) => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    if (showLoader) setIsLoading(true);
    const {
      data,
      pendingClinicName: pendingName,
      pendingClinicNames: pendingList,
      error,
    } = await fetchReceptionistWorkspace(user.id, preferredClinicId);
    setPendingClinicNames(pendingList || []);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else if (data) {
      setPendingClinicName(null);
      setClinic(data.clinic);
      setActiveClinics(data.activeClinics || [data.clinic]);
      setDoctors(data.doctors);
      setRules(data.rules);
      setExceptions(data.exceptions);
      setSlots(data.slots);
      if (data.doctors.length > 0 && (!selectedDoctorId || preferredClinicId)) {
        setSelectedDoctorId(data.doctors[0].id);
      }
      if (data.clinic?.id) {
        const apts = await fetchProviderAppointments({ clinicId: data.clinic.id });
        setAppointments(apts);
      }
    } else {
      setPendingClinicName(pendingName || null);
    }
    if (showLoader) setIsLoading(false);
  };

  useEffect(() => {
    loadWorkspace(true);
  }, [user?.id]);

  const activeDoctor = doctors.find((d) => d.id === selectedDoctorId) || doctors[0] || null;
  const formatDoctorName = (doc: any) => {
    if (!doc) return 'Doctor';
    const parts = [doc.title || 'Dr.', doc.profiles?.first_name, doc.profiles?.last_name].filter(Boolean);
    return parts.length > 1 ? parts.join(' ') : `${doc.title || 'Dr.'} (${doc.registration_number || 'Specialist'})`;
  };
  const doctorRules = rules.filter((r) => !activeDoctor || r.practitioner_id === activeDoctor.id);
  const doctorExceptions = exceptions.filter((e) => !activeDoctor || e.practitioner_id === activeDoctor.id);
  const doctorSlots = slots.filter((s) => !activeDoctor || s.practitioner_id === activeDoctor.id);
  const doctorApts = appointments.filter((a) => !activeDoctor || a.practitioner_id === activeDoctor.id);

  const handleProgress = async (
    aptId: string,
    status: 'checked_in' | 'in_consultation' | 'completed' | 'cancelled_by_doctor' | 'no_show'
  ) => {
    setFeedback(null);
    const { error } = await updateAppointmentProgress(aptId, status);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      await loadWorkspace();
    }
  };

  const handleGenerateSlots = async () => {
    if (!activeDoctor || !clinic?.id) return;
    setIsGenerating(true);
    setFeedback(null);
    const { data, error } = await generateSlotsFromRules(activeDoctor.id, clinic.id, genStart, genEnd);
    setIsGenerating(false);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({
        type: 'success',
        text: `Generated ${data?.created_slots_count ?? 0} new slots from doctor rules.`,
      });
      await loadWorkspace();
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

  if (isLoading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
        Loading Receptionist Workspace...
      </div>
    );
  }

  if (!clinic) {
    if (pendingClinicName) {
      return (
        <Card className="max-w-lg mx-auto text-center py-10 px-6 space-y-3 border-amber-200 bg-amber-50/70">
          <Clock className="w-8 h-8 text-amber-600 mx-auto" />
          <h3 className="text-base font-bold text-amber-950">
            Awaiting Clinic Owner Approval
          </h3>
          <p className="text-xs text-amber-900 leading-relaxed">
            Your receptionist join request for <strong>{pendingClinicName}</strong> has been submitted. Once the clinic owner approves your request, you will receive a notification and can manage appointments and slots here.
          </p>
        </Card>
      );
    }

    return (
      <Card className="max-w-lg mx-auto text-center py-10 space-y-3">
        <Building2 className="w-8 h-8 text-teal-600 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">No Clinic Linked</h3>
        <p className="text-xs text-slate-500">
          Your account is not linked to an active clinic yet. Ask your doctor for their Clinic Invite Code and join via the Staff Join page.
        </p>
      </Card>
    );
  }

  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const toIstDate = (utc: string) => new Date(utc).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  const todayApts = sortQueueAppointments(
    doctorApts.filter(
      (a) =>
        toIstDate(a.scheduled_start_utc) === todayIst &&
        !['completed', 'cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status)
    )
  );
  const upcomingApts = sortQueueAppointments(
    doctorApts.filter(
      (a) =>
        toIstDate(a.scheduled_start_utc) > todayIst &&
        !['completed', 'cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status)
    )
  );
  const completedApts = doctorApts.filter((a) => a.appointment_status === 'completed');
  const cancelledApts = doctorApts.filter((a) =>
    ['cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status)
  );

  const baseApts =
    aptFilter === 'today'
      ? todayApts
      : aptFilter === 'upcoming'
      ? upcomingApts
      : aptFilter === 'completed'
      ? completedApts
      : cancelledApts;

  const searchQ = patientSearch.trim().toLowerCase();
  const visibleApts = searchQ
    ? baseApts.filter(
        (a) =>
          a.patient_name.toLowerCase().includes(searchQ) ||
          a.token_number.toLowerCase().includes(searchQ) ||
          a.appointment_reference.toLowerCase().includes(searchQ)
      )
    : baseApts;

  const checkedInCount = todayApts.filter((a) =>
    ['checked_in', 'in_consultation'].includes(a.appointment_status)
  ).length;

  const spotlightApt =
    todayApts.find((a) => a.appointment_status === 'in_consultation') ||
    todayApts.find((a) => a.appointment_status === 'checked_in') ||
    todayApts.find((a) => a.appointment_status === 'confirmed') ||
    null;

  // Group slots by date
  const slotsByDate: Record<string, DoctorSlotItem[]> = {};
  doctorSlots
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
    <div className="space-y-4 text-xs">
      {/* Header & Clinic / Doctor Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold tracking-wider uppercase text-teal-700">
            Receptionist Workspace • {clinic.name}
          </p>
          <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">
            {activeDoctor
              ? `Managing ${formatDoctorName(activeDoctor)}`
              : 'Clinic Desk'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {activeClinics.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-semibold">Clinic:</span>
              <select
                value={clinic.id}
                onChange={(e) => {
                  setSelectedDoctorId('');
                  loadWorkspace(false, e.target.value);
                }}
                className="border border-slate-300 rounded-lg px-3 py-1.5 bg-white text-xs font-semibold focus:ring-2 focus:ring-teal-500 focus:outline-none"
              >
                {activeClinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.locality})
                  </option>
                ))}
              </select>
            </div>
          )}

          {doctors.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-semibold">Doctor:</span>
              <select
                value={selectedDoctorId}
                onChange={(e) => setSelectedDoctorId(e.target.value)}
                className="border border-slate-300 rounded-lg px-3 py-1.5 bg-white text-xs font-semibold focus:ring-2 focus:ring-teal-500 focus:outline-none"
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {formatDoctorName(d)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {pendingClinicNames.length > 0 && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 text-amber-900 flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Pending clinic owner approval for: <strong>{pendingClinicNames.join(', ')}</strong>
          </span>
        </div>
      )}

      {/* TAB 1: Live Queue & Bookings */}
      {section === 'queue' && (
        <div className="space-y-4">
          {/* Today's Queue KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card className="p-3.5">
              <p className="text-[11px] text-slate-500 font-medium">Today&apos;s Queue</p>
              <p className="text-xl font-extrabold text-slate-900 mt-0.5">{todayApts.length}</p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] text-slate-500 font-medium">Checked In / Active</p>
              <p className="text-xl font-extrabold text-teal-700 mt-0.5">{checkedInCount}</p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] text-slate-500 font-medium">Upcoming</p>
              <p className="text-xl font-extrabold text-slate-900 mt-0.5">{upcomingApts.length}</p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] text-slate-500 font-medium">Completed</p>
              <p className="text-xl font-extrabold text-emerald-700 mt-0.5">{completedApts.length}</p>
            </Card>
          </div>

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
                    •{' '}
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

          <Card className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'today', label: `Today (${todayApts.length})` },
                  { id: 'upcoming', label: `Upcoming (${upcomingApts.length})` },
                  { id: 'completed', label: `Completed (${completedApts.length})` },
                  { id: 'cancelled', label: `Cancelled / No-Show (${cancelledApts.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAptFilter(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      aptFilter === t.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  placeholder="Search patient, token, ref..."
                  className="pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white w-full sm:w-56"
                />
              </div>
            </div>

          {visibleApts.length === 0 ? (
            <div className="py-10 text-center text-slate-500">
              No appointments in this category for {clinic.name}.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleApts.map((apt) => {
                const startIst = new Date(apt.scheduled_start_utc).toLocaleTimeString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const dateIst = new Date(apt.scheduled_start_utc).toLocaleDateString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  day: 'numeric',
                  month: 'short',
                });

                return (
                  <div
                    key={apt.id}
                    className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="min-w-[4.75rem] px-2.5 py-2 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 flex flex-col items-center justify-center shrink-0">
                        <span className="text-[9px] font-bold uppercase tracking-wider leading-none">Token</span>
                        <span className="text-xs font-black whitespace-nowrap mt-1 leading-none">{apt.token_number}</span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm">{apt.patient_name}</span>
                          <Badge
                            variant={apt.tier === 'priority_reserved' ? 'navy' : apt.tier === 'sunday_holiday' ? 'amber' : 'teal'}
                            size="sm"
                          >
                            {apt.tier === 'priority_reserved' ? '⚡ Priority (Adjust First)' : apt.tier.replace('_', ' ')}
                          </Badge>
                          <StatusIndicator status={apt.appointment_status as any} />
                        </div>
                        <p className="text-slate-600 flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-slate-800">{dateIst} at {startIst}</span>
                          <span>•</span>
                          <span>Ref: {apt.appointment_reference}</span>
                          <span>•</span>
                          <span>Pay: {apt.payment_status}</span>
                          {apt.patient_phone && (
                            <>
                              <span>•</span>
                              <a
                                href={`tel:${apt.patient_phone}`}
                                className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                              >
                                <Phone className="w-3 h-3" />
                                {apt.patient_phone}
                              </a>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {apt.appointment_status === 'confirmed' && (
                        <>
                          <Button variant="primary" size="sm" onClick={() => handleProgress(apt.id, 'checked_in')}>
                            <UserCheck className="w-3.5 h-3.5 mr-1" /> Check In
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => handleProgress(apt.id, 'no_show')}>
                            No Show
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleProgress(apt.id, 'cancelled_by_doctor')}
                            className="text-rose-700 border-rose-200 hover:bg-rose-50"
                          >
                            <XCircle className="w-3.5 h-3.5 mr-1" /> Cancel
                          </Button>
                        </>
                      )}
                      {apt.appointment_status === 'checked_in' && (
                        <>
                          <Button variant="primary" size="sm" onClick={() => handleProgress(apt.id, 'in_consultation')}>
                            <Stethoscope className="w-3.5 h-3.5 mr-1" /> Start Consult
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => handleProgress(apt.id, 'completed')}>
                            <CheckCircle className="w-3.5 h-3.5 mr-1" /> Complete
                          </Button>
                        </>
                      )}
                      {apt.appointment_status === 'in_consultation' && (
                        <Button variant="primary" size="sm" onClick={() => handleProgress(apt.id, 'completed')}>
                          <CheckCircle className="w-3.5 h-3.5 mr-1" /> Mark Completed
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </Card>
        </div>
      )}

      {/* TAB 2: Slots & Capacity (Generate from Doctor's Rules + Cap +/- + Block/Unblock) */}
      {section === 'slots' && (
        <div className="space-y-4">
          <Card className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600" />
              Generate Slots from Doctor&apos;s Weekly Rules
            </h3>
            {clinic.is_verified === false && (
              <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-[11px]">
                This clinic is awaiting Admin verification. Slots can be generated once Admin approves the clinic.
              </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">From Date</label>
                <input
                  type="date"
                  value={genStart}
                  onChange={(e) => setGenStart(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">To Date</label>
                <input
                  type="date"
                  value={genEnd}
                  onChange={(e) => setGenEnd(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-1.5"
                />
              </div>
              <Button variant="primary" size="sm" onClick={handleGenerateSlots} disabled={isGenerating || !activeDoctor || clinic.is_verified === false}>
                {isGenerating ? 'Generating...' : 'Generate Slots'}
              </Button>
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Clinic Slots &amp; Capacity
              </h3>
              <select
                value={selectedSlotTier}
                onChange={(e) => setSelectedSlotTier(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
              >
                <option value="all">All Booking Types</option>
                <option value="regular">Regular</option>
                <option value="priority_reserved">Priority Reserved</option>
                <option value="sunday_holiday">Sunday &amp; Holiday</option>
                <option value="after_hours">After-Hours</option>
              </select>
            </div>

            {dateKeys.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No upcoming slots found for this clinic.</p>
            ) : (
              <>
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
                      <div key={slot.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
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
          </Card>
        </div>
      )}

      {/* TAB 3: Read-Only Doctor Info, Weekly Rules & Holidays */}
      {section === 'schedule' && activeDoctor && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Doctor Information (Read-Only)</h3>
            <div className="space-y-1.5 text-slate-700">
              <p className="text-base font-bold text-slate-900">
                {formatDoctorName(activeDoctor)}
              </p>
              <p>Reg: {activeDoctor.registration_number} • {activeDoctor.experience_years} yrs exp</p>
              <p>
                Regular Fee: <strong>₹{activeDoctor.regular_fee_paise / 100}</strong> • Priority Fee:{' '}
                <strong>₹{activeDoctor.priority_fee_paise / 100}</strong>
              </p>
              <p>
                Sunday Care: <strong>{activeDoctor.offers_sunday ? 'Enabled' : 'Disabled'}</strong> • After-Hours:{' '}
                <strong>{activeDoctor.offers_after_hours ? 'Enabled' : 'Disabled'}</strong>
              </p>
            </div>
          </Card>

          <Card className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Doctor&apos;s Leaves &amp; Holidays ({doctorExceptions.length})
            </h3>
            {doctorExceptions.length === 0 ? (
              <p className="text-slate-500">No leave exceptions set by the doctor.</p>
            ) : (
              <div className="space-y-1.5">
                {doctorExceptions.map((ex) => (
                  <div key={ex.id} className="p-2 bg-amber-50/60 border border-amber-200 rounded-lg">
                    <strong>{ex.exception_date}</strong> — {ex.reason}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="lg:col-span-2 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-teal-600" />
              Weekly Schedule Rules Set by Doctor ({doctorRules.length})
            </h3>
            {doctorRules.length === 0 ? (
              <p className="text-slate-500">No weekly rules configured by the doctor for {clinic.name} yet.</p>
            ) : (() => {
              const availableDays = Array.from(new Set(doctorRules.map((r) => r.day_of_week))).sort((a, b) => a - b);
              const availableTiers = Array.from(new Set(doctorRules.map((r) => r.tier)));
              const tierLabelMap: Record<string, string> = {
                regular: 'Regular OPD',
                priority_reserved: 'Priority Reserved',
                sunday_holiday: 'Sunday & Holiday',
                after_hours: 'After-Hours',
              };
              const filteredRules = doctorRules.filter(
                (r) =>
                  (ruleDayFilter === 'all' || r.day_of_week === ruleDayFilter) &&
                  (ruleTierFilter === 'all' || r.tier === ruleTierFilter)
              );

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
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
                        All Days ({doctorRules.length})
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
                          {DAYS[dayIdx].slice(0, 3)}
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
                            {tierLabelMap[t] || t.replace('_', ' ')}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {filteredRules.length === 0 ? (
                    <p className="py-4 text-center text-slate-500">No schedule rules match the selected filter.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                            <th className="py-2 pr-4 font-semibold">Day</th>
                            <th className="py-2 px-4 font-semibold">Hours</th>
                            <th className="py-2 px-4 font-semibold">Booking Type</th>
                            <th className="py-2 pl-4 font-semibold text-right">Slot &amp; Capacity</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredRules.map((r) => {
                            const fmtTime = (t: string) => {
                              const [hStr, mStr] = t.split(':');
                              const h = Number(hStr);
                              const suffix = h >= 12 ? 'PM' : 'AM';
                              const h12 = h % 12 === 0 ? 12 : h % 12;
                              return `${h12}:${mStr} ${suffix}`;
                            };
                            const tierLabel = tierLabelMap[r.tier] || 'Regular OPD';

                            return (
                              <tr key={r.id} className="hover:bg-slate-50/70">
                                <td className="py-2.5 pr-4 font-bold text-slate-900">{DAYS[r.day_of_week]}</td>
                                <td className="py-2.5 px-4 font-semibold text-slate-800 whitespace-nowrap">
                                  {fmtTime(r.start_time)} – {fmtTime(r.end_time)}
                                </td>
                                <td className="py-2.5 px-4">
                                  <Badge variant={r.tier === 'priority_reserved' ? 'amber' : 'teal'} size="sm">
                                    {tierLabel}
                                  </Badge>
                                </td>
                                <td className="py-2.5 pl-4 text-right text-slate-600 whitespace-nowrap">
                                  <strong>{r.slot_duration_minutes} mins</strong> per slot • Max <strong>{r.max_capacity}</strong> patients
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}
          </Card>
        </div>
      )}
    </div>
  );
};
