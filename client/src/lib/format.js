const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function timeAgo(date) {
  if (!date) return '—';
  const diff = (new Date(date).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export function dateTime(date) {
  if (!date) return '—';
  return new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

// GeoJSON is [lng, lat]; Leaflet wants [lat, lng].
export const toLatLng = (point) => (point?.coordinates ? [point.coordinates[1], point.coordinates[0]] : null);
export const toPoint = (lat, lng) => ({ type: 'Point', coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))] });

export const titleCase = (s) => (s ? s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '');
