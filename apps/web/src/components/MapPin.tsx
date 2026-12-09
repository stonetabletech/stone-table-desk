/**
 * Map with a hand-placed pin. Satellite view makes it easy to drop the pin on the right roof
 * in an estate whose street numbers Google/Waze don't know. Tiles you've viewed are cached
 * for offline use by the service worker.
 */
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { nowISO, type GeoPin } from '@stt/core';
import { Button, cx } from './ui';
import { toast } from '../lib/events';

const SA_CENTER: [number, number] = [-29.3, 25.3];

const pinIcon = L.divIcon({ className: '', html: '<div class="pin-marker"></div>', iconSize: [30, 30], iconAnchor: [15, 36] });

export function MapPin({
  pin,
  onChange,
  editable = false,
  address,
  tall,
}: {
  pin?: GeoPin | null;
  onChange?: (p: GeoPin | null) => void;
  editable?: boolean;
  address?: string;
  tall?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [busy, setBusy] = useState(false);

  const place = (lat: number, lng: number, accuracy?: number) => {
    const m = map.current;
    if (!m) return;
    if (!marker.current) {
      marker.current = L.marker([lat, lng], { icon: pinIcon, draggable: editable }).addTo(m);
      marker.current.on('dragend', () => {
        const p = marker.current!.getLatLng();
        onChangeRef.current?.({ lat: round(p.lat), lng: round(p.lng), setAt: nowISO() });
      });
    } else marker.current.setLatLng([lat, lng]);
    onChangeRef.current?.({ lat: round(lat), lng: round(lng), accuracy, setAt: nowISO() });
  };

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { zoomControl: true }).setView(pin ? [pin.lat, pin.lng] : SA_CENTER, pin ? 18 : 5);
    const street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors',
    });
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Imagery © Esri',
    });
    (editable ? sat : street).addTo(m);
    L.control.layers({ Street: street, Satellite: sat }, undefined, { position: 'topright' }).addTo(m);
    if (pin) marker.current = L.marker([pin.lat, pin.lng], { icon: pinIcon, draggable: editable }).addTo(m);
    if (editable) {
      m.on('click', (e: L.LeafletMouseEvent) => place(e.latlng.lat, e.latlng.lng));
      marker.current?.on('dragend', () => {
        const p = marker.current!.getLatLng();
        onChangeRef.current?.({ lat: round(p.lat), lng: round(p.lng), setAt: nowISO() });
      });
    }
    map.current = m;
    const t = setTimeout(() => m.invalidateSize(), 200);
    return () => {
      clearTimeout(t);
      m.remove();
      map.current = null;
      marker.current = null;
    };
    // map is created once; pin changes are applied by the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable]);

  useEffect(() => {
    if (!map.current || !pin) return;
    if (marker.current) marker.current.setLatLng([pin.lat, pin.lng]);
    else marker.current = L.marker([pin.lat, pin.lng], { icon: pinIcon, draggable: editable }).addTo(map.current);
  }, [pin, editable]);

  const useMyLocation = () => {
    if (!navigator.geolocation) return toast('Location not available on this device', 'error');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        place(pos.coords.latitude, pos.coords.longitude, Math.round(pos.coords.accuracy));
        map.current?.setView([pos.coords.latitude, pos.coords.longitude], 19);
        toast(`Pinned your current spot (±${Math.round(pos.coords.accuracy)} m). Drag the pin to adjust.`, 'success');
      },
      (err) => {
        setBusy(false);
        toast(err.message || 'Could not get your location', 'error');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const findAddress = async () => {
    if (!address) return toast('Enter the street address first', 'error');
    setBusy(true);
    try {
      // OpenStreetMap's free geocoder — only the address text is sent
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=za&q=${encodeURIComponent(address)}`);
      const list = (await res.json()) as { lat: string; lon: string }[];
      if (!list.length) toast('Address not found — zoom in on the area and tap the house instead', 'error');
      else {
        const lat = Number(list[0]!.lat);
        const lng = Number(list[0]!.lon);
        map.current?.setView([lat, lng], 17);
        if (!pin) place(lat, lng);
        toast('Found the area. Switch to Satellite and tap the exact house.', 'info');
      }
    } catch {
      toast('Address search needs internet', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-sm">
      <div ref={el} className={cx('map', tall && 'tall')} />
      {editable ? (
        <div className="row wrap">
          <Button size="sm" onClick={useMyLocation} busy={busy}>
            📍 I'm at their gate now
          </Button>
          <Button size="sm" onClick={findAddress} disabled={busy}>
            🔎 Find address
          </Button>
          {pin ? (
            <Button size="sm" variant="ghost" onClick={() => { marker.current?.remove(); marker.current = null; onChange?.(null); }}>
              Remove pin
            </Button>
          ) : null}
          <span className="tiny muted grow">Tap the map to drop the pin; drag it to adjust.</span>
        </div>
      ) : null}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
