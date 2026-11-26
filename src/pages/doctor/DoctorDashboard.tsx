import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import {
  fetchDoctorWorkspace,
  fetchProviderAppointments,
  updateAppointmentProgress,
  respondToClinicInvitation,
  ProviderAppointmentItem,
} from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { StatusIndicator } from '../../components/ui/StatusIndicator';
import {
  Stethoscope,
  CheckCircle,
  AlertOctagon,
  Calendar,
  Clock,
  Building2,
  XCircle,
  Loader2,
  UserCheck,
} from 'lucide-react';

interface DoctorDashboardProps {
  onNavigate?: (path: string) => void;
}

export const DoctorDashboard: React.FC<DoctorDashboardProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [doctor, setDoctor] = useState<any>(null);
  const [appointments, setAppointments] = useState<ProviderAppointmentItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [tab, setTab] = useState<'today' | 'upcoming' | 'completed' | 'cancelled'>('today');
  const [actionError, setActionError] = useState<string | null>(null);

  const loadWorkspace = async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const { data: ws } = await fetchDoctorWorkspace(user.id);
    if (ws) {
      setDoctor(ws);
      const apts = await fetchProviderAppointments({ practitionerId: ws.id });
      setAppointments(apts);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadWorkspace();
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
  if (user && doctor) {
    const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const toIstDate = (utc: string) => new Date(utc).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const todayApts = appointments.filter(
      (a) => toIstDate(a.scheduled_start_utc) === todayIst && !['completed', 'cancelled_by_patient', 'cancelled_by_doctor'].includes(a.appointment_status)
    );
    const upcomingApts = appointments.filter(
      (a) => toIstDate(a.scheduled_start_utc) > todayIst && !['completed', 'cancelled_by_patient', 'cancelled_by_doctor'].includes(a.appointment_status)
    );
    const completedApts = appointments.filter((a) => a.appointment_status === 'completed');
    const cancelledApts = appointments.filter((a) =>
      ['cancelled_by_patient', 'cancelled_by_doctor', 'no_show'].includes(a.appointment_status)
    );

    const visibleList =
      tab === 'today' ? todayApts : tab === 'upcoming' ? upcomingApts : tab === 'completed' ? completedApts : cancelledApts;

    const pendingInvites = (doctor.practitioner_clinics || []).filter((pc: any) => pc.invitation_status === 'pending');

    // Compute profile completion %
    const checks = [
      Boolean(doctor.bio),
      (doctor.qualifications?.length || 0) > 0,
      (doctor.practitioner_specialties?.length || 0) > 0,
      Boolean(doctor.profiles?.avatar_url),
      Boolean(doctor.registration_number),
    ];
    const completionPct = Math.round((checks.filter(Boolean).length / checks.length) * 100);

    const checkedInCount = todayApts.filter((a) =>
      ['checked_in', 'in_consultation'].includes(a.appointment_status)
    ).length;

    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      const diff = d.getDay() === 0 ? -6 : 1 - d.getDay();
      d.setDate(d.getDate() + diff + i);
      const isToday = d.toDateString() === new Date().toDateString();
      return {
        label: d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
        date: d.getDate(),
        isToday,
      };
    });

    return (
      <div className="space-y-6 text-xs">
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
          <Button variant="primary" size="sm" onClick={() => onNavigate?.('/doctor/schedule')}>
            + Add availability
          </Button>
        </div>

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
                  <Button variant="primary" size="sm" onClick={() => respondToClinicInvitation(inv.id, 'accepted').then(loadWorkspace)}>
                    Accept
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => respondToClinicInvitation(inv.id, 'rejected').then(loadWorkspace)}>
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

        {/* Appointment Schedule & Progress (Module H) */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600" />
              Appointments & Consultation Progress
            </h3>
            <div className="flex gap-1">
              {(['today', 'upcoming', 'completed', 'cancelled'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`px-3 py-1 rounded-lg font-medium capitalize ${
                    tab === t ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {t}
                </button>
              ))}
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
                      <span className="font-mono text-[10px] text-slate-400">{apt.appointment_reference}</span>
                    </div>
                    <p className="font-semibold text-slate-800">
                      {apt.patient_name} • <span className="text-slate-500 font-normal">{apt.clinic_name}</span>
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

        {/* Wireframe 2-column bottom grid: Availability · This week & Doctor profile */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Availability · This week</h3>
            <div className="grid grid-cols-7 gap-1.5">
              {weekDays.map((wd) => (
                <div
                  key={wd.label}
                  className={`text-center py-2 px-1 rounded-lg border text-[11px] ${
                    wd.isToday
                      ? 'bg-teal-600 text-white border-teal-600 font-bold'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  <div>{wd.label}</div>
                  <div className="text-sm font-extrabold mt-0.5">{wd.date}</div>
                </div>
              ))}
            </div>
            <p className="text-slate-500">
              Regular ₹{doctor.regular_fee_paise / 100} • Priority ₹{doctor.priority_fee_paise / 100} •{' '}
              {doctor.offers_sunday ? 'Sunday enabled' : 'Mon–Sat'}
            </p>
          </Card>

          <Card className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Doctor profile</h3>
            <div className="flex items-center justify-between">
              <div>
                <p className="font-bold text-slate-900 text-sm">
                  {doctor.title} {doctor.profiles?.first_name} {doctor.profiles?.last_name}
                </p>
                <p className="text-slate-500">
                  Reg: {doctor.registration_number || 'Pending'} • Profile {completionPct}% complete
                </p>
              </div>
              <Badge variant={doctor.is_verified ? 'teal' : 'amber'} size="sm">
                {doctor.is_verified ? 'Verified' : doctor.verification_status}
              </Badge>
            </div>
            <div className="pt-2">
              <Button variant="outline" size="sm" onClick={() => onNavigate?.('/doctor/profile')}>
                Edit profile
              </Button>
            </div>
          </Card>
        </div>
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
