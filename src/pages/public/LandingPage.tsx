import React, { useState, useEffect } from 'react';
import { INDORE_LOCALITIES } from '../../constants/indoreLocalities';
import { searchDoctorsFromDatabase, DoctorSearchResult } from '../../services/marketplaceService';
import { DoctorListingCard } from '../../components/domain/DoctorListingCard';
import { TriageNoticeBanner } from '../../components/domain/TriageNoticeBanner';
import { Button } from '../../components/ui/Button';
import { 
  ShieldCheck, 
  Clock, 
  Calendar, 
  Search, 
  Layers
} from 'lucide-react';

interface LandingPageProps {
  onNavigate: (path: string) => void;
  onSelectDoctor: (doctorId: string) => void;
  onBookDoctor: (doctor: DoctorSearchResult, type: 'regular' | 'priority_reserved') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate, onSelectDoctor, onBookDoctor }) => {
  const [selectedLocality, setSelectedLocality] = useState<string>('all');
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'sunday' | 'after_hours'>('all');
  const [doctors, setDoctors] = useState<DoctorSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    searchDoctorsFromDatabase({
      locality: selectedLocality !== 'all' ? selectedLocality : undefined,
      availableSunday: selectedFilter === 'sunday' ? true : undefined,
      availableAfterHours: selectedFilter === 'after_hours' ? true : undefined,
      page: 1,
      pageSize: 6,
    }).then((res) => {
      if (!isMounted) return;
      setDoctors(res.data || []);
      setIsLoading(false);
    });
    return () => {
      isMounted = false;
    };
  }, [selectedLocality, selectedFilter]);

  return (
    <div className="space-y-12 pb-16">
      {/* Hero Section */}
      <section className="bg-gradient-to-b from-teal-50/60 to-white pt-10 pb-12 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-100 text-teal-800 text-xs font-semibold mb-4 border border-teal-200">
              <ShieldCheck className="w-3.5 h-3.5" />
              Indore Healthcare Pilot: Verified Doctors Only
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-900 tracking-tight leading-tight">
              Doctors Open When You Need Them. <br />
              <span className="text-teal-600">Skip Long Clinic Queues.</span>
            </h1>
            <p className="mt-4 text-base sm:text-lg text-slate-600 leading-relaxed">
              Find verified doctors in Indore available on Sundays, public holidays, late evenings, and regular off-days — or pay extra for a dedicated Priority appointment to skip the wait.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <Button size="lg" variant="primary" onClick={() => onNavigate('/doctors')}>
                <Search className="w-4 h-4" />
                Find Available Doctors
              </Button>
              <Button size="lg" variant="outline" onClick={() => onNavigate('/doctors?filter=sunday')}>
                Sunday &amp; Holiday Slots
              </Button>
            </div>
          </div>

          {/* Differentiator Highlights */}
          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-sm flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-teal-100 text-teal-800 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Separate Priority Pool</h4>
                <p className="text-xs text-slate-600 mt-1">
                  Cap-managed priority slots. Paid bookings do not push back checked-in patients.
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
                  Dedicated slots when traditional OPDs are closed in Indore.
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
                  Evening 7:00 PM - 10:00 PM consultations for working patients.
                </p>
              </div>
            </div>

            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-sm flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Clinical Triage First</h4>
                <p className="text-xs text-slate-600 mt-1">
                  Medical emergencies always override commercial tiers.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content & Doctor Search */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <TriageNoticeBanner />

        {/* Filter Controls */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
            <span className="text-xs font-bold text-slate-500 uppercase shrink-0">Indore Hub:</span>
            <button
              onClick={() => setSelectedLocality('all')}
              className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                selectedLocality === 'all'
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Localities
            </button>
            {INDORE_LOCALITIES.slice(0, 5).map((loc) => (
              <button
                key={loc.id}
                onClick={() => setSelectedLocality(loc.name)}
                className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  selectedLocality === loc.name
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {loc.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto justify-end">
            <button
              onClick={() => setSelectedFilter('all')}
              className={`text-xs px-3 py-1.5 rounded-lg font-medium ${
                selectedFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              All Types
            </button>
            <button
              onClick={() => setSelectedFilter('sunday')}
              className={`text-xs px-3 py-1.5 rounded-lg font-medium ${
                selectedFilter === 'sunday' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              Sunday Care
            </button>
            <button
              onClick={() => setSelectedFilter('after_hours')}
              className={`text-xs px-3 py-1.5 rounded-lg font-medium ${
                selectedFilter === 'after_hours' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              After-Hours
            </button>
          </div>
        </div>

        {/* Doctor Grid */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Available Verified Specialists in Indore</h2>
              <p className="text-xs text-slate-500">Live preview of separate regular vs. priority capacity</p>
            </div>
            <span className="text-xs font-semibold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-full border border-teal-200">
              {isLoading ? 'Loading...' : `${doctors.length} Doctors Available`}
            </span>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[1, 2].map((i) => (
                <div key={i} className="bg-white p-6 rounded-xl border border-slate-200 h-44 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {doctors.map((doctor) => (
                <DoctorListingCard
                  key={doctor.doctor_id}
                  doctor={doctor}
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
