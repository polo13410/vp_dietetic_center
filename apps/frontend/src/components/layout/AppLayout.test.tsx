import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { AppLayout } from './AppLayout';

vi.mock('./Header', () => ({ Header: () => <header /> }));
vi.mock('./Sidebar', () => ({ Sidebar: () => <nav /> }));
vi.mock('../audit/SignalsBanner', () => ({ SignalsBanner: () => <p>signaux</p> }));
vi.mock('../../hooks/useMe', () => ({ useThemeFromAccount: () => undefined }));

describe('AppLayout', () => {
  it('lets the page scroll: no inner area does, absolutely positioned content stays in the page', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/settings" element={<input type="radio" className="sr-only" aria-label="Clair" />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const main = screen.getByRole('main');
    expect(main).toHaveClass('relative');
    // `hidden` or `auto` here would scroll instead of the page, and unstick the header
    for (let el: HTMLElement | null = main; el; el = el.parentElement) {
      expect(el.className).not.toMatch(/overflow-(y-)?(auto|scroll|hidden)/);
    }
    expect(main).toContainElement(screen.getByLabelText('Clair'));
  });

  it('starts a new page at its top, but leaves the position to the browser on « Back »', async () => {
    const scrollTo = vi.mocked(window.scrollTo);
    function Go() {
      const navigate = useNavigate();
      return (
        <>
          <button onClick={() => navigate('/b')}>suivant</button>
          <button onClick={() => navigate('/c#poids')}>bloc</button>
          <button onClick={() => navigate(-1)}>retour</button>
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={['/a']}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="*" element={<Go />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    scrollTo.mockClear();
    fireEvent.click(screen.getByText('suivant'));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
    fireEvent.click(screen.getByText('retour'));
    fireEvent.click(screen.getByText('bloc'));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('shows the security signals banner on every page but the access log', () => {
    const at = (path: string) =>
      render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="*" element={null} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
    const audit = at('/admin/audit');
    expect(screen.queryByText('signaux')).not.toBeInTheDocument();
    audit.unmount();
    at('/admin/users');
    expect(screen.getByText('signaux')).toBeInTheDocument();
  });
});
