import React, { useState, useEffect } from 'react';
import { useAuth } from '../../app/RoleContext';
import { supabase } from '../../lib/supabaseClient';
import { fetchReceptionistWorkspace, joinClinicWithInviteCode } from '../../services/providerService';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useFeedbackToast } from '../../components/ui/Toast';
import {
  User,
  Building2,
  KeyRound,
  Save,
  Loader2,
} from 'lucide-react';

export const ReceptionistProfilePage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const [clinic, setClinic] = useState<any>(null);
  const [clinicRole, setClinicRole] = useState<string>('receptionist');
  const [doctorsCount, setDoctorsCount] = useState<number>(0);
  const [inviteCode, setInviteCode] = useState('');

  const setFeedback = useFeedbackToast();

  const loadProfile = async (showLoader = false) => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    if (showLoader) setIsLoading(true);

    const [profRes, wsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('first_name, last_name, phone, email')
        .eq('id', user.id)
        .maybeSingle(),
      fetchReceptionistWorkspace(user.id),
    ]);

    if (profRes.data) {
      setFirstName(profRes.data.first_name || '');
      setLastName(profRes.data.last_name || '');
      setPhone(profRes.data.phone || '');
      setEmail(profRes.data.email || user.email || '');
    } else {
      setEmail(user.email || '');
    }

    if (wsRes.data) {
      setClinic(wsRes.data.clinic);
      setClinicRole(wsRes.data.clinicRole || 'receptionist');
      setDoctorsCount(wsRes.data.doctors?.length || 0);
    }

    if (showLoader) setIsLoading(false);
  };

  useEffect(() => {
    loadProfile(true);
  }, [user?.id]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    setFeedback(null);

    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      setFeedback({ type: 'error', text: 'Please enter a valid 10-digit mobile number.' });
      return;
    }

    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          phone: phone.trim(),
        })
        .eq('id', user.id);

      if (error) throw error;

      await supabase.auth.updateUser({
        data: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
        },
      });

      await refreshProfile();
      setFeedback({ type: 'success', text: 'Profile updated successfully.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to update profile.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleJoinClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setFeedback(null);
    setIsJoining(true);
    const { data, error } = await joinClinicWithInviteCode(inviteCode);
    setIsJoining(false);
    if (error || !data?.success) {
      setFeedback({ type: 'error', text: error || 'Invalid clinic invite code.' });
    } else {
      setInviteCode('');
      setFeedback({ type: 'success', text: `Linked to ${data.clinic_name}.` });
      await loadProfile();
    }
  };

  if (isLoading) {
    return (
      <div className="p-12 text-center text-xs text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
        Loading Staff Profile...
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 text-xs">
      <div>
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <User className="w-5 h-5 text-teal-600" />
          My Staff Profile
        </h2>
        <p className="text-slate-500 mt-0.5">
          Manage your receptionist contact details and view your assigned clinic.
        </p>
      </div>

      <Card className="p-5 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
          Personal Details
        </h3>
        <form onSubmit={handleSaveProfile} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">First Name *</label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Last Name *</label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Mobile Number</label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit mobile number"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Email Address</label>
              <input
                type="email"
                disabled
                value={email}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 text-slate-500 cursor-not-allowed"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button type="submit" variant="primary" size="sm" disabled={isSaving}>
              <Save className="w-3.5 h-3.5 mr-1" />
              {isSaving ? 'Saving...' : 'Save Profile'}
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-600" />
            Assigned Clinic
          </h3>
          <Badge variant="teal" size="sm" className="capitalize">
            {clinicRole}
          </Badge>
        </div>

        {clinic ? (
          <div className="space-y-1 text-slate-700">
            <p className="text-sm font-bold text-slate-900">{clinic.name}</p>
            <p>{clinic.address_line1}, {clinic.locality}{clinic.city ? `, ${clinic.city}` : ''}</p>
            <p className="text-slate-500">
              Phone: {clinic.phone} • <strong>{doctorsCount}</strong> doctor(s) linked at this clinic
            </p>
          </div>
        ) : (
          <p className="text-slate-500">No clinic linked yet.</p>
        )}

        <form onSubmit={handleJoinClinic} className="pt-3 border-t border-slate-100 flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[200px]">
            <label className="font-semibold text-slate-700 block mb-1">
              Link Another Clinic via Invite Code
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="e.g. CC-C11111"
                className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg font-mono uppercase focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
          </div>
          <Button type="submit" variant="outline" size="sm" disabled={isJoining || !inviteCode.trim()}>
            {isJoining ? 'Linking...' : 'Join Clinic'}
          </Button>
        </form>
      </Card>
    </div>
  );
};
