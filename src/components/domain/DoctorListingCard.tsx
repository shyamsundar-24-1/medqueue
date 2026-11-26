import React from 'react';
import { DoctorSearchResult } from '../../services/marketplaceService';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ShieldCheck, MapPin, Calendar, Clock, Zap, ArrowRight, Stethoscope } from 'lucide-react';

interface DoctorListingCardProps {
  doctor: DoctorSearchResult;
  onViewProfile: (doctorId: string) => void;
  onBook: (doctor: DoctorSearchResult, tier: 'regular' | 'priority_reserved') => void;
}

export const DoctorListingCard: React.FC<DoctorListingCardProps> = ({
  doctor,
  onViewProfile,
  onBook,
}) => {
  const primaryClinic = doctor.clinics[0];
  const primarySpecialty = doctor.specialties.find(s => s.is_primary) || doctor.specialties[0];
  const qualificationsText = doctor.qualifications.map(q => q.degree_name).join(', ') || 'MBBS Specialist';

  // Format next available appointment in Asia/Kolkata
  const formattedNextSlot = doctor.next_available_slot_utc ? (() => {
    try {
      const d = new Date(doctor.next_available_slot_utc);
      return d.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'Available this week';
    }
  })() : 'Enquire for next slot';

  return (
    <Card hoverable className="flex flex-col justify-between border-slate-200 p-5 bg-white transition-all">
      <div>
        {/* Header row */}
        <div className="flex items-start gap-4">
          <img
            src={doctor.avatar_url || 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=300'}
            alt={`${doctor.title} ${doctor.first_name} ${doctor.last_name}`}
            className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0 shadow-xs"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 
                onClick={() => onViewProfile(doctor.doctor_id)} 
                className="font-bold text-slate-900 text-lg hover:text-teal-700 cursor-pointer transition-colors"
              >
                {doctor.title} {doctor.first_name} {doctor.last_name}
              </h3>
              {doctor.is_verified && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px] font-semibold border border-teal-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                  MP Verified
                </span>
              )}
            </div>

            <p className="text-xs font-semibold text-teal-700 flex items-center gap-1 mt-0.5">
              <Stethoscope className="w-3.5 h-3.5" />
              {primarySpecialty?.name || 'Specialist'}
            </p>

            <p className="text-xs text-slate-500 mt-0.5 truncate">{qualificationsText}</p>

            <div className="flex items-center gap-2 mt-1.5 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">{doctor.experience_years} years experience</span>
              <span>•</span>
              <span className="text-slate-500">Reg: {doctor.registration_number}</span>
            </div>
          </div>
        </div>

        {/* Primary Clinic & Indore Locality */}
        {primaryClinic && (
          <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <div className="flex items-center gap-1 text-slate-700 font-medium truncate">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{primaryClinic.name}</span>
            </div>
            <Badge variant="navy" size="sm">{primaryClinic.locality}</Badge>
          </div>
        )}

        {/* Badges for Sunday, After-hours */}
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {doctor.offers_sunday && (
            <Badge variant="teal" size="sm" className="gap-1">
              <Calendar className="w-3 h-3 text-teal-600" />
              Sunday Care Available
            </Badge>
          )}
          {doctor.offers_after_hours && (
            <Badge variant="amber" size="sm" className="gap-1">
              <Clock className="w-3 h-3 text-amber-600" />
              Evening / After-Hours
            </Badge>
          )}
          {doctor.clinics.length > 1 && (
            <Badge variant="slate" size="sm">
              Practices at {doctor.clinics.length} Indore Clinics
            </Badge>
          )}
        </div>

        {/* Live Slot Capacity Comparison (Separate Regular vs Priority) */}
        <div className="mt-3.5 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-slate-600 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-teal-500 inline-block" />
              Regular OPD Tokens Today:
            </span>
            <span className="font-bold text-slate-900">
              {doctor.available_regular_slots_count} slots remaining
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-slate-600 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-indigo-600 inline-block" />
              Priority Reserved Capacity:
            </span>
            <span className="font-bold text-indigo-700">
              {doctor.available_priority_slots_count} slots reserved in cap
            </span>
          </div>

          <div className="pt-1 border-t border-slate-200 flex justify-between items-center text-[11px] text-slate-500">
            <span>Next Available:</span>
            <span className="font-semibold text-slate-700">{formattedNextSlot}</span>
          </div>
        </div>
      </div>

      {/* Action buttons */}
      <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onViewProfile(doctor.doctor_id)}
          className="flex-1 text-slate-700"
        >
          View Profile
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => onBook(doctor, 'regular')}
          className="flex-1"
        >
          Book (₹{doctor.regular_fee_paise / 100})
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onBook(doctor, 'priority_reserved')}
          className="bg-slate-900 hover:bg-slate-800 text-teal-300"
          title="Reserve in separate priority cap"
        >
          <Zap className="w-3.5 h-3.5 text-teal-400" />
          Priority
        </Button>
      </div>
    </Card>
  );
};
