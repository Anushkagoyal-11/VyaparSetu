import { PlatformStatusCard } from '@/components/platform-status-card';

const PILLARS = [
  {
    title: '1. Merchant Operating System',
    description:
      'Store operations, multi-variant catalogue, traceable inventory movements, GST-ready POS billing, and staff permissions.',
  },
  {
    title: '2. Digital Storefront',
    description:
      'Shareable neighbourhood storefront URLs, QR codes, live availability, operating hours, and local ordering.',
  },
  {
    title: '3. Family Accounts & Digital Khata',
    description:
      'Merchant-isolated, append-only credit ledgers with designated payers, partial settlements, and monthly statements.',
  },
  {
    title: '4. Neighbourhood Marketplace',
    description:
      'Hyperlocal store discovery powered by PostGIS, single-store checkout first, and parent-to-merchant order orchestration.',
  },
  {
    title: '5. Shared Delivery Network',
    description:
      'Service-area polygons, delivery partner task assignments, state-machine tracking, and optional route batching.',
  },
  {
    title: '6. Voice & AI Intelligence',
    description:
      'Multilingual voice workflows and demand insights strictly gated behind deterministic, permission-checked services.',
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <header className="border-b border-slate-200 pb-8">
        <div className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
          VyaparSetu Platform Foundation
        </div>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Neighbourhood Commerce Operating System for India
        </h1>
        <p className="mt-3 max-w-3xl text-base text-slate-600">
          Modular monolith architecture connecting neighbourhood merchants, families, digital khata
          ledgers, local storefronts, and delivery operations with strict tenant isolation and
          append-only financial correctness.
        </p>
      </header>

      <div className="mt-8">
        <PlatformStatusCard />
      </div>

      <section className="mt-10" aria-labelledby="pillars-heading">
        <h2 id="pillars-heading" className="text-xl font-semibold text-slate-900">
          Six Product Pillars
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PILLARS.map((pillar) => (
            <article
              key={pillar.title}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <h3 className="text-base font-semibold text-slate-900">{pillar.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{pillar.description}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
