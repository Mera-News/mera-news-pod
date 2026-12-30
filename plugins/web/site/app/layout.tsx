import type { Metadata, Viewport } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Gate } from '@/components/gate';
import { MarkDefs } from '@/components/glyphs/defs';
import { OldAddress } from '@/components/old-address';
import { SessionProvider } from '@/components/session';
import { Frame } from '@/components/shell/frame';
import { APPEARANCE_SCRIPT } from '@/lib/appearance';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mera News',
  description: 'Your news, top stories and your profile, from Mera News on this computer.',
  icons: { icon: '/mark.png', apple: '/apple-touch-icon.png' },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Mera News', statusBarStyle: 'black-translucent' },
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  colorScheme: 'dark light',
  viewportFit: 'cover',
  themeColor: '#1f1f1f',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The head script sets data-theme before React loads.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_SCRIPT }} />
      </head>
      <body className="flex h-dvh flex-col overflow-hidden bg-base font-sans text-ink antialiased">
        <MarkDefs />
        <SessionProvider>
          <Gate>
            {/* Inside the gate, so a link's one-time code is spent before an old address moves on. */}
            <OldAddress />
            <Suspense>
              <Frame>{children}</Frame>
            </Suspense>
          </Gate>
        </SessionProvider>
      </body>
    </html>
  );
}
