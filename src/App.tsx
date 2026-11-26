import React, { useState, Suspense, lazy } from 'react';
import { RoleProvider, useRole } from './app/RoleContext';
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

const DoctorProfilePage = lazy(() => import('./pages/public/DoctorProfilePage').then(m => ({ default: m.DoctorProfilePage })));
const PatientDashboard = lazy(() => import('./pages/patient/PatientDashboard').then(m => ({ default: m.PatientDashboard })));
const PatientAppointmentDetailPage = lazy(() => import('./pages/patient/PatientAppointmentDetailPage').then(m => ({ default: m.PatientAppointmentDetailPage })));
const DoctorDashboard = lazy(() => import('./pages/doctor/DoctorDashboard').then(m => ({ default: m.DoctorDashboard })));
const DoctorPortalProfilePage = lazy(() => import('./pages/doctor/DoctorProfilePage').then(m => ({ default: m.DoctorProfilePage })));
const DoctorAvailabilityPage = lazy(() => import('./pages/doctor/DoctorAvailabilityPage').then(m => ({ default: m.DoctorAvailabilityPage })));

const RouteFallback: React.FC = () => (
  <div className="py-16 text-center text-xs text-slate-500">
    <Loader2 className="w-6 h-6 animate-spin text-teal-600 mx-auto mb-2" />
    Loading view...
  </div>
);

const MainAppContent: React.FC = () => {
  const { role, setRole, user } = useRole();
  const [currentPath, setCurrentPath] = useState<string>('/');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  
  // Selected entities for detail routes
  const [activeDoctorId, setActiveDoctorId] = useState<string>('d1111111-1111-1111-1111-111111111111');
  const [activeSpecialtySlug] = useState<string>('all');
  const [activeAppointmentId, setActiveAppointmentId] = useState<string>('');

  // Booking modal state
  const [bookingSelection, setBookingSelection] = useState<{
    doctor: DoctorSearchResult;
    tier: 'regular' | 'priority_reserved';
    slot?: any;
    clinic?: any;
  } | null>(null);

  const handleRolePortalSwitch = (selectedRole: UserRole) => {
    setRole(selectedRole);
    if (selectedRole === 'doctor') {
      setCurrentPath('/doctor');
    } else if (selectedRole === 'patient') {
      setCurrentPath('/patient');
    } else {
      setCurrentPath('/');
    }
  };

  const handleOpenDoctorProfile = (doctorId: string) => {
    setActiveDoctorId(doctorId);
    setCurrentPath(`/doctors/${doctorId}`);
  };

  const handleInitiateBooking = (doctor: DoctorSearchResult, tier: 'regular' | 'priority_reserved', slot?: any, clinic?: any) => {
    // Section 3 Requirement: Guests must authenticate before initiating booking
    if (!user && role === 'guest') {
      setIsAuthModalOpen(true);
      return;
    }

    if (!slot) {
      // Direct user to doctor profile to select specific date & slot
      setActiveDoctorId(doctor.doctor_id);
      setCurrentPath(`/doctors/${doctor.doctor_id}`);
      return;
    }

    setBookingSelection({ doctor, tier, slot, clinic });
  };

  // Check if we are inside a protected portal route
  const isPortalView =
    currentPath === '/patient' ||
    currentPath.startsWith('/patient/') ||
    currentPath === '/doctor' ||
    currentPath.startsWith('/doctor/');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      {!isPortalView && (
        <PublicNavbar
          currentPath={currentPath}
          onNavigate={(path) => {
            if (path === '/portal') {
              if (!user || role === 'guest') {
                setIsAuthModalOpen(true);
              } else {
                handleRolePortalSwitch(role);
              }
            } else {
              setCurrentPath(path);
            }
          }}
          onOpenAuth={() => setIsAuthModalOpen(true)}
        />
      )}

      {/* Main View Router */}
      <div className="flex-1">
        <Suspense fallback={<RouteFallback />}>
        {isPortalView ? (
          <PortalShell currentPath={currentPath} onNavigate={setCurrentPath}>
            {role === 'patient' && (
              currentPath === '/patient/appointment-detail' ? (
                <PatientAppointmentDetailPage
                  appointmentId={activeAppointmentId}
                  onBack={() => setCurrentPath('/patient')}
                />
              ) : (
                <PatientDashboard
                  onSelectAppointment={(id) => {
                    setActiveAppointmentId(id);
                    setCurrentPath('/patient/appointment-detail');
                  }}
                  onFindDoctors={() => setCurrentPath('/doctors')}
                  onSelectDoctor={handleOpenDoctorProfile}
                />
              )
            )}
            {role === 'doctor' && (
              currentPath === '/doctor/profile' ? (
                <DoctorPortalProfilePage />
              ) : currentPath === '/doctor/schedule' ? (
                <DoctorAvailabilityPage />
              ) : (
                <DoctorDashboard onNavigate={setCurrentPath} />
              )
            )}
            {role === 'guest' && (
              <div className="text-center py-12 bg-white rounded-xl border p-8 max-w-lg mx-auto my-8 space-y-3">
                <Lock className="w-8 h-8 text-teal-600 mx-auto" />
                <p className="text-base font-bold text-slate-800">Protected Patient Portal Route</p>
                <p className="text-xs text-slate-500">
                  You must be authenticated with an active session to access private appointment slips, medical summaries, and live queue tokens.
                </p>
                <div className="mt-4 flex justify-center gap-3">
                  <Button size="sm" variant="primary" onClick={() => setIsAuthModalOpen(true)}>
                    Sign In / Register
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setCurrentPath('/doctors')}>
                    Browse Doctors
                  </Button>
                </div>
              </div>
            )}
          </PortalShell>
        ) : (
          <main>
            {currentPath === '/' && (
              <LandingPage
                onNavigate={setCurrentPath}
                onSelectDoctor={handleOpenDoctorProfile}
                onBookDoctor={(doc, tier) => handleInitiateBooking(doc, tier)}
              />
            )}
            {(currentPath === '/doctors' || currentPath === '/find-doctors' || currentPath.startsWith('/doctors?')) && (
              <DoctorsPage
                onNavigate={setCurrentPath}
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
                onBack={() => setCurrentPath('/doctors')}
                onNavigateToClinic={() => setCurrentPath('/doctors')}
                onBookSlot={(doc, slot, clinic) => {
                  const tier = slot.tier === 'priority_reserved' ? 'priority_reserved' : 'regular';
                  handleInitiateBooking(doc, tier, slot, clinic);
                }}
              />
            )}
          </main>
        )}
        </Suspense>
      </div>

      {/* Auth Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onSuccess={(authedRole) => {
          handleRolePortalSwitch(authedRole);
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
            setCurrentPath('/patient/appointment-detail');
          }}
        />
      )}

      {/* Public Footer */}
      {!isPortalView && (
        <footer className="bg-white border-t border-slate-200 py-8 text-xs text-slate-500">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p>© 2026 CareConnect Indore. Verified Healthcare Marketplace Pilot.</p>
            <div className="flex items-center gap-4">
              <span>Vijay Nagar</span>
              <span>•</span>
              <span>Palasia</span>
              <span>•</span>
              <span>Bhawarkuan</span>
              <span>•</span>
              <span>Sapna Sangeeta</span>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <RoleProvider>
      <MainAppContent />
    </RoleProvider>
  );
};

export default App;
