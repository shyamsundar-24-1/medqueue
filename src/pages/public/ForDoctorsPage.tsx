import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { createPractitionerProfile } from '../../services/providerService';
import { fetchAllSpecialties, SpecialtyItem } from '../../services/marketplaceService';
import {
  DoctorRegistrationExtras,
  QualificationDraft,
  resolveSubmittedQualifications,
} from '../../components/domain/DoctorRegistrationExtras';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import {
  Stethoscope,
  ShieldCheck,
  CalendarCheck,
  Layers,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';

interface ForDoctorsPageProps {
  onNavigate: (path: string) => void;
  onOpenAuth: () => void;
  onSuccess: () => void;
}

export const ForDoctorsPage: React.FC<ForDoctorsPageProps> = ({
  onNavigate,
  onOpenAuth,
  onSuccess,
}) => {
  const [title, setTitle] = useState('Dr.');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [registrationNumber, setRegistrationNumber] = useState('');
  const [registrationCouncil, setRegistrationCouncil] = useState('National Medical Commission (NMC)');
  const [registrationYear, setRegistrationYear] = useState(2018);
  const [experienceYears, setExperienceYears] = useState(5);
  const [regularFeeRupees, setRegularFeeRupees] = useState(500);
  const [priorityFeeRupees, setPriorityFeeRupees] = useState(900);
  const [bio, setBio] = useState('');
  const [offersSunday, setOffersSunday] = useState(false);
  const [offersAfterHours, setOffersAfterHours] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [allSpecialties, setAllSpecialties] = useState<SpecialtyItem[]>([]);
  const [primarySpecialtyId, setPrimarySpecialtyId] = useState('');
  const [extraSpecialtyIds, setExtraSpecialtyIds] = useState<string[]>([]);
  const [qualifications, setQualifications] = useState<QualificationDraft[]>([]);
  const [degName, setDegName] = useState('');
  const [degInst, setDegInst] = useState('');
  const [degYear, setDegYear] = useState(2018);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchAllSpecialties().then(setAllSpecialties);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!/^[6-9]\d{9}$/.test(phone)) {
      setErrorMessage('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    if (priorityFeeRupees < regularFeeRupees) {
      setErrorMessage('Priority fee should be greater than or equal to Regular OPD fee.');
      return;
    }
    if (!primarySpecialtyId) {
      setErrorMessage('Please select your primary medical specialty.');
      return;
    }
    const submittedQuals = resolveSubmittedQualifications(qualifications, degName, degInst, degYear);
    if (submittedQuals.length === 0) {
      setErrorMessage('Please add at least one medical qualification (degree & institution).');
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            phone,
            role: 'doctor',
            registration_number: registrationNumber.trim(),
          },
        },
      });

      if (error) throw error;

      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setErrorMessage('An account with this email already exists. Please sign in instead.');
        setIsSubmitting(false);
        return;
      }

      if (data.user && data.session) {
        const { error: docErr } = await createPractitionerProfile({
          userId: data.user.id,
          title: title.trim() || 'Dr.',
          registrationNumber: registrationNumber.trim(),
          registrationCouncil: registrationCouncil.trim(),
          registrationYear: Number(registrationYear) || 2018,
          experienceYears: Number(experienceYears) || 1,
          bio: bio.trim() || 'Verified Consultant Specialist.',
          regularFeePaise: Math.max(100, Number(regularFeeRupees)) * 100,
          priorityFeePaise: Math.max(100, Number(priorityFeeRupees)) * 100,
          offersSunday,
          offersAfterHours,
          avatarUrl: avatarUrl || undefined,
          specialtyIds: [primarySpecialtyId, ...extraSpecialtyIds],
          qualifications: submittedQuals,
        });

        if (docErr) {
          setErrorMessage(`Account created, but profile setup failed: ${docErr}`);
          setIsSubmitting(false);
          return;
        }

        setSuccessMessage(
          'Registered successfully! Your profile is currently Pending Verification. Our team will verify your details offline and approve your account so you can set slots and start serving patients.'
        );
      } else if (data.user) {
        setSuccessMessage(
          'Application received! Please verify your email via the link sent to your inbox, then sign in to access your Doctor Workspace.'
        );
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not submit doctor onboarding form.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-teal-700 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>

        <button
          type="button"
          onClick={onOpenAuth}
          className="text-xs font-semibold text-teal-700 hover:text-teal-800"
        >
          Already registered? Sign In →
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Info Panel */}
        <div className="space-y-4">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold mb-3">
              <Stethoscope className="w-3.5 h-3.5" />
              Doctor Partner Onboarding
            </span>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              Join CareConnect as a Verified Specialist
            </h1>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Manage regular OPD tokens, dedicated Priority slots, and optional Sunday or Evening hours from one workspace.
            </p>
          </div>

          <Card className="p-4 space-y-3 bg-white border-slate-200">
            <div className="flex items-start gap-2.5 text-xs">
              <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-slate-900">Credential Verification</p>
                <p className="text-slate-600 mt-0.5">
                  New profiles start in pending verification and appear in patient search once approved.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-xs">
              <Layers className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-slate-900">Separate Capacity Pools</p>
                <p className="text-slate-600 mt-0.5">
                  Set independent caps and fees for Regular OPD and Priority appointments.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-xs">
              <CalendarCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-slate-900">Flexible Hours</p>
                <p className="text-slate-600 mt-0.5">
                  Opt in to Sunday/Holiday or After-Hours slots anytime from your schedule settings.
                </p>
              </div>
            </div>
          </Card>
        </div>

        {/* Right Application Form */}
        <Card className="lg:col-span-2 p-6 bg-white border-slate-200 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-4">Doctor Onboarding Application</h2>

          {errorMessage && (
            <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="mb-4 p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs space-y-3">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                <div>
                  <p className="font-bold">Registration Complete</p>
                  <p className="mt-0.5 leading-relaxed">{successMessage}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 pl-6">
                <Button type="button" variant="primary" size="sm" onClick={onSuccess}>
                  Go to Doctor Workspace
                </Button>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">Title</label>
                <select
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-2 bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
                >
                  <option value="Dr.">Dr.</option>
                  <option value="Prof. Dr.">Prof. Dr.</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 mb-1 block">
                  First Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="e.g. Rajesh"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 mb-1 block">
                  Last Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="e.g. Sharma"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">
                  Mobile Number <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  required
                  maxLength={10}
                  pattern="[6-9][0-9]{9}"
                  title="Enter a valid 10-digit mobile number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit mobile number"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">
                  Email Address <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="doctor@clinic.com"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">
                  Password <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">
                  Confirm Password <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">
                  Medical Council Reg Number <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                  placeholder="e.g. MC-2015-8941"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">
                  Registration Council <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={registrationCouncil}
                  onChange={(e) => setRegistrationCouncil(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">Reg. Year</label>
                <input
                  type="number"
                  min={1960}
                  max={new Date().getFullYear()}
                  required
                  value={registrationYear}
                  onChange={(e) => setRegistrationYear(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">Experience (Yrs)</label>
                <input
                  type="number"
                  min={0}
                  max={65}
                  required
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">Regular Fee (₹)</label>
                <input
                  type="number"
                  min={100}
                  step={50}
                  required
                  value={regularFeeRupees}
                  onChange={(e) => setRegularFeeRupees(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 mb-1 block">Priority Fee (₹)</label>
                <input
                  type="number"
                  min={100}
                  step={50}
                  required
                  value={priorityFeeRupees}
                  onChange={(e) => setPriorityFeeRupees(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>

            <DoctorRegistrationExtras
              allSpecialties={allSpecialties}
              primarySpecialtyId={primarySpecialtyId}
              onPrimarySpecialtyChange={setPrimarySpecialtyId}
              extraSpecialtyIds={extraSpecialtyIds}
              onExtraSpecialtyIdsChange={setExtraSpecialtyIds}
              qualifications={qualifications}
              onQualificationsChange={setQualifications}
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

            <div>
              <label className="font-semibold text-slate-700 mb-1 block">Short Clinical Bio</label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Brief summary of your clinical background and specialization..."
                className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>

            <div className="pt-2">
              <Button type="submit" variant="primary" size="md" fullWidth disabled={isSubmitting}>
                {isSubmitting ? 'Submitting Application...' : 'Submit Doctor Application'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};
