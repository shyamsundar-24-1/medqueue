import React, { useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../app/RoleContext';
import { joinClinicWithInviteCode } from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import {
  Building2,
  KeyRound,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';

interface StaffJoinPageProps {
  onNavigate: (path: string) => void;
  onOpenAuth: () => void;
  onSuccess: () => void;
}

export const StaffJoinPage: React.FC<StaffJoinPageProps> = ({
  onNavigate,
  onOpenAuth,
  onSuccess,
}) => {
  const { user, refreshProfile } = useAuth();

  const [inviteCode, setInviteCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedCode = inviteCode.trim().toUpperCase();
    if (!trimmedCode) {
      setErrorMessage('Please enter the Clinic Invite Code shared by your doctor.');
      return;
    }

    if (!user) {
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
    }

    setIsSubmitting(true);
    try {
      if (!user) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              first_name: firstName.trim(),
              last_name: lastName.trim(),
              phone,
              role: 'patient',
            },
          },
        });

        if (error) throw error;

        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setErrorMessage('An account with this email already exists. Please sign in first, then enter your clinic invite code.');
          setIsSubmitting(false);
          return;
        }

        if (!data.session) {
          setSuccessMessage(
            'Account created! Please verify your email via the link sent to your inbox, then sign in and enter your Clinic Invite Code.'
          );
          setIsSubmitting(false);
          return;
        }
      }

      const { data: joinRes, error: joinErr } = await joinClinicWithInviteCode(trimmedCode);
      if (joinErr || !joinRes?.success) {
        setErrorMessage(joinErr || 'Could not link account to clinic.');
        setIsSubmitting(false);
        return;
      }

      await refreshProfile();
      const isPending = joinRes.status === 'pending';
      setSuccessMessage(
        isPending
          ? `Join request sent for ${joinRes.clinic_name}! Opening Receptionist Workspace (awaiting clinic owner approval)...`
          : `Linked to ${joinRes.clinic_name}! Opening Receptionist Workspace...`
      );
      setTimeout(() => {
        onSuccess();
      }, 1100);
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not complete staff registration.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-teal-700 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>

        {!user && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="text-xs font-semibold text-teal-700 hover:text-teal-800"
          >
            Already have an account? Sign In →
          </button>
        )}
      </div>

      <Card className="p-6 bg-white border-slate-200 shadow-sm space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">
              Receptionist &amp; Clinic Staff Onboarding
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Enter the <strong>Clinic Invite Code</strong> provided by your doctor to manage slots, capacity, and patient check-ins for that clinic.
            </p>
          </div>
        </div>

        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="font-semibold text-slate-700 mb-1 block">
              Clinic Invite Code <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="e.g. CC-C11111"
                className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg font-mono uppercase tracking-wider focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
          </div>

          {!user && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 mb-1 block">
                    First Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="e.g. Priya"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 mb-1 block">
                    Last Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="e.g. Verma"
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
                    placeholder="staff@clinic.com"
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
            </>
          )}

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2 text-[11px] text-slate-600">
            <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0" />
            <span>
              You will only see doctors, schedules, slots, and appointments belonging to this invited clinic.
            </span>
          </div>

          <Button type="submit" variant="primary" size="md" fullWidth disabled={isSubmitting}>
            {isSubmitting ? 'Linking to Clinic...' : user ? 'Link Account to Clinic' : 'Create Staff Account & Join Clinic'}
          </Button>
        </form>
      </Card>
    </div>
  );
};
