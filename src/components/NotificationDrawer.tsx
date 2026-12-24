'use client';

import React, { useState, useCallback } from 'react';
import { Bell, X, CheckCircle2, AlertTriangle, RefreshCw, Mail, MessageSquare } from 'lucide-react';
import { AuthUser } from '@/types';

interface NotificationJobRow {
  id: string;
  order_id: string | null;
  channel: 'EMAIL' | 'SMS';
  template: string;
  provider: string | null;
  status: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED';
  attempts: number;
  last_error: string | null;
  updated_at: string;
}

interface ProviderStatus {
  emailProvider: string | null;
  smsProvider: string | null;
  emailConfigured: boolean;
  smsConfigured: boolean;
}

export default function NotificationDrawer({ user }: { user?: AuthUser | null }) {
  const [isOpen, setIsOpen] = useState(false);
  const [jobs, setJobs] = useState<NotificationJobRow[]>([]);
  const [providers, setProviders] = useState<ProviderStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/notifications');
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to load notification delivery logs.');
        return;
      }
      setJobs(data.jobs || []);
      setProviders(data.providers || null);
    } catch {
      setError('Network error while checking notification delivery status.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  if (!user) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setIsOpen(true);
          void fetchStatus();
        }}
        className="fixed bottom-6 right-6 z-40 flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold px-4 py-2.5 rounded-full shadow-xl border border-slate-700 text-xs transition"
      >
        <Bell className="w-4 h-4 text-[#FFE500]" />
        <span>Delivery Alerts Status</span>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-5 h-5 text-[#FFE500]" />
                <div>
                  <h2 className="text-sm font-black">Notification Delivery Log</h2>
                  <p className="text-[11px] text-slate-400">
                    Provider status only — OTP codes are never exposed in logs
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {providers && (
              <div className="p-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                    <Mail className="w-3 h-3" /> Email Provider
                  </div>
                  <div className="font-black text-slate-800 mt-0.5">
                    {providers.emailConfigured ? providers.emailProvider : 'Not Configured'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                    <MessageSquare className="w-3 h-3" /> SMS Provider
                  </div>
                  <div className="font-black text-slate-800 mt-0.5">
                    {providers.smsConfigured ? providers.smsProvider : 'Not Configured'}
                  </div>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50">
              {loading ? (
                <div className="text-center py-8 text-xs text-slate-500">Loading delivery logs...</div>
              ) : error ? (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-bold">
                  {error}
                </div>
              ) : jobs.length === 0 ? (
                <div className="text-center py-10 text-xs text-slate-400">
                  No notification jobs recorded yet.
                </div>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    className="bg-white p-3 rounded-2xl border border-slate-200 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-800">
                        {job.order_id || 'System'} • {job.channel}
                      </span>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 ${
                          job.status === 'SENT'
                            ? 'bg-emerald-100 text-emerald-800'
                            : job.status === 'SKIPPED_UNCONFIGURED'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {job.status === 'SENT' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {job.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Provider: {job.provider || 'None'} • Attempts: {job.attempts}
                    </div>
                    {job.last_error && (
                      <div className="text-[11px] text-rose-600 bg-rose-50 p-1.5 rounded-lg">
                        {job.last_error}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="p-3 bg-white border-t border-slate-200 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => void fetchStatus()}
                className="flex items-center gap-1.5 font-bold text-[#2874F0] hover:underline"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
              <span className="text-[11px] text-slate-400">
                Real delivery via Resend / SMTP / Twilio
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
