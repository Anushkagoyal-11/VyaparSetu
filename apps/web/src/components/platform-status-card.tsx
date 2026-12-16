'use client';

import { useEffect, useState } from 'react';

interface WebHealthPayload {
  status: string;
  service: string;
  environment: string;
  upstreamApi: 'up' | 'unreachable';
  timestamp: string;
}

export function PlatformStatusCard() {
  const [health, setHealth] = useState<WebHealthPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/health', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as WebHealthPayload;
      })
      .then((data) => {
        if (active) {
          setHealth(data);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load status');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <section
      aria-label="Platform runtime status"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Release 0 — Engineering Foundation
          </p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">Runtime &amp; Connectivity</h2>
        </div>
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
            health?.upstreamApi === 'up'
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
          }`}
        >
          {error
            ? `Status Error (${error})`
            : health
              ? health.upstreamApi === 'up'
                ? 'Web + API Connected'
                : 'Web Ready (API Offline)'
              : 'Checking runtime...'}
        </span>
      </div>

      <dl className="mt-5 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-slate-500">Web App</dt>
          <dd className="mt-1 font-mono font-medium text-slate-900">
            {health ? health.status.toUpperCase() : 'LOADING'}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-slate-500">Core API (/api/v1)</dt>
          <dd className="mt-1 font-mono font-medium text-slate-900">
            {health ? health.upstreamApi.toUpperCase() : 'CHECKING'}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-slate-500">Environment</dt>
          <dd className="mt-1 font-mono font-medium text-slate-900">
            {health ? health.environment : '—'}
          </dd>
        </div>
      </dl>
    </section>
  );
}
