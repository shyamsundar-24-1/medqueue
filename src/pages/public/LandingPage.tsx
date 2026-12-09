import React, { useState, useEffect } from 'react';
import { searchDoctorsFromDatabase, fetchAllSpecialties, DoctorSearchResult, SpecialtyItem } from '../../services/marketplaceService';
import { DoctorListingCard } from '../../components/domain/DoctorListingCard';
import { TriageNoticeBanner } from '../../components/domain/TriageNoticeBanner';
import { Button } from '../../components/ui/Button';
import {
  ShieldCheck,
  Clock,
  Calendar,
  Search,
  Layers,
  Zap,
  LayoutGrid,
  List
} from 'lucide-react';

interface LandingPageProps {
  onNavigate: (path: string) => void;
  onSelectDoctor: (doctorId: string) => void;
  onBookDoctor: (doctor: DoctorSearchResult, type: 'regular' | 'priority_reserved') => void;
  initialFilter?: 'all' | 'regular' | 'priority' | 'sunday' | 'after_hours';
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate, onSelectDoctor, onBookDoctor, initialFilter }) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('all');
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'regular' | 'priority' | 'sunday' | 'after_hours'>(
    initialFilter && initialFilter !== 'all' ? initialFilter : 'regular'
  );
  const [specialties, setSpecialties] = useState<SpecialtyItem[]>([]);
  const [doctors, setDoctors] = useState<DoctorSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    if (initialFilter) {
      setSelectedFilter(initialFilter === 'all' ? 'regular' : initialFilter);
    }
  }, [initialFilter]);

  useEffect(() => {
    fetchAllSpecialties().then(setSpecialties);
  }, []);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    const timer = setTimeout(() => {
      searchDoctorsFromDatabase({
        searchQuery: searchQuery.trim() || undefined,
        specialtySlug: selectedSpecialty !== 'all' ? selectedSpecialty : undefined,
        category: selectedFilter === 'priority' ? 'priority_reserved' : selectedFilter === 'regular' ? 'regular' : undefined,
        availableSunday: selectedFilter === 'sunday' ? true : undefined,
        availableAfterHours: selectedFilter === 'after_hours' ? true : undefined,
        page: 1,
        pageSize: 12,
      }).then((res) => {
        if (!isMounted) return;
        setDoctors(res.data || []);
        setIsLoading(false);
      });
    }, 250);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [searchQuery, selectedSpecialty, selectedFilter]);

  return (
    <div className="flex flex-col gap-5 pb-12">
      {/* Hero Section */}
      <section className="order-1 bg-gradient-to-b from-teal-50/60 to-white pt-4 pb-5 sm:pt-6 sm:pb-7 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-100 text-teal-800 text-xs font-semibold mb-3 sm:mb-4 border border-teal-200">
              <ShieldCheck className="w-3.5 h-3.5" />
              Healthcare Pilot: Verified Doctors Only
            </div>
            <h1 className="text-2xl sm:text-5xl font-extrabold text-slate-900 tracking-tight leading-tight">
              Book Appointments When You Need Them. <br />
              <span className="text-teal-600">Skip Long Clinic Queues.</span>
            </h1>
            <p className="mt-2.5 sm:mt-4 text-sm sm:text-lg text-slate-600 leading-relaxed">
              Find verified doctors available on Sundays, public holidays, late evenings, and regular off-days — or pay extra for a dedicated Priority appointment to skip the wait.
            </p>

            <div className="mt-4 sm:mt-6 flex flex-wrap gap-3">
              <Button size="lg" variant="primary" onClick={() => onNavigate('/doctors')}>
                <Search className="w-4 h-4" />
                Find Available Doctors
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Differentiator Highlights (below Hero on Desktop, below Doctor List on Mobile) */}
      <section className="order-3 md:order-2 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-4 bg-red-50 rounded-xl border border-red-200 shadow-sm flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-red-900 uppercase tracking-wide">Clinical Triage First</h4>
                <p className="text-xs text-red-800 mt-1">
                  Medical emergencies always override commercial tiers.
                </p>
              </div>
            </div>

            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-sm flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-teal-100 text-teal-800 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Separate Priority Pool</h4>
                <p className="text-xs text-slate-600 mt-1">
                  Cap-managed priority slots.
                </p>
              </div>
            </div>

            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-sm flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Sunday & Holidays</h4>
                <p className="text-xs text-slate-600 mt-1">
                  Dedicated slots when traditional OPDs are closed.
                </p>
              </div>
            </div>

            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-sm flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">After-Hours Slots</h4>
                <p className="text-xs text-slate-600 mt-1">
                  After-Hours consultations.
                </p>
              </div>
            </div>
          </div>
      </section>

      {/* Main Content & Doctor Search (right below Hero on Mobile) */}
      <section className="order-2 md:order-3 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
        <TriageNoticeBanner />

        {/* Filter Controls */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="relative sm:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search doctor name, specialty, clinic, or city..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>
            <select
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
              aria-label="Specialty"
              className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
            >
              <option value="all">All Specialties</option>
              {specialties.map((s) => (
                <option key={s.id} value={s.slug}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-start gap-2 pt-2.5 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mr-1">
              Booking Type:
            </span>
            <button
              onClick={() => setSelectedFilter('regular')}
              className={`text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${selectedFilter === 'regular'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
            >
              Regular Booking
            </button>
            <button
              onClick={() => setSelectedFilter('priority')}
              className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${selectedFilter === 'priority'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Priority Only
            </button>
            <button
              onClick={() => setSelectedFilter('sunday')}
              className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${selectedFilter === 'sunday'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Sunday &amp; Holiday
            </button>
            <button
              onClick={() => setSelectedFilter('after_hours')}
              className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${selectedFilter === 'after_hours'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
            >
              <Clock className="w-3.5 h-3.5" />
              After-Hours
            </button>
          </div>
        </div>

        {/* Doctor Grid / List */}
        <div>
          <div className="flex items-center justify-between mb-3 gap-2">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Available Verified Specialists</h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-full border border-teal-200">
                {isLoading ? 'Loading...' : `${doctors.length} Doctors Available`}
              </span>
              <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  title="Grid View"
                  aria-label="Grid View"
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === 'grid' ? 'bg-teal-600 text-white' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  title="List View"
                  aria-label="List View"
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === 'list' ? 'bg-teal-600 text-white' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-white p-4 rounded-xl border border-slate-200 h-36 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4' : 'flex flex-col gap-3'}>
              {doctors.map((doctor) => (
                <DoctorListingCard
                  key={doctor.doctor_id}
                  doctor={doctor}
                  activeFilter={selectedFilter}
                  viewMode={viewMode}
                  onViewProfile={onSelectDoctor}
                  onBook={onBookDoctor}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
