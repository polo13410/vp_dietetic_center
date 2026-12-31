import { useEffect } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';

import { useThemeFromAccount } from '../../hooks/useMe';
import { SignalsBanner } from '../audit/SignalsBanner';

import { Header } from './Header';
import { PageShell } from './PageShell';
import { Sidebar } from './Sidebar';

export function AppLayout() {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  useThemeFromAccount();

  // A new page starts at its top; « Back » keeps the position the browser restores, a hash its block
  useEffect(() => {
    if (navigationType !== 'POP' && !hash) window.scrollTo(0, 0);
    // Only when the page changes
  }, [pathname]);

  // The page itself scrolls, the sidebar and the header stick: no inner area can hold the scroll, and
  // Safari's own gestures work (docs/DESIGN.md § 5). `clip`, unlike `hidden`, keeps `sticky` working.
  return (
    <div className="relative flex min-h-dvh bg-background">
      <div aria-hidden className="fixed inset-x-0 top-0 z-30 h-[var(--app-top)] bg-card" />
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col pt-[var(--app-top)]">
        <Header />
        <main className="relative flex-1 overflow-x-clip">
          <PageShell>
            {/* Admins see unacknowledged security signals on every page but the one that lists them */}
            {pathname !== '/admin/audit' && <SignalsBanner />}
            <Outlet />
          </PageShell>
        </main>
      </div>
    </div>
  );
}
