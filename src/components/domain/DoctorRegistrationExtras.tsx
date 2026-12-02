import React, { useState } from 'react';
import { SpecialtyItem } from '../../services/marketplaceService';
import { ProfilePhotoUpload } from '../ui/ProfilePhotoUpload';
import { GraduationCap, Plus, Stethoscope, Trash2 } from 'lucide-react';

export interface QualificationDraft {
  degreeName: string;
  institution: string;
  passingYear: number;
}

interface DoctorRegistrationExtrasProps {
  allSpecialties: SpecialtyItem[];
  primarySpecialtyId: string;
  onPrimarySpecialtyChange: (id: string) => void;
  extraSpecialtyIds: string[];
  onExtraSpecialtyIdsChange: (ids: string[]) => void;
  qualifications: QualificationDraft[];
  onQualificationsChange: (quals: QualificationDraft[]) => void;
  degName: string;
  onDegNameChange: (val: string) => void;
  degInst: string;
  onDegInstChange: (val: string) => void;
  degYear: number;
  onDegYearChange: (val: number) => void;
  offersSunday: boolean;
  onOffersSundayChange: (val: boolean) => void;
  offersAfterHours: boolean;
  onOffersAfterHoursChange: (val: boolean) => void;
  avatarUrl: string;
  onAvatarUrlChange: (val: string) => void;
  initials?: string;
}

export function resolveSubmittedQualifications(
  added: QualificationDraft[],
  degName: string,
  degInst: string,
  degYear: number
): QualificationDraft[] {
  const list = [...added];
  if (degName.trim() && degInst.trim()) {
    list.push({
      degreeName: degName.trim(),
      institution: degInst.trim(),
      passingYear: Number(degYear) || new Date().getFullYear(),
    });
  }
  return list;
}

export const DoctorRegistrationExtras: React.FC<DoctorRegistrationExtrasProps> = ({
  allSpecialties,
  primarySpecialtyId,
  onPrimarySpecialtyChange,
  extraSpecialtyIds,
  onExtraSpecialtyIdsChange,
  qualifications,
  onQualificationsChange,
  degName,
  onDegNameChange,
  degInst,
  onDegInstChange,
  degYear,
  onDegYearChange,
  offersSunday,
  onOffersSundayChange,
  offersAfterHours,
  onOffersAfterHoursChange,
  avatarUrl,
  onAvatarUrlChange,
  initials = 'DR',
}) => {
  const [primarySpecPick, setPrimarySpecPick] = useState('');
  const [secondarySpecPick, setSecondarySpecPick] = useState('');

  const availablePrimary = allSpecialties.filter(
    (s) => s.id !== primarySpecialtyId
  );

  const availableSecondary = allSpecialties.filter(
    (s) => s.id !== primarySpecialtyId && !extraSpecialtyIds.includes(s.id)
  );

  const handleAddPrimarySpec = () => {
    if (!primarySpecPick) return;
    onPrimarySpecialtyChange(primarySpecPick);
    if (secondarySpecPick === primarySpecPick) {
      setSecondarySpecPick('');
    }
    if (extraSpecialtyIds.includes(primarySpecPick)) {
      onExtraSpecialtyIdsChange(extraSpecialtyIds.filter((id) => id !== primarySpecPick));
    }
    setPrimarySpecPick('');
  };

  const handleAddSecondarySpec = () => {
    if (
      !secondarySpecPick ||
      extraSpecialtyIds.includes(secondarySpecPick) ||
      secondarySpecPick === primarySpecialtyId
    ) {
      return;
    }
    onExtraSpecialtyIdsChange([...extraSpecialtyIds, secondarySpecPick]);
    setSecondarySpecPick('');
  };

  const handleAddQualification = () => {
    if (!degName.trim() || !degInst.trim()) return;
    onQualificationsChange([
      ...qualifications,
      {
        degreeName: degName.trim(),
        institution: degInst.trim(),
        passingYear: Number(degYear) || new Date().getFullYear(),
      },
    ]);
    onDegNameChange('');
    onDegInstChange('');
  };

  return (
    <div className="space-y-4">
      <ProfilePhotoUpload
        value={avatarUrl}
        onChange={onAvatarUrlChange}
        label="Profile Photo (Optional)"
        initials={initials}
      />

      {/* Specialties */}
      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
        <div className="flex items-center gap-1.5 font-bold text-slate-900">
          <Stethoscope className="w-4 h-4 text-teal-600" />
          <span>Specialties</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-slate-700 mb-1 block">
              Primary Specialty <span className="text-rose-500">*</span>
            </label>
            <div className="flex gap-2">
              <select
                required={!primarySpecialtyId}
                value={primarySpecPick}
                onChange={(e) => setPrimarySpecPick(e.target.value)}
                className="flex-1 border border-slate-300 rounded-lg px-2.5 py-2 bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
              >
                <option value="">
                  {primarySpecialtyId ? 'Change primary specialty...' : 'Select primary specialty...'}
                </option>
                {availablePrimary.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddPrimarySpec}
                disabled={!primarySpecPick}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 mb-1 block">
              Additional Specialty (Optional)
            </label>
            <div className="flex gap-2">
              <select
                value={secondarySpecPick}
                onChange={(e) => setSecondarySpecPick(e.target.value)}
                disabled={availableSecondary.length === 0}
                className="flex-1 border border-slate-300 rounded-lg px-2.5 py-2 bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none disabled:opacity-50"
              >
                <option value="">
                  {availableSecondary.length === 0
                    ? 'No more specialties'
                    : 'Select additional specialty...'}
                </option>
                {availableSecondary.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddSecondarySpec}
                disabled={!secondarySpecPick || availableSecondary.length === 0}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>
        </div>

        {(primarySpecialtyId || extraSpecialtyIds.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {primarySpecialtyId && (() => {
              const primarySpec = allSpecialties.find((s) => s.id === primarySpecialtyId);
              if (!primarySpec) return null;
              return (
                <span
                  key={primarySpec.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-600 text-white border border-teal-700 font-semibold"
                >
                  <span>{primarySpec.name}</span>
                  <span className="text-[10px] uppercase tracking-wide bg-white/20 px-1.5 py-0.5 rounded">
                    Primary
                  </span>
                  <button
                    type="button"
                    onClick={() => onPrimarySpecialtyChange('')}
                    className="text-white/80 hover:text-white cursor-pointer"
                    aria-label={`Remove primary specialty ${primarySpec.name}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              );
            })()}
            {extraSpecialtyIds.map((specId) => {
              const spec = allSpecialties.find((s) => s.id === specId);
              if (!spec) return null;
              return (
                <span
                  key={specId}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 font-medium"
                >
                  {spec.name}
                  <button
                    type="button"
                    onClick={() =>
                      onExtraSpecialtyIdsChange(extraSpecialtyIds.filter((id) => id !== specId))
                    }
                    className="text-teal-600 hover:text-rose-600 cursor-pointer"
                    aria-label={`Remove ${spec.name}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Qualifications */}
      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <GraduationCap className="w-4 h-4 text-teal-600" />
            <span>
              Qualifications &amp; Degrees <span className="text-rose-500">*</span>
            </span>
          </div>
          <span className="text-[11px] text-slate-500">Add at least one degree</span>
        </div>

        {qualifications.length > 0 && (
          <div className="space-y-1.5">
            {qualifications.map((q, idx) => (
              <div
                key={`${q.degreeName}-${q.institution}-${idx}`}
                className="flex items-center justify-between p-2 rounded-lg border border-slate-200 bg-white"
              >
                <div>
                  <span className="font-bold text-slate-800">{q.degreeName}</span>
                  <span className="text-slate-500 ml-2">
                    {q.institution} ({q.passingYear})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onQualificationsChange(qualifications.filter((_, i) => i !== idx))
                  }
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  aria-label="Remove qualification"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={degName}
            onChange={(e) => onDegNameChange(e.target.value)}
            placeholder="Degree (e.g. MBBS, MD)"
            className="sm:col-span-4 border border-slate-300 rounded-lg px-2.5 py-2 bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
          />
          <input
            type="text"
            value={degInst}
            onChange={(e) => onDegInstChange(e.target.value)}
            placeholder="Medical College / University"
            className="sm:col-span-5 border border-slate-300 rounded-lg px-2.5 py-2 bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
          />
          <div className="sm:col-span-3 flex gap-1.5">
            <input
              type="number"
              min={1960}
              max={new Date().getFullYear()}
              value={degYear}
              onChange={(e) => onDegYearChange(Number(e.target.value))}
              placeholder="Year"
              className="w-full border border-slate-300 rounded-lg px-2.5 py-2 bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddQualification}
              disabled={!degName.trim() || !degInst.trim()}
              title="Add degree"
              className="inline-flex items-center justify-center px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Sunday & Extra Hours */}
      <div className="flex flex-wrap items-center gap-6 px-1">
        <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={offersSunday}
            onChange={(e) => onOffersSundayChange(e.target.checked)}
            className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
          />
          Offers Sunday Care
        </label>
        <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={offersAfterHours}
            onChange={(e) => onOffersAfterHoursChange(e.target.checked)}
            className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
          />
          Offers After-Hours
        </label>
      </div>
    </div>
  );
};
