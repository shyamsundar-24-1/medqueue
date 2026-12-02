import React, { useState } from 'react';
import { Stethoscope, LogIn, Sun, Moon, Menu, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { useTheme } from '../../app/ThemeContext';

interface PublicNavbarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenAuth: () => void;
}

export const PublicNavbar: React.FC<PublicNavbarProps> = ({ currentPath, onNavigate, onOpenAuth }) => {
  const { theme, toggleTheme } = useTheme();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const handleNav = (path: string) => {
    setIsMobileMenuOpen(false);
    onNavigate(path);
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
        <div
          onClick={() => handleNav('/')}
          className="flex items-center gap-2.5 cursor-pointer group shrink-0"
        >
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white shadow-sm group-hover:bg-teal-700 transition-colors">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">CareConnect</span>
            </div>
            <p className="text-[10px] text-slate-500 font-medium">Doctor Discovery</p>
          </div>
        </div>

        <p className="hidden lg:inline-flex items-center px-4 py-1.5 rounded-full bg-teal-50 border border-teal-200 text-sm font-semibold text-teal-800 tracking-tight">
          Skip long queues &amp; <span className="text-teal-600 ml-1">book doctors on demand</span>
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="hidden md:flex items-center gap-2">
            <Button
              variant={currentPath === '/for-doctors' ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => handleNav('/for-doctors')}
            >
              For Doctors
            </Button>
            <Button
              variant={currentPath === '/staff-join' ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => handleNav('/staff-join')}
            >
              Staff Join
            </Button>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={onOpenAuth}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span className="sm:hidden">Sign In</span>
            <span className="hidden sm:inline">Sign In / Register</span>
          </Button>

          <button
            type="button"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            className="md:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Compact Mobile Menu */}
      {isMobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-2">
          <Button
            variant={currentPath === '/for-doctors' ? 'secondary' : 'outline'}
            size="sm"
            fullWidth
            onClick={() => handleNav('/for-doctors')}
          >
            For Doctors
          </Button>
          <Button
            variant={currentPath === '/staff-join' ? 'secondary' : 'outline'}
            size="sm"
            fullWidth
            onClick={() => handleNav('/staff-join')}
          >
            Staff Join
          </Button>
        </div>
      )}
    </header>
  );
};
