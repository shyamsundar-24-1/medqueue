import React, { useState, useEffect } from 'react';
import { 
  searchDoctorsFromDatabase, 
  DoctorSearchResult, 
  fetchAllSpecialties, 
  SpecialtyItem 
} from '../../services/marketplaceService';
import { INDORE_LOCALITIES } from '../../constants/indoreLocalities';
import { DoctorListingCard } from '../../components/domain/DoctorListingCard';
import { TriageNoticeBanner } from '../../components/domain/TriageNoticeBanner';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { 
  Search, 
  Filter, 
  MapPin, 
  Calendar, 
  Clock, 
  RotateCcw, 
  SlidersHorizontal,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  AlertCircle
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
  const [selectedLocality, setSelectedLocality] = useState('all');
  const [availableSunday, setAvailableSunday] = useState(initialFilter === 'sunday');
  const [availableAfterHours, setAvailableAfterHours] = useState(initialFilter === 'after-hours');
  const [minExperience, setMinExperience] = useState<number | undefined>(undefined);
  const [maxFee, setMaxFee] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const pageSize = 6;

  // Data states
  const [doctors, setDoctors] = useState<DoctorSearchResult[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [specialties, setSpecialties] = useState<SpecialtyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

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
      locality: selectedLocality,
      availableSunday: availableSunday || undefined,
      availableAfterHours: availableAfterHours || undefined,
      minExperience,
      maxFeePaise: maxFee ? maxFee * 100 : undefined,
      page,
      pageSize,
    })
      .then(res => {
        if (!isMounted) return;
        setDoctors(res.data);
        setTotalCount(res.total);
        setIsLoading(false);
      })
      .catch(err => {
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
    selectedLocality,
    availableSunday,
    availableAfterHours,
    minExperience,
    maxFee,
    page,
  ]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedSpecialty('all');
    setSelectedLocality('all');
    setAvailableSunday(false);
    setAvailableAfterHours(false);
    setMinExperience(undefined);
    setMaxFee(undefined);
    setPage(1);
  };

  const totalPages = Math.ceil(totalCount / pageSize) || 1;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header and Title */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Badge variant="teal" size="sm">
            <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
            Verified Indore Doctor Directory
          </Badge>
          <span className="text-xs text-slate-500">Asia/Kolkata Timestamps</span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
          Find & Book Verified Specialists in Indore
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl">
          Search qualified practitioners across Vijay Nagar, Palasia, Bhawarkuan, and Sapna Sangeeta. Compare real-time regular tokens with dedicated priority slots.
        </p>
      </div>

      <TriageNoticeBanner compact />

      {/* Main Layout: Filters sidebar + Results Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Filter Sidebar (Desktop) */}
        <aside className="hidden lg:block bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-5 sticky top-20">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <Filter className="w-4 h-4 text-teal-600" />
              Filter Doctors
            </h3>
            <button
              onClick={handleResetFilters}
              className="text-xs text-slate-500 hover:text-teal-700 flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>

          {/* Specialty Dropdown */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">Medical Specialty</label>
            <select
              value={selectedSpecialty}
              onChange={(e) => { setSelectedSpecialty(e.target.value); setPage(1); }}
              className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
            >
              <option value="all">All Specialties</option>
              {specialties.map(s => (
                <option key={s.id} value={s.slug}>{s.name}</option>
              ))}
            </select>
          </div>

          {/* Indore Locality Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">Indore Locality</label>
            <select
              value={selectedLocality}
              onChange={(e) => { setSelectedLocality(e.target.value); setPage(1); }}
              className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
            >
              <option value="all">All Indore Localities</option>
              {INDORE_LOCALITIES.map(loc => (
                <option key={loc.id} value={loc.name}>{loc.name}</option>
              ))}
            </select>
          </div>

          {/* Availability Flags */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="text-xs font-semibold text-slate-700 block">Availability Filters</label>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={availableSunday}
                onChange={(e) => { setAvailableSunday(e.target.checked); setPage(1); }}
                className="rounded text-teal-600 focus:ring-teal-500"
              />
              <Calendar className="w-3.5 h-3.5 text-teal-600" />
              <span>Sunday / Holiday Care</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={availableAfterHours}
                onChange={(e) => { setAvailableAfterHours(e.target.checked); setPage(1); }}
                className="rounded text-teal-600 focus:ring-teal-500"
              />
              <Clock className="w-3.5 h-3.5 text-indigo-600" />
              <span>Evening / After-Hours (7 PM+)</span>
            </label>
          </div>

          {/* Minimum Experience */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-slate-700">Min. Experience:</span>
              <span className="text-teal-700 font-bold">{minExperience ? `${minExperience}+ years` : 'Any'}</span>
            </div>
            <select
              value={minExperience || ''}
              onChange={(e) => { setMinExperience(e.target.value ? Number(e.target.value) : undefined); setPage(1); }}
              className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
            >
              <option value="">Any Experience</option>
              <option value="5">5+ Years</option>
              <option value="10">10+ Years</option>
              <option value="15">15+ Years</option>
            </select>
          </div>

          {/* Maximum Fee */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-slate-700">Max Regular Fee:</span>
              <span className="text-teal-700 font-bold">{maxFee ? `₹${maxFee}` : 'Any'}</span>
            </div>
            <select
              value={maxFee || ''}
              onChange={(e) => { setMaxFee(e.target.value ? Number(e.target.value) : undefined); setPage(1); }}
              className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
            >
              <option value="">No Maximum</option>
              <option value="600">Up to ₹600</option>
              <option value="800">Up to ₹800</option>
              <option value="1000">Up to ₹1,000</option>
              <option value="1500">Up to ₹1,500</option>
            </select>
          </div>
        </aside>

        {/* Results Stream */}
        <div className="lg:col-span-3 space-y-4">
          {/* Top Search Bar & Mobile filter trigger */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by doctor name, specialty, clinic, or Indore area..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowMobileFilters(!showMobileFilters)}
              className="lg:hidden flex items-center gap-1.5 text-xs"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
            </Button>
          </div>

          {/* Active Filter Pills */}
          <div className="flex items-center justify-between text-xs text-slate-500 flex-wrap gap-2">
            <div>
              {isLoading ? (
                <span>Searching verified Indore practitioners...</span>
              ) : (
                <span>
                  Found <strong className="text-slate-900">{totalCount}</strong> verified doctors in Indore
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {selectedSpecialty !== 'all' && (
                <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-medium flex items-center gap-1">
                  Specialty: {selectedSpecialty}
                  <button onClick={() => setSelectedSpecialty('all')} className="hover:text-red-600">×</button>
                </span>
              )}
              {selectedLocality !== 'all' && (
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 text-[11px] font-medium flex items-center gap-1">
                  Area: {selectedLocality}
                  <button onClick={() => setSelectedLocality('all')} className="hover:text-red-600">×</button>
                </span>
              )}
              {availableSunday && (
                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium flex items-center gap-1">
                  Sunday Available
                  <button onClick={() => setAvailableSunday(false)} className="hover:text-red-600">×</button>
                </span>
              )}
            </div>
          </div>

          {/* Mobile Filter Drawer */}
          {showMobileFilters && (
            <div className="lg:hidden bg-white p-4 rounded-xl border border-slate-200 shadow-md space-y-4 animate-in fade-in">
              <div className="flex justify-between items-center border-b pb-2">
                <h4 className="font-bold text-sm text-slate-900">Mobile Filter Controls</h4>
                <button onClick={() => setShowMobileFilters(false)} className="text-xs text-slate-500 font-bold">Close</button>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Specialty</label>
                <select
                  value={selectedSpecialty}
                  onChange={(e) => { setSelectedSpecialty(e.target.value); setPage(1); }}
                  className="w-full border rounded-lg p-2 text-xs"
                >
                  <option value="all">All Specialties</option>
                  {specialties.map(s => <option key={s.id} value={s.slug}>{s.name}</option>)}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Locality</label>
                <select
                  value={selectedLocality}
                  onChange={(e) => { setSelectedLocality(e.target.value); setPage(1); }}
                  className="w-full border rounded-lg p-2 text-xs"
                >
                  <option value="all">All Indore Localities</option>
                  {INDORE_LOCALITIES.map(loc => <option key={loc.id} value={loc.name}>{loc.name}</option>)}
                </select>
              </div>

              <div className="pt-2 flex gap-2">
                <Button variant="primary" size="sm" fullWidth onClick={() => setShowMobileFilters(false)}>
                  Apply Filters
                </Button>
                <Button variant="outline" size="sm" onClick={handleResetFilters}>
                  Reset
                </Button>
              </div>
            </div>
          )}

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
                No doctors matched your filter criteria in Indore. Try resetting your locality, fee, or specialty filters.
              </p>
              <Button variant="outline" size="sm" onClick={handleResetFilters} className="mt-2">
                Clear All Filters
              </Button>
            </div>
          )}

          {/* Doctor Cards Grid */}
          {!isLoading && doctors.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {doctors.map(doctor => (
                <DoctorListingCard
                  key={doctor.doctor_id}
                  doctor={doctor}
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
    </div>
  );
};
