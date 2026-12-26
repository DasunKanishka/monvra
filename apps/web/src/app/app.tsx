import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ConvertForm } from '../components/fx/convert-form';
import { RateBook } from '../components/fx/rate-book';
import { BudgetPanel } from '../components/budget/budget-panel';
import { PlanningPanel } from '../components/planning/planning-panel';
import { InvestmentsPanel } from '../components/investments/investments-panel';
import { BusinessPanel } from '../components/business/business-panel';
import { IntelligencePanel } from '../components/intelligence/intelligence-panel';
import { ReportsPanel } from '../components/reporting/reports-panel';
import { ImportPanel } from '../components/import/import-panel';
import { DeveloperPlatformPanel } from '../components/developer-platform/developer-platform-panel';
import {
  HouseholdPanel,
  type WorkspaceSummary,
} from '../components/household/household-panel';
import { AccountList } from '../components/ledger/account-list';
import { Reconciliation } from '../components/ledger/reconciliation';
import { TransactionForm } from '../components/ledger/transaction-form';
import { AccountData } from '../components/auth/account-data';
import { AccountSettings } from '../components/auth/account-settings';
import { LoginForm } from '../components/auth/login-form';
import { PreferenceSettings } from '../components/auth/preference-settings';
import { RecoveryNotice } from '../components/auth/recovery-notice';
import { RegisterForm } from '../components/auth/register-form';
import { TotpChallengeForm } from '../components/auth/totp-challenge';
import { TotpEnrollmentForm } from '../components/auth/totp-enrollment';
import { BrandLogo } from '../components/shell/brand-logo';
import { BackupStatus } from '../components/shell/backup-status';
import { HealthStatus } from '../components/shell/health-status';
import { SourceOffer } from '../components/shell/source-offer';
import { Button } from '../components/ui/button';
import { LoadingState } from '../components/ui/loading-state';
import { FormErrorDescriptions } from '../components/ui/form-error-descriptions';
import { getSession, signOut, type AuthSession } from '../lib/auth';
import {
  installWorkspaceFetch,
  setSelectedWorkspaceId,
} from '../lib/workspace';
import { ThemeProvider } from '../theme/theme-provider';
import { ThemeToggle } from '../theme/theme-toggle';

const unavailableModules: string[] = [];

export function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [pendingChallenge, setPendingChallenge] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedWorkspace, setSelectedWorkspace] =
    useState<WorkspaceSummary | null>(null);

  const refreshSession = useCallback(async () => {
    const nextSession = await getSession();
    setSession(nextSession);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  async function handleSignOut() {
    await signOut();
    setPendingChallenge(false);
    setSelectedWorkspaceId(null);
    setSelectedWorkspace(null);
    setSession(null);
  }

  const awaitingSecondFactor = Boolean(
    session?.user.twoFactorEnabled &&
    session.session.twoFactorVerified !== true,
  );
  const workspaceOpen = Boolean(
    session?.user.twoFactorEnabled &&
    session.session.twoFactorVerified === true,
  );
  const householdSelected = selectedWorkspace?.kind === 'household';
  const workspaceReadOnly =
    householdSelected && selectedWorkspace?.role === 'viewer';
  const surfaceKey =
    selectedWorkspace?.kind === 'household' ? selectedWorkspace.id : 'personal';

  useLayoutEffect(() => {
    if (!workspaceOpen) {
      return;
    }
    return installWorkspaceFetch();
  }, [workspaceOpen]);

  useLayoutEffect(() => {
    setSelectedWorkspaceId(
      selectedWorkspace?.kind === 'household' ? selectedWorkspace.id : null,
    );
  }, [selectedWorkspace]);

  const authenticationView = loading
    ? 'loading'
    : workspaceOpen
      ? 'workspace'
      : pendingChallenge || awaitingSecondFactor
        ? 'challenge'
        : session
          ? 'enrollment'
          : 'signed-out';
  const previousView = useRef(authenticationView);
  useEffect(() => {
    const previous = previousView.current;
    previousView.current = authenticationView;
    if (
      previous !== 'loading' &&
      previous !== authenticationView &&
      authenticationView !== 'loading'
    ) {
      document.getElementById('content')?.focus();
    }
  }, [authenticationView]);

  function handleSelectWorkspace(workspace: WorkspaceSummary) {
    setSelectedWorkspaceId(
      workspace.kind === 'household' ? workspace.id : null,
    );
    setSelectedWorkspace(workspace);
  }

  return (
    <ThemeProvider>
      <FormErrorDescriptions />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <div className="min-h-svh bg-canvas text-ink">
        <header className="border-b border-line bg-canvas">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-[var(--spacing-page)] py-4">
            <BrandLogo />
            <div className="flex flex-wrap items-center gap-3">
              {session ? (
                <Button variant="outline" onClick={() => void handleSignOut()}>
                  Sign out
                </Button>
              ) : null}
              <ThemeToggle />
            </div>
          </div>
        </header>
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-8 px-[var(--spacing-page)] py-8 md:grid-cols-[14rem_minmax(0,1fr)]">
          <nav
            aria-label="Primary"
            className="grid min-w-0 grid-cols-2 gap-2 md:flex md:flex-col"
          >
            <a
              href="#content"
              className="border-l-2 border-brass-muted pl-3 font-medium text-ink-strong"
              aria-current="page"
            >
              Overview
            </a>
            <a href="#accounts" className="pl-3 text-sm text-ink">
              Accounts
            </a>
            <a href="#transactions" className="pl-3 text-sm text-ink">
              Transactions
            </a>
            <a href="#reconciliation" className="pl-3 text-sm text-ink">
              Reconciliation
            </a>
            <a href="#imports" className="pl-3 text-sm text-ink">
              Imports
            </a>
            <a href="#budgets" className="pl-3 text-sm text-ink">
              Budgets
            </a>
            <a href="#planning" className="pl-3 text-sm text-ink">
              Planning
            </a>
            <a href="#investments" className="pl-3 text-sm text-ink">
              Investments
            </a>
            <a href="#business" className="pl-3 text-sm text-ink">
              Business
            </a>
            <a href="#intelligence" className="pl-3 text-sm text-ink">
              Intelligence
            </a>
            <a href="#reports" className="pl-3 text-sm text-ink">
              Reports
            </a>
            <a href="#household" className="pl-3 text-sm text-ink">
              Household
            </a>
            <a href="#developer-platform" className="pl-3 text-sm text-ink">
              Developer-platform
            </a>
            <a href="#rate-book" className="pl-3 text-sm text-ink">
              FX rates
            </a>
            {unavailableModules.length > 0 ? (
              <>
                <p className="pl-3 text-sm text-muted">Later modules</p>
                <ul className="flex flex-col gap-1 pl-3 text-sm text-muted">
                  {unavailableModules.map((moduleName) => (
                    <li key={moduleName}>{moduleName} — unavailable</li>
                  ))}
                </ul>
              </>
            ) : null}
          </nav>
          <main
            id="content"
            tabIndex={-1}
            className="flex min-w-0 flex-col gap-6"
          >
            {loading ? (
              <>
                <h1 className="sr-only">Monvra</h1>
                <LoadingState label="Checking session" />
              </>
            ) : null}
            {!loading && !session && !pendingChallenge ? (
              <>
                <div>
                  <p className="text-sm uppercase tracking-[0.16em] text-muted">
                    Account
                  </p>
                  <h1 className="mt-2 font-serif text-4xl text-ink">
                    Sign in to Monvra
                  </h1>
                  <p className="mt-3 max-w-2xl text-muted">
                    The financial workspace stays closed until you sign in and
                    complete authenticator verification.
                  </p>
                </div>
                <LoginForm
                  onSignedIn={(result) => {
                    if (result.twoFactorRedirect) {
                      setPendingChallenge(true);
                      return;
                    }
                    void refreshSession();
                  }}
                />
                <RegisterForm onRegistered={() => void refreshSession()} />
                <RecoveryNotice />
              </>
            ) : null}
            {!loading && (pendingChallenge || awaitingSecondFactor) ? (
              <TotpChallengeForm
                onVerified={() => {
                  setPendingChallenge(false);
                  void refreshSession();
                }}
              />
            ) : null}
            {!loading && session && !session.user.twoFactorEnabled ? (
              <TotpEnrollmentForm onEnrolled={() => void refreshSession()} />
            ) : null}
            {!loading && workspaceOpen ? (
              <>
                <div>
                  <p className="text-sm uppercase tracking-[0.16em] text-muted">
                    Foundation
                  </p>
                  <h1 className="mt-2 font-serif text-4xl text-ink">
                    Foundation
                  </h1>
                  <p className="mt-3 max-w-2xl text-muted">
                    Own your money. Understand your future. Open accounts and
                    categories when you are ready. Monvra will not invent
                    figures, transactions, or charts.
                  </p>
                </div>
                <BackupStatus />
                <HealthStatus />
                <HouseholdPanel
                  selectedWorkspaceId={selectedWorkspace?.id ?? null}
                  onSelectWorkspace={handleSelectWorkspace}
                  {...(session?.user.email
                    ? { currentEmail: session.user.email }
                    : {})}
                />
                <DeveloperPlatformPanel />
                <div key={surfaceKey} className="flex flex-col gap-6">
                  <AccountList readOnly={workspaceReadOnly} />
                  <TransactionForm
                    readOnly={workspaceReadOnly}
                    {...(session?.user.id
                      ? {
                          draftScope: {
                            userId: session.user.id,
                            workspaceId: surfaceKey,
                          },
                        }
                      : {})}
                  />
                  <Reconciliation readOnly={workspaceReadOnly} />
                  <ImportPanel readOnly={workspaceReadOnly} />
                  <BudgetPanel readOnly={workspaceReadOnly} />
                  <PlanningPanel readOnly={workspaceReadOnly} />
                  <InvestmentsPanel readOnly={workspaceReadOnly} />
                  <BusinessPanel readOnly={workspaceReadOnly} />
                  <IntelligencePanel readOnly={workspaceReadOnly} />
                  <ReportsPanel />
                </div>
                <div id="rate-book">
                  <RateBook />
                </div>
                <ConvertForm />
                <PreferenceSettings />
                <AccountSettings />
                <AccountData
                  {...(session?.user.id ? { userId: session.user.id } : {})}
                  onDeleted={() => void handleSignOut()}
                />
              </>
            ) : null}
            <SourceOffer />
          </main>
        </div>
      </div>
    </ThemeProvider>
  );
}
