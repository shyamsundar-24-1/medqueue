import React, { useState, useEffect, useRef } from 'react';
import { fetchDoctorDetailById, fetchClinicLiveQueueStatus, ClinicLiveQueueStatus, DoctorDetailData, DoctorSearchResult } from '../../services/marketplaceService';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import {
  ShieldCheck,
  MapPin,
  Calendar,
  Clock,
  GraduationCap,
  Building2,
  Zap,
  ArrowLeft,
  CalendarCheck,
  AlertCircle
} from 'lucide-react';

interface DoctorProfilePageProps {
  doctorId: string;
  onBack: () => void;
  onBookSlot: (doctor: DoctorSearchResult, slot: any, clinic: any) => void;
}

export const DoctorProfilePage: React.FC<DoctorProfilePageProps> = ({
  doctorId,
  onBack,
  onBookSlot,
}) => {
  const [data, setData] = useState<DoctorDetailData | null>(null);
  const clinicsSectionRef = useRef<HTMLDivElement | null>(null);
  const slotsSectionRef = useRef<HTMLDivElement | null>(null);

  const jumpToTier = (tier: 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours') => {
    setSelectedTier(tier);
    slotsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const jumpToClinics = () => {
    clinicsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const [isLoading, setIsLoading] = useState(true);
  const [selectedClinicId, setSelectedClinicId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTier, setSelectedTier] = useState<'all' | 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours'>('all');
  const [liveQueue, setLiveQueue] = useState<ClinicLiveQueueStatus | null>(null);

  useEffect(() => {
    setIsLoading(true);
    setSelectedDate('');
    fetchDoctorDetailById(doctorId).then(res => {
      setData(res);
      if (res && res.doctor.clinics.length > 0) {
        // Prefer a clinic that actually has upcoming slots, fallback to first clinic
        const clinicWithSlots = res.doctor.clinics.find(c =>
          res.upcomingSlots.some(s => s.clinic_id === c.id)
        );
        setSelectedClinicId(clinicWithSlots ? clinicWithSlots.id : res.doctor.clinics[0].id);
      }
      setIsLoading(false);
    });
  }, [doctorId]);

  useEffect(() => {
    if (!doctorId || !selectedClinicId) return;
    fetchClinicLiveQueueStatus(doctorId, selectedClinicId).then(setLiveQueue);
  }, [doctorId, selectedClinicId]);

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 animate-pulse space-y-6">
        <div className="h-6 w-32 bg-slate-200 rounded" />
        <div className="bg-white p-6 rounded-2xl border border-slate-200 h-64" />
        <div className="h-48 bg-slate-200 rounded-2xl" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-slate-400 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Doctor Profile Not Found</h2>
        <p className="text-xs text-slate-500">
          This doctor may be currently unverified or the identifier is invalid in our registry.
        </p>
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Doctor Directory
        </Button>
      </div>
    );
  }

  const { doctor, availabilityRules, upcomingSlots } = data;
  const primaryClinic = doctor.clinics.find(c => c.id === selectedClinicId) || doctor.clinics[0];

  // Group upcoming slots by date formatted in Asia/Kolkata
  const slotsGroupedByDate: { [dateStr: string]: typeof upcomingSlots } = {};
  upcomingSlots
    .filter(slot => !selectedClinicId || slot.clinic_id === selectedClinicId)
    .filter(slot => selectedTier === 'all' || slot.tier === selectedTier)
    .forEach(slot => {
      const dateKey = new Date(slot.slot_start_utc).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
      if (!slotsGroupedByDate[dateKey]) {
        slotsGroupedByDate[dateKey] = [];
      }
      slotsGroupedByDate[dateKey].push(slot);
    });

  const availableDates = Object.keys(slotsGroupedByDate);
  const activeDate = availableDates.includes(selectedDate) ? selectedDate : (availableDates[0] || '');
  const currentDaySlots = slotsGroupedByDate[activeDate] || [];

  return (
    <div className="max-w-6xl mx-auto px-2 sm:px-4 py-2 space-y-4">
      {/* Back button */}
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-teal-700 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Doctor Directory
      </button>

      {/* Main Doctor Bio Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start gap-6">
          {doctor.avatar_url ? (
            <img
              src={doctor.avatar_url}
              alt={doctor.first_name}
              className="w-28 h-28 rounded-2xl object-cover border border-slate-200 shadow-xs"
            />
          ) : (
            <div className="w-28 h-28 rounded-2xl bg-teal-50 text-teal-800 border border-teal-200 flex items-center justify-center text-2xl font-bold shrink-0">
              {(doctor.first_name?.[0] || 'D') + (doctor.last_name?.[0] || '')}
            </div>
          )}

          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-black text-slate-900">
                {doctor.title} {doctor.first_name} {doctor.last_name}
              </h1>
              {doctor.is_verified && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 text-teal-800 text-xs font-bold border border-teal-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                  Verified Specialist
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {doctor.specialties.map(s => (
                <Badge key={s.id} variant={s.is_primary ? 'teal' : 'slate'}>
                  {s.name}
                </Badge>
              ))}
              <Badge variant="navy">{doctor.experience_years} Years Experience</Badge>
              <Badge variant="slate">Reg: {doctor.registration_number}</Badge>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed max-w-3xl pt-1">
              {doctor.bio}
            </p>

            {/* Qualifications */}
            <div className="pt-2 flex flex-wrap gap-2 text-xs text-slate-700">
              <span className="font-semibold flex items-center gap-1 text-slate-900">
                <GraduationCap className="w-4 h-4 text-teal-600" />
                Degrees & Fellowships:
              </span>
              {doctor.qualifications.map(q => (
                <span key={q.id} className="bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                  {q.degree_name} ({q.institution}, {q.passing_year})
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Consultation Pricing & Duration summary */}
        <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <button
            type="button"
            onClick={() => jumpToTier('regular')}
            className={`p-3 bg-teal-50/60 rounded-xl border text-left cursor-pointer hover:shadow-md transition-all ${
              selectedTier === 'regular' ? 'border-teal-500 ring-2 ring-teal-500/30' : 'border-teal-200/80'
            }`}
          >
            <span className="text-teal-800 font-semibold uppercase text-[10px] tracking-wider block">Regular Consultation</span>
            <p className="text-xl font-black text-slate-900 mt-1">₹{doctor.regular_fee_paise / 100}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{doctor.consultation_duration_minutes} mins standard OPD slot</p>
          </button>

          <button
            type="button"
            onClick={() => jumpToTier('priority_reserved')}
            className={`p-3 bg-indigo-50/60 rounded-xl border text-left cursor-pointer hover:shadow-md transition-all ${
              selectedTier === 'priority_reserved' ? 'border-indigo-500 ring-2 ring-indigo-500/30' : 'border-indigo-200/80'
            }`}
          >
            <span className="text-indigo-800 font-semibold uppercase text-[10px] tracking-wider block flex items-center gap-1">
              <Zap className="w-3 h-3 text-indigo-600" /> Priority Reserved Capacity
            </span>
            <p className="text-xl font-black text-slate-900 mt-1">₹{doctor.priority_fee_paise / 100}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Separate capacity pool (fair queue enforced)</p>
          </button>

          {doctor.offers_sunday && (
            <button
              type="button"
              onClick={() => jumpToTier('sunday_holiday')}
              className={`p-3 bg-emerald-50/60 rounded-xl border text-left cursor-pointer hover:shadow-md transition-all ${
                selectedTier === 'sunday_holiday' ? 'border-emerald-500 ring-2 ring-emerald-500/30' : 'border-emerald-200/80'
              }`}
            >
              <span className="text-emerald-800 font-semibold uppercase text-[10px] tracking-wider block">Sunday &amp; Holiday Care</span>
              <p className="text-xl font-black text-slate-900 mt-1">₹{(doctor.regular_fee_paise + 20000) / 100}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Dedicated weekend &amp; holiday OPD</p>
            </button>
          )}

          {doctor.offers_after_hours && (
            <button
              type="button"
              onClick={() => jumpToTier('after_hours')}
              className={`p-3 bg-amber-50/60 rounded-xl border text-left cursor-pointer hover:shadow-md transition-all ${
                selectedTier === 'after_hours' ? 'border-amber-500 ring-2 ring-amber-500/30' : 'border-amber-200/80'
              }`}
            >
              <span className="text-amber-800 font-semibold uppercase text-[10px] tracking-wider block">After-Hours / Evening</span>
              <p className="text-xl font-black text-slate-900 mt-1">₹{(doctor.regular_fee_paise + 30000) / 100}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Evening 7:00 PM – 10:00 PM slots</p>
            </button>
          )}

          <button
            type="button"
            onClick={jumpToClinics}
            className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-left cursor-pointer hover:shadow-md hover:border-teal-300 transition-all"
          >
            <span className="text-slate-600 font-semibold uppercase text-[10px] tracking-wider block">Practicing Clinics</span>
            <p className="text-xl font-black text-slate-900 mt-1">{doctor.clinics.length} Centers</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Verified Practice</p>
          </button>
        </div>
      </div>

      {/* Associated Clinics Picker */}
      <div ref={clinicsSectionRef} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-600" />
            Clinic Locations
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {doctor.clinics.map(clinic => (
            <div
              key={clinic.id}
              onClick={() => setSelectedClinicId(clinic.id)}
              className={`p-4 rounded-xl border cursor-pointer transition-all ${selectedClinicId === clinic.id
                ? 'border-teal-600 bg-teal-50/40 shadow-xs'
                : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
            >
              <div className="flex justify-between items-start">
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{clinic.name}</h4>
                  <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    {clinic.address_line1}, {clinic.locality}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Phone: {clinic.phone}</p>
                </div>
                <Badge variant={selectedClinicId === clinic.id ? 'teal' : 'slate'} size="sm">
                  {clinic.locality}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Availability Calendar and Bookable Slots */}
      <div ref={slotsSectionRef} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
              <CalendarCheck className="w-4 h-4 text-teal-600" />
              Available Appointment Slots
            </h3>
            {liveQueue &&
              (liveQueue.is_rush_fresh ||
                liveQueue.currently_serving_token ||
                liveQueue.waiting_checked_in_count > 0 ||
                liveQueue.upcoming_confirmed_count > 0 ||
                liveQueue.has_opd_today) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                  {liveQueue.is_rush_fresh && liveQueue.rush_level ? (
                    <span
                      className={`px-2 py-0.5 rounded-full border font-semibold ${
                        liveQueue.rush_level === 'heavy'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : liveQueue.rush_level === 'busy'
                          ? 'bg-teal-50 border-teal-200 text-teal-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      }`}
                    >
                      Clinic Rush:{' '}
                      {liveQueue.rush_level === 'heavy'
                        ? 'Heavy (15+ waiting)'
                        : liveQueue.rush_level === 'busy'
                        ? 'Busy (6–15 waiting)'
                        : 'Light (0–5 waiting)'}
                      {liveQueue.external_waiting_count !== null
                        ? ` • ~${liveQueue.external_waiting_count} waiting`
                        : ''}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full border bg-slate-50 border-slate-200 text-slate-700 font-semibold">
                      Clinic OPD Active
                      {liveQueue.has_priority_slots_available
                        ? ' • Priority Skip-the-Line Available'
                        : ''}
                    </span>
                  )}

                  {(liveQueue.currently_serving_token ||
                    liveQueue.waiting_checked_in_count > 0 ||
                    liveQueue.upcoming_confirmed_count > 0) && (
                    <span className="text-teal-800">
                      {liveQueue.currently_serving_token ? (
                        <>
                          Now Serving <strong>#{liveQueue.currently_serving_token}</strong>
                        </>
                      ) : null}
                      {liveQueue.waiting_checked_in_count > 0 ? (
                        <>
                          {liveQueue.currently_serving_token ? ' • ' : ''}
                          <strong>{liveQueue.waiting_checked_in_count}</strong> checked in
                        </>
                      ) : null}
                      {liveQueue.upcoming_confirmed_count > 0 ? (
                        <>
                          {liveQueue.currently_serving_token || liveQueue.waiting_checked_in_count > 0
                            ? ' • '
                            : ''}
                          <strong>{liveQueue.upcoming_confirmed_count}</strong> booked on MedQueue
                        </>
                      ) : null}
                    </span>
                  )}
                </div>
              )}
          </div>

          {/* Tier filter */}
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <button
              onClick={() => setSelectedTier('all')}
              className={`px-2.5 py-1 rounded-lg font-medium ${selectedTier === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              All Tiers
            </button>
            <button
              onClick={() => setSelectedTier('regular')}
              className={`px-2.5 py-1 rounded-lg font-medium ${selectedTier === 'regular' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              Regular OPD
            </button>
            <button
              onClick={() => setSelectedTier('priority_reserved')}
              className={`px-2.5 py-1 rounded-lg font-medium ${selectedTier === 'priority_reserved' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              Priority Pool
            </button>
            <button
              onClick={() => setSelectedTier('sunday_holiday')}
              className={`px-2.5 py-1 rounded-lg font-medium ${selectedTier === 'sunday_holiday' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              Sunday Care
            </button>
            <button
              onClick={() => setSelectedTier('after_hours')}
              className={`px-2.5 py-1 rounded-lg font-medium ${selectedTier === 'after_hours' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              After-Hours
            </button>
          </div>
        </div>

        {/* Date Selector Tabs */}
        {availableDates.length > 0 ? (
          <>
            <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-100">
              {availableDates.map(dStr => (
                <button
                  key={dStr}
                  onClick={() => setSelectedDate(dStr)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${activeDate === dStr
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                >
                  {dStr}
                  <span className="block text-[10px] font-normal opacity-90">
                    {slotsGroupedByDate[dStr]?.length} slots open
                  </span>
                </button>
              ))}
            </div>

            {/* Slots Grid */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-700">
                Slots for {activeDate} at {primaryClinic?.name}:
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                {currentDaySlots.map(slot => {
                  const startTime = new Date(slot.slot_start_utc).toLocaleTimeString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  const isPriority = slot.tier === 'priority_reserved';
                  const isSunday = slot.tier === 'sunday_holiday';
                  const isAfterHours = slot.tier === 'after_hours';
                  const displayFeeInr = isPriority
                    ? doctor.priority_fee_paise / 100
                    : isSunday
                    ? (doctor.regular_fee_paise + 20000) / 100
                    : isAfterHours
                    ? (doctor.regular_fee_paise + 30000) / 100
                    : doctor.regular_fee_paise / 100;

                  return (
                    <button
                      key={slot.id}
                      onClick={() => onBookSlot(doctor, slot, primaryClinic)}
                      className={`p-2.5 rounded-xl border text-center transition-all ${isPriority
                        ? 'border-indigo-300 bg-indigo-50/50 hover:bg-indigo-100 text-indigo-950'
                        : isSunday
                          ? 'border-teal-300 bg-teal-50/50 hover:bg-teal-100 text-teal-950'
                          : isAfterHours
                            ? 'border-amber-300 bg-amber-50/50 hover:bg-amber-100 text-amber-950'
                            : 'border-slate-200 bg-white hover:border-teal-500 hover:bg-teal-50/30 text-slate-800'
                        }`}
                    >
                      <span className="font-bold text-xs block">{startTime}</span>
                      <span className="text-[10px] font-medium opacity-80 block capitalize">
                        {slot.tier.replace('_', ' ')}
                      </span>
                      <span className="text-[10px] font-semibold text-teal-700 mt-0.5 block">
                        ₹{displayFeeInr}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <div className="p-8 bg-slate-50 rounded-xl border text-center text-xs text-slate-500">
            No published slots found for this doctor under selected criteria. Contact clinic reception for walk-in OPD token allocation.
          </div>
        )}
      </div>
    </div>
  );
};
