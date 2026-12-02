'use client';

import { LangProvider } from '@/components/i18n';
import ErrorPage from './error';
import './globals.css';

// Replaces the root layout when it fails (e.g. the sidebar), so it brings its own html, styles and language.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <LangProvider>
          <main style={{ maxWidth: 640, margin: '48px auto', padding: '0 16px', fontFamily: 'system-ui, sans-serif' }}><ErrorPage error={error} reset={retry} /></main>
        </LangProvider>
      </body>
    </html>
  );
}
