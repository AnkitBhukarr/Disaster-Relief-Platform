import { useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { MAP_CENTER } from '../lib/constants.js';
import { useEffect } from 'react';

const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const pinIcon = L.divIcon({ className: '', html: '<div class="map-pin pick"><span>📍</span></div>', iconSize: [34, 34], iconAnchor: [17, 34] });

function Clicker({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
function Recenter({ pos }) {
  const map = useMap();
  useEffect(() => {
    if (pos) map.setView(pos, Math.max(map.getZoom(), 15), { animate: false });
  }, [pos, map]);
  return null;
}

// value: { lat, lng } | null
export default function LocationPicker({ value, onChange, error }) {
  const [geoState, setGeoState] = useState({ asking: false, status: '', consent: false });
  const [manual, setManual] = useState(false);
  const pos = value ? [value.lat, value.lng] : null;

  const useMyLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoState((s) => ({ ...s, status: 'Your browser does not support location. Tap the map to place a pin instead.' }));
      return;
    }
    setGeoState((s) => ({ ...s, status: 'Finding your location…' }));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        onChange({ lat: p.coords.latitude, lng: p.coords.longitude });
        setGeoState((s) => ({ ...s, status: `Location found (accuracy about ${Math.round(p.coords.accuracy)} m). Drag or tap the map to adjust.` }));
      },
      () => setGeoState((s) => ({ ...s, status: 'Could not get your location. Tap the map to place a pin instead.' })),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="location-picker">
      {!geoState.asking ? (
        <button type="button" className="btn btn-secondary" onClick={() => setGeoState((s) => ({ ...s, asking: true }))}>
          📍 Use my current location
        </button>
      ) : (
        <div className="consent-box">
          <p>
            <strong>Before we use your location:</strong> your browser will share your current position with this site. It is used only to place
            this report on the map. Public views show an approximate area (about 1 km), never your exact position.
          </p>
          <div className="row">
            <button type="button" className="btn" onClick={useMyLocation}>
              I agree — share my location
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setGeoState({ asking: false, status: '' })}>
              No thanks, I’ll place a pin
            </button>
          </div>
        </div>
      )}
      {geoState.status && (
        <p className="hint" role="status">
          {geoState.status}
        </p>
      )}
      <p className="hint">Or tap the map to place a pin at the approximate location.</p>
      <div className={`map-wrap small ${error ? 'has-error' : ''}`} style={{ height: 260 }}>
        <MapContainer center={pos ?? MAP_CENTER} zoom={13} zoomAnimation={false} style={{ height: '100%', width: '100%' }}>
          <TileLayer url={TILE_URL} attribution="&copy; OpenStreetMap contributors" />
          <Clicker onPick={(lat, lng) => onChange({ lat, lng })} />
          <Recenter pos={pos} />
          {pos && (
            <Marker
              position={pos}
              icon={pinIcon}
              draggable
              eventHandlers={{ dragend: (e) => onChange({ lat: e.target.getLatLng().lat, lng: e.target.getLatLng().lng }) }}
            />
          )}
        </MapContainer>
      </div>
      <button type="button" className="link-btn" onClick={() => setManual((m) => !m)}>
        {manual ? 'Hide coordinates' : 'Map not loading? Enter coordinates instead'}
      </button>
      {manual && (
        <div className="row">
          <label>
            Latitude
            <input type="number" step="any" min={-90} max={90} value={value?.lat ?? ''} onChange={(e) => onChange({ lat: Number(e.target.value), lng: value?.lng ?? 0 })} />
          </label>
          <label>
            Longitude
            <input type="number" step="any" min={-180} max={180} value={value?.lng ?? ''} onChange={(e) => onChange({ lat: value?.lat ?? 0, lng: Number(e.target.value) })} />
          </label>
        </div>
      )}
      {pos && (
        <p className="hint">
          Pin: {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
        </p>
      )}
    </div>
  );
}
