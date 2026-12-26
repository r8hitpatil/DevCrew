import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { Providers } from './providers';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'DevCrew',
  description: 'Background coding agent monitor and approval UI',
};

export default function RootLayout(props: { readonly children: ReactNode }): ReactElement {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`dark scheme-dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <Providers>
          <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur-sm">
            <div className="mx-auto flex h-12 max-w-7xl items-center justify-between px-4">
              <Link
                href="/"
                className="font-mono text-sm font-semibold tracking-tight text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                DevCrew
              </Link>
              <span className="font-mono text-xs text-muted-foreground">agent workbench</span>
            </div>
          </header>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{props.children}</main>
        </Providers>
      </body>
    </html>
  );
}
