import React, { useRef, useState } from 'react';
import { Camera, Trash2, Upload } from 'lucide-react';
import { compressProfileImage } from '../../utils/imageUpload';

interface ProfilePhotoUploadProps {
  value: string;
  onChange: (dataUrl: string) => void;
  label?: string;
  initials?: string;
}

export const ProfilePhotoUpload: React.FC<ProfilePhotoUploadProps> = ({
  value,
  onChange,
  label = 'Profile Photo (Optional)',
  initials = 'DR',
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    setIsProcessing(true);
    try {
      const dataUrl = await compressProfileImage(file);
      onChange(dataUrl);
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to upload image.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="font-semibold text-slate-700 block">{label}</label>
      <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-xl border border-slate-200 bg-slate-50/70">
        {value ? (
          <img
            src={value}
            alt="Profile preview"
            className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
          />
        ) : (
          <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 flex items-center justify-center font-bold text-xs shrink-0">
            {initials ? initials : <Camera className="w-5 h-5" />}
          </div>
        )}

        <div className="flex-1 min-w-[160px] space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={isProcessing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5 text-teal-600" />
              {isProcessing ? 'Processing...' : value ? 'Change Photo' : 'Upload Photo'}
            </button>
            {value && (
              <button
                type="button"
                onClick={() => {
                  setUploadError(null);
                  onChange('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 font-medium text-xs transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">Optional • JPG, PNG, or WebP (max 5 MB)</p>
        </div>
      </div>
      {uploadError && <p className="text-[11px] text-rose-600">{uploadError}</p>}
    </div>
  );
};
