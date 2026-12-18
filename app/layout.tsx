import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Pawiwahan Disposable Camera',
  description: 'Capture wedding memories with vintage disposable camera vibes',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* Noto Sans Javanese for authentic Aksara Jawa and Almendra / Marcellus for royal Javanese wedding vibe */}
        <link
          href="https://fonts.googleapis.com/css2?family=Marcellus&family=Noto+Sans+Javanese:wght@400;700&family=Playfair+Display:ital,wght@0,600;1,400&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-neutral-950 text-neutral-100 antialiased selection:bg-amber-500 selection:text-black">
        {children}
      </body>
    </html>
  );
}
