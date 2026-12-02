import React from 'react';
import { DoctorSearchResult } from '../../services/marketplaceService';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ShieldCheck, MapPin, Stethoscope, Zap } from 'lucide-react';

interface DoctorListingCardProps {
  doctor: DoctorSearchResult;
  activeFilter?: 'all' | 'regular' | 'priority' | 'sunday' | 'after_hours';
  viewMode?: 'grid' | 'list';
  onViewProfile: (doctorId: string) => void;
  onBook: (doctor: DoctorSearchResult, tier: 'regular' | 'priority_reserved') => void;
}

export const DoctorListingCard: React.FC<DoctorListingCardProps> = ({
  doctor,
  activeFilter = 'all',
  viewMode = 'grid',
  onViewProfile,
  onBook,
}) => {
  const primaryClinic = doctor.clinics[0];
  const primarySpecialty = doctor.specialties.find(s => s.is_primary) || doctor.specialties[0];
  const qualificationsText = doctor.qualifications.map(q => q.degree_name).join(', ') || 'MBBS Specialist';

  const renderPrimaryBookButton = (fullWidth = true, size: 'sm' | 'md' = 'sm') => {
    const widthClass = fullWidth ? 'flex-1' : 'whitespace-nowrap';
    if (activeFilter === 'priority') {
      return (
        <Button
          variant="secondary"
          size={size}
          onClick={(e) => {
            e.stopPropagation();
            onBook(doctor, 'priority_reserved');
          }}
          className={`${widthClass} bg-slate-900 hover:bg-slate-800 text-teal-300`}
          title="Priority appointment"
        >
          <Zap className="w-3.5 h-3.5 text-teal-400" />
          Book Priority (₹{doctor.priority_fee_paise / 100})
        </Button>
      );
    }
    if (activeFilter === 'sunday') {
      return (
        <Button
          variant="primary"
          size={size}
          onClick={(e) => {
            e.stopPropagation();
            onViewProfile(doctor.doctor_id);
          }}
          className={widthClass}
        >
          Book Sunday (₹{(doctor.regular_fee_paise + 20000) / 100})
        </Button>
      );
    }
    if (activeFilter === 'after_hours') {
      return (
        <Button
          variant="primary"
          size={size}
          onClick={(e) => {
            e.stopPropagation();
            onViewProfile(doctor.doctor_id);
          }}
          className={widthClass}
        >
          Book After-Hours (₹{(doctor.regular_fee_paise + 30000) / 100})
        </Button>
      );
    }
    return (
      <Button
        variant="primary"
        size={size}
        onClick={(e) => {
          e.stopPropagation();
          onBook(doctor, 'regular');
        }}
        className={widthClass}
      >
        Book (₹{doctor.regular_fee_paise / 100})
      </Button>
    );
  };

  if (viewMode === 'list') {
    return (
      <Card
        hoverable
        onClick={() => onViewProfile(doctor.doctor_id)}
        className="border-slate-200 p-4 bg-white transition-all"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Left: Doctor Identity */}
          <div className="flex items-center gap-3.5 min-w-0 md:w-[40%] lg:w-[38%] shrink-0">
            <img
              src={doctor.avatar_url || 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=300'}
              alt={`${doctor.title} ${doctor.first_name} ${doctor.last_name}`}
              className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0 shadow-xs"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  onClick={() => onViewProfile(doctor.doctor_id)}
                  className="font-bold text-slate-900 text-lg hover:text-teal-700 cursor-pointer transition-colors truncate"
                >
                  {doctor.title} {doctor.first_name} {doctor.last_name}
                </h3>
                {doctor.is_verified && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 text-teal-800 text-[11px] font-semibold border border-teal-200 shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                    Verified
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap text-sm">
                <span className="font-semibold text-teal-700 flex items-center gap-1">
                  <Stethoscope className="w-3.5 h-3.5" />
                  {primarySpecialty?.name || 'Specialist'}
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-xs font-semibold text-slate-700">
                  {doctor.experience_years} yrs exp
                </span>
              </div>

              <p className="text-xs text-slate-500 truncate">
                {qualificationsText} • Reg: {doctor.registration_number}
              </p>
            </div>
          </div>

          {/* Middle: Clinic & Locality (utilizes center space) */}
          {primaryClinic && (
            <div className="flex-1 min-w-0 md:border-l md:border-slate-100 md:pl-5 space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <MapPin className="w-4 h-4 text-teal-600 shrink-0" />
                <span className="truncate">{primaryClinic.name}</span>
              </div>
              <div className="flex items-center gap-2 pl-5">
                <Badge variant="navy" size="sm" className="whitespace-nowrap">
                  {primaryClinic.locality}
                </Badge>
                {doctor.clinics.length > 1 && (
                  <span className="text-xs text-slate-500">
                    +{doctor.clinics.length - 1} more clinic
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Right: Actions */}
          <div className="flex items-center gap-2.5 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
            <Button
              variant="outline"
              size="md"
              onClick={(e) => {
                e.stopPropagation();
                onViewProfile(doctor.doctor_id);
              }}
              className="text-slate-700 whitespace-nowrap"
            >
              View Profile
            </Button>
            {renderPrimaryBookButton(false, 'md')}
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card
      hoverable
      onClick={() => onViewProfile(doctor.doctor_id)}
      className="flex flex-col justify-between border-slate-200 p-3.5 bg-white transition-all"
    >
      <div>
        {/* Header row */}
        <div className="flex items-start gap-2.5">
          <img
            src={doctor.avatar_url || 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=300'}
            alt={`${doctor.title} ${doctor.first_name} ${doctor.last_name}`}
            className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0 shadow-xs"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3
                onClick={() => onViewProfile(doctor.doctor_id)}
                className="font-bold text-slate-900 text-[15px] leading-snug hover:text-teal-700 cursor-pointer transition-colors"
              >
                {doctor.title} {doctor.first_name} {doctor.last_name}
              </h3>
              {doctor.is_verified && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px] font-semibold border border-teal-200 shrink-0">
                  <ShieldCheck className="w-3 h-3 text-teal-600" />
                  Verified
                </span>
              )}
            </div>

            <p className="text-xs font-semibold text-teal-700 flex items-center gap-1 mt-0.5">
              <Stethoscope className="w-3 h-3 shrink-0" />
              <span className="truncate">{primarySpecialty?.name || 'Specialist'}</span>
            </p>

            <p className="text-[11px] text-slate-500 mt-0.5 truncate">{qualificationsText}</p>

            <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-600">
              <span className="font-semibold text-slate-800 shrink-0">{doctor.experience_years} yrs exp</span>
              <span>•</span>
              <span className="text-slate-500 truncate">Reg: {doctor.registration_number}</span>
            </div>
          </div>
        </div>

        {/* Primary Clinic & Locality */}
        {primaryClinic && (
          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1 text-slate-700 font-medium truncate min-w-0">
              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="truncate">{primaryClinic.name}</span>
            </div>
            <Badge variant="navy" size="sm" className="text-[10px] px-1.5 py-0.5 whitespace-nowrap shrink-0">
              {primaryClinic.locality}
            </Badge>
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            onViewProfile(doctor.doctor_id);
          }}
          className="flex-1 text-slate-700"
        >
          View Profile
        </Button>
        {renderPrimaryBookButton(true)}
      </div>
    </Card>
  );
};
