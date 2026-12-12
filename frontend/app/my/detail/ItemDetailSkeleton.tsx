"use client";

import { useLanguage } from "@/app/context/languageContext";

const statPlaceholder = "h-12 rounded-2xl bg-white/10 md:h-14 lg:h-16";

export default function ItemDetailSkeleton() {
  const { t } = useLanguage();

  return (
    <main className="min-h-screen">
      <div role="status" aria-busy="true" aria-label={t.itemDetail.loading}
        className="mx-auto max-w-[1440px] p-3 py-6 sm:p-5 lg:p-8">
        <div aria-hidden="true" className="motion-safe:animate-pulse">
          <div className="mb-6 flex flex-col gap-4">
            <div className="h-5 w-36 rounded bg-white/10" />
            <div className="flex items-end gap-4 lg:gap-6">
              <div className="size-24 shrink-0 rounded-2xl bg-white/10 lg:size-40" />
              <div className="flex min-w-0 flex-col gap-2">
                <div className="h-3 w-16 max-w-full rounded bg-white/10" />
                <div className="h-8 w-40 max-w-full rounded bg-white/10 sm:w-64 lg:h-12 lg:w-96" />
                <div className="h-4 w-32 max-w-full rounded bg-white/10 sm:w-48" />
              </div>
            </div>
          </div>

          <div className="mb-4 flex flex-col items-center justify-between gap-3 lg:flex-row">
            <div className="h-8 w-56 max-w-full rounded-lg bg-white/10 lg:w-72" />
            <div className="h-10 w-80 max-w-full rounded-xl bg-white/10" />
          </div>

          <div className="mb-6">
            <div className="mb-3 h-7 w-32 rounded bg-white/10" />
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:gap-4">
              {Array.from({ length: 8 }, (_, index) => <div key={index} className={statPlaceholder} />)}
            </div>
          </div>

          <div className="mb-6">
            <div className="mb-3 h-7 w-28 rounded bg-white/10" />
            <div className="grid gap-2 sm:grid-cols-3 lg:gap-4">
              {Array.from({ length: 3 }, (_, index) => <div key={index} className={statPlaceholder} />)}
            </div>
          </div>

          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="h-7 w-32 rounded bg-white/10" />
            <div className="h-8 w-36 rounded-lg bg-white/10" />
          </div>
          <div className="h-72 rounded-2xl bg-white/10" />
        </div>
      </div>
    </main>
  );
}
