import React from 'react';
import { Stethoscope, Calendar, Clock, Search, User, LogIn, LogOut } from 'lucide-react';
import { Button } from '../ui/Button';
import { useAuth } from '../../app/RoleContext';

interface PublicNavbarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenAuth: () => void;
}

export const PublicNavbar: React.FC<PublicNavbarProps> = ({ currentPath, onNavigate, onOpenAuth }) => {
  const { user, role, signOut } = useAuth();

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div 
          onClick={() => onNavigate('/')} 
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white shadow-sm group-hover:bg-teal-700 transition-colors">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xl font-bold text-slate-900 tracking-tight">CareConnect</span>
              <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">
                Indore
              </span>
            </div>
            <p className="text-[10px] text-slate-500 font-medium">Doctor Discovery & Queue Marketplace</p>
          </div>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button 
            onClick={() => onNavigate('/doctors')} 
            className={`hover:text-teal-600 transition-colors ${currentPath === '/doctors' ? 'text-teal-600 font-semibold' : ''}`}
          >
            Find Doctors
          </button>
          <button 
            onClick={() => onNavigate('/doctors?filter=sunday')} 
            className="flex items-center gap-1.5 hover:text-teal-600 transition-colors"
          >
            <Calendar className="w-3.5 h-3.5 text-teal-600" />
            Sunday / Holiday Care
          </button>
          <button 
            onClick={() => onNavigate('/doctors?filter=after-hours')} 
            className="flex items-center gap-1.5 hover:text-teal-600 transition-colors"
          >
            <Clock className="w-3.5 h-3.5 text-indigo-600" />
            Late Evenings
          </button>
        </nav>

        <div className="flex items-center gap-3">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => onNavigate('/doctors')}
            className="hidden sm:inline-flex"
          >
            <Search className="w-3.5 h-3.5" />
            Search Specialists
          </Button>

          {user ? (
            <div className="flex items-center gap-2">
              <Button 
                variant="primary" 
                size="sm" 
                onClick={() => onNavigate('/portal')}
              >
                <User className="w-3.5 h-3.5" />
                My Portal ({role.replace('_', ' ')})
              </Button>
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => signOut()}
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
              </Button>
            </div>
          ) : (
            <Button 
              variant="primary" 
              size="sm" 
              onClick={onOpenAuth}
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In / Register
            </Button>
          )}
        </div>
      </div>
    </header>
  );
};
