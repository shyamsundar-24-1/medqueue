import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import {
  fetchDoctorWorkspace,
  fetchOwnedClinicsManagement,
  fetchDoctorVisitingClinics,
  fetchAllSystemClinics,
  linkExistingClinicToDoctor,
  createAndLinkClinicForDoctor,
  reviewClinicJoinRequest,
  removeDoctorFromOwnedClinic,
  reviewClinicStaffRequest,
  leaveVisitingClinic,
  OwnedClinicManagementItem,
  VisitingClinicItem,
  SystemClinicItem,
} from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { useFeedbackToast } from '../../components/ui/Toast';
import {
  Building2,
  Users,
  CheckCircle2,
  XCircle,
  Trash2,
  Loader2,
  AlertCircle,
  Clock,
  Copy,
  Plus,
  LogOut,
} from 'lucide-react';

export const DoctorClinicsPage: React.FC = () => {
  const { user } = useAuth();
  const [doctor, setDoctor] = useState<any>(null);
  const [clinics, setClinics] = useState<OwnedClinicManagementItem[]>([]);
  const [visitingClinics, setVisitingClinics] = useState<VisitingClinicItem[]>([]);
  const [systemClinics, setSystemClinics] = useState<SystemClinicItem[]>([]);
  const [selectedClinicId, setSelectedClinicId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const setFeedback = useFeedbackToast();

  // Add / Link Clinic form state
  const [showAddClinic, setShowAddClinic] = useState(false);
  const [selectedExistingClinicId, setSelectedExistingClinicId] = useState('');
  const [newClinicName, setNewClinicName] = useState('');
  const [newClinicLocality, setNewClinicLocality] = useState('');
  const [newClinicAddress, setNewClinicAddress] = useState('');
  const [newClinicPhone, setNewClinicPhone] = useState('');
  const [isAddingClinic, setIsAddingClinic] = useState(false);

  const loadClinics = async (showLoader = false) => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    if (showLoader) setIsLoading(true);

    const [wsRes, ownedRes, allClinics] = await Promise.all([
      fetchDoctorWorkspace(user.id),
      fetchOwnedClinicsManagement(user.id),
      fetchAllSystemClinics(),
    ]);

    setDoctor(wsRes.data || null);
    setSystemClinics(allClinics);

    if (ownedRes.error) {
      setFeedback({ type: 'error', text: ownedRes.error });
    } else {
      setClinics(ownedRes.data);
      if (
        ownedRes.data.length > 0 &&
        (!selectedClinicId || !ownedRes.data.some((c) => c.id === selectedClinicId))
      ) {
        setSelectedClinicId(ownedRes.data[0].id);
      }
    }

    if (wsRes.data?.id) {
      const visiting = await fetchDoctorVisitingClinics(wsRes.data.id, user.id);
      setVisitingClinics(visiting);
    }

    if (showLoader) setIsLoading(false);
  };

  useEffect(() => {
    loadClinics(true);
  }, [user?.id]);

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
      setSelectedExistingClinicId('');
      setNewClinicName('');
      setNewClinicLocality('');
      setNewClinicAddress('');
      setNewClinicPhone('');
      setShowAddClinic(false);
      if (!isPendingApproval) {
        setSelectedClinicId(result.data.id);
      }
      setFeedback({
        type: 'success',
        text: isPendingApproval
          ? `Approval request sent to the owner of "${result.data.name}".`
          : selectedExistingClinicId
          ? `Clinic "${result.data.name}" linked to your profile.`
          : `Clinic "${result.data.name}" created! It is awaiting Admin verification before patients and other doctors can see it.`,
      });
      await loadClinics();
    }
  };

  const handleReview = async (associationId: string, decision: 'accepted' | 'rejected') => {
    setBusyId(associationId);
    setFeedback(null);
    const { error } = await reviewClinicJoinRequest(associationId, decision);
    setBusyId(null);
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
      await loadClinics();
    }
  };

  const handleRemoveDoctor = async (associationId: string, doctorName: string) => {
    setBusyId(associationId);
    setFeedback(null);
    const { error } = await removeDoctorFromOwnedClinic(associationId);
    setBusyId(null);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({
        type: 'success',
        text: `${doctorName} has been removed from this clinic.`,
      });
      await loadClinics();
    }
  };

  const handleReviewStaff = async (
    memberId: string,
    decision: 'accepted' | 'rejected' | 'removed',
    staffName: string
  ) => {
    setBusyId(memberId);
    setFeedback(null);
    const { error } = await reviewClinicStaffRequest(memberId, decision);
    setBusyId(null);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({
        type: 'success',
        text:
          decision === 'accepted'
            ? `${staffName} approved! They can now manage appointments and slots for this clinic.`
            : decision === 'rejected'
            ? `${staffName}'s receptionist request was declined.`
            : `${staffName} has been removed from this clinic's staff.`,
      });
      await loadClinics();
    }
  };

  const handleLeaveVisitingClinic = async (associationId: string, clinicName: string, isPending: boolean) => {
    setBusyId(associationId);
    setFeedback(null);
    const { error } = await leaveVisitingClinic(associationId);
    setBusyId(null);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({
        type: 'success',
        text: isPending
          ? `Cancelled join request for ${clinicName}.`
          : `You have left ${clinicName}.`,
      });
      await loadClinics();
    }
  };

  if (!user || isLoading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500">
        {isLoading ? <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" /> : null}
        {user ? 'Loading your clinics & doctors...' : 'Sign in as a doctor to manage clinics.'}
      </div>
    );
  }

  const activeClinic = clinics.find((c) => c.id === selectedClinicId) || clinics[0] || null;
  const pendingDoctors = activeClinic ? activeClinic.doctors.filter((d) => d.invitation_status === 'pending') : [];
  const activeDoctors = activeClinic ? activeClinic.doctors.filter((d) => d.invitation_status === 'accepted') : [];
  const pendingStaff = activeClinic ? activeClinic.staff.filter((s) => s.approval_status === 'pending') : [];
  const activeStaff = activeClinic ? activeClinic.staff.filter((s) => s.approval_status === 'accepted') : [];

  const linkedClinicIds = new Set([
    ...clinics.map((c) => c.id),
    ...visitingClinics.map((v) => v.clinic_id),
  ]);

  return (
    <div className="w-full space-y-5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-teal-600" />
            My Clinic
          </h2>
          <p className="text-slate-500 mt-0.5">
            Create your own clinic (solo or multi-doctor), join another verified clinic, and manage doctors &amp; staff.
          </p>
        </div>

        {doctor && (
          <Button
            type="button"
            variant={showAddClinic ? 'outline' : 'primary'}
            size="sm"
            onClick={() => setShowAddClinic((prev) => !prev)}
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddClinic ? 'Close Form' : '+ Add / Link Clinic'}
          </Button>
        )}
      </div>

      {/* Add / Link Clinic Form */}
      {showAddClinic && doctor && (
        <Card className="space-y-3 border-teal-200 bg-teal-50/30">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-600" />
            Create Your Clinic or Request to Join an Existing Verified Clinic
          </h3>
          <form onSubmit={handleAddClinic} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="font-semibold text-slate-700 block mb-1">
                Select Existing Verified Clinic (or create a new clinic below)
              </label>
              <select
                value={selectedExistingClinicId}
                onChange={(e) => handleSelectExistingClinic(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="">-- Create New Clinic --</option>
                {systemClinics.map((c) => {
                  const alreadyLinked = linkedClinicIds.has(c.id);
                  const isOwned = c.owner_id === user.id;
                  const note = alreadyLinked
                    ? ' — Already Linked / Pending'
                    : isOwned
                    ? ' — Your Clinic (Instant Link)'
                    : ' — Requires Owner Approval';
                  return (
                    <option key={c.id} value={c.id} disabled={alreadyLinked}>
                      {c.name} ({c.locality}){note}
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
                  ? 'Request / Link'
                  : 'Create Clinic'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* SECTION 1: CLINICS YOU OWN */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-900">
          Clinics You Own ({clinics.length})
        </h3>

        {!activeClinic ? (
          <Card className="p-6 text-center space-y-2 text-slate-600">
            <p className="font-semibold text-slate-800">No Owned Clinics Yet</p>
            <p>
              Click <strong>+ Add / Link Clinic</strong> above to create your own clinic (solo or multi-doctor) or join another doctor&apos;s clinic.
            </p>
          </Card>
        ) : (
          <>
            {/* Multi-Clinic Selector Tabs */}
            <div className="flex flex-wrap items-center gap-2">
              {clinics.map((c) => {
                const pendingCount =
                  c.doctors.filter((d) => d.invitation_status === 'pending').length +
                  c.staff.filter((s) => s.approval_status === 'pending').length;
                const isSelected = c.id === activeClinic.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedClinicId(c.id)}
                    className={`px-3.5 py-2 rounded-xl font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 ${
                      isSelected
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>
                      {c.name} ({c.locality})
                    </span>
                    {pendingCount > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                          isSelected ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {pendingCount} pending
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Selected Clinic Overview Card */}
            <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900">{activeClinic.name}</h3>
                  <Badge variant={activeClinic.is_verified ? 'teal' : 'amber'} size="sm">
                    {activeClinic.is_verified ? 'Verified Clinic' : `Admin Approval: ${activeClinic.verification_status}`}
                  </Badge>
                </div>
                <p className="text-slate-600">
                  {activeClinic.address_line1}, {activeClinic.locality}
                  {activeClinic.phone ? ` • ${activeClinic.phone}` : ''}
                </p>
                {!activeClinic.is_verified && (
                  <p className="text-[11px] text-amber-800">
                    This clinic must be approved by Admin before patients can book slots or other doctors can request to join it.
                  </p>
                )}
              </div>

              {activeClinic.staff_invite_code && (
                <div className="flex flex-col sm:items-end gap-1 shrink-0">
                  <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
                    <span className="text-slate-500">Staff Invite Code:</span>
                    <span className="font-mono font-bold text-teal-800">{activeClinic.staff_invite_code}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeClinic.staff_invite_code || '');
                        setFeedback({ type: 'success', text: `Copied invite code ${activeClinic.staff_invite_code}` });
                      }}
                      className="text-teal-700 hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Share with receptionist to join at <code className="font-mono text-teal-700">/staff-join</code>
                  </p>
                </div>
              )}
            </Card>

            {/* Pending Doctor Join Requests */}
            {pendingDoctors.length > 0 && (
              <Card className="p-4 border-amber-200 bg-amber-50/40 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600" />
                  Pending Doctor Join Requests ({pendingDoctors.length})
                </h3>
                <div className="space-y-2">
                  {pendingDoctors.map((doc) => (
                    <div
                      key={doc.association_id}
                      className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {doc.doctor_name}{' '}
                          <span className="font-normal text-slate-500">
                            ({doc.registration_number} • {doc.registration_council})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {doc.email}
                          {doc.phone ? ` • ${doc.phone}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyId === doc.association_id}
                          onClick={() => handleReview(doc.association_id, 'accepted')}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === doc.association_id}
                          onClick={() => handleReview(doc.association_id, 'rejected')}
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

            {/* Active Doctors Practicing at This Clinic */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-600" />
                  Doctors at {activeClinic.name} ({activeDoctors.length})
                </h3>
              </div>

              {activeDoctors.length === 0 ? (
                <p className="py-6 text-center text-slate-500">No active doctors linked to this clinic yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-3">Doctor</th>
                        <th className="py-2 pr-3">Registration</th>
                        <th className="py-2 pr-3">Contact</th>
                        <th className="py-2 pr-3">Role</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeDoctors.map((doc) => (
                        <tr key={doc.association_id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-3 font-bold text-slate-900">{doc.doctor_name}</td>
                          <td className="py-3 pr-3 text-slate-600">
                            {doc.registration_number}{' '}
                            <span className="text-[11px] text-slate-400">({doc.registration_council})</span>
                          </td>
                          <td className="py-3 pr-3 text-slate-600">
                            <div>{doc.email}</div>
                            {doc.phone && <div className="text-[11px] text-slate-400">{doc.phone}</div>}
                          </td>
                          <td className="py-3 pr-3">
                            <Badge variant={doc.is_owner ? 'teal' : 'slate'} size="sm">
                              {doc.is_owner ? 'Clinic Owner' : 'Practicing Doctor'}
                            </Badge>
                          </td>
                          <td className="py-3 text-right">
                            {!doc.is_owner && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busyId === doc.association_id}
                                onClick={() => handleRemoveDoctor(doc.association_id, doc.doctor_name)}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                                Remove
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Staff / Receptionists Section */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-600" />
                  Staff &amp; Receptionists at {activeClinic.name} ({activeStaff.length})
                </h3>
              </div>

              {pendingStaff.length > 0 && (
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/50 space-y-2.5">
                  <p className="font-bold text-amber-950 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-600" />
                    Pending Receptionist Approvals ({pendingStaff.length})
                  </p>
                  <div className="space-y-2">
                    {pendingStaff.map((s) => (
                      <div
                        key={s.member_id}
                        className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-bold text-slate-900">{s.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {s.email}
                            {s.phone ? ` • ${s.phone}` : ''} • Requested via invite code
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyId === s.member_id}
                            onClick={() => handleReviewStaff(s.member_id, 'accepted', s.name)}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve Receptionist
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyId === s.member_id}
                            onClick={() => handleReviewStaff(s.member_id, 'rejected', s.name)}
                          >
                            <XCircle className="w-3.5 h-3.5 text-rose-600" />
                            Decline
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeStaff.length === 0 ? (
                <p className="py-5 text-center text-slate-500">
                  No active receptionists at this clinic yet. Share the Staff Invite Code above to onboard staff.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-3">Receptionist / Staff</th>
                        <th className="py-2 pr-3">Contact</th>
                        <th className="py-2 pr-3">Role</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeStaff.map((s) => (
                        <tr key={s.member_id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-3 font-bold text-slate-900">{s.name}</td>
                          <td className="py-3 pr-3 text-slate-600">
                            <div>{s.email}</div>
                            {s.phone && <div className="text-[11px] text-slate-400">{s.phone}</div>}
                          </td>
                          <td className="py-3 pr-3 capitalize text-slate-700">{s.clinic_role}</td>
                          <td className="py-3 pr-3">
                            <Badge variant="teal" size="sm">
                              Approved &amp; Active
                            </Badge>
                          </td>
                          <td className="py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busyId === s.member_id}
                              onClick={() => handleReviewStaff(s.member_id, 'removed', s.name)}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                              Remove
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </div>

      {/* SECTION 2: ASSOCIATED CLINICS (WHERE YOU PRACTICE / AWAITING APPROVAL) */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Associated Clinics ({visitingClinics.length})
            </h3>
            <p className="text-slate-500">
              Clinics owned by other doctors or hospitals where you practice or have requested to join.
            </p>
          </div>
        </div>

        {visitingClinics.length === 0 ? (
          <p className="py-5 text-center text-slate-500">
            You are not linked to any other clinics yet. Use <strong>+ Add / Link Clinic</strong> above to request access to another verified clinic.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visitingClinics.map((vc) => {
              const isPending = vc.invitation_status === 'pending';
              return (
                <div
                  key={vc.association_id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 truncate">{vc.name}</span>
                      <Badge variant={isPending ? 'amber' : 'teal'} size="sm">
                        {isPending ? 'Awaiting Owner Approval' : 'Active'}
                      </Badge>
                    </div>
                    <p className="text-slate-600 truncate">
                      {vc.address_line1}, {vc.locality}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyId === vc.association_id}
                    onClick={() => handleLeaveVisitingClinic(vc.association_id, vc.name, isPending)}
                    className="shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5 text-rose-600" />
                    {isPending ? 'Cancel Request' : 'Leave Clinic'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
};
