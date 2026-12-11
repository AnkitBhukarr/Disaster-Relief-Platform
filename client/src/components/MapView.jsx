import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { MAP_CENTER, REPORT_STATUS, categoryOf } from '../lib/constants.js';
import { toLatLng } from '../lib/format.js';

const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// Text-based markers (no image assets) that also show verification state with a symbol, not only colour.
function markerIcon(item) {
  const cat = categoryOf(item.category);
  const unverified = item.status === 'PENDING_REVIEW' || item.status === 'NEEDS_INFO';
  const cls = ['map-pin', `urg-${(item.urgency || 'low').toLowerCase()}`, unverified ? 'unverified' : '', item.selected ? 'selected' : '', item.kind === 'resource' ? 'resource' : '']
    .filter(Boolean)
    .join(' ');
  return L.divIcon({
    className: '',
    html: `<div class="${cls}"><span>${item.kind === 'resource' ? '📦' : cat.icon}</span>${unverified ? '<b class="pin-flag">?</b>' : ''}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
    popupAnchor: [0, -30],
  });
}

function FitBounds({ points, enabled }) {
  const map = useMap();
  useEffect(() => {
    if (!enabled || !points.length) return;
    map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 14, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, points.length]);
  return null;
}

function FlyTo({ target }) {
  const map = useMap();
  useEffect(() => {
    // No animation: animated pans can throw if the map unmounts mid-flight (e.g. drawer closes).
    if (target) map.setView(target, Math.max(map.getZoom(), 14), { animate: false });
  }, [target, map]);
  return null;
}

function ClickHandler({ onClick }) {
  useMapEvents({ click: (e) => onClick?.(e.latlng) });
  return null;
}

/**
 * items: [{ id, location (GeoJSON), title, category, urgency, status, kind?, popup? }]
 */
export default function MapView({ items = [], selectedId, onSelect, height = 380, fit = true, onMapClick, children, label = 'Map of reports' }) {
  const withCoords = useMemo(() => items.filter((i) => toLatLng(i.location)), [items]);
  const points = useMemo(() => withCoords.map((i) => toLatLng(i.location)), [withCoords]);
  const selected = withCoords.find((i) => i.id === selectedId);

  return (
    <div className="map-wrap" style={{ height }} role="region" aria-label={label}>
      <MapContainer center={MAP_CENTER} zoom={13} scrollWheelZoom zoomAnimation={false} markerZoomAnimation={false} style={{ height: '100%', width: '100%' }}>
        <TileLayer url={TILE_URL} attribution={ATTRIBUTION} />
        <FitBounds points={points} enabled={fit} />
        {selected && <FlyTo target={toLatLng(selected.location)} />}
        {onMapClick && <ClickHandler onClick={onMapClick} />}
        {withCoords.map((item) => (
          <Marker
            key={`${item.kind || 'report'}-${item.id}`}
            position={toLatLng(item.location)}
            icon={markerIcon({ ...item, selected: item.id === selectedId })}
            eventHandlers={{ click: () => onSelect?.(item.id) }}
            title={item.title}
            keyboard
          >
            <Popup>
              {item.popup ?? (
                <div>
                  <strong>{item.title}</strong>
                  <div>
                    {categoryOf(item.category).label} · {item.urgency}
                  </div>
                  <div>{REPORT_STATUS[item.status]?.label ?? item.status}</div>
                  {item.location?.approximate && <div className="muted small">Approximate location (≈1 km)</div>}
                </div>
              )}
            </Popup>
          </Marker>
        ))}
        {children}
      </MapContainer>
    </div>
  );
}
