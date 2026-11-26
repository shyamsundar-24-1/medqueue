import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import {
  fetchDoctorWorkspace,
  fetchDoctorAvailabilityRules,
  createAvailabilityRule,
  deleteAvailabilityRule,
  fetchAvailabilityExceptions,
  createAvailabilityException,
  deleteAvailabilityException,
  generateSlotsFromRules,
  fetchDoctorSlots,
  updateSlotCapacityOrStatus,
  AvailabilityRuleItem,
  AvailabilityExceptionItem,
  DoctorSlotItem,
} from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Calendar, Clock, Plus, Trash2, Lock, Unlock, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const DoctorAvailabilityPage: React.FC = () => {
  const { user } = useAuth();
  const [doctor, setDoctor] = useState<any>(null);
  const [rules, setRules] = useState<AvailabilityRuleItem[]>([]);
  const [exceptions, setExceptions] = useState<AvailabilityExceptionItem[]>([]);
  const [slots, setSlots] = useState<DoctorSlotItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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

  // Slot generator dates
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const [genStart, setGenStart] = useState(tomorrow);
  const [genEnd, setGenEnd] = useState(nextWeek);
  const [isGenerating, setIsGenerating] = useState(false);

  // Leave exception form
  const [leaveDate, setLeaveDate] = useState(tomorrow);
  const [leaveReason, setLeaveReason] = useState('Personal Leave / Holiday');

  const loadAll = async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const { data: ws } = await fetchDoctorWorkspace(user.id);
    if (ws) {
      setDoctor(ws);
      const clinics = (ws.practitioner_clinics || []).filter((pc: any) => pc.invitation_status === 'accepted');
      if (clinics.length > 0 && !clinicId) {
        setClinicId(clinics[0].clinic_id);
      }
      const [r, e, s] = await Promise.all([
        fetchDoctorAvailabilityRules(ws.id),
        fetchAvailabilityExceptions(ws.id),
        fetchDoctorSlots(ws.id),
      ]);
      setRules(r);
      setExceptions(e);
      setSlots(s);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, [user?.id]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctor || !clinicId) return;
    setFeedback(null);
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

  const handleUpdateSlot = async (slot: DoctorSlotItem, newCap?: number, newStatus?: 'available' | 'blocked') => {
    setFeedback(null);
    const { error } = await updateSlotCapacityOrStatus(slot.id, newCap, newStatus);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({ type: 'success', text: 'Slot updated safely.' });
      await loadAll();
    }
  };

  const handleAddLeave = async () => {
    if (!doctor) return;
    setFeedback(null);
    const { error } = await createAvailabilityException({
      practitioner_id: doctor.id,
      clinic_id: clinicId || null,
      exception_date: leaveDate,
      start_time: null,
      end_time: null,
      is_available: false,
      reason: leaveReason,
    });
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({ type: 'success', text: `Leave / holiday added for ${leaveDate}.` });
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

  const associatedClinics = (doctor.practitioner_clinics || []).filter((pc: any) => pc.invitation_status === 'accepted');

  return (
    <div className="space-y-6 text-xs">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Availability, Slot Generation & Capacity Control</h2>
        <p className="text-slate-500">
          Configure regular, priority-reserved, Sunday, and after-hours pools. Existing bookings and holds are protected at database level.
        </p>
      </div>

      {feedback && (
        <div className={`p-3 rounded-xl border flex items-center gap-2 ${
          feedback.type === 'success' ? 'bg-teal-50 border-teal-200 text-teal-900' : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}>
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Weekly Availability Rule Builder */}
      <Card className="space-y-4">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Clock className="w-4 h-4 text-teal-600" />
          Add Weekly Schedule Rule (Asia/Kolkata IST)
        </h3>
        <form onSubmit={handleAddRule} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Clinic</label>
            <select value={clinicId} onChange={(e) => setClinicId(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5">
              {associatedClinics.map((pc: any) => (
                <option key={pc.clinic_id} value={pc.clinic_id}>{pc.clinics?.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Day</label>
            <select value={dayOfWeek} onChange={(e) => setDayOfWeek(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-2 py-1.5">
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Tier Category</label>
            <select value={tier} onChange={(e) => setTier(e.target.value as any)} className="w-full border border-slate-300 rounded-lg px-2 py-1.5">
              <option value="regular">Regular OPD</option>
              <option value="priority_reserved">Priority Reserved</option>
              <option value="sunday_holiday">Sunday / Holiday</option>
              <option value="after_hours">After-Hours</option>
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Capacity / Slot</label>
            <input type="number" min={1} max={10} value={maxCapacity} onChange={(e) => setMaxCapacity(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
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
          <div className="col-span-2 sm:col-span-4 flex justify-between items-center pt-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700">Slot Duration (mins):</span>
              <input type="number" min={10} max={60} step={5} value={durationMins} onChange={(e) => setDurationMins(Number(e.target.value))} className="w-20 border border-slate-300 rounded-lg px-2 py-1" />
            </div>
            <Button type="submit" variant="primary" size="sm" disabled={!clinicId}>
              <Plus className="w-3.5 h-3.5" /> Save Rule
            </Button>
          </div>
        </form>

        {/* Active Rules List */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
          {rules.map((r) => (
            <div key={r.id} className="flex items-center justify-between p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="navy" size="sm">{DAYS[r.day_of_week]}</Badge>
                <span className="font-bold text-slate-800">{r.start_time.slice(0, 5)} – {r.end_time.slice(0, 5)}</span>
                <Badge variant={r.tier === 'priority_reserved' ? 'amber' : 'teal'} size="sm">{r.tier.replace('_', ' ')}</Badge>
                <span className="text-slate-500">{r.slot_duration_minutes}m • Cap {r.max_capacity}</span>
              </div>
              <button onClick={() => deleteAvailabilityRule(r.id).then(loadAll)} className="text-slate-400 hover:text-rose-600">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </Card>

      {/* Generate Slots + Leaves */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-600" />
            Generate Bookable Slots from Rules
          </h3>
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
          <Button variant="primary" size="sm" onClick={handleGenerateSlots} disabled={isGenerating || !clinicId}>
            {isGenerating ? 'Generating...' : 'Generate Slots'}
          </Button>
        </Card>

        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Leave & Holiday Exceptions</h3>
          <div className="flex gap-2">
            <input type="date" value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} className="border border-slate-300 rounded-lg px-2 py-1.5" />
            <input placeholder="Reason" value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} className="flex-1 border border-slate-300 rounded-lg px-2 py-1.5" />
            <Button variant="outline" size="sm" onClick={handleAddLeave}>Add Leave</Button>
          </div>
          <div className="space-y-1.5">
            {exceptions.map((ex) => (
              <div key={ex.id} className="flex justify-between items-center p-2 bg-amber-50/60 border border-amber-200 rounded-lg">
                <span><strong>{ex.exception_date}</strong> — {ex.reason}</span>
                <button onClick={() => deleteAvailabilityException(ex.id).then(loadAll)} className="text-slate-400 hover:text-rose-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Slot Capacity & Blocking Table */}
      <Card className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Upcoming Slots & Capacity Control ({slots.length})</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto">
          {slots.map((slot) => {
            const istLabel = new Date(slot.slot_start_utc).toLocaleString('en-IN', {
              timeZone: 'Asia/Kolkata',
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <div key={slot.id} className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-900">{istLabel}</span>
                  <Badge variant={slot.status === 'blocked' ? 'rose' : slot.status === 'booked' ? 'navy' : 'teal'} size="sm">
                    {slot.status}
                  </Badge>
                </div>
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span className="capitalize">{slot.tier.replace('_', ' ')}</span>
                  <span>Booked: <strong>{slot.booked_count} / {slot.capacity}</strong></span>
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  <Button variant="outline" size="sm" onClick={() => handleUpdateSlot(slot, slot.capacity + 1)}>
                    +Cap
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleUpdateSlot(slot, Math.max(1, slot.capacity - 1))}>
                    -Cap
                  </Button>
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
      </Card>
    </div>
  );
};
