'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { X, MapPin, Check, Navigation, Plus, Trash2 } from 'lucide-react';
import { AuthUser, DeliveryAddress, SavedAddress } from '@/types';

interface AddressModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedAddress: DeliveryAddress;
  onSelectAddress: (addr: DeliveryAddress) => void;
  user?: AuthUser | null;
}

export const SAVED_ADDRESSES: DeliveryAddress[] = [
  {
    label: 'Home',
    street: 'Flat 402, Sunshine Residency, 17th Cross',
    area: 'HSR Layout, Sector 2',
    city: 'Bengaluru',
    coordinates: { lat: 12.9121, lng: 77.6446 },
  },
  {
    label: 'Office / Work',
    street: 'Tower B, 3rd Floor, Enzyme Tech Park',
    area: 'Koramangala 4th Block',
    city: 'Bengaluru',
    coordinates: { lat: 12.9345, lng: 77.6255 },
  },
  {
    label: "Friend's Place",
    street: 'Villa 14, Green Glen Layout, Bellandur',
    area: 'Outer Ring Road',
    city: 'Bengaluru',
    coordinates: { lat: 12.926, lng: 77.6762 },
  },
];

export default function AddressModal({
  isOpen,
  onClose,
  selectedAddress,
  onSelectAddress,
  user = null,
}: AddressModalProps) {
  const [accountAddresses, setAccountAddresses] = useState<SavedAddress[]>([]);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [label, setLabel] = useState('Custom');
  const [street, setStreet] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [saveToAccount, setSaveToAccount] = useState(true);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAccountAddresses = useCallback(async () => {
    if (!user) {
      setAccountAddresses([]);
      return;
    }
    try {
      const res = await fetch('/api/addresses');
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.addresses)) {
        setAccountAddresses(data.addresses);
      }
    } catch {
      // Quiet fallback to preset addresses
    }
  }, [user]);

  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => {
      void loadAccountAddresses();
    }, 0);
    return () => clearTimeout(t);
  }, [isOpen, loadAccountAddresses]);

  if (!isOpen) return null;

  const persistAddressIfSignedIn = async (addr: DeliveryAddress) => {
    if (!user) return;
    try {
      const res = await fetch('/api/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...addr, isDefault: true }),
      });
      if (res.ok) {
        void loadAccountAddresses();
      }
    } catch {
      // Non-fatal
    }
  };

  const handleDetectGps = () => {
    setGpsStatus(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('Geolocation is not supported in this browser.');
      return;
    }
    setGpsStatus('Requesting device location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const gpsAddr: DeliveryAddress = {
          label: 'Device GPS',
          street: `Lat ${pos.coords.latitude.toFixed(5)}, Lng ${pos.coords.longitude.toFixed(5)}`,
          area: 'Browser Geolocation Fix',
          city: city.trim() || 'Bengaluru',
          coordinates: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          },
        };
        onSelectAddress(gpsAddr);
        void persistAddressIfSignedIn(gpsAddr);
        setGpsStatus(null);
        onClose();
      },
      (err) => {
        setGpsStatus(`Location unavailable (${err.message}). Choose a saved or custom address.`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!street.trim() || !area.trim() || !city.trim()) return;
    const customAddr: DeliveryAddress = {
      label: label.trim() || 'Custom',
      street: street.trim(),
      area: area.trim(),
      city: city.trim(),
      coordinates: selectedAddress.coordinates,
    };
    setSaving(true);
    try {
      if (user && saveToAccount) {
        await persistAddressIfSignedIn(customAddr);
      }
      onSelectAddress(customAddr);
      setShowCustomForm(false);
      setStreet('');
      setArea('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSaved = async (id: string) => {
    const res = await fetch(`/api/addresses?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setAccountAddresses((prev) => prev.filter((a) => a.id !== id));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white max-w-md w-full rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="p-4 bg-[#2874F0] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-white/20 rounded-xl">
              <MapPin className="w-5 h-5 text-[#FFE500]" />
            </div>
            <div>
              <h3 className="font-extrabold text-base">Select Delivery Location</h3>
              <p className="text-xs text-blue-100">Served by Koramangala Dark Store #04</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 bg-blue-50/70 border-b border-blue-100 space-y-2">
          <button
            type="button"
            onClick={handleDetectGps}
            className="w-full flex items-center justify-between bg-white hover:bg-blue-50 text-[#2874F0] p-3 rounded-2xl border border-blue-200 shadow-xs font-bold text-xs transition"
          >
            <div className="flex items-center gap-2.5">
              <Navigation className="w-4 h-4 text-emerald-600 fill-current" />
              <div className="text-left">
                <div className="font-black text-slate-900">Use Current Device GPS</div>
                <div className="text-[11px] text-slate-500">
                  Requests browser geolocation permission
                </div>
              </div>
            </div>
            <span className="text-[10px] bg-emerald-100 text-emerald-800 font-black px-2 py-0.5 rounded-full uppercase">
              GPS
            </span>
          </button>
          {gpsStatus && <p className="text-[11px] font-semibold text-amber-800">{gpsStatus}</p>}
        </div>

        <div className="p-4 space-y-2.5 max-h-80 overflow-y-auto">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-extrabold text-slate-500 uppercase tracking-wider">
              {accountAddresses.length > 0 ? 'Your Saved & Preset Addresses' : 'Saved Addresses'}
            </span>
            <button
              type="button"
              onClick={() => setShowCustomForm((prev) => !prev)}
              className="text-xs font-black text-[#2874F0] flex items-center gap-1 hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showCustomForm ? 'Hide Form' : 'Enter Custom'}</span>
            </button>
          </div>

          {showCustomForm ? (
            <form
              onSubmit={handleSaveCustom}
              className="space-y-2.5 p-3 bg-slate-50 rounded-2xl border border-slate-200"
            >
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Label (e.g. Home, Studio)"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
              <input
                type="text"
                required
                minLength={3}
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="Flat / Building / Street"
                className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  minLength={2}
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="Area / Locality"
                  className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              {user && (
                <label className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
                  <input
                    type="checkbox"
                    checked={saveToAccount}
                    onChange={(e) => setSaveToAccount(e.target.checked)}
                  />
                  Save address to my account
                </label>
              )}
              <button
                type="submit"
                disabled={saving}
                className="w-full bg-[#2874F0] text-white text-xs font-black py-2 rounded-xl disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Use This Address'}
              </button>
            </form>
          ) : (
            <>
              {accountAddresses.map((addr) => {
                const isSelected =
                  selectedAddress.street === addr.street && selectedAddress.area === addr.area;
                return (
                  <div
                    key={addr.id}
                    className={`w-full p-3.5 rounded-2xl border transition flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-blue-50/60 border-[#2874F0] shadow-xs'
                        : 'bg-white hover:bg-slate-50 border-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectAddress(addr);
                        onClose();
                      }}
                      className="flex-1 text-left flex items-start gap-2.5"
                    >
                      <div
                        className={`p-2 rounded-xl mt-0.5 ${
                          isSelected ? 'bg-[#2874F0] text-white' : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                          <span>{addr.label}</span>
                          <span className="text-[9px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full">
                            SAVED
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 font-medium mt-0.5">
                          {addr.street}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {addr.area}, {addr.city}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSelected && (
                        <div className="w-6 h-6 rounded-full bg-[#2874F0] text-white flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteSaved(addr.id)}
                        title="Delete saved address"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {SAVED_ADDRESSES.map((addr) => {
                const isSelected =
                  selectedAddress.street === addr.street && selectedAddress.area === addr.area;
                return (
                  <button
                    key={addr.label}
                    type="button"
                    onClick={() => {
                      onSelectAddress(addr);
                      onClose();
                    }}
                    className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start justify-between gap-3 ${
                      isSelected
                        ? 'bg-blue-50/60 border-[#2874F0] shadow-xs'
                        : 'bg-white hover:bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div
                        className={`p-2 rounded-xl mt-0.5 ${
                          isSelected ? 'bg-[#2874F0] text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-black text-slate-900">{addr.label}</div>
                        <div className="text-xs text-slate-600 font-medium mt-0.5">
                          {addr.street}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {addr.area}, {addr.city}
                        </div>
                      </div>
                    </div>

                    {isSelected && (
                      <div className="w-6 h-6 rounded-full bg-[#2874F0] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
