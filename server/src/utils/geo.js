// GeoJSON order is [longitude, latitude].
export function toPoint(lng, lat) {
  return { type: 'Point', coordinates: [lng, lat] };
}

// Rounds a point to ~1 km so public views never reveal an exact address.
export function approximatePoint(point, decimals = 2) {
  if (!point?.coordinates) return null;
  const f = 10 ** decimals;
  const [lng, lat] = point.coordinates;
  return {
    type: 'Point',
    coordinates: [Math.round(lng * f) / f, Math.round(lat * f) / f],
    approximate: true,
  };
}
