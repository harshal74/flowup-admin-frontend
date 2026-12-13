import React, { useRef, useState } from 'react';
import { Upload, X, Link as LinkIcon, Loader2, ImageIcon, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import API from '../../lib/api';

interface ImageUploadFieldProps {
  /** Current image URL stored in the form */
  value: string;
  /** Called with the new URL after a successful upload or manual URL entry */
  onChange: (url: string) => void;
  /** Which R2 folder the image belongs to */
  imageType: 'menu' | 'category' | 'logo';
  /** Optional entity ID — used for the R2 object key */
  entityId?: string;
  /** Optional label override */
  label?: string;
}

/**
 * Reusable image upload + URL fallback field.
 *
 * Flow:
 *   1. User picks a file → uploaded immediately to /api/upload/admin
 *   2. On success the returned R2 URL is pushed into the parent form via onChange
 *   3. The parent form still has to be SAVED separately — the entity is
 *      only updated when the existing save button is pressed.
 *
 * Manual URL entry is preserved as a fallback (accordion, collapsed by default)
 * so external URLs keep working for backward compatibility.
 */
export function ImageUploadField({
  value,
  onChange,
  imageType,
  entityId,
  label = 'Image',
}: ImageUploadFieldProps) {
  const [uploading, setUploading] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [previewError, setPreviewError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Reset the error state whenever the URL changes so a re-render of
  // a different (valid) image does not stay stuck on the fallback icon.
  const handleValueChange = (url: string) => {
    setPreviewError(false);
    onChange(url);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Prevent duplicate upload requests
    if (uploading) return;

    // Client-side size guard (backend enforces too — this avoids a wasted upload)
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File is too large. Maximum allowed size is 5 MB.');
      return;
    }

    // Capture the current URL before it is overwritten — needed for R2 cleanup
    const previousUrl = value;

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      fd.append('imageType', imageType);
      if (entityId) fd.append('entityId', entityId);

      const res = await API.post('/upload/admin', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (res.data?.url) {
        // Delete the previous R2 image now that the new one is ready.
        // Fire-and-forget — cleanup failure must not block the upload success.
        if (previousUrl) {
          API.delete('/upload/admin', { data: { url: previousUrl } }).catch(() => {});
        }
        handleValueChange(res.data.url);
        toast.success('Image replaced');
      } else {
        toast.error('Upload succeeded but no URL was returned.');
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Image upload failed. Please try again.';
      toast.error(msg);
    } finally {
      setUploading(false);
      // Reset so the same file can be re-picked after a failed attempt
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemove = () => {
    setPreviewError(false);
    if (value) {
      API.delete('/upload/admin', { data: { url: value } }).catch(() => {});
    }
    onChange('');
    toast.success('Image removed');
  };

  const applyManualUrl = () => {
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      toast.error('Enter an image URL first.');
      return;
    }
    setPreviewError(false);
    onChange(trimmed);
    setUrlDraft('');
    setShowUrlInput(false);
    toast.success('Image URL set');
  };

  return (
    <div>
      <label className="label">{label}</label>

      {/* Preview + upload area */}
      <div className="flex items-start gap-3">
        <div className="w-20 h-20 rounded-xl overflow-hidden bg-secondary-100 dark:bg-secondary-700 border border-secondary-200 dark:border-secondary-600 flex items-center justify-center shrink-0">
          {value && !previewError ? (
            <img
              src={value}
              alt="Preview"
              className="w-full h-full object-cover"
              onError={() => setPreviewError(true)}
            />
          ) : value && previewError ? (
            <AlertCircle className="w-8 h-8 text-danger-400" />
          ) : (
            <ImageIcon className="w-8 h-8 text-secondary-300 dark:text-secondary-600" />
          )}
        </div>

        <div className="flex-1 space-y-2">
          {/* Upload button */}
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="btn btn-secondary text-xs py-1.5 px-3 disabled:opacity-50 w-full sm:w-auto inline-flex items-center justify-center gap-1.5"
          >
            {uploading ? (
              <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading…</>
            ) : (
              <><Upload className="w-3.5 h-3.5" /> {value ? 'Replace Image' : 'Upload Image'}
              </>
            )}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleFileSelect}
            className="hidden"
            disabled={uploading}
          />

          <div className="flex items-center gap-2 flex-wrap">
            {/* Remove current image */}
            {value && (
              <button
                type="button"
                onClick={handleRemove}
                className="text-xs text-danger-600 dark:text-danger-400 hover:underline inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> Remove
              </button>
            )}
            {/* Manual URL fallback toggle */}
            <button
              type="button"
              onClick={() => setShowUrlInput(!showUrlInput)}
              className="text-xs text-secondary-500 hover:underline inline-flex items-center gap-1"
            >
              <LinkIcon className="w-3.5 h-3.5" /> Use image URL instead
            </button>
          </div>
        </div>
      </div>

      {/* Manual URL entry (fallback) */}
      {showUrlInput && (
        <div className="mt-2 flex gap-2">
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            className="input"
            placeholder="https://example.com/image.jpg"
          />
          <button type="button" onClick={applyManualUrl} className="btn btn-secondary text-xs shrink-0">
            Set
          </button>
        </div>
      )}

      {/* Helper text */}
      <p className="text-xs text-secondary-400 mt-1">
        JPEG, PNG, WebP or GIF · max 5 MB · converted to WebP automatically.
        {previewError && value && (
          <span className="text-danger-500 block">
            Preview failed to load — the URL may be broken. Replace or remove the image.
          </span>
        )}
      </p>
      <p className="text-xs text-secondary-400/70 mt-0.5">
        Note: animated GIFs are saved as a static first-frame image.
      </p>
    </div>
  );
}

export default ImageUploadField;
