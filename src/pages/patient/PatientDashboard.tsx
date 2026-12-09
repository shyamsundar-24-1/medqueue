import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { StatusIndicator } from '../../components/ui/StatusIndicator';
import { useAuth } from '../../app/RoleContext';
import { fetchPatientAppointments, AppointmentSummaryItem } from '../../services/bookingService';
import { formatPaymentStatusLabel } from '../../services/paymentService';
import { CalendarClock, AlertCircle, Clock, Loader2 } from 'lucide-react';

interface PatientDashboardProps {
  onSelectAppointment?: (appointmentId: string) => void;
  onFindDoctors?: () => void;
  onSelectDoctor?: (doctorId: string) => void;
}

type StatusTab = 'all' | 'upcoming' | 'completed' | 'cancelled';
type TierFilter = 'all' | 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours';

export const PatientDashboard: React.FC<PatientDashboardProps> = ({
  onSelectAppointment,
  onFindDoctors,
}) => {
  const { user } = useAuth();
  const [appointments, setAppointments] = useState<AppointmentSummaryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusTab, setStatusTab] = useState<StatusTab>('upcoming');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');

  useEffect(() => {
    setIsLoading(true);
    fetchPatientAppointments(user?.id).then((aptRes) => {
      setAppointments(aptRes);
      setIsLoading(false);
    });
  }, [user?.id]);

  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const isPastAppointment = (a: AppointmentSummaryItem) => {
    if (!a.scheduled_start_utc) return false;
    const istDate = new Date(a.scheduled_start_utc).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return istDate < todayIst;
  };
  const isActiveStatus = (status: string) =>
    ['pending_payment', 'confirmed', 'checked_in', 'in_consultation'].includes(status);

  const latestActiveApt = appointments.find(
    (a) => ['confirmed', 'checked_in', 'in_consultation'].includes(a.appointment_status) && !isPastAppointment(a)
  );

  const upcomingCount = appointments.filter(
    (a) => isActiveStatus(a.appointment_status) && !isPastAppointment(a)
  ).length;
  const completedCount = appointments.filter((a) => a.appointment_status === 'completed').length;
  const cancelledCount = appointments.filter(
    (a) =>
      ['cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status) ||
      (isActiveStatus(a.appointment_status) && isPastAppointment(a))
  ).length;

  const filteredAppointments = appointments.filter((a) => {
    const matchesStatus =
      statusTab === 'all'
        ? true
        : statusTab === 'upcoming'
        ? isActiveStatus(a.appointment_status) && !isPastAppointment(a)
        : statusTab === 'completed'
        ? a.appointment_status === 'completed'
        : ['cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status) ||
          (isActiveStatus(a.appointment_status) && isPastAppointment(a));

    const matchesTier = tierFilter === 'all' ? true : a.tier === tierFilter;
    return matchesStatus && matchesTier;
  });

  return (
    <div className="space-y-4">
      {/* Wireframe Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold tracking-wider uppercase text-teal-700">Patient Portal</p>
          <h2 className="text-2xl font-extrabold text-slate-900 mt-0.5">Your health, made easier</h2>
          <p className="text-xs text-slate-500 mt-0.5">Find trusted doctors and manage your appointments.</p>
        </div>
        {onFindDoctors && (
          <Button variant="primary" size="sm" onClick={onFindDoctors}>
            + Book appointment
          </Button>
        )}
      </div>

      {/* 4 Stat Cards (from patient.html wireframe) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500 font-medium">Upcoming appointments</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{upcomingCount}</p>
          <p className="text-[11px] text-slate-500 mt-1">
            {latestActiveApt ? `Next: ${latestActiveApt.slot_time_formatted || 'Scheduled'}` : 'No upcoming visits'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 font-medium">Completed visits</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{completedCount}</p>
          <p className="text-[11px] text-slate-500 mt-1">Consultations finished</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 font-medium">Cancelled / No-show</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{cancelledCount}</p>
          <p className="text-[11px] text-slate-500 mt-1">Refunds tracked in slip</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 font-medium">Total bookings</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{appointments.length}</p>
          <p className="text-[11px] text-slate-500 mt-1">Across verified clinics</p>
        </Card>
      </div>

      {/* Active Token Callout */}
      {latestActiveApt ? (
        <div className="bg-gradient-to-r from-teal-900 to-slate-900 text-white rounded-2xl p-6 shadow-md border border-teal-800/40">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-400/30 uppercase tracking-wider">
                  Upcoming / Active Booking
                </span>
                <span className="text-xs text-slate-300 font-mono">{latestActiveApt.appointment_reference}</span>
              </div>
              <h2 className="text-2xl font-bold mt-2 flex items-center gap-3">
                Token #{latestActiveApt.token_number}
                <Badge variant="teal" size="sm" className="font-semibold text-slate-900 bg-teal-400 border-none capitalize">
                  {latestActiveApt.tier.replace('_', ' ')}
                </Badge>
              </h2>
              <p className="text-sm text-slate-300 mt-1">
                {latestActiveApt.doctor_name} • {latestActiveApt.clinic_name} ({latestActiveApt.clinic_locality})
              </p>
            </div>
            <div className="bg-slate-800/80 p-4 rounded-xl border border-slate-700 text-center min-w-[200px]">
              <p className="text-xs text-slate-400 uppercase font-semibold">Appointment Status</p>
              <p className="text-xl font-bold text-teal-300 mt-1 capitalize">
                {latestActiveApt.appointment_status.replace('_', ' ')}
              </p>
              <p className="text-[11px] text-slate-300 mt-1">
                {latestActiveApt.appointment_date_formatted} • {latestActiveApt.slot_time_formatted}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Categorized & Filtered Appointments */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-900 text-base">Your Booked Appointments</h3>
            <p className="text-xs text-slate-500">
              Filter by status or appointment category
            </p>
          </div>
        </div>

        {/* Status Category Tabs + Tier Filter Pills */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'upcoming', label: `Upcoming (${upcomingCount})` },
                { id: 'completed', label: `Completed (${completedCount})` },
                { id: 'cancelled', label: `Cancelled (${cancelledCount})` },
                { id: 'all', label: `All (${appointments.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setStatusTab(t.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                  statusTab === t.id
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 font-medium mr-1">Category:</span>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'regular', label: 'Regular' },
                { id: 'priority_reserved', label: 'Priority' },
                { id: 'sunday_holiday', label: 'Sunday / Holiday' },
                { id: 'after_hours', label: 'After-Hours' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setTierFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                  tierFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="p-8 bg-white rounded-xl border border-slate-200 text-center text-xs text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
            Loading appointments...
          </div>
        ) : user ? (
          filteredAppointments.length === 0 ? (
            <Card className="text-center py-10 text-xs text-slate-500 space-y-2">
              <p>No appointments match this status or category filter.</p>
              {statusTab !== 'all' && appointments.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setStatusTab('all');
                    setTierFilter('all');
                  }}
                >
                  Show All Appointments ({appointments.length})
                </Button>
              )}
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredAppointments.map((apt) => {
                const payBadge = formatPaymentStatusLabel(apt.payment_status);
                return (
                  <Card key={apt.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">#{apt.token_number}</span>
                        <StatusIndicator status={apt.appointment_status as any} />
                        <Badge variant={payBadge.variant} size="sm">
                          {payBadge.label}
                        </Badge>
                        <Badge variant={apt.tier === 'priority_reserved' ? 'amber' : 'teal'} size="sm">
                          {apt.tier ? apt.tier.replace('_', ' ') : 'Regular OPD'}
                        </Badge>
                        <span className="text-[10px] font-mono text-slate-400">
                          {apt.appointment_reference}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        <strong>{apt.doctor_name}</strong> • {apt.clinic_name} ({apt.clinic_locality})
                      </p>
                      <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                        <span>
                          {apt.appointment_date_formatted ? `${apt.appointment_date_formatted} • ` : ''}
                          {apt.slot_time_formatted || 'Scheduled slot'}
                        </span>
                        {apt.total_payable_paise ? (
                          <>
                            <span>•</span>
                            <span className="font-semibold text-slate-700">₹{apt.total_payable_paise / 100}</span>
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onSelectAppointment?.(apt.id)}
                      >
                        View Slip
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )
        ) : (
          <Card className="p-8 text-center text-sm text-slate-500 space-y-3">
            <p className="font-medium text-slate-700">Sign in to view your booked appointments and live queue tokens.</p>
            {onFindDoctors && (
              <Button variant="primary" size="sm" onClick={onFindDoctors}>
                Browse Verified Doctors
              </Button>
            )}
          </Card>
        )}
      </div>
    </div>
  );
};
