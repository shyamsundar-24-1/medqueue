import React, { useState, useEffect } from 'react';
import {
  fetchAdminDashboardBundle,
  adminReviewPractitioner,
  adminReviewClinic,
  adminReviewClinicJoinRequest,
  adminReviewClinicStaffRequest,
  adminToggleUserActive,
  downloadCsv,
  AdminDashboardBundle,
} from '../../services/adminService';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { useFeedbackToast } from '../../components/ui/Toast';
import {
  ShieldCheck,
  CheckCircle,
  XCircle,
  Loader2,
  AlertCircle,
  Clock,
  Users,
  HeartPulse,
  Building2,
  CalendarCheck,
  IndianRupee,
  Search,
  Download,
  UserCheck,
  GraduationCap,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export type AdminSection = 'overview' | 'users' | 'doctors' | 'reports';

interface AdminDashboardProps {
  section?: AdminSection;
  onNavigate?: (path: string) => void;
}

const formatRupees = (paise: number) =>
  `₹${Math.round((paise || 0) / 100).toLocaleString('en-IN')}`;

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ section = 'overview', onNavigate }) => {
  const [activeTab, setActiveTab] = useState<AdminSection>(section);
  const [bundle, setBundle] = useState<AdminDashboardBundle | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [approvalFilter, setApprovalFilter] = useState<'pending' | 'verified' | 'all'>('pending');
  const [clinicApprovalFilter, setClinicApprovalFilter] = useState<'pending' | 'verified' | 'all'>('pending');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'patient' | 'doctor' | 'receptionist' | 'admin'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [docSearch, setDocSearch] = useState('');
  const [docStatusFilter, setDocStatusFilter] = useState<'all' | 'verified' | 'pending'>('all');
  const [docSpecialtyFilter, setDocSpecialtyFilter] = useState<string>('all');
  const [docStaffFilter, setDocStaffFilter] = useState<'all' | 'with_staff' | 'no_staff'>('all');
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [reportType, setReportType] = useState<'appointments' | 'revenue'>('appointments');
  const [aptSearch, setAptSearch] = useState('');
  const [aptStatusFilter, setAptStatusFilter] = useState<'all' | 'completed' | 'active' | 'cancelled'>('all');
  const [aptTierFilter, setAptTierFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const setFeedback = useFeedbackToast();

  useEffect(() => {
    setActiveTab(section);
  }, [section]);

  const loadAll = async (showLoader = false) => {
    if (showLoader) setIsLoading(true);
    const { data, error } = await fetchAdminDashboardBundle();
    if (error) {
      setLoadError(error);
      setFeedback({ type: 'error', text: error });
    } else if (data) {
      setLoadError(null);
      setBundle(data);
    }
    if (showLoader) setIsLoading(false);
  };

  useEffect(() => {
    loadAll(true);
  }, []);

  const handleReview = async (practitionerId: string, decision: 'verified' | 'rejected') => {
    setBusyId(practitionerId);
    setFeedback(null);
    const { error } = await adminReviewPractitioner(practitionerId, decision);
    setBusyId(null);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({
        type: 'success',
        text:
          decision === 'verified'
            ? 'Doctor approved! They have been notified and can now set slots and serve patients.'
            : 'Doctor registration rejected.',
      });
      await loadAll();
    }
  };

  const handleReviewClinic = async (clinicId: string, decision: 'verified' | 'rejected') => {
    setBusyId(clinicId);
    setFeedback(null);
    const { error } = await adminReviewClinic(clinicId, decision);
    setBusyId(null);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({
        type: 'success',
        text:
          decision === 'verified'
            ? 'Clinic verified! Patients can now view and book appointments at this clinic.'
            : 'Clinic verification rejected.',
      });
      await loadAll();
    }
  };

  const handleReviewClinicJoin = async (associationId: string, decision: 'accepted' | 'rejected') => {
    setBusyId(associationId);
    setFeedback(null);
    const { error } = await adminReviewClinicJoinRequest(associationId, decision);
    setBusyId(null);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({
        type: 'success',
        text:
          decision === 'accepted'
            ? 'Clinic join request approved! The doctor has been notified.'
            : 'Clinic join request declined.',
      });
      await loadAll();
    }
  };

  const handleReviewClinicStaff = async (memberId: string, decision: 'accepted' | 'rejected') => {
    setBusyId(memberId);
    setFeedback(null);
    const { error } = await adminReviewClinicStaffRequest(memberId, decision);
    setBusyId(null);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({
        type: 'success',
        text:
          decision === 'accepted'
            ? 'Receptionist access approved on behalf of clinic owner!'
            : 'Receptionist join request declined.',
      });
      await loadAll();
    }
  };

  const handleToggleUser = async (userId: string, currentActive: boolean) => {
    setBusyId(userId);
    setFeedback(null);
    const { error } = await adminToggleUserActive(userId, !currentActive);
    setBusyId(null);
    if (error) {
      setFeedback({ type: 'error', text: error.message });
    } else {
      setFeedback({
        type: 'success',
        text: !currentActive ? 'User account activated.' : 'User account suspended.',
      });
      await loadAll();
    }
  };

  if (isLoading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
        Loading Admin Platform Console...
      </div>
    );
  }

  if (!bundle) {
    return (
      <Card className="p-6 max-w-lg mx-auto text-center space-y-3 text-xs">
        <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
        <p className="font-bold text-slate-900">Unable to load Admin Console</p>
        <p className="text-slate-600">{loadError || 'Please check your admin permissions and try again.'}</p>
        <Button variant="primary" size="sm" onClick={() => loadAll(true)}>
          Retry
        </Button>
      </Card>
    );
  }

  const { overview, users, doctors, appointments, clinic_join_requests, clinic_staff_requests, clinics } = bundle;
  const staffCount = users.filter((u) => u.primary_role === 'receptionist').length;
  const pendingDocs = doctors.filter((d) => !d.is_verified);
  const verifiedDocs = doctors.filter((d) => d.is_verified);
  const visibleApprovalDocs =
    approvalFilter === 'pending' ? pendingDocs : approvalFilter === 'verified' ? verifiedDocs : doctors;

  const pendingClinics = clinics.filter((c) => !c.is_verified);
  const verifiedClinics = clinics.filter((c) => c.is_verified);
  const visibleApprovalClinics =
    clinicApprovalFilter === 'pending'
      ? pendingClinics
      : clinicApprovalFilter === 'verified'
      ? verifiedClinics
      : clinics;

  const filteredUsers = users.filter((u) => {
    const matchesRole =
      userRoleFilter === 'all' ||
      (userRoleFilter === 'admin'
        ? u.primary_role === 'admin' || u.primary_role === 'super_admin'
        : u.primary_role === userRoleFilter);
    const q = userSearch.trim().toLowerCase();
    if (!q) return matchesRole;
    const fullName = `${u.first_name} ${u.last_name}`.toLowerCase();
    const clinicNames = u.assigned_clinics.map((c) => `${c.clinic_name} ${c.doctor_names.join(' ')}`).join(' ').toLowerCase();
    return (
      matchesRole &&
      (fullName.includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        clinicNames.includes(q))
    );
  });

  const allDoctorSpecialties = Array.from(
    new Set(doctors.flatMap((d) => d.specialties))
  ).sort();

  const filteredDoctors = doctors.filter((d) => {
    const matchesStatus =
      docStatusFilter === 'all' ||
      (docStatusFilter === 'verified' ? d.is_verified : !d.is_verified);
    const matchesSpecialty =
      docSpecialtyFilter === 'all' || d.specialties.includes(docSpecialtyFilter);
    const totalStaff = d.clinics.reduce((acc, c) => acc + c.staff.length, 0);
    const matchesStaff =
      docStaffFilter === 'all' ||
      (docStaffFilter === 'with_staff' ? totalStaff > 0 : totalStaff === 0);
    if (!matchesStatus || !matchesSpecialty || !matchesStaff) return false;
    const q = docSearch.trim().toLowerCase();
    if (!q) return true;
    const name = `${d.title} ${d.profiles?.first_name || ''} ${d.profiles?.last_name || ''}`.toLowerCase();
    const specs = d.specialties.join(' ').toLowerCase();
    const clinics = d.clinics.map((c) => `${c.name} ${c.locality}`).join(' ').toLowerCase();
    return (
      name.includes(q) ||
      d.registration_number.toLowerCase().includes(q) ||
      specs.includes(q) ||
      clinics.includes(q)
    );
  });

  const completedApts = appointments.filter((a) => a.appointment_status === 'completed').length;
  const cancelledApts = appointments.filter((a) => a.appointment_status?.startsWith('cancelled')).length;
  const activeApts = appointments.length - completedApts - cancelledApts;

  return (
    <div className="w-full space-y-5 text-xs">
      {/* Header + Quick Section Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold tracking-wider uppercase text-teal-700">
            Platform Admin Console
          </p>
          <h2 className="text-xl font-extrabold text-slate-900 mt-0.5 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-600" />
            CareConnect Operations &amp; Governance
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'overview', path: '/admin', label: `Overview & Approvals (${pendingDocs.length + pendingClinics.length})` },
            { id: 'users', path: '/admin/users', label: `Users & Staff (${users.length})` },
            { id: 'doctors', path: '/admin/doctors', label: `Doctors & Clinics (${doctors.length})` },
            { id: 'reports', path: '/admin/reports', label: `Reports (${appointments.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id as AdminSection);
                if (onNavigate) onNavigate(tab.path);
              }}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-teal-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: OVERVIEW & DOCTOR APPROVALS */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <Card className="p-3.5 space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span>Total Users</span>
                <Users className="w-4 h-4 text-teal-600" />
              </div>
              <p className="text-xl font-extrabold text-slate-900">{users.length}</p>
              <p className="text-[11px] text-slate-500">
                {users.filter((u) => u.is_active).length} active accounts
              </p>
            </Card>

            <Card className="p-3.5 space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span>Patients</span>
                <UserCheck className="w-4 h-4 text-sky-600" />
              </div>
              <p className="text-xl font-extrabold text-slate-900">{overview.total_patients}</p>
              <p className="text-[11px] text-slate-500">Registered patients</p>
            </Card>

            <Card className="p-3.5 space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span>Doctors</span>
                <HeartPulse className="w-4 h-4 text-teal-600" />
              </div>
              <p className="text-xl font-extrabold text-slate-900">{overview.total_doctors}</p>
              <p className="text-[11px] text-slate-500">
                {verifiedDocs.length} verified • {pendingDocs.length} pending
              </p>
            </Card>

            <Card className="p-3.5 space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span>Staff / Recep.</span>
                <Users className="w-4 h-4 text-indigo-600" />
              </div>
              <p className="text-xl font-extrabold text-slate-900">{staffCount}</p>
              <p className="text-[11px] text-slate-500">
                Across {overview.total_clinics} clinics
              </p>
            </Card>

            <Card className="p-3.5 space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span>Appointments</span>
                <CalendarCheck className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-xl font-extrabold text-slate-900">{overview.total_appointments}</p>
              <p className="text-[11px] text-slate-500">All-time bookings</p>
            </Card>
          </div>

          {/* Offline Doctor Verification Queue */}
          <Card className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Doctor Offline Verification &amp; Approvals
                </h3>
                <p className="text-slate-500">
                  Verify doctor credentials offline, then approve in one click to unlock scheduling &amp; booking.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'pending', label: `Pending (${pendingDocs.length})` },
                  { id: 'verified', label: `Approved (${verifiedDocs.length})` },
                  { id: 'all', label: `All (${doctors.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setApprovalFilter(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      approvalFilter === t.id
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleApprovalDocs.length === 0 ? (
              <p className="py-8 text-center text-slate-500">No doctors in this category.</p>
            ) : (
              <div className="space-y-2.5">
                {visibleApprovalDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-sm">
                          {doc.title} {doc.profiles?.first_name} {doc.profiles?.last_name}
                        </span>
                        <Badge
                          variant={
                            doc.is_verified
                              ? 'teal'
                              : doc.verification_status === 'rejected'
                              ? 'rose'
                              : 'amber'
                          }
                          size="sm"
                        >
                          {doc.is_verified ? (
                            'Verified & Active'
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {doc.verification_status}
                            </span>
                          )}
                        </Badge>
                      </div>
                      <p className="text-slate-600">
                        Reg: <strong>{doc.registration_number}</strong> ({doc.registration_council}) •{' '}
                        {doc.experience_years} yrs exp
                      </p>
                      <p className="text-slate-500">
                        Email: {doc.profiles?.email || '—'} • Phone: {doc.profiles?.phone || '—'} •
                        Fees: ₹{Math.round(doc.regular_fee_paise / 100)} Reg / ₹
                        {Math.round(doc.priority_fee_paise / 100)} Prio
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!doc.is_verified && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyId === doc.id}
                            onClick={() => handleReview(doc.id, 'verified')}
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                            {busyId === doc.id ? 'Processing...' : 'Approve Doctor'}
                          </Button>
                          {doc.verification_status !== 'rejected' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busyId === doc.id}
                              onClick={() => handleReview(doc.id, 'rejected')}
                            >
                              <XCircle className="w-3.5 h-3.5 text-rose-600" />
                              Reject
                            </Button>
                          )}
                        </>
                      )}
                      {doc.is_verified && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === doc.id}
                          onClick={() => handleReview(doc.id, 'rejected')}
                        >
                          Revoke Approval
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Clinic Offline Verification & Approvals */}
          <Card className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Clinic Offline Verification &amp; Approvals
                </h3>
                <p className="text-slate-500">
                  Verify clinic locations offline, then approve in one click so doctors can generate slots and accept patient bookings.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'pending', label: `Pending (${pendingClinics.length})` },
                  { id: 'verified', label: `Approved (${verifiedClinics.length})` },
                  { id: 'all', label: `All (${clinics.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setClinicApprovalFilter(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      clinicApprovalFilter === t.id
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleApprovalClinics.length === 0 ? (
              <p className="py-8 text-center text-slate-500">No clinics in this category.</p>
            ) : (
              <div className="space-y-2.5">
                {visibleApprovalClinics.map((c) => (
                  <div
                    key={c.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-sm">{c.name}</span>
                        <Badge
                          variant={
                            c.is_verified
                              ? 'teal'
                              : c.verification_status === 'rejected'
                              ? 'rose'
                              : 'amber'
                          }
                          size="sm"
                        >
                          {c.is_verified ? (
                            'Verified & Active'
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {c.verification_status}
                            </span>
                          )}
                        </Badge>
                      </div>
                      <p className="text-slate-600">
                        {c.address_line1}, {c.locality} {c.phone ? `• Phone: ${c.phone}` : ''}
                      </p>
                      <p className="text-slate-500">
                        Owner: {c.owner_name} {c.owner_email ? `(${c.owner_email})` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!c.is_verified && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyId === c.id}
                            onClick={() => handleReviewClinic(c.id, 'verified')}
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                            {busyId === c.id ? 'Processing...' : 'Approve Clinic'}
                          </Button>
                          {c.verification_status !== 'rejected' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busyId === c.id}
                              onClick={() => handleReviewClinic(c.id, 'rejected')}
                            >
                              <XCircle className="w-3.5 h-3.5 text-rose-600" />
                              Reject
                            </Button>
                          )}
                        </>
                      )}
                      {c.is_verified && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === c.id}
                          onClick={() => handleReviewClinic(c.id, 'rejected')}
                        >
                          Revoke Approval
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Pending Clinic-Doctor Join Requests (Admin Fallback) */}
          {clinic_join_requests.length > 0 && (
            <Card className="space-y-3 border-amber-200 bg-amber-50/30">
              <div className="border-b border-amber-200/70 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Pending Clinic-Doctor Join Requests ({clinic_join_requests.length})
                </h3>
                <p className="text-slate-500">
                  Doctors requesting to practice at existing clinics owned by other accounts.
                </p>
              </div>
              <div className="space-y-2.5">
                {clinic_join_requests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {req.doctor_name}{' '}
                        <span className="font-normal text-slate-500">({req.registration_number})</span>
                      </p>
                      <p className="text-slate-600">
                        Wants to join <strong>{req.clinic_name}</strong> ({req.clinic_locality}) • {req.doctor_email}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId === req.id}
                        onClick={() => handleReviewClinicJoin(req.id, 'accepted')}
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Approve Link
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === req.id}
                        onClick={() => handleReviewClinicJoin(req.id, 'rejected')}
                      >
                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                        Decline
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Pending Receptionist-Clinic Join Requests (Admin Fallback) */}
          {clinic_staff_requests.length > 0 && (
            <Card className="space-y-3 border-amber-200 bg-amber-50/30">
              <div className="border-b border-amber-200/70 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Pending Receptionist-Clinic Join Requests ({clinic_staff_requests.length})
                </h3>
                <p className="text-slate-500">
                  Receptionists requesting access to clinics; approve on behalf of the clinic owner or decline.
                </p>
              </div>
              <div className="space-y-2.5">
                {clinic_staff_requests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {req.staff_name}{' '}
                        <span className="font-normal text-slate-500 capitalize">({req.clinic_role})</span>
                      </p>
                      <p className="text-slate-600">
                        Wants to join <strong>{req.clinic_name}</strong>
                        {req.clinic_locality ? ` (${req.clinic_locality})` : ''} • {req.staff_email}
                        {req.staff_phone ? ` • ${req.staff_phone}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId === req.id}
                        onClick={() => handleReviewClinicStaff(req.id, 'accepted')}
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Approve Link
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === req.id}
                        onClick={() => handleReviewClinicStaff(req.id, 'rejected')}
                      >
                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                        Decline
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* TAB 2: USERS & STAFF DIRECTORY */}
      {activeTab === 'users' && (
        <Card className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, email, phone, clinic, or doctor..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `All (${users.length})` },
                { id: 'patient', label: `Patients (${users.filter((u) => u.primary_role === 'patient').length})` },
                { id: 'doctor', label: `Doctors (${users.filter((u) => u.primary_role === 'doctor').length})` },
                { id: 'receptionist', label: `Staff (${staffCount})` },
                { id: 'admin', label: 'Admins' },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setUserRoleFilter(r.id as any)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    userRoleFilter === r.id
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 pr-3">User</th>
                  <th className="py-2.5 pr-3">Role</th>
                  <th className="py-2.5 pr-3">Contact</th>
                  <th className="py-2.5 pr-3">Assigned Clinic / Doctor</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const isUserExpanded = expandedUserId === u.id;
                  const firstClinic = u.assigned_clinics[0];
                  const extraClinics = u.assigned_clinics.length - 1;
                  return (
                    <React.Fragment key={u.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3 font-semibold text-slate-900">
                          {`${u.first_name} ${u.last_name}`.trim() || 'Unnamed User'}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge
                            variant={
                              u.primary_role === 'doctor'
                                ? 'teal'
                                : u.primary_role === 'receptionist'
                                ? 'amber'
                                : u.primary_role === 'admin' || u.primary_role === 'super_admin'
                                ? 'navy'
                                : 'slate'
                            }
                            size="sm"
                          >
                            {u.primary_role.replace('_', ' ')}
                          </Badge>
                        </td>
                        <td className="py-3 pr-3 text-slate-600">
                          <div>{u.email}</div>
                          {u.phone && <div className="text-[11px] text-slate-400">{u.phone}</div>}
                        </td>
                        <td className="py-3 pr-3 text-slate-600">
                          {!firstClinic ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <div>
                                <span className="font-medium text-slate-800">{firstClinic.clinic_name}</span>{' '}
                                <span className="text-slate-400">({firstClinic.locality})</span>
                                {firstClinic.doctor_names.length > 0 && (
                                  <div className="text-[11px] text-teal-700">
                                    For: {firstClinic.doctor_names.join(', ')}
                                  </div>
                                )}
                              </div>
                              {extraClinics > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedUserId(isUserExpanded ? null : u.id)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[11px] font-semibold hover:bg-teal-100 cursor-pointer shrink-0"
                                >
                                  {isUserExpanded ? 'Hide' : `+${extraClinics} more`}
                                  {isUserExpanded ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant={u.is_active ? 'teal' : 'rose'} size="sm">
                            {u.is_active ? 'Active' : 'Suspended'}
                          </Badge>
                        </td>
                        <td className="py-3 text-right">
                          {u.primary_role !== 'admin' && u.primary_role !== 'super_admin' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busyId === u.id}
                              onClick={() => handleToggleUser(u.id, u.is_active)}
                            >
                              {u.is_active ? 'Suspend' : 'Activate'}
                            </Button>
                          )}
                        </td>
                      </tr>

                      {isUserExpanded && u.assigned_clinics.length > 1 && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={6} className="p-3 border-t border-slate-100">
                            <p className="text-[11px] font-semibold text-slate-600 mb-2">
                              All Assigned Clinics &amp; Doctors ({u.assigned_clinics.length})
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {u.assigned_clinics.map((c) => (
                                <div
                                  key={c.clinic_id}
                                  className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-0.5"
                                >
                                  <div className="font-semibold text-slate-900">
                                    {c.clinic_name}{' '}
                                    <span className="font-normal text-slate-500">({c.locality})</span>
                                  </div>
                                  <div className="text-[11px] text-teal-700">
                                    {c.doctor_names.length > 0
                                      ? `For: ${c.doctor_names.join(', ')}`
                                      : 'No doctors linked yet'}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            {filteredUsers.length === 0 && (
              <p className="py-8 text-center text-slate-500">No users match your filter.</p>
            )}
          </div>
        </Card>
      )}

      {/* TAB 3: DOCTORS & CLINICS INFO */}
      {activeTab === 'doctors' && (
        <Card className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Search doctor, reg no, specialty, or clinic..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <select
                value={docSpecialtyFilter}
                onChange={(e) => setDocSpecialtyFilter(e.target.value)}
                aria-label="Filter by specialty"
                className="border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-700"
              >
                <option value="all">All Specialties</option>
                {allDoctorSpecialties.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={docStaffFilter}
                onChange={(e) => setDocStaffFilter(e.target.value as any)}
                aria-label="Filter by staff status"
                className="border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-700"
              >
                <option value="all">All Staff Status</option>
                <option value="with_staff">Has Staff Assigned</option>
                <option value="no_staff">No Staff Assigned</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {[
                { id: 'all', label: `All (${doctors.length})` },
                { id: 'verified', label: `Verified (${verifiedDocs.length})` },
                { id: 'pending', label: `Pending (${pendingDocs.length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDocStatusFilter(f.id as any)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    docStatusFilter === f.id
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 pr-3">Doctor</th>
                  <th className="py-2.5 pr-3">Specialty &amp; Exp</th>
                  <th className="py-2.5 pr-3">Clinic(s)</th>
                  <th className="py-2.5 pr-3">Staff</th>
                  <th className="py-2.5 pr-3">Appointments</th>
                  <th className="py-2.5 pr-3">Fees (Reg / Prio)</th>
                  <th className="py-2.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDoctors.map((doc) => {
                  const isExpanded = expandedDocId === doc.id;
                  const totalStaff = doc.clinics.reduce((acc, c) => acc + c.staff.length, 0);
                  return (
                    <React.Fragment key={doc.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900">
                              {doc.title} {doc.profiles?.first_name} {doc.profiles?.last_name}
                            </span>
                            <Badge variant={doc.is_verified ? 'teal' : 'amber'} size="sm">
                              {doc.is_verified ? 'Verified' : doc.verification_status}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {doc.registration_number}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-slate-700">
                          <div>{doc.specialties[0] || 'General Practice'}</div>
                          <div className="text-[11px] text-slate-400">{doc.experience_years} yrs exp</div>
                        </td>
                        <td className="py-3 pr-3 text-slate-700">
                          {doc.clinics.length === 0 ? (
                            <span className="text-slate-400">None</span>
                          ) : (
                            <div>
                              <span className="font-medium text-slate-800">{doc.clinics[0].name}</span>
                              <div className="text-[11px] text-slate-400">
                                {doc.clinics[0].locality}
                                {doc.clinics.length > 1 ? ` +${doc.clinics.length - 1} more` : ''}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant={totalStaff > 0 ? 'teal' : 'slate'} size="sm">
                            {totalStaff > 0 ? `${totalStaff} assigned` : 'No staff'}
                          </Badge>
                        </td>
                        <td className="py-3 pr-3 text-slate-700">
                          <span className="font-semibold text-slate-900">{doc.appointment_stats.total}</span>
                          <span className="text-[11px] text-slate-400 ml-1">
                            ({doc.appointment_stats.completed} done)
                          </span>
                        </td>
                        <td className="py-3 pr-3 font-semibold text-slate-800">
                          {formatRupees(doc.regular_fee_paise)} / {formatRupees(doc.priority_fee_paise)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedDocId(isExpanded ? null : doc.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 font-semibold cursor-pointer"
                          >
                            {isExpanded ? 'Hide' : 'View'}
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={7} className="p-4 space-y-3 border-t border-slate-100">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                              <div>
                                <p className="font-semibold text-slate-700 mb-1">Contact &amp; Council</p>
                                <p className="text-slate-600">Email: {doc.profiles?.email || '—'}</p>
                                <p className="text-slate-600">Phone: {doc.profiles?.phone || '—'}</p>
                                <p className="text-slate-600">Council: {doc.registration_council}</p>
                              </div>

                              <div>
                                <p className="font-semibold text-slate-700 mb-1">Specialties &amp; Degrees</p>
                                <div className="flex flex-wrap gap-1 mb-1.5">
                                  {doc.specialties.length === 0 ? (
                                    <span className="text-slate-400">None listed</span>
                                  ) : (
                                    doc.specialties.map((s) => (
                                      <Badge key={s} variant="teal" size="sm">
                                        {s}
                                      </Badge>
                                    ))
                                  )}
                                </div>
                                {doc.qualifications.length > 0 && (
                                  <p className="text-slate-600 flex items-center gap-1">
                                    <GraduationCap className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                                    {doc.qualifications
                                      .map((q) => `${q.degree_name} (${q.institution}${q.completion_year ? `, ${q.completion_year}` : ''})`)
                                      .join(' • ')}
                                  </p>
                                )}
                              </div>

                              <div>
                                <p className="font-semibold text-slate-700 mb-1">Appointment Breakdown</p>
                                <p className="text-slate-600">
                                  Total: <strong>{doc.appointment_stats.total}</strong> • Completed:{' '}
                                  <strong className="text-emerald-700">{doc.appointment_stats.completed}</strong> • Active:{' '}
                                  <strong className="text-sky-700">{doc.appointment_stats.confirmed}</strong> • Cancelled:{' '}
                                  <strong className="text-rose-600">{doc.appointment_stats.cancelled}</strong>
                                </p>
                              </div>
                            </div>

                            <div className="space-y-2 pt-2 border-t border-slate-200/70">
                              <p className="font-semibold text-slate-700 flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5 text-teal-600" />
                                Clinics &amp; Assigned Receptionists ({doc.clinics.length})
                              </p>
                              {doc.clinics.length === 0 ? (
                                <p className="text-slate-400">No clinics linked yet.</p>
                              ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                  {doc.clinics.map((c) => (
                                    <div key={c.id} className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold text-slate-900">
                                          {c.name} ({c.locality})
                                        </span>
                                        {c.staff_invite_code && (
                                          <span className="font-mono text-[11px] bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                                            Code: {c.staff_invite_code}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-500">
                                        Staff:{' '}
                                        {c.staff.length === 0
                                          ? 'No receptionists assigned'
                                          : c.staff
                                              .map((s) => `${s.name} (${s.email || s.clinic_role})`)
                                              .join(', ')}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            {filteredDoctors.length === 0 && (
              <p className="py-8 text-center text-slate-500">
                No doctors match your selected filters.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* TAB 4: REPORTS (APPOINTMENTS & REVENUE) */}
      {activeTab === 'reports' && (() => {
        const filteredAppointments = appointments.filter((a) => {
          const isComp = a.appointment_status === 'completed';
          const isCanc = a.appointment_status?.startsWith('cancelled');
          const matchesStatus =
            aptStatusFilter === 'all' ||
            (aptStatusFilter === 'completed' && isComp) ||
            (aptStatusFilter === 'cancelled' && isCanc) ||
            (aptStatusFilter === 'active' && !isComp && !isCanc);
          const matchesTier = aptTierFilter === 'all' || a.tier === aptTierFilter;
          if (!matchesStatus || !matchesTier) return false;
          const q = aptSearch.trim().toLowerCase();
          if (!q) return true;
          return (
            a.appointment_reference.toLowerCase().includes(q) ||
            a.patient_name.toLowerCase().includes(q) ||
            a.doctor_name.toLowerCase().includes(q) ||
            a.clinic_name.toLowerCase().includes(q)
          );
        });

        const capturedApts = appointments.filter((a) => a.payment_status === 'captured');
        const totalDoctorSharePaise = capturedApts.reduce((s, a) => s + a.doctor_share_paise, 0);
        const totalGstPaise = capturedApts.reduce((s, a) => s + a.gst_paise, 0);
        const totalPlatformProfitPaise =
          overview.platform_fees_paise ||
          capturedApts.reduce((s, a) => s + a.platform_fee_paise, 0);

        const docRevMap = new Map<
          string,
          {
            practitioner_id: string;
            doctor_name: string;
            paid_count: number;
            gross_paise: number;
            doctor_share_paise: number;
            platform_fee_paise: number;
            gst_paise: number;
          }
        >();
        capturedApts.forEach((a) => {
          const entry = docRevMap.get(a.practitioner_id) || {
            practitioner_id: a.practitioner_id,
            doctor_name: a.doctor_name,
            paid_count: 0,
            gross_paise: 0,
            doctor_share_paise: 0,
            platform_fee_paise: 0,
            gst_paise: 0,
          };
          entry.paid_count += 1;
          entry.gross_paise += a.gross_paise;
          entry.doctor_share_paise += a.doctor_share_paise;
          entry.platform_fee_paise += a.platform_fee_paise;
          entry.gst_paise += a.gst_paise;
          docRevMap.set(a.practitioner_id, entry);
        });
        const doctorRevenueRows = Array.from(docRevMap.values()).sort(
          (a, b) => b.gross_paise - a.gross_paise
        );

        const tierRevMap = new Map<
          string,
          { tier: string; paid_count: number; gross_paise: number; platform_fee_paise: number; doctor_share_paise: number }
        >();
        capturedApts.forEach((a) => {
          const entry = tierRevMap.get(a.tier) || {
            tier: a.tier,
            paid_count: 0,
            gross_paise: 0,
            platform_fee_paise: 0,
            doctor_share_paise: 0,
          };
          entry.paid_count += 1;
          entry.gross_paise += a.gross_paise;
          entry.platform_fee_paise += a.platform_fee_paise;
          entry.doctor_share_paise += a.doctor_share_paise;
          tierRevMap.set(a.tier, entry);
        });
        const tierRevenueRows = Array.from(tierRevMap.values());

        const clinicRevMap = new Map<
          string,
          {
            clinic_id: string;
            clinic_name: string;
            clinic_locality: string;
            paid_count: number;
            gross_paise: number;
            doctor_share_paise: number;
            platform_fee_paise: number;
            gst_paise: number;
          }
        >();
        capturedApts.forEach((a) => {
          const entry = clinicRevMap.get(a.clinic_id) || {
            clinic_id: a.clinic_id,
            clinic_name: a.clinic_name,
            clinic_locality: a.clinic_locality,
            paid_count: 0,
            gross_paise: 0,
            doctor_share_paise: 0,
            platform_fee_paise: 0,
            gst_paise: 0,
          };
          entry.paid_count += 1;
          entry.gross_paise += a.gross_paise;
          entry.doctor_share_paise += a.doctor_share_paise;
          entry.platform_fee_paise += a.platform_fee_paise;
          entry.gst_paise += a.gst_paise;
          clinicRevMap.set(a.clinic_id, entry);
        });
        const clinicRevenueRows = Array.from(clinicRevMap.values()).sort(
          (a, b) => b.gross_paise - a.gross_paise
        );

        return (
          <div className="space-y-4">
            {/* Report Type Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReportType('appointments')}
                  className={`px-3.5 py-2 rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    reportType === 'appointments'
                      ? 'bg-teal-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <CalendarCheck className="w-4 h-4" />
                  Appointments Report ({appointments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReportType('revenue')}
                  className={`px-3.5 py-2 rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    reportType === 'revenue'
                      ? 'bg-teal-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <IndianRupee className="w-4 h-4" />
                  Revenue &amp; Profit Report
                </button>
              </div>
            </div>

            {/* SUB-TAB 1: APPOINTMENTS REPORT */}
            {reportType === 'appointments' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Card className="p-3.5 text-center">
                    <p className="text-xl font-extrabold text-slate-900">{appointments.length}</p>
                    <p className="text-[11px] text-slate-500">Total Appointments</p>
                  </Card>
                  <Card className="p-3.5 text-center">
                    <p className="text-xl font-extrabold text-emerald-700">{completedApts}</p>
                    <p className="text-[11px] text-slate-500">Completed</p>
                  </Card>
                  <Card className="p-3.5 text-center">
                    <p className="text-xl font-extrabold text-sky-700">{activeApts}</p>
                    <p className="text-[11px] text-slate-500">Confirmed / Active</p>
                  </Card>
                  <Card className="p-3.5 text-center">
                    <p className="text-xl font-extrabold text-rose-600">{cancelledApts}</p>
                    <p className="text-[11px] text-slate-500">Cancelled</p>
                  </Card>
                </div>

                <Card className="space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <div className="relative flex-1 min-w-[200px] max-w-sm">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="text"
                          value={aptSearch}
                          onChange={(e) => setAptSearch(e.target.value)}
                          placeholder="Search ref, patient, doctor, clinic..."
                          className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <select
                        value={aptStatusFilter}
                        onChange={(e) => setAptStatusFilter(e.target.value as any)}
                        className="border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-700"
                      >
                        <option value="all">All Statuses</option>
                        <option value="completed">Completed</option>
                        <option value="active">Confirmed / Active</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <select
                        value={aptTierFilter}
                        onChange={(e) => setAptTierFilter(e.target.value)}
                        className="border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-700"
                      >
                        <option value="all">All Tiers</option>
                        <option value="regular">Regular</option>
                        <option value="priority_reserved">Priority Reserved</option>
                        <option value="sunday_holiday">Sunday / Holiday</option>
                        <option value="after_hours">After-Hours</option>
                      </select>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        downloadCsv(
                          'careconnect-appointments-report.csv',
                          ['Reference', 'Scheduled (IST)', 'Patient', 'Doctor', 'Clinic', 'Tier', 'Status', 'Payment', 'Total (INR)'],
                          filteredAppointments.map((a) => [
                            a.appointment_reference,
                            new Date(a.scheduled_start_utc).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
                            a.patient_name,
                            a.doctor_name,
                            a.clinic_name,
                            a.tier,
                            a.appointment_status,
                            a.payment_status,
                            Math.round(a.gross_paise / 100),
                          ])
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV ({filteredAppointments.length})
                    </Button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <th className="py-2.5 pr-3">Reference</th>
                          <th className="py-2.5 pr-3">Date &amp; Time (IST)</th>
                          <th className="py-2.5 pr-3">Patient</th>
                          <th className="py-2.5 pr-3">Doctor &amp; Clinic</th>
                          <th className="py-2.5 pr-3">Tier</th>
                          <th className="py-2.5 pr-3">Status</th>
                          <th className="py-2.5 pr-3">Payment</th>
                          <th className="py-2.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredAppointments.slice(0, 100).map((a) => (
                          <tr key={a.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800">
                              {a.appointment_reference}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600">
                              {new Date(a.scheduled_start_utc).toLocaleString('en-IN', {
                                timeZone: 'Asia/Kolkata',
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-900 font-medium">{a.patient_name}</td>
                            <td className="py-2.5 pr-3 text-slate-600">
                              <span className="font-medium text-slate-800">{a.doctor_name}</span> • {a.clinic_name}
                            </td>
                            <td className="py-2.5 pr-3 capitalize text-slate-600">{a.tier.replace('_', ' ')}</td>
                            <td className="py-2.5 pr-3">
                              <Badge
                                variant={
                                  a.appointment_status === 'completed'
                                    ? 'teal'
                                    : a.appointment_status?.startsWith('cancelled')
                                    ? 'rose'
                                    : 'navy'
                                }
                                size="sm"
                              >
                                {a.appointment_status.replace('_', ' ')}
                              </Badge>
                            </td>
                            <td className="py-2.5 pr-3">
                              <Badge variant={a.payment_status === 'captured' ? 'teal' : 'amber'} size="sm">
                                {a.payment_status}
                              </Badge>
                            </td>
                            <td className="py-2.5 text-right font-semibold text-slate-900">
                              {a.gross_paise > 0 ? formatRupees(a.gross_paise) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filteredAppointments.length === 0 && (
                      <p className="py-8 text-center text-slate-500">No appointments match your filter.</p>
                    )}
                  </div>
                </Card>
              </div>
            )}

            {/* SUB-TAB 2: REVENUE & PROFIT REPORT */}
            {reportType === 'revenue' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  <Card className="p-3.5 space-y-1">
                    <p className="text-[11px] text-slate-500">Gross Captured</p>
                    <p className="text-xl font-extrabold text-slate-900">
                      {formatRupees(overview.captured_payments_paise)}
                    </p>
                    <p className="text-[11px] text-slate-400">{capturedApts.length} paid bookings</p>
                  </Card>
                  <Card className="p-3.5 space-y-1 border-teal-200 bg-teal-50/40">
                    <p className="text-[11px] text-teal-700 font-semibold">Platform Profit (Fees)</p>
                    <p className="text-xl font-extrabold text-teal-800">
                      {formatRupees(totalPlatformProfitPaise)}
                    </p>
                    <p className="text-[11px] text-teal-700">Platform fee revenue</p>
                  </Card>
                  <Card className="p-3.5 space-y-1">
                    <p className="text-[11px] text-slate-500">Doctor Share</p>
                    <p className="text-xl font-extrabold text-sky-800">
                      {formatRupees(totalDoctorSharePaise)}
                    </p>
                    <p className="text-[11px] text-slate-400">Consultation + surcharges</p>
                  </Card>
                  <Card className="p-3.5 space-y-1">
                    <p className="text-[11px] text-slate-500">GST Collected</p>
                    <p className="text-xl font-extrabold text-slate-900">
                      {formatRupees(totalGstPaise)}
                    </p>
                    <p className="text-[11px] text-slate-400">Tax component</p>
                  </Card>
                  <Card className="p-3.5 space-y-1">
                    <p className="text-[11px] text-slate-500">Refunds &amp; Failed</p>
                    <p className="text-xl font-extrabold text-rose-700">
                      {formatRupees(overview.refunded_paise)}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {overview.failed_payments_count} failed payments
                    </p>
                  </Card>
                </div>

                {/* Tier-wise Revenue Breakdown */}
                <Card className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Revenue by Booking Tier</h3>
                  {tierRevenueRows.length === 0 ? (
                    <p className="text-slate-500 py-4 text-center">No captured payments yet.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {tierRevenueRows.map((tr) => (
                        <div
                          key={tr.tier}
                          className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900 capitalize">
                              {tr.tier.replace('_', ' ')}
                            </span>
                            <Badge variant="teal" size="sm">{tr.paid_count} paid</Badge>
                          </div>
                          <div className="text-[11px] text-slate-600 space-y-0.5">
                            <div className="flex justify-between">
                              <span>Gross:</span>
                              <strong className="text-slate-900">{formatRupees(tr.gross_paise)}</strong>
                            </div>
                            <div className="flex justify-between">
                              <span>Doctor Share:</span>
                              <span>{formatRupees(tr.doctor_share_paise)}</span>
                            </div>
                            <div className="flex justify-between text-teal-700">
                              <span>Platform Fee:</span>
                              <strong>{formatRupees(tr.platform_fee_paise)}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Doctor-wise Revenue & Profit Table */}
                <Card className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">Doctor-wise Revenue &amp; Profit</h3>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        downloadCsv(
                          'careconnect-doctor-revenue-report.csv',
                          ['Doctor', 'Paid Bookings', 'Gross Collected (INR)', 'Doctor Share (INR)', 'Platform Profit (INR)', 'GST (INR)'],
                          doctorRevenueRows.map((dr) => [
                            dr.doctor_name,
                            dr.paid_count,
                            Math.round(dr.gross_paise / 100),
                            Math.round(dr.doctor_share_paise / 100),
                            Math.round(dr.platform_fee_paise / 100),
                            Math.round(dr.gst_paise / 100),
                          ])
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Revenue CSV
                    </Button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <th className="py-2.5 pr-3">Doctor</th>
                          <th className="py-2.5 pr-3">Paid Bookings</th>
                          <th className="py-2.5 pr-3 text-right">Gross Collected</th>
                          <th className="py-2.5 pr-3 text-right">Doctor Share</th>
                          <th className="py-2.5 pr-3 text-right">Platform Profit</th>
                          <th className="py-2.5 text-right">GST</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {doctorRevenueRows.map((dr) => (
                          <tr key={dr.practitioner_id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 pr-3 font-bold text-slate-900">{dr.doctor_name}</td>
                            <td className="py-2.5 pr-3 text-slate-700">{dr.paid_count}</td>
                            <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                              {formatRupees(dr.gross_paise)}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-700">
                              {formatRupees(dr.doctor_share_paise)}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-bold text-teal-700">
                              {formatRupees(dr.platform_fee_paise)}
                            </td>
                            <td className="py-2.5 text-right text-slate-600">
                              {formatRupees(dr.gst_paise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {doctorRevenueRows.length === 0 && (
                      <p className="py-8 text-center text-slate-500">No captured doctor revenue recorded yet.</p>
                    )}
                  </div>
                </Card>

                {/* Clinic-wise Revenue & Profit Table */}
                <Card className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">Clinic-wise Revenue &amp; Profit</h3>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        downloadCsv(
                          'careconnect-clinic-revenue-report.csv',
                          ['Clinic', 'Locality', 'Paid Bookings', 'Gross Collected (INR)', 'Doctor Share (INR)', 'Platform Profit (INR)', 'GST (INR)'],
                          clinicRevenueRows.map((cr) => [
                            cr.clinic_name,
                            cr.clinic_locality,
                            cr.paid_count,
                            Math.round(cr.gross_paise / 100),
                            Math.round(cr.doctor_share_paise / 100),
                            Math.round(cr.platform_fee_paise / 100),
                            Math.round(cr.gst_paise / 100),
                          ])
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Clinic CSV
                    </Button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <th className="py-2.5 pr-3">Clinic</th>
                          <th className="py-2.5 pr-3">Paid Bookings</th>
                          <th className="py-2.5 pr-3 text-right">Gross Collected</th>
                          <th className="py-2.5 pr-3 text-right">Doctor Share</th>
                          <th className="py-2.5 pr-3 text-right">Platform Profit</th>
                          <th className="py-2.5 text-right">GST</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {clinicRevenueRows.map((cr) => (
                          <tr key={cr.clinic_id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 pr-3">
                              <span className="font-bold text-slate-900">{cr.clinic_name}</span>
                              {cr.clinic_locality && (
                                <span className="text-[11px] text-slate-500 ml-1.5">({cr.clinic_locality})</span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-700">{cr.paid_count}</td>
                            <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                              {formatRupees(cr.gross_paise)}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-700">
                              {formatRupees(cr.doctor_share_paise)}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-bold text-teal-700">
                              {formatRupees(cr.platform_fee_paise)}
                            </td>
                            <td className="py-2.5 text-right text-slate-600">
                              {formatRupees(cr.gst_paise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {clinicRevenueRows.length === 0 && (
                      <p className="py-8 text-center text-slate-500">No captured clinic revenue recorded yet.</p>
                    )}
                  </div>
                </Card>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};
