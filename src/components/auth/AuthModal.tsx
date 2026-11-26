import React, { useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { UserRole } from '../../types/healthcare';
import { ShieldCheck, Mail, Lock, Phone, User, Building, AlertCircle, CheckCircle2 } from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultRole?: UserRole;
  onSuccess: (role: UserRole) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  defaultRole = 'patient',
  onSuccess,
}) => {
  const [tab, setTab] = useState<'login' | 'register' | 'forgot_password'>('login');
  const [selectedRole, setSelectedRole] = useState<UserRole>(
    defaultRole === 'guest' ? 'patient' : defaultRole
  );
  
  // Form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState(''); // Doctor specific
  const [clinicName, setClinicName] = useState(''); // Clinic owner specific
  
  // State
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (tab === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error) throw error;
        if (data.user) {
          const { data: roleData } = await supabase
            .from('user_roles')
            .select('role')
            .eq('user_id', data.user.id)
            .order('is_primary', { ascending: false })
            .limit(1)
            .single();

          const actualRole = (roleData?.role as UserRole) || 'patient';
          onSuccess(actualRole);
          onClose();
        }
      } else if (tab === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              first_name: firstName,
              last_name: lastName,
              phone,
              role: selectedRole,
              registration_number: registrationNumber,
              clinic_name: clinicName,
              city: 'Indore',
            },
          },
        });

        if (error) throw error;
        if (data.user) {
          setSuccessMessage('Account registered! Please check your email to verify and sign in.');
          setTimeout(() => {
            onSuccess(selectedRole);
            onClose();
          }, 1500);
        }
      } else if (tab === 'forgot_password') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });

        if (error) throw error;
        setSuccessMessage('Password recovery link dispatched to your email.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Authentication operation failed. Please check credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        tab === 'login'
          ? 'Sign in to MedQueue Indore'
          : tab === 'register'
          ? `Register as ${selectedRole.replace('_', ' ')}`
          : 'Password Recovery'
      }
    >
      <div className="space-y-4">
        {/* Tab switch */}
        <div className="flex border-b border-slate-200 pb-2 text-xs font-semibold gap-4">
          <button
            type="button"
            onClick={() => { setTab('login'); setErrorMessage(null); }}
            className={`pb-1 ${tab === 'login' ? 'border-b-2 border-teal-600 text-teal-600' : 'text-slate-500'}`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setTab('register'); setErrorMessage(null); }}
            className={`pb-1 ${tab === 'register' ? 'border-b-2 border-teal-600 text-teal-600' : 'text-slate-500'}`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => { setTab('forgot_password'); setErrorMessage(null); }}
            className={`pb-1 ${tab === 'forgot_password' ? 'border-b-2 border-teal-600 text-teal-600' : 'text-slate-500'}`}
          >
            Forgot Password
          </button>
        </div>

        {/* Role selector for registration */}
        {tab === 'register' && (
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-700 block">Registering As:</label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSelectedRole('patient')}
                className={`p-2 rounded-lg border font-medium text-center ${
                  selectedRole === 'patient'
                    ? 'border-teal-600 bg-teal-50 text-teal-900 font-bold'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Patient
              </button>
              <button
                type="button"
                onClick={() => setSelectedRole('doctor')}
                className={`p-2 rounded-lg border font-medium text-center ${
                  selectedRole === 'doctor'
                    ? 'border-teal-600 bg-teal-50 text-teal-900 font-bold'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Doctor (Indore)
              </button>
            </div>
            <p className="text-[10px] text-slate-500 italic">
              Notice: Privileged roles (Admin, Super Admin) cannot be self-assigned.
            </p>
          </div>
        )}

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

        <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
          {tab === 'register' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-700 mb-1 block">First Name</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="e.g. Ramesh"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 mb-1 block">Last Name</label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="e.g. Sharma"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 mb-1 block">Mobile Number (WhatsApp updates)</label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98260 00000"
                    className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>
              </div>

              {selectedRole === 'doctor' && (
                <div>
                  <label className="font-semibold text-slate-700 mb-1 block">MP Medical Council Reg Number</label>
                  <input
                    type="text"
                    required
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="e.g. MP-MC-2015-8941"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>
              )}

              {selectedRole === 'clinic_owner' && (
                <div>
                  <label className="font-semibold text-slate-700 mb-1 block">Clinic Name (Indore)</label>
                  <input
                    type="text"
                    required
                    value={clinicName}
                    onChange={(e) => setClinicName(e.target.value)}
                    placeholder="e.g. Vijay Nagar Polyclinic & Care"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>
              )}
            </>
          )}

          <div>
            <label className="font-semibold text-slate-700 mb-1 block">Email Address</label>
            <div className="relative">
              <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
          </div>

          {tab !== 'forgot_password' && (
            <div>
              <label className="font-semibold text-slate-700 mb-1 block">Password</label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="pt-2">
            <Button type="submit" variant="primary" size="md" fullWidth disabled={isLoading}>
              {isLoading ? 'Processing...' : tab === 'login' ? 'Sign In & Redirect' : tab === 'register' ? 'Complete Registration' : 'Send Reset Instructions'}
            </Button>
          </div>
        </form>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
            Supabase Auth & RLS Protected
          </span>
          <span>Development Instance</span>
        </div>
      </div>
    </Modal>
  );
};
