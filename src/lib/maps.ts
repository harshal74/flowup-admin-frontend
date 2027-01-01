/**
 * Directions links.
 *  - Android: `google.navigation:` opens Google Maps straight into turn-by-turn navigation.
 *  - iOS: Apple Maps directions URL (opens the Maps app with the route).
 *  - Desktop / other: official Google Maps URL, opened in a new tab.
 * No origin is ever sent, so the route starts from the user's live location.
 * Coordinates are `${lat},${lng}`; when they are missing or invalid (NaN, out of range, 0,0)
 * the destination falls back to the name and address text.
 */
export interface MapsTarget {
  latitude?: number | string | null;
  longitude?: number | string | null;
  name?: string | null;
  address?: string | null;
}

export interface DirectionsLink {
  href: string;
  /** true only for normal web links on desktop; native app schemes and mobile links must not use target="_blank". */
  newTab: boolean;
}

function parseCoords(latitude: MapsTarget['latitude'], longitude: MapsTarget['longitude']): string | null {
  const toNum = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(v));
  const lat = toNum(latitude);
  const lng = toNum(longitude);
  const ok =
    Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0);
  return ok ? `${lat},${lng}` : null;
}

export function buildDirectionsLink({ latitude, longitude, name, address }: MapsTarget): DirectionsLink | null {
  const coords = parseCoords(latitude, longitude);
  const text = [name, address].map((s) => (s || '').trim()).filter(Boolean).join(', ');
  if (!coords && !text) return null;

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';

  if (/Android/i.test(ua)) {
    // Coordinates contain only digits, '.', '-' and ',', so they are used as-is.
    return { href: `google.navigation:q=${coords ?? encodeURIComponent(text)}&mode=d`, newTab: false };
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return { href: `https://maps.apple.com/?daddr=${coords ?? encodeURIComponent(text)}&dirflg=d`, newTab: false };
  }
  return {
    href: `https://www.google.com/maps/dir/?api=1&destination=${coords ?? encodeURIComponent(text)}&travelmode=driving`,
    newTab: true,
  };
}

/** Convenience wrapper that returns only the URL. */
export function buildDirectionsUrl(target: MapsTarget): string | null {
  return buildDirectionsLink(target)?.href ?? null;
}
