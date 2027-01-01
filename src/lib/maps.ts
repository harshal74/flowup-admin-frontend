/**
 * Google Maps directions URL (official Maps URLs format).
 * No `origin` is sent, so Google Maps starts from the user's live location.
 * Uses `${lat},${lng}` when the coordinates are valid; otherwise falls back to the
 * text address so the user never lands on an empty "Dropped pin".
 */
export interface MapsTarget {
  latitude?: number | string | null;
  longitude?: number | string | null;
  name?: string | null;
  address?: string | null;
}

export function buildDirectionsUrl({ latitude, longitude, name, address }: MapsTarget): string | null {
  const lat = latitude === null || latitude === undefined || latitude === '' ? NaN : Number(latitude);
  const lng = longitude === null || longitude === undefined || longitude === '' ? NaN : Number(longitude);
  const validCoords =
    Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0);

  let destination = '';
  if (validCoords) {
    destination = `${lat},${lng}`;
  } else {
    const text = [name, address].map((s) => (s || '').trim()).filter(Boolean).join(', ');
    if (!text) return null;
    destination = encodeURIComponent(text);
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;
}
