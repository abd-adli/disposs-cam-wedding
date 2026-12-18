'use client';

import React, { useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import DisposableCamera from '@/components/DisposableCamera';
import { Heart, Sparkles, Image as ImageIcon } from 'lucide-react';

function WeddingCameraContent() {
  const searchParams = useSearchParams();
  const guestParam = searchParams.get('guest') || searchParams.get('guest_id') || 'Tamu_Undangan';

  const [guestId, setGuestId] = useState<string>(guestParam);
  const [recentUploads, setRecentUploads] = useState<
    Array<{ webViewLink: string; id: string; time: string }>
  >([]);

  const handleUploadSuccess = (data: { webViewLink: string; id: string }) => {
    setRecentUploads((prev) => [
      {
        ...data,
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      },
      ...prev,
    ]);
  };

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-8 flex flex-col items-center justify-center text-slate-100">
      {/* Wedding Header - Dark Slate Blue & Glowing Gold */}
      <header className="mb-6 text-center max-w-md">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/80 border border-amber-500/40 text-amber-300 text-xs tracking-wider uppercase mb-2 shadow-[0_0_15px_rgba(245,186,66,0.15)]">
          <Sparkles className="h-3 w-3 text-amber-400" />
          <span>Buku Kenangan Digital</span>
        </div>

        {/* Aksara Jawa Header */}
        <h2 className="font-serif text-amber-300/90 text-2xl tracking-widest mb-1 drop-shadow-[0_0_10px_rgba(245,186,66,0.4)]">
          ꦥꦮꦶꦮꦲꦤ꧀
        </h2>
        <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-wide text-white drop-shadow-sm">
          Adli &amp; Rima
        </h1>
        <p className="font-mono text-xs text-amber-400/90 tracking-widest mt-1">
          16 JANUARI 2027
        </p>

        <p className="mt-3 text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
          Abadikan momen hangat pernikahan kami seperti kamera analog sekali pakai. Jepretan Anda akan otomatis teroptimasi dan tersimpan di album kenangan Google Drive.
        </p>

        {/* Guest Input */}
        <div className="mt-4 flex items-center justify-center gap-2">
          <label htmlFor="guestIdInput" className="text-xs text-slate-400 font-mono">
            ID Tamu:
          </label>
          <input
            id="guestIdInput"
            type="text"
            value={guestId}
            onChange={(e) => setGuestId(e.target.value)}
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1 text-xs text-amber-200 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400/50"
            placeholder="Masukkan nama / ID"
          />
        </div>
      </header>

      {/* Disposable Camera Client Component */}
      <DisposableCamera
        guestId={guestId}
        weddingTitle="Adli & Rima"
        weddingDate="16 Jan 2027"
        onUploadSuccess={handleUploadSuccess}
      />

      {/* Recent Uploads Feed */}
      {recentUploads.length > 0 && (
        <section className="mt-8 w-full max-w-md rounded-2xl bg-slate-900/80 border border-slate-800 p-4 shadow-lg">
          <div className="flex items-center gap-2 mb-3 text-amber-300 text-xs font-semibold uppercase tracking-wider">
            <ImageIcon className="h-4 w-4" />
            <span>Foto Baru Saja Dikirim ({recentUploads.length})</span>
          </div>
          <div className="flex flex-col gap-2">
            {recentUploads.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs"
              >
                <span className="text-slate-400">
                  Jepretan #{recentUploads.length - idx} • {item.time}
                </span>
                <a
                  href={item.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-amber-400 hover:text-amber-300 underline font-medium"
                >
                  Buka di Drive &rarr;
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Footer */}
      <footer className="mt-8 text-center text-[11px] text-slate-500 flex items-center gap-1.5">
        <span>Dibuat dengan</span>
        <Heart className="h-3 w-3 text-rose-500 fill-rose-500" />
        <span>untuk para tamu Adli &amp; Rima</span>
      </footer>
    </main>
  );
}

export default function WeddingCameraPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 flex items-center justify-center text-amber-300 text-sm">
          Memuat Kamera Pawiwahan Adli &amp; Rima...
        </div>
      }
    >
      <WeddingCameraContent />
    </Suspense>
  );
}
