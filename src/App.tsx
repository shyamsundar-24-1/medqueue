import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { RoleProvider, useRole } from './app/RoleContext';
import { ThemeProvider } from './app/ThemeContext';
import { ToastProvider } from './components/ui/Toast';
import { PublicNavbar } from './components/layout/PublicNavbar';
import { PortalShell } from './components/layout/PortalShell';
import { LandingPage } from './pages/public/LandingPage';
import { DoctorsPage } from './pages/public/DoctorsPage';
import { UserRole } from './types/healthcare';
import { Button } from './components/ui/Button';
import { AuthModal } from './components/auth/AuthModal';
import { BookingEngineModal } from './components/domain/BookingEngineModal';
import { DoctorSearchResult } from './services/marketplaceService';
import { Lock, Loader2 } from 'lucide-react';
import { supabase } from './lib/supabaseClient';

const DoctorProfilePage = lazy(() => import('./pages/public/DoctorProfilePage').then(m => ({ default: m.DoctorProfilePage })));
const ForDoctorsPage = lazy(() => import('./pages/public/ForDoctorsPage').then(m => ({ default: m.ForDoctorsPage })));
const StaffJoinPage = lazy(() => import('./pages/public/StaffJoinPage').then(m => ({ default: m.StaffJoinPage })));
const ReceptionistDashboard = lazy(() => import('./pages/receptionist/ReceptionistDashboard').then(m => ({ default: m.ReceptionistDashboard })));
const ReceptionistProfilePage = lazy(() => import('./pages/receptionist/ReceptionistProfilePage').then(m => ({ default: m.ReceptionistProfilePage })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const PatientDashboard = lazy(() => import('./pages/patient/PatientDashboard').then(m => ({ default: m.PatientDashboard })));
const PatientAppointmentDetailPage = lazy(() => import('./pages/patient/PatientAppointmentDetailPage').then(m => ({ default: m.PatientAppointmentDetailPage })));
const PatientProfilePage = lazy(() => import('./pages/patient/PatientProfilePage').then(m => ({ default: m.PatientProfilePage })));
const DoctorDashboard = lazy(() => import('./pages/doctor/DoctorDashboard').then(m => ({ default: m.DoctorDashboard })));
const DoctorPortalProfilePage = lazy(() => import('./pages/doctor/DoctorProfilePage').then(m => ({ default: m.DoctorProfilePage })));
const DoctorClinicsPage = lazy(() => import('./pages/doctor/DoctorClinicsPage').then(m => ({ default: m.DoctorClinicsPage })));
const DoctorAvailabilityPage = lazy(() => import('./pages/doctor/DoctorAvailabilityPage').then(m => ({ default: m.DoctorAvailabilityPage })));

const RouteFallback: React.FC = () => (
  <div className="py-16 text-center text-xs text-slate-500">
    <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
    Loading view...
  </div>
);

const ResetPasswordView: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [newPassword, setNewPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setStatus(null);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setIsSaving(false);
    if (error) {
      setStatus(error.message);
    } else {
      setStatus('Password updated successfully. Redirecting...');
      setTimeout(onDone, 1200);
    }
  };

  return (
    <div className="max-w-md mx-auto my-16 bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-4">
      <h2 className="text-lg font-bold text-slate-900">Set New Password</h2>
      <form onSubmit={handleUpdate} className="space-y-3 text-xs">
        <input
          type="password"
          required
          minLength={6}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="Enter new password (min 6 chars)"
          className="w-full border border-slate-300 rounded-lg px-3 py-2"
        />
        {status && <p className="text-teal-700 font-medium">{status}</p>}
        <Button type="submit" variant="primary" size="sm" fullWidth disabled={isSaving}>
          {isSaving ? 'Updating...' : 'Update Password'}
        </Button>
      </form>
    </div>
  );
};

const MainAppContent: React.FC = () => {
  const { role, setRole, user, isLoading: authLoading } = useRole();
  const [currentPath, setCurrentPath] = useState<string>(
    () => `${window.location.pathname}${window.location.search}` || '/'
  );
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  
  // Selected entities for detail routes
  const [activeDoctorId, setActiveDoctorId] = useState<string>(() => {
    const p = window.location.pathname;
    return p.startsWith('/doctors/') ? p.replace('/doctors/', '') : 'd1111111-1111-1111-1111-111111111111';
  });
  const [activeSpecialtySlug] = useState<string>('all');
  const [activeAppointmentId, setActiveAppointmentId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('id') || '';
  });

  const navigate = useCallback((path: string) => {
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (path !== currentFull) {
      window.history.pushState({}, '', path);
    }
    if (path.startsWith('/doctors/')) {
      setActiveDoctorId(path.replace('/doctors/', '').split('?')[0]);
    } else if (path.startsWith('/patient/appointment-detail')) {
      const qIndex = path.indexOf('?');
      if (qIndex !== -1) {
        const params = new URLSearchParams(path.slice(qIndex + 1));
        const idParam = params.get('id');
        if (idParam) setActiveAppointmentId(idParam);
      }
    }
    setCurrentPath(path);
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const fullPath = `${window.location.pathname}${window.location.search}` || '/';
      if (window.location.pathname.startsWith('/doctors/')) {
        setActiveDoctorId(window.location.pathname.replace('/doctors/', ''));
      } else if (window.location.pathname.startsWith('/patient/appointment-detail')) {
        const params = new URLSearchParams(window.location.search);
        setActiveAppointmentId(params.get('id') || '');
      }
      setCurrentPath(fullPath);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Booking modal state
  const [bookingSelection, setBookingSelection] = useState<{
    doctor: DoctorSearchResult;
    tier: 'regular' | 'priority_reserved';
    slot?: any;
    clinic?: any;
  } | null>(null);
  const [pendingBooking, setPendingBooking] = useState<{
    doctor: DoctorSearchResult;
    tier: 'regular' | 'priority_reserved';
    slot?: any;
    clinic?: any;
  } | null>(null);

  const handleRolePortalSwitch = async (selectedRole: UserRole, authedUserId?: string) => {
    setRole(selectedRole);
    if (selectedRole === 'doctor') {
      navigate('/doctor');
    } else if (selectedRole === 'receptionist') {
      navigate('/receptionist');
    } else if (selectedRole === 'admin' || selectedRole === 'super_admin') {
      navigate('/admin');
    } else if (selectedRole === 'patient') {
      const targetUserId = authedUserId || user?.id;
      if (!targetUserId) {
        navigate('/doctors');
        return;
      }
      const { data: aptRows } = await supabase
        .from('appointments')
        .select('id')
        .eq('patient_id', targetUserId)
        .limit(1);
      if (aptRows && aptRows.length > 0) {
        navigate('/patient');
      } else {
        navigate('/doctors');
      }
    } else {
      navigate('/');
    }
  };

  const handleOpenDoctorProfile = (doctorId: string) => {
    setActiveDoctorId(doctorId);
    navigate(`/doctors/${doctorId}`);
  };

  const handleInitiateBooking = (doctor: DoctorSearchResult, tier: 'regular' | 'priority_reserved', slot?: any, clinic?: any) => {
    // Section 3 Requirement: Guests must authenticate before initiating booking
    if (!user && role === 'guest') {
      setPendingBooking({ doctor, tier, slot, clinic });
      setIsAuthModalOpen(true);
      return;
    }

    if (!slot) {
      // Direct user to doctor profile to select specific date & slot
      setActiveDoctorId(doctor.doctor_id);
      navigate(`/doctors/${doctor.doctor_id}`);
      return;
    }

    setBookingSelection({ doctor, tier, slot, clinic });
  };

  // Keep sidebar visible for protected routes and for signed-in users browsing doctors
  const isDoctorBrowseRoute =
    currentPath === '/doctors' ||
    currentPath === '/find-doctors' ||
    currentPath.startsWith('/doctors?') ||
    currentPath.startsWith('/doctors/');

  const isProtectedRoute =
    currentPath === '/patient' ||
    currentPath.startsWith('/patient/') ||
    currentPath === '/doctor' ||
    currentPath.startsWith('/doctor/') ||
    currentPath === '/receptionist' ||
    currentPath.startsWith('/receptionist/') ||
    currentPath === '/admin' ||
    currentPath.startsWith('/admin/');

  const isAuthenticated = Boolean(user && role !== 'guest');
  const hasAutoRedirectedRef = useRef(false);

  // When a logged-in user returns to the site root ('/'), route them to their respective dashboard
  useEffect(() => {
    if (!isAuthenticated) {
      hasAutoRedirectedRef.current = false;
      return;
    }
    if (!authLoading && isAuthenticated && !hasAutoRedirectedRef.current) {
      hasAutoRedirectedRef.current = true;
      if (currentPath === '/') {
        if (role === 'doctor') {
          navigate('/doctor');
        } else if (role === 'receptionist') {
          navigate('/receptionist');
        } else if (role === 'admin' || role === 'super_admin') {
          navigate('/admin');
        } else if (role === 'patient') {
          navigate('/patient');
        }
      }
    }
  }, [authLoading, isAuthenticated, role, currentPath, navigate]);

  // When signed in, keep the unified PortalShell + hamburger sidebar across all pages (except reset-password)
  const isPortalView =
    isAuthenticated && !currentPath.startsWith('/reset-password');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      {!isPortalView && (
        <PublicNavbar
          currentPath={currentPath}
          onNavigate={(path) => {
            if (path === '/portal') {
              if (!isAuthenticated) {
                setIsAuthModalOpen(true);
              } else {
                handleRolePortalSwitch(role);
              }
            } else {
              navigate(path);
            }
          }}
          onOpenAuth={() => setIsAuthModalOpen(true)}
        />
      )}

      {/* Main View Router */}
      <div className="flex-1">
        <Suspense fallback={<RouteFallback />}>
        {isProtectedRoute && authLoading ? (
          <RouteFallback />
        ) : isProtectedRoute && !isAuthenticated ? (
          <div className="max-w-md mx-auto my-16 bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm space-y-4">
            <div className="w-12 h-12 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Sign In Required</h2>
            <p className="text-xs text-slate-600">
              You must be signed in to access this portal page.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <Button size="sm" variant="primary" onClick={() => setIsAuthModalOpen(true)}>
                Sign In / Register
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigate('/')}>
                Go to Home
              </Button>
            </div>
          </div>
        ) : isPortalView ? (
          <PortalShell currentPath={currentPath} onNavigate={navigate}>
            {(currentPath === '/' || currentPath.startsWith('/?')) ? (
              <LandingPage
                onNavigate={navigate}
                onSelectDoctor={handleOpenDoctorProfile}
                onBookDoctor={(doc, tier) => handleInitiateBooking(doc, tier)}
                initialFilter={
                  currentPath.includes('filter=sunday')
                    ? 'sunday'
                    : currentPath.includes('filter=after_hours')
                    ? 'after_hours'
                    : 'all'
                }
              />
            ) : isDoctorBrowseRoute ? (
              currentPath.startsWith('/doctors/') ? (
                <DoctorProfilePage
                  doctorId={activeDoctorId}
                  onBack={() => navigate('/doctors')}
                  onBookSlot={(doc, slot, clinic) => {
                    const tier = slot.tier === 'priority_reserved' ? 'priority_reserved' : 'regular';
                    handleInitiateBooking(doc, tier, slot, clinic);
                  }}
                />
              ) : (
                <DoctorsPage
                  onNavigate={navigate}
                  onSelectDoctor={handleOpenDoctorProfile}
                  onBookDoctor={(doc, tier) => handleInitiateBooking(doc, tier)}
                  initialSpecialty={activeSpecialtySlug !== 'all' ? activeSpecialtySlug : undefined}
                  initialFilter={
                    currentPath.includes('filter=sunday')
                      ? 'sunday'
                      : currentPath.includes('filter=after-hours')
                      ? 'after-hours'
                      : undefined
                  }
                />
              )
            ) : currentPath.startsWith('/patient') && role !== 'patient' ? (
              <div className="max-w-md mx-auto my-12 bg-white rounded-xl border border-slate-200 p-6 text-center space-y-3">
                <Lock className="w-7 h-7 text-amber-600 mx-auto" />
                <p className="text-sm font-bold text-slate-900">Patient Portal Only</p>
                <p className="text-xs text-slate-500">Your account is signed in as {role.replace('_', ' ')}.</p>
                <Button size="sm" variant="primary" onClick={() => handleRolePortalSwitch(role)}>
                  Go to My Dashboard
                </Button>
              </div>
            ) : currentPath.startsWith('/doctor') && role !== 'doctor' ? (
              <div className="max-w-md mx-auto my-12 bg-white rounded-xl border border-slate-200 p-6 text-center space-y-3">
                <Lock className="w-7 h-7 text-amber-600 mx-auto" />
                <p className="text-sm font-bold text-slate-900">Doctor Portal Only</p>
                <p className="text-xs text-slate-500">Your account is signed in as {role.replace('_', ' ')}.</p>
                <Button size="sm" variant="primary" onClick={() => handleRolePortalSwitch(role)}>
                  Go to My Dashboard
                </Button>
              </div>
            ) : currentPath.startsWith('/receptionist') && role !== 'receptionist' ? (
              <div className="max-w-md mx-auto my-12 bg-white rounded-xl border border-slate-200 p-6 text-center space-y-3">
                <Lock className="w-7 h-7 text-amber-600 mx-auto" />
                <p className="text-sm font-bold text-slate-900">Receptionist Portal Only</p>
                <p className="text-xs text-slate-500">Your account is signed in as {role.replace('_', ' ')}.</p>
                <Button size="sm" variant="primary" onClick={() => handleRolePortalSwitch(role)}>
                  Go to My Dashboard
                </Button>
              </div>
            ) : (
              <>
                {role === 'patient' && (
                  currentPath.startsWith('/patient/appointment-detail') ? (
                    <PatientAppointmentDetailPage
                      appointmentId={activeAppointmentId}
                      onBack={() => navigate('/patient')}
                    />
                  ) : currentPath === '/patient/profile' ? (
                    <PatientProfilePage />
                  ) : (
                    <PatientDashboard
                      onSelectAppointment={(id) => {
                        setActiveAppointmentId(id);
                        navigate(`/patient/appointment-detail?id=${encodeURIComponent(id)}`);
                      }}
                      onFindDoctors={() => navigate('/doctors')}
                      onSelectDoctor={handleOpenDoctorProfile}
                    />
                  )
                )}
                {role === 'doctor' && (
                  currentPath === '/doctor/profile' ? (
                    <DoctorPortalProfilePage />
                  ) : currentPath === '/doctor/schedule' ? (
                    <DoctorAvailabilityPage />
                  ) : currentPath === '/doctor/clinics' ? (
                    <DoctorClinicsPage />
                  ) : (
                    <DoctorDashboard onNavigate={navigate} />
                  )
                )}
                {role === 'receptionist' && (
                  currentPath === '/receptionist/profile' ? (
                    <ReceptionistProfilePage />
                  ) : currentPath === '/receptionist/slots' ? (
                    <ReceptionistDashboard section="slots" />
                  ) : currentPath === '/receptionist/schedule' ? (
                    <ReceptionistDashboard section="schedule" />
                  ) : (
                    <ReceptionistDashboard section="queue" />
                  )
                )}
                {(role === 'admin' || role === 'super_admin') && (
                  currentPath === '/admin/users' ? (
                    <AdminDashboard section="users" onNavigate={navigate} />
                  ) : currentPath === '/admin/doctors' ? (
                    <AdminDashboard section="doctors" onNavigate={navigate} />
                  ) : currentPath === '/admin/reports' ? (
                    <AdminDashboard section="reports" onNavigate={navigate} />
                  ) : (
                    <AdminDashboard section="overview" onNavigate={navigate} />
                  )
                )}
              </>
            )}
          </PortalShell>
        ) : (
          <main>
            {(currentPath === '/' || currentPath.startsWith('/?')) && (
              <LandingPage
                onNavigate={navigate}
                onSelectDoctor={handleOpenDoctorProfile}
                onBookDoctor={(doc, tier) => handleInitiateBooking(doc, tier)}
                initialFilter={
                  currentPath.includes('filter=sunday')
                    ? 'sunday'
                    : currentPath.includes('filter=after_hours')
                    ? 'after_hours'
                    : 'all'
                }
              />
            )}
            {(currentPath === '/doctors' || currentPath === '/find-doctors' || currentPath.startsWith('/doctors?')) && (
              <DoctorsPage
                onNavigate={navigate}
                onSelectDoctor={handleOpenDoctorProfile}
                onBookDoctor={(doc, tier) => handleInitiateBooking(doc, tier)}
                initialSpecialty={activeSpecialtySlug !== 'all' ? activeSpecialtySlug : undefined}
                initialFilter={
                  currentPath.includes('filter=sunday')
                    ? 'sunday'
                    : currentPath.includes('filter=after-hours')
                    ? 'after-hours'
                    : undefined
                }
              />
            )}
            {currentPath.startsWith('/doctors/') && (
              <DoctorProfilePage
                doctorId={activeDoctorId}
                onBack={() => navigate('/doctors')}
                onBookSlot={(doc, slot, clinic) => {
                  const tier = slot.tier === 'priority_reserved' ? 'priority_reserved' : 'regular';
                  handleInitiateBooking(doc, tier, slot, clinic);
                }}
              />
            )}
            {currentPath === '/for-doctors' && (
              <ForDoctorsPage
                onNavigate={navigate}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onSuccess={() => handleRolePortalSwitch('doctor')}
              />
            )}
            {currentPath === '/staff-join' && (
              <StaffJoinPage
                onNavigate={navigate}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onSuccess={() => handleRolePortalSwitch('receptionist')}
              />
            )}
            {currentPath.startsWith('/reset-password') && (
              <ResetPasswordView onDone={() => handleRolePortalSwitch(role)} />
            )}
          </main>
        )}
        </Suspense>
      </div>

      {/* Auth Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => {
          setIsAuthModalOpen(false);
          setPendingBooking(null);
        }}
        onSuccess={(authedRole, authedUserId) => {
          if (authedRole === 'patient' && pendingBooking) {
            const next = pendingBooking;
            setPendingBooking(null);
            setRole('patient');
            if (next.slot) {
              setBookingSelection(next);
            } else {
              setActiveDoctorId(next.doctor.doctor_id);
              navigate(`/doctors/${next.doctor.doctor_id}`);
            }
            return;
          }
          setPendingBooking(null);
          handleRolePortalSwitch(authedRole, authedUserId);
        }}
      />

      {/* Phase 4: Production-Grade Database-Driven Booking Engine Modal */}
      {bookingSelection && bookingSelection.slot && user?.id && (
        <BookingEngineModal
          isOpen={true}
          onClose={() => setBookingSelection(null)}
          doctor={bookingSelection.doctor}
          slot={bookingSelection.slot}
          clinic={bookingSelection.clinic || bookingSelection.doctor.clinics[0]}
          patientId={user.id}
          onBookingSuccess={(res) => {
            setActiveAppointmentId(res.appointment_id);
            setBookingSelection(null);
            navigate(`/patient/appointment-detail?id=${encodeURIComponent(res.appointment_id)}`);
          }}
        />
      )}

      {/* Public Footer */}
      {!isPortalView && (
        <footer className="bg-white border-t border-slate-200 py-8 text-xs text-slate-500">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p>© 2026 CareConnect. Verified Healthcare Marketplace.</p>
            <div className="flex items-center gap-4">
              <span>Verified Specialists</span>
              <span>•</span>
              <span>Regular &amp; Priority OPD</span>
              <span>•</span>
              <span>Sunday &amp; Holiday Care</span>
              <span>•</span>
              <span>After-Hours Slots</span>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <ToastProvider>
        <RoleProvider>
          <MainAppContent />
        </RoleProvider>
      </ToastProvider>
    </ThemeProvider>
  );
};

export default App;
