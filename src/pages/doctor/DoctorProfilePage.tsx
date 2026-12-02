import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import {
  fetchDoctorWorkspace,
  createPractitionerProfile,
  updateDoctorProfile,
  addDoctorQualification,
  removeDoctorQualification,
  setDoctorSpecialty,
  removeDoctorSpecialty,
} from '../../services/providerService';
import { fetchAllSpecialties, SpecialtyItem } from '../../services/marketplaceService';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ProfilePhotoUpload } from '../../components/ui/ProfilePhotoUpload';
import { useFeedbackToast } from '../../components/ui/Toast';
import {
  DoctorRegistrationExtras,
  QualificationDraft,
  resolveSubmittedQualifications,
} from '../../components/domain/DoctorRegistrationExtras';
import {
  Stethoscope,
  GraduationCap,
  ShieldCheck,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

export const DoctorProfilePage: React.FC = () => {
  const { user } = useAuth();
  const [doctor, setDoctor] = useState<any>(null);
  const [allSpecialties, setAllSpecialties] = useState<SpecialtyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const setFeedback = useFeedbackToast();

  // Editable fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [title, setTitle] = useState('Dr.');
  const [bio, setBio] = useState('');
  const [experienceYears, setExperienceYears] = useState(5);
  const [durationMins, setDurationMins] = useState(15);
  const [regularFeeInr, setRegularFeeInr] = useState(600);
  const [priorityFeeInr, setPriorityFeeInr] = useState(1200);
  const [offersSunday, setOffersSunday] = useState(false);
  const [offersAfterHours, setOffersAfterHours] = useState(false);

  // Registration form (if no practitioner row yet)
  const [regNumber, setRegNumber] = useState('');
  const [regCouncil, setRegCouncil] = useState('Madhya Pradesh Medical Council');
  const [regYear, setRegYear] = useState(2015);
  const [regPrimarySpecId, setRegPrimarySpecId] = useState('');
  const [regExtraSpecIds, setRegExtraSpecIds] = useState<string[]>([]);
  const [regQualifications, setRegQualifications] = useState<QualificationDraft[]>([]);

  // New Qualification / Specialty inputs
  const [degName, setDegName] = useState('');
  const [degInst, setDegInst] = useState('');
  const [degYear, setDegYear] = useState(2018);
  const [selectedSpecId, setSelectedSpecId] = useState('');

  const loadData = async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const [wsRes, specs] = await Promise.all([
      fetchDoctorWorkspace(user.id),
      fetchAllSpecialties(),
    ]);
    setAllSpecialties(specs);
    if (specs.length > 0 && !selectedSpecId) {
      setSelectedSpecId(specs[0].id);
    }
    if (wsRes.data) {
      const d = wsRes.data;
      setDoctor(d);
      setFirstName(d.profiles?.first_name || '');
      setLastName(d.profiles?.last_name || '');
      setPhone(d.profiles?.phone || '');
      setAvatarUrl(d.profiles?.avatar_url || '');
      setTitle(d.title || 'Dr.');
      setBio(d.bio || '');
      setExperienceYears(d.experience_years || 5);
      setDurationMins(d.consultation_duration_minutes || 15);
      setRegularFeeInr((d.regular_fee_paise || 60000) / 100);
      setPriorityFeeInr((d.priority_fee_paise || 120000) / 100);
      setOffersSunday(!!d.offers_sunday);
      setOffersAfterHours(!!d.offers_after_hours);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [user?.id]);

  const handleRegisterDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    setFeedback(null);

    if (!regPrimarySpecId) {
      setFeedback({ type: 'error', text: 'Please select your primary medical specialty.' });
      return;
    }

    const submittedQuals = resolveSubmittedQualifications(
      regQualifications,
      degName,
      degInst,
      degYear
    );
    if (submittedQuals.length === 0) {
      setFeedback({ type: 'error', text: 'Please add at least one medical qualification (degree & institution).' });
      return;
    }

    setIsSaving(true);
    const { error } = await createPractitionerProfile({
      userId: user.id,
      title,
      registrationNumber: regNumber.trim(),
      registrationCouncil: regCouncil.trim(),
      registrationYear: regYear,
      experienceYears,
      bio,
      regularFeePaise: Math.round(regularFeeInr * 100),
      priorityFeePaise: Math.round(priorityFeeInr * 100),
      offersSunday,
      offersAfterHours,
      avatarUrl: avatarUrl || undefined,
      specialtyIds: [regPrimarySpecId, ...regExtraSpecIds],
      qualifications: submittedQuals,
    });
    setIsSaving(false);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setDegName('');
      setDegInst('');
      setRegQualifications([]);
      setFeedback({ type: 'success', text: 'Practitioner profile created and submitted for admin verification.' });
      await loadData();
    }
  };

  const handleSaveProfile = async (submitForReview = false) => {
    if (!doctor || !user?.id) return;
    setIsSaving(true);
    setFeedback(null);
    const isVerifiedLocked = Boolean(doctor.is_verified);
    const { error } = await updateDoctorProfile(doctor.id, user.id, {
      ...(isVerifiedLocked
        ? {}
        : {
            first_name: firstName,
            last_name: lastName,
            title,
            experience_years: Number(experienceYears),
          }),
      phone,
      avatar_url: avatarUrl,
      bio,
      consultation_duration_minutes: Number(durationMins),
      regular_fee_paise: Math.round(Number(regularFeeInr) * 100),
      priority_fee_paise: Math.round(Number(priorityFeeInr) * 100),
      offers_sunday: offersSunday,
      offers_after_hours: offersAfterHours,
      submitForReview,
    });
    setIsSaving(false);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setFeedback({
        type: 'success',
        text: submitForReview ? 'Profile updated and submitted for verification review.' : 'Doctor profile saved.',
      });
      await loadData();
    }
  };

  const handleAddQual = async () => {
    if (!doctor || !degName.trim() || !degInst.trim()) return;
    const { error } = await addDoctorQualification(doctor.id, degName.trim(), degInst.trim(), Number(degYear));
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      setDegName('');
      setDegInst('');
      await loadData();
    }
  };

  const handleAddSpec = async () => {
    if (!doctor || !selectedSpecId) return;
    const { error } = await setDoctorSpecialty(doctor.id, selectedSpecId, (doctor.practitioner_specialties?.length || 0) === 0);
    if (error) {
      setFeedback({ type: 'error', text: error });
    } else {
      await loadData();
    }
  };

  if (!user) {
    return (
      <Card className="max-w-lg mx-auto text-center py-10 space-y-2">
        <Stethoscope className="w-8 h-8 text-teal-600 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">Sign In as a Doctor</h3>
        <p className="text-xs text-slate-500">
          Authenticate with a doctor account to manage your professional profile, qualifications, and consultation fees.
        </p>
      </Card>
    );
  }

  if (isLoading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
        Loading doctor profile...
      </div>
    );
  }

  if (!doctor) {
    return (
      <div className="w-full space-y-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Complete Doctor Registration</h2>
          <p className="text-xs text-slate-500">
            Submit your medical council credentials. Accounts remain unverified until approved by an administrator.
          </p>
        </div>

        <form onSubmit={handleRegisterDoctor}>
          <Card className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Medical Registration Number *</label>
                <input
                  type="text"
                  required
                  value={regNumber}
                  onChange={(e) => setRegNumber(e.target.value)}
                  placeholder="MP-MC-2016-XXXX"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Registration Council *</label>
                <input
                  type="text"
                  required
                  value={regCouncil}
                  onChange={(e) => setRegCouncil(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Registration Year</label>
                <input
                  type="number"
                  value={regYear}
                  onChange={(e) => setRegYear(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Years of Experience</label>
                <input
                  type="number"
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Regular Fee (₹)</label>
                <input
                  type="number"
                  value={regularFeeInr}
                  onChange={(e) => setRegularFeeInr(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Priority Fee (₹)</label>
                <input
                  type="number"
                  value={priorityFeeInr}
                  onChange={(e) => setPriorityFeeInr(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <DoctorRegistrationExtras
                  allSpecialties={allSpecialties}
                  primarySpecialtyId={regPrimarySpecId}
                  onPrimarySpecialtyChange={setRegPrimarySpecId}
                  extraSpecialtyIds={regExtraSpecIds}
                  onExtraSpecialtyIdsChange={setRegExtraSpecIds}
                  qualifications={regQualifications}
                  onQualificationsChange={setRegQualifications}
                  degName={degName}
                  onDegNameChange={setDegName}
                  degInst={degInst}
                  onDegInstChange={setDegInst}
                  degYear={degYear}
                  onDegYearChange={setDegYear}
                  offersSunday={offersSunday}
                  onOffersSundayChange={setOffersSunday}
                  offersAfterHours={offersAfterHours}
                  onOffersAfterHoursChange={setOffersAfterHours}
                  avatarUrl={avatarUrl}
                  onAvatarUrlChange={setAvatarUrl}
                  initials={`${firstName?.[0] || 'D'}${lastName?.[0] || 'R'}`.toUpperCase()}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">Professional Biography</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Describe your clinical experience and specialties..."
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="sm" disabled={isSaving}>
                {isSaving ? 'Submitting...' : 'Submit Practitioner Registration'}
              </Button>
            </div>
          </Card>
        </form>
      </div>
    );
  }

  const isLockedAfterVerify = Boolean(doctor.is_verified);
  const lockedInputClass = isLockedAfterVerify
    ? 'w-full border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 text-slate-500 cursor-not-allowed'
    : 'w-full border border-slate-300 rounded-lg px-3 py-2';

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Doctor Profile & Credentials</h2>
          <p className="text-xs text-slate-500">
            Reg: {doctor.registration_number} ({doctor.registration_council})
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={doctor.is_verified ? 'teal' : 'amber'} size="sm">
            <ShieldCheck className="w-3.5 h-3.5 mr-1 inline" />
            {doctor.is_verified ? 'Verified Provider' : `Status: ${doctor.verification_status}`}
          </Badge>
        </div>
      </div>

      {isLockedAfterVerify && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0" />
          <span>
            Verified credentials (<strong>Name, Title, Registration, Experience, Specialties, Degrees</strong>) are view-only. You can still update your phone, photo, consultation fees, slot duration, and bio.
          </span>
        </div>
      )}

      {/* Core Profile & Fees */}
      <Card className="space-y-4 text-xs">
        <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
          Professional Details & Consultation Fees
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Title</label>
            <input value={title} disabled={isLockedAfterVerify} onChange={(e) => setTitle(e.target.value)} className={lockedInputClass} />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">First Name</label>
            <input value={firstName} disabled={isLockedAfterVerify} onChange={(e) => setFirstName(e.target.value)} className={lockedInputClass} />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Last Name</label>
            <input value={lastName} disabled={isLockedAfterVerify} onChange={(e) => setLastName(e.target.value)} className={lockedInputClass} />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Phone</label>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              pattern="[6-9][0-9]{9}"
              title="Enter a valid 10-digit mobile number"
              placeholder="10-digit mobile number"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <ProfilePhotoUpload
              value={avatarUrl}
              onChange={setAvatarUrl}
              label="Profile Photo (Optional)"
              initials={`${firstName?.[0] || 'D'}${lastName?.[0] || 'R'}`.toUpperCase()}
            />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Experience (Years)</label>
            <input type="number" value={experienceYears} disabled={isLockedAfterVerify} onChange={(e) => setExperienceYears(Number(e.target.value))} className={lockedInputClass} />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Slot Duration (Mins)</label>
            <input type="number" value={durationMins} onChange={(e) => setDurationMins(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-3 py-2" />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Regular OPD Fee (₹)</label>
            <input type="number" value={regularFeeInr} onChange={(e) => setRegularFeeInr(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-3 py-2" />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Priority Fee (₹)</label>
            <input type="number" value={priorityFeeInr} onChange={(e) => setPriorityFeeInr(Number(e.target.value))} className="w-full border border-slate-300 rounded-lg px-3 py-2" />
          </div>
          <div className="flex items-center gap-2 pt-5">
            <input type="checkbox" id="docSun" checked={offersSunday} onChange={(e) => setOffersSunday(e.target.checked)} />
            <label htmlFor="docSun" className="font-semibold text-slate-700">Offers Sunday Care</label>
          </div>
          <div className="flex items-center gap-2 pt-5">
            <input type="checkbox" id="docAft" checked={offersAfterHours} onChange={(e) => setOffersAfterHours(e.target.checked)} />
            <label htmlFor="docAft" className="font-semibold text-slate-700">Offers After-Hours</label>
          </div>
          <div className="sm:col-span-3">
            <label className="font-semibold text-slate-700 block mb-1">Professional Biography</label>
            <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className="w-full border border-slate-300 rounded-lg px-3 py-2" />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          {!doctor.is_verified && (
            <Button variant="outline" size="sm" onClick={() => handleSaveProfile(true)} disabled={isSaving}>
              Submit for Verification Review
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={() => handleSaveProfile(false)} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save Profile Changes'}
          </Button>
        </div>
      </Card>

      {/* Specialties & Qualifications */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-teal-600" />
            Specialties
          </h3>
          <div className="flex flex-wrap gap-2">
            {(doctor.practitioner_specialties || []).length === 0 ? (
              <p className="text-slate-500">No specialties added yet.</p>
            ) : (
              (doctor.practitioner_specialties || []).map((ps: any) => (
                <span key={ps.specialty_id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 font-medium">
                  {ps.specialties?.name}
                  {ps.is_primary && (
                    <span className="text-[10px] font-bold uppercase tracking-wide text-teal-700">(Primary)</span>
                  )}
                  {!isLockedAfterVerify && (
                    <button
                      onClick={() => removeDoctorSpecialty(doctor.id, ps.specialty_id).then(loadData)}
                      className="text-teal-600 hover:text-rose-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))
            )}
          </div>
          {!isLockedAfterVerify && (
            <div className="flex gap-2 pt-2">
              <select
                value={selectedSpecId}
                onChange={(e) => setSelectedSpecId(e.target.value)}
                className="flex-1 border border-slate-300 rounded-lg px-2 py-1.5"
              >
                {allSpecialties.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <Button variant="outline" size="sm" onClick={handleAddSpec}>
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-teal-600" />
            Qualifications
          </h3>
          <div className="space-y-2">
            {(doctor.qualifications || []).length === 0 ? (
              <p className="text-slate-500">No qualifications added yet.</p>
            ) : (
              (doctor.qualifications || []).map((q: any) => (
                <div key={q.id} className="flex items-center justify-between p-2 bg-slate-50 rounded-lg border border-slate-200">
                  <div>
                    <p className="font-bold text-slate-800">{q.degree_name}</p>
                    <p className="text-[11px] text-slate-500">{q.institution} ({q.passing_year})</p>
                  </div>
                  {!isLockedAfterVerify && (
                    <button
                      onClick={() => removeDoctorQualification(q.id).then(loadData)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          {!isLockedAfterVerify && (
            <div className="grid grid-cols-3 gap-2 pt-2">
              <input placeholder="Degree (MD)" value={degName} onChange={(e) => setDegName(e.target.value)} className="border border-slate-300 rounded-lg px-2 py-1.5" />
              <input placeholder="Institution" value={degInst} onChange={(e) => setDegInst(e.target.value)} className="border border-slate-300 rounded-lg px-2 py-1.5" />
              <div className="flex gap-1">
                <input type="number" value={degYear} onChange={(e) => setDegYear(Number(e.target.value))} className="w-16 border border-slate-300 rounded-lg px-2 py-1.5" />
                <Button variant="outline" size="sm" onClick={handleAddQual}><Plus className="w-3.5 h-3.5" /></Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
