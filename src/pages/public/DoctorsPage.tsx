import React, { useState, useEffect } from 'react';
import {
  searchDoctorsFromDatabase,
  DoctorSearchResult,
  fetchAllSpecialties,
  SpecialtyItem
} from '../../services/marketplaceService';
import { DoctorListingCard } from '../../components/domain/DoctorListingCard';
import { Button } from '../../components/ui/Button';
import {
  Search,
  Calendar,
  Clock,
  Zap,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  LayoutGrid,
  List
} from 'lucide-react';

interface DoctorsPageProps {
  onNavigate: (path: string) => void;
  onSelectDoctor: (doctorId: string) => void;
  onBookDoctor: (doctor: DoctorSearchResult, tier: 'regular' | 'priority_reserved') => void;
  initialSpecialty?: string;
  initialFilter?: 'sunday' | 'after-hours';
}

export const DoctorsPage: React.FC<DoctorsPageProps> = ({
  onNavigate,
  onSelectDoctor,
  onBookDoctor,
  initialSpecialty,
  initialFilter,
}) => {
  // Search and Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState(initialSpecialty || 'all');
  const [selectedFilter, setSelectedFilter] = useState<'regular' | 'priority' | 'sunday' | 'after_hours'>(
    initialFilter === 'sunday' ? 'sunday' : initialFilter === 'after-hours' ? 'after_hours' : 'regular'
  );
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const pageSize = 6;

  // Data states
  const [doctors, setDoctors] = useState<DoctorSearchResult[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [specialties, setSpecialties] = useState<SpecialtyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sync filters when navigating between /doctors, /doctors?filter=sunday, /doctors?filter=after-hours
  useEffect(() => {
    setSelectedFilter(
      initialFilter === 'sunday' ? 'sunday' : initialFilter === 'after-hours' ? 'after_hours' : 'regular'
    );
    if (initialSpecialty) setSelectedSpecialty(initialSpecialty);
    setPage(1);
  }, [initialFilter, initialSpecialty]);

  // Debounce search query
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setPage(1);
    }, 350);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Load specialties catalog once
  useEffect(() => {
    fetchAllSpecialties().then(res => setSpecialties(res));
  }, []);

  // Fetch doctors whenever filters change
  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setErrorMessage(null);

    searchDoctorsFromDatabase({
      searchQuery: debouncedQuery,
      specialtySlug: selectedSpecialty,
      category: selectedFilter === 'priority' ? 'priority_reserved' : selectedFilter === 'regular' ? 'regular' : undefined,
      availableSunday: selectedFilter === 'sunday' ? true : undefined,
      availableAfterHours: selectedFilter === 'after_hours' ? true : undefined,
      page,
      pageSize,
    })
      .then(res => {
        if (!isMounted) return;
        setDoctors(res.data);
        setTotalCount(res.total);
        setIsLoading(false);
      })
      .catch(() => {
        if (!isMounted) return;
        setErrorMessage('Unable to query doctors from database. Please check your connection.');
        setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [
    debouncedQuery,
    selectedSpecialty,
    selectedFilter,
    page,
  ]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedSpecialty('all');
    setSelectedFilter('regular');
    setPage(1);
  };

  const totalPages = Math.ceil(totalCount / pageSize) || 1;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
      {/* Header and Title */}
      <div>
        <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
          Find & Book Verified Specialists Doctors
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl">
          Search qualified practitioners across India. Book prority appointment & skip long clinic queues.
        </p>
      </div>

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
            onChange={(e) => { setSelectedSpecialty(e.target.value); setPage(1); }}
            aria-label="Medical Specialty"
            className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
          >
            <option value="all">All Specialties</option>
            {specialties.map(s => (
              <option key={s.id} value={s.slug}>{s.name}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-start gap-2 pt-2.5 border-t border-slate-100">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mr-1">
            Booking Type:
          </span>
          <button
            onClick={() => { setSelectedFilter('regular'); setPage(1); }}
            className={`text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
              selectedFilter === 'regular'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Regular Booking
          </button>
          <button
            onClick={() => { setSelectedFilter('priority'); setPage(1); }}
            className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
              selectedFilter === 'priority'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            Priority Only
          </button>
          <button
            onClick={() => { setSelectedFilter('sunday'); setPage(1); }}
            className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
              selectedFilter === 'sunday'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Sunday &amp; Holiday
          </button>
          <button
            onClick={() => { setSelectedFilter('after_hours'); setPage(1); }}
            className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
              selectedFilter === 'after_hours'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            After-Hours
          </button>
        </div>
      </div>

      {/* Results Stream */}
      <div className="space-y-4">
        {/* Active Filter Pills */}
        <div className="flex items-center justify-between text-xs text-slate-500 flex-wrap gap-2">
          <div>
            {isLoading ? (
              <span>Searching verified practitioners...</span>
            ) : (
              <span>
                Found <strong className="text-slate-900">{totalCount}</strong> verified doctors
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {selectedSpecialty !== 'all' && (
              <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-medium flex items-center gap-1">
                Specialty: {selectedSpecialty}
                <button onClick={() => setSelectedSpecialty('all')} className="hover:text-red-600">×</button>
              </span>
            )}
            {selectedFilter === 'priority' && (
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-medium flex items-center gap-1">
                Priority Only
                <button onClick={() => setSelectedFilter('regular')} className="hover:text-red-600">×</button>
              </span>
            )}
            {selectedFilter === 'sunday' && (
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium flex items-center gap-1">
                Sunday &amp; Holiday
                <button onClick={() => setSelectedFilter('regular')} className="hover:text-red-600">×</button>
              </span>
            )}
            {selectedFilter === 'after_hours' && (
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-medium flex items-center gap-1">
                After-Hours
                <button onClick={() => setSelectedFilter('regular')} className="hover:text-red-600">×</button>
              </span>
            )}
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

        {/* Error Message */}
        {errorMessage && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Loading Skeletons */}
        {isLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map(idx => (
              <div key={idx} className="bg-white p-5 rounded-xl border border-slate-200 animate-pulse space-y-4">
                <div className="flex gap-4">
                  <div className="w-16 h-16 bg-slate-200 rounded-xl shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-slate-200 rounded w-3/4" />
                    <div className="h-3 bg-slate-200 rounded w-1/2" />
                    <div className="h-3 bg-slate-200 rounded w-1/3" />
                  </div>
                </div>
                <div className="h-10 bg-slate-100 rounded-lg" />
                <div className="h-8 bg-slate-200 rounded-lg" />
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && doctors.length === 0 && (
          <div className="bg-white p-12 rounded-xl border border-slate-200 text-center space-y-3">
            <Search className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">No Verified Doctors Found</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              No doctors matched your filter criteria. Try resetting your locality, fee, or specialty filters.
            </p>
            <Button variant="outline" size="sm" onClick={handleResetFilters} className="mt-2">
              Clear All Filters
            </Button>
          </div>
        )}

        {/* Doctor Cards Grid / List */}
        {!isLoading && doctors.length > 0 && (
          <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4' : 'flex flex-col gap-3'}>
            {doctors.map(doctor => (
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

        {/* Pagination Controls */}
        {totalPages > 1 && (
          <div className="pt-4 flex items-center justify-between border-t border-slate-200 text-xs">
            <span className="text-slate-500">
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
