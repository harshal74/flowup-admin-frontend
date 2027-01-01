/**
 * iOS Maps choice modal — shown on iPhone/iPad when the user taps Navigate/View on Map.
 *
 * Attempts to open the native app via its URL scheme. If the app is not installed
 * the browser won't navigate away, so we set a 1500 ms timer; if
 * `document.hidden` never becomes true (app didn't open), we redirect to the
 * https:// fallback URL in the browser instead.
 */
import { useEffect, useRef } from 'react';
import type { IosDirectionsOptions } from '../lib/maps';

interface Props {
  options: IosDirectionsOptions;
  onClose: () => void;
}

function tryOpenWithFallback(scheme: string, fallback: string) {
  const timer = setTimeout(() => {
    window.location.href = fallback;
  }, 1500);

  const onHide = () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onHide);
  };
  document.addEventListener('visibilitychange', onHide);

  window.location.href = scheme;
}

export default function IosMapsModal({ options, onClose }: Props) {
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      ref={backdropRef}
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 pb-6 px-4"
    >
      <div className="w-full max-w-sm bg-white dark:bg-secondary-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-5 pt-5 pb-3">
          <p className="text-sm font-semibold text-secondary-700 dark:text-secondary-200 text-center">
            Open in Maps
          </p>
        </div>

        <div className="divide-y divide-secondary-100 dark:divide-secondary-700">
          <button
            className="w-full px-5 py-4 text-left text-sm font-medium text-primary-600 dark:text-primary-400
                       hover:bg-secondary-50 dark:hover:bg-secondary-700 transition-colors flex items-center gap-3"
            onClick={() => {
              onClose();
              tryOpenWithFallback(options.googleMapsScheme, options.googleMapsFallback);
            }}
          >
            <span className="text-lg">🗺️</span>
            Open in Google Maps
          </button>

          <button
            className="w-full px-5 py-4 text-left text-sm font-medium text-primary-600 dark:text-primary-400
                       hover:bg-secondary-50 dark:hover:bg-secondary-700 transition-colors flex items-center gap-3"
            onClick={() => {
              onClose();
              tryOpenWithFallback(options.appleMapsScheme, options.appleMapsFallback);
            }}
          >
            <span className="text-lg">📍</span>
            Open in Apple Maps
          </button>
        </div>

        <div className="px-5 py-3 border-t border-secondary-100 dark:border-secondary-700">
          <button
            onClick={onClose}
            className="w-full py-2.5 text-sm font-semibold text-secondary-500 dark:text-secondary-400
                       hover:text-secondary-700 dark:hover:text-secondary-200 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
