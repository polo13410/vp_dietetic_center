import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { Header } from './Header';
import { Sidebar } from './Sidebar';

vi.mock('../../hooks/use-media-query', () => ({ useMediaQuery: () => false }));
vi.mock('../../hooks/useAuth', () => ({
  useCurrentUser: () => ({ firstName: 'Valérie', lastName: 'Dupont', role: 'PRATICIENNE' }),
  useLogout: () => ({ mutate: vi.fn() }),
}));
vi.mock('../search/GlobalSearchDialog', () => ({ GlobalSearchDialog: () => null }));
vi.mock('../ui/theme-toggle', () => ({ ThemeToggle: () => null }));

describe('Sidebar on a phone', () => {
  it('has no rail there, the header’s « Menu » opens the full sidebar', () => {
    render(
      <MemoryRouter>
        <Header />
        <Sidebar />
      </MemoryRouter>,
    );

    // The rail is hidden below `sm`, the header button is only shown there
    expect(screen.getByRole('complementary', { name: 'Menu principal' })).toHaveClass('hidden', 'sm:flex');
    const [headerButton] = screen.getAllByRole('button', { name: 'Ouvrir le menu' });
    expect(headerButton).toHaveClass('sm:hidden');

    fireEvent.click(headerButton);
    expect(screen.getAllByRole('complementary', { name: 'Menu principal' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Fermer le menu' })).toBeVisible();
  });
});
