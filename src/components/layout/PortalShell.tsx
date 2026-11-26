import React from 'react';
import { useRole } from '../../app/RoleContext';
import { UserRole } from '../../types/healthcare';
import { 
  LayoutDashboard, 
  Users, 
  CalendarClock, 
  Building2, 
  UserCheck, 
  ShieldAlert, 
  Sliders, 
  ArrowLeft,
  HeartPulse,
  LogOut
} from 'lucide-react';
import { TriageNoticeBanner } from '../domain/TriageNoticeBanner';

interface PortalShellProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export const PortalShell: React.FC<PortalShellProps> = ({ currentPath, onNavigate, children }) => {
  const { role, setRole, user, signOut } = useRole();

  const getRoleNavItems = (currentRole: UserRole) => {
    switch (currentRole) {
      case 'patient':
        return [
          { label: 'My Appointments', path: '/patient', icon: CalendarClock },
          { label: 'Find a Doctor', path: '/doctors', icon: HeartPulse },
        ];
      case 'doctor':
        return [
          { label: 'Dashboard', path: '/doctor', icon: LayoutDashboard },
          { label: 'Availability & Priority Slots', path: '/doctor/schedule', icon: Sliders },
          { label: 'My Profile', path: '/doctor/profile', icon: Users },
        ];
      default:
        return [
          { label: 'Public Home', path: '/', icon: LayoutDashboard },
          { label: 'Find Doctors', path: '/doctors', icon: HeartPulse },
        ];
    }
  };

  const navItems = getRoleNavItems(role);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-slate-900 text-white shrink-0 flex flex-col">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-500 text-slate-950 font-bold flex items-center justify-center">
              CC
            </div>
            <div>
              <p className="font-semibold text-sm">CareConnect</p>
              <p className="text-[11px] text-teal-400 capitalize font-medium">{role.replace('_', ' ')} workspace</p>
            </div>
          </div>
          <button 
            onClick={() => onNavigate('/')} 
            title="Back to Public Landing"
            className="text-slate-400 hover:text-white p-1"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        <nav className="p-3 flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentPath === item.path;
            return (
              <button
                key={item.path}
                onClick={() => onNavigate(item.path)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left ${
                  isActive
                    ? 'bg-teal-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2">
          <button
            onClick={() => onNavigate('/doctors')}
            className="w-full flex items-center gap-2 text-xs text-teal-300 hover:text-teal-100 py-1.5 transition-colors"
          >
            <HeartPulse className="w-4 h-4" />
            Browse Doctors Marketplace
          </button>
          <button
            onClick={async () => {
              if (user) {
                await signOut();
              } else {
                setRole('guest');
              }
              onNavigate('/');
            }}
            className="w-full flex items-center gap-2 text-xs text-rose-300 hover:text-rose-100 py-1.5 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            {user ? 'Sign Out' : 'Switch to Public Guest View'}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between">
          <div>
            <h1 className="text-base font-bold text-slate-900 capitalize">
              {role.replace('_', ' ')} Workspace
            </h1>
            <p className="text-xs text-slate-500 capitalize">
              CareConnect / {role.replace('_', ' ')}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="hidden sm:inline-flex items-center px-2 py-1 bg-teal-50 text-teal-800 rounded border border-teal-200 font-medium">
              ● Indore Server
            </span>
            {user && (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
                <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-800 font-bold flex items-center justify-center uppercase">
                  {(user.user_metadata?.first_name?.[0] || user.email?.[0] || 'U') +
                    (user.user_metadata?.last_name?.[0] || '')}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="font-semibold text-slate-900 leading-tight">
                    {user.user_metadata?.first_name
                      ? `${user.user_metadata.first_name} ${user.user_metadata.last_name || ''}`.trim()
                      : user.email}
                  </p>
                  <p className="text-[10px] text-slate-500 capitalize">{role.replace('_', ' ')}</p>
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8 flex-1 overflow-y-auto space-y-6">
          <TriageNoticeBanner compact />
          {children}
        </main>
      </div>
    </div>
  );
};
