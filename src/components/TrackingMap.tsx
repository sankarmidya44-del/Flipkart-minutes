'use client';

import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { RiderFeedHealth } from '@/types';

interface TrackingMapProps {
  darkStoreCoords: { lat: number; lng: number };
  customerCoords: { lat: number; lng: number };
  riderCoords: { lat: number; lng: number } | null;
  riderSpeedKmH: number | null;
  riderName: string | null;
  feedHealth: RiderFeedHealth;
  lastReportedAt: string | null;
  accuracyMeters: number | null;
}

export default function TrackingMap({
  darkStoreCoords,
  customerCoords,
  riderCoords,
  riderSpeedKmH,
  riderName,
  feedHealth,
  lastReportedAt,
  accuracyMeters,
}: TrackingMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const riderMarkerRef = useRef<any>(null);
  const routeLineRef = useRef<any>(null);

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });

    const map = L.map(mapContainerRef.current, {
      center: [
        (darkStoreCoords.lat + customerCoords.lat) / 2,
        (darkStoreCoords.lng + customerCoords.lng) / 2,
      ],
      zoom: 14,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    const storeIcon = L.divIcon({
      className: 'custom-leaflet-icon',
      html: `<div style="background:#2874F0;color:white;width:36px;height:36px;border-radius:50%;border:3px solid #FFE500;display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 4px 10px rgba(0,0,0,0.3);">🏪</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });

    const customerIcon = L.divIcon({
      className: 'custom-leaflet-icon',
      html: `<div style="background:#10b981;color:white;width:36px;height:36px;border-radius:50%;border:3px solid white;display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 4px 10px rgba(16,185,129,0.4);">🏠</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });

    L.marker([darkStoreCoords.lat, darkStoreCoords.lng], { icon: storeIcon })
      .bindPopup('<b>Dark Store Hub</b>')
      .addTo(map);

    L.marker([customerCoords.lat, customerCoords.lng], { icon: customerIcon })
      .bindPopup('<b>Delivery Address</b>')
      .addTo(map);

    const bounds = L.latLngBounds([
      [darkStoreCoords.lat, darkStoreCoords.lng],
      [customerCoords.lat, customerCoords.lng],
    ]);
    map.fitBounds(bounds, { padding: [50, 50] });

    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      riderMarkerRef.current = null;
      routeLineRef.current = null;
    };
  }, [darkStoreCoords.lat, darkStoreCoords.lng, customerCoords.lat, customerCoords.lng]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!riderCoords) {
      if (riderMarkerRef.current) {
        map.removeLayer(riderMarkerRef.current);
        riderMarkerRef.current = null;
      }
      if (routeLineRef.current) {
        map.removeLayer(routeLineRef.current);
        routeLineRef.current = null;
      }
      return;
    }

    const speedLabel =
      typeof riderSpeedKmH === 'number' ? `${Math.round(riderSpeedKmH)} km/h` : 'GPS';
    const badgeColor = feedHealth === 'LIVE' ? '#2874F0' : '#d97706';

    const riderIcon = L.divIcon({
      className: 'custom-leaflet-icon',
      html: `
        <div style="background:#FFE500;color:#0f172a;width:42px;height:42px;border-radius:50%;border:3px solid ${badgeColor};display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,0.3);font-size:20px;position:relative;">
          🛵
          <div style="position:absolute;top:-18px;white-space:nowrap;background:${badgeColor};color:white;font-size:9px;font-weight:800;padding:1px 6px;border-radius:4px;">
            ${speedLabel}
          </div>
        </div>
      `,
      iconSize: [42, 42],
      iconAnchor: [21, 21],
    });

    if (!riderMarkerRef.current) {
      riderMarkerRef.current = L.marker([riderCoords.lat, riderCoords.lng], {
        icon: riderIcon,
        zIndexOffset: 1000,
      })
        .bindPopup(`<b>${riderName || 'Assigned Rider'}</b>`)
        .addTo(map);
    } else {
      riderMarkerRef.current.setLatLng([riderCoords.lat, riderCoords.lng]);
      riderMarkerRef.current.setIcon(riderIcon);
    }

    if (!routeLineRef.current) {
      routeLineRef.current = L.polyline(
        [
          [riderCoords.lat, riderCoords.lng],
          [customerCoords.lat, customerCoords.lng],
        ],
        { color: '#10b981', weight: 5, opacity: 0.85, dashArray: '6, 6' }
      ).addTo(map);
    } else {
      routeLineRef.current.setLatLngs([
        [riderCoords.lat, riderCoords.lng],
        [customerCoords.lat, customerCoords.lng],
      ]);
    }
  }, [riderCoords, riderSpeedKmH, riderName, feedHealth, customerCoords.lat, customerCoords.lng]);

  const badgeStyles =
    feedHealth === 'LIVE'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : feedHealth === 'STALE'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-slate-100 text-slate-700 border-slate-300';

  const statusText =
    feedHealth === 'LIVE'
      ? `Rider GPS Live${accuracyMeters ? ` (±${Math.round(accuracyMeters)}m)` : ''}`
      : feedHealth === 'STALE'
      ? 'Rider GPS Stale (>30s since last ping)'
      : feedHealth === 'CONSENT_PENDING'
      ? 'Waiting for Rider GPS Consent'
      : feedHealth === 'OFFLINE'
      ? 'Rider GPS Offline — No Device Signal'
      : 'GPS Tracking Starts on Dispatch';

  return (
    <div className="relative w-full h-full min-h-[380px] rounded-2xl overflow-hidden shadow-inner border border-slate-200 bg-slate-100">
      <div ref={mapContainerRef} className="w-full h-full min-h-[380px] z-0" />

      <div
        className={`absolute top-3 left-3 z-[400] backdrop-blur-md px-3 py-1.5 rounded-full shadow-md flex items-center gap-2 border text-xs font-bold ${badgeStyles}`}
      >
        <span
          className={`w-2.5 h-2.5 rounded-full ${
            feedHealth === 'LIVE'
              ? 'bg-emerald-500 animate-ping'
              : feedHealth === 'STALE'
              ? 'bg-amber-500'
              : 'bg-slate-400'
          }`}
        />
        <span>{statusText}</span>
      </div>

      {lastReportedAt && (
        <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur-md px-2.5 py-1 rounded-lg shadow border border-slate-200 text-[11px] font-semibold text-slate-600">
          Last GPS update: {new Date(lastReportedAt).toLocaleTimeString()}
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          const map = mapInstanceRef.current;
          if (!map) return;
          const pts: Array<[number, number]> = [
            [darkStoreCoords.lat, darkStoreCoords.lng],
            [customerCoords.lat, customerCoords.lng],
          ];
          if (riderCoords) pts.push([riderCoords.lat, riderCoords.lng]);
          map.fitBounds(L.latLngBounds(pts), { padding: [50, 50] });
        }}
        className="absolute top-3 right-3 z-[400] bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 rounded-lg shadow-md border border-slate-200 text-xs font-bold transition"
      >
        Center Map
      </button>
    </div>
  );
}
