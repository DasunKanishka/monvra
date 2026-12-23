import { useState } from 'react';
import { RegisterForm } from '../components/auth/register-form';
import { BrandLogo } from '../components/shell/brand-logo';
import { HealthStatus } from '../components/shell/health-status';
import { SourceOffer } from '../components/shell/source-offer';
import { EmptyState } from '../components/ui/empty-state';
import { ThemeProvider } from '../theme/theme-provider';
import { ThemeToggle } from '../theme/theme-toggle';

const unavailableModules = [
  'Accounts and ledger',
  'Budgets',
  'Imports',
  'Reports',
];

export function App() {
  const [registered, setRegistered] = useState(false);

  return (
    <ThemeProvider>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <div className="min-h-svh bg-canvas text-ink">
        <header className="border-b border-line bg-canvas">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-[var(--spacing-page)] py-4">
            <BrandLogo />
            <ThemeToggle />
          </div>
        </header>
        <div className="mx-auto grid max-w-5xl gap-8 px-[var(--spacing-page)] py-8 md:grid-cols-[14rem_1fr]">
          <nav aria-label="Primary" className="flex flex-col gap-2">
            <a
              href="#content"
              className="border-l-2 border-brass-muted pl-3 font-medium text-ink-strong"
              aria-current="page"
            >
              Overview
            </a>
            <p className="pl-3 text-sm text-muted">Later modules</p>
            <ul className="flex flex-col gap-1 pl-3 text-sm text-muted">
              {unavailableModules.map((moduleName) => (
                <li key={moduleName}>{moduleName} — unavailable</li>
              ))}
            </ul>
          </nav>
          <main id="content" className="flex flex-col gap-6">
            <div>
              <p className="text-sm uppercase tracking-[0.16em] text-muted">
                Foundation
              </p>
              <h1 className="mt-2 font-serif text-4xl text-ink">Foundation</h1>
              <p className="mt-3 max-w-2xl text-muted">
                Own your money. Understand your future. This build provides the
                trusted shell. Financial records are not shown until the ledger
                exists.
              </p>
            </div>
            <HealthStatus />
            {registered ? (
              <EmptyState
                title="Authenticator enrollment required"
                description="The account exists. Enroll an authenticator and store backup codes before the workspace opens. Monvra will not invent figures, transactions, or charts."
              />
            ) : (
              <>
                <RegisterForm onRegistered={() => setRegistered(true)} />
                <EmptyState
                  title="No financial workspace yet"
                  description="The ledger is not available yet. Monvra will not invent figures, transactions, or charts."
                />
              </>
            )}
            <SourceOffer />
          </main>
        </div>
      </div>
    </ThemeProvider>
  );
}
