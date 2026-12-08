import React, { useState, useRef, useEffect } from 'react';
import { useRole } from '../../app/RoleContext';
import { useTheme } from '../../app/ThemeContext';
import { UserRole } from '../../types/healthcare';
import {
  Home,
  LayoutDashboard,
  User,
  CalendarClock,
  Sliders,
  HeartPulse,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  Users,
  BarChart3,
  Building2,
} from 'lucide-react';

interface PortalShellProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export const PortalShell: React.FC<PortalShellProps> = ({ currentPath, onNavigate, children }) => {
  const { role, setRole, user, signOut } = useRole();
  const { theme, toggleTheme } = useTheme();
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState<boolean>(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    if (isUserMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isUserMenuOpen]);

  const getRoleNavItems = (currentRole: UserRole) => {
    switch (currentRole) {
      case 'patient':
        return [
          { label: 'Home', path: '/', icon: Home },
          { label: 'My Appointments', path: '/patient', icon: CalendarClock },
          { label: 'Find a Doctor', path: '/doctors', icon: HeartPulse },
        ];
      case 'doctor':
        return [
          { label: 'Dashboard', path: '/doctor', icon: LayoutDashboard },
          { label: 'Availability & Priority Slots', path: '/doctor/schedule', icon: Sliders },
          { label: 'My Clinic', path: '/doctor/clinics', icon: Building2 },
        ];
      case 'receptionist':
        return [
          { label: 'Live Queue & Bookings', path: '/receptionist', icon: CalendarClock },
          { label: 'Slots & Capacity', path: '/receptionist/slots', icon: Sliders },
          { label: 'Doctor Info & Schedule', path: '/receptionist/schedule', icon: HeartPulse },
        ];
      case 'admin':
      case 'super_admin':
        return [
          { label: 'Overview & Approvals', path: '/admin', icon: LayoutDashboard },
          { label: 'Users & Staff', path: '/admin/users', icon: Users },
          { label: 'Doctors & Clinics', path: '/admin/doctors', icon: HeartPulse },
          { label: 'Reports', path: '/admin/reports', icon: BarChart3 },
        ];
      default:
        return [
          { label: 'Home', path: '/', icon: Home },
          { label: 'Find Doctors', path: '/doctors', icon: HeartPulse },
        ];
    }
  };

  const navItems = getRoleNavItems(role);
  const profilePath =
    role === 'doctor'
      ? '/doctor/profile'
      : role === 'receptionist'
      ? '/receptionist/profile'
      : '/patient/profile';

  const handleNavClick = (path: string) => {
    onNavigate(path);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  };

  return (
    <div className="h-screen h-dvh overflow-hidden bg-slate-50 flex relative">
      {/* Mobile backdrop when drawer is open */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 bg-slate-900/50 z-30 md:hidden"
        />
      )}

      {/* Collapsible Sidebar (kept inside 100vh window height) */}
      {isSidebarOpen && (
        <aside className="fixed inset-y-0 left-0 z-40 w-60 h-full bg-slate-900 text-white shrink-0 flex flex-col md:static">
          <div className="px-3 py-2.5 border-b border-slate-800 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-teal-500 text-slate-950 font-bold text-xs flex items-center justify-center">
                CC
              </div>
              <div>
                <p className="font-semibold text-sm leading-tight">CareConnect</p>
                <p className="text-[11px] text-teal-400 capitalize font-medium">{role.replace('_', ' ')} workspace</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsSidebarOpen(false)}
              title="Close Menu"
              className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-2 flex-1 overflow-y-auto space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                currentPath === item.path ||
                (item.path === '/doctors' && currentPath.startsWith('/doctors'));
              return (
                <button
                  key={item.path}
                  onClick={() => handleNavClick(item.path)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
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

          {/* Bottom Menu: My Profile & Sign Out (pinned inside viewport height) */}
          <div className="p-2 border-t border-slate-800 space-y-0.5 shrink-0">
            {(role === 'patient' || role === 'doctor' || role === 'receptionist') && (
              <button
                onClick={() => handleNavClick(profilePath)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                  currentPath === profilePath
                    ? 'bg-teal-600 text-white font-semibold'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <User className="w-4 h-4" />
                My Profile
              </button>
            )}
            <button
              onClick={async () => {
                if (user) {
                  await signOut();
                } else {
                  setRole('guest');
                }
                onNavigate('/');
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-300 hover:bg-slate-800 hover:text-rose-100 transition-colors text-left"
            >
              <LogOut className="w-4 h-4" />
              {user ? 'Sign Out' : 'Exit'}
            </button>
          </div>
        </aside>
      )}

      {/* Main Content Area (constrained to window height) */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <header className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            {!isSidebarOpen && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Open menu"
                className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}
            <div>
              <h1 className="text-base font-bold text-slate-900 capitalize">
                {role.replace('_', ' ')} Workspace
              </h1>
              <p className="text-xs text-slate-500 capitalize">
                CareConnect / {role.replace('_', ' ')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            {user && (
              <div className="relative" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsUserMenuOpen((prev) => !prev)}
                  title="Account Menu"
                  className="flex items-center gap-2 pl-2 border-l border-slate-200 hover:bg-slate-50 rounded-lg px-2 py-1 transition-colors cursor-pointer"
                >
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
                </button>

                {isUserMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl border border-slate-200 shadow-lg py-2 z-50">
                    <div className="px-3.5 py-2 border-b border-slate-100">
                      <p className="font-bold text-slate-900 text-xs truncate">
                        {user.user_metadata?.first_name
                          ? `${user.user_metadata.first_name} ${user.user_metadata.last_name || ''}`.trim()
                          : user.email}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          onNavigate(profilePath);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors text-left cursor-pointer"
                      >
                        <User className="w-4 h-4 text-teal-600" />
                        My Profile
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setIsUserMenuOpen(false);
                          await signOut();
                          onNavigate('/');
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors text-left cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="p-4 flex-1 overflow-y-auto space-y-4">
          {children}
        </main>
      </div>
    </div>
  );
};
