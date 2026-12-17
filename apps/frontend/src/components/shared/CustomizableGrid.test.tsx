import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeDto } from '@vp/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LAYOUT_SAVE_DELAY } from '../../hooks/useLayout';
import api from '../../lib/api';

import { CustomizableGrid } from './CustomizableGrid';

vi.mock('../../lib/api', () => ({ default: { get: vi.fn(), patch: vi.fn() } }));

const me = (layouts: MeDto['ui']['layouts'] = {}): MeDto => ({
  id: 'u1',
  email: 'valerie@example.fr',
  firstName: 'Valérie',
  lastName: 'Pera',
  phone: null,
  role: 'PRATICIENNE' as MeDto['role'],
  theme: 'SYSTEM',
  twoFactorEnabledAt: null,
  recoveryCodesLeft: 10,
  currency: 'EUR',
  ui: { tables: {}, layouts },
});

function setup({ profile = me(), corpulence = true } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(['me'], profile);
  render(
    <QueryClientProvider client={queryClient}>
      <CustomizableGrid
        tab="mesures"
        profile="lg"
        blocks={{
          weight: { render: () => <section>Courbe du poids</section> },
          corpulence: { render: () => <section>Courbe de corpulence</section>, available: corpulence },
          height: { render: () => null },
          timeline: { render: () => <section>Frise</section> },
        }}
      />
    </QueryClientProvider>,
  );
  return queryClient;
}

/** The blocks shown, in order */
const shown = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-layout-block]'))
    .filter((el) => getComputedStyle(el).display !== 'none' && el.childNodes.length > 0)
    .map((el) => el.dataset.layoutBlock);

const sent = () => vi.mocked(api.patch).mock.calls.at(-1)?.[1] as { tab: string; blocks: { id: string }[] | null };

describe('CustomizableGrid', () => {
  beforeEach(() => {
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.patch).mockImplementation(async (_url, body) => ({
      data: me((body as { blocks: unknown }).blocks ? { mesures: body as never } : {}),
    }));
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows the blocks in the default order, without the ones that have nothing to show, and no controls', () => {
    setup({ corpulence: false });
    expect(shown()).toEqual(['weight', 'timeline']);
    // « extras » is not on this screen; « height » rendered nothing
    expect(screen.queryByRole('button', { name: /Déplacer/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Personnaliser' })).toBeInTheDocument();
  });

  it('gives a block its width, and the whole width on a phone', () => {
    setup({ profile: me({ mesures: { blocks: [{ id: 'weight', size: 'M', hidden: false }] } }) });
    const weight = document.querySelector('[data-layout-block="weight"]')!;
    expect(weight).toHaveClass('col-span-12', 'lg:col-span-6');
    expect(document.querySelector('[data-layout-block="corpulence"]')).toHaveClass('lg:col-span-6');
  });

  it('applies her layout: order and hidden blocks', () => {
    setup({
      profile: me({
        mesures: {
          blocks: [
            { id: 'timeline', size: 'full', hidden: false },
            { id: 'weight', size: 'full', hidden: true },
          ],
        },
      }),
    });
    expect(shown()).toEqual(['timeline', 'corpulence']);
  });

  it('hides a block, lists it, shows it again, and saves each change', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Personnaliser' }));
    expect(screen.getByRole('button', { name: 'Terminer' })).toHaveFocus();
    // Even a block without data for this patient can be arranged
    expect(screen.getByRole('button', { name: 'Déplacer « Taille »' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Masquer « Poids »' }));
    expect(screen.queryByRole('button', { name: 'Déplacer « Poids »' })).not.toBeInTheDocument();
    const hidden = screen.getByRole('region', { name: 'Blocs masqués' });
    await user.click(within(hidden).getByRole('button', { name: 'Afficher « Poids »' }));
    expect(screen.getByRole('button', { name: 'Déplacer « Poids »' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Blocs masqués' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Largeur de « Toutes les mesures »'), 'M');
    await user.click(screen.getByRole('button', { name: 'Terminer' }));
    expect(screen.getByRole('button', { name: 'Personnaliser' })).toHaveFocus();
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(sent().blocks).toContainEqual({ id: 'timeline', size: 'M', hidden: false });
    expect(sent().blocks).toContainEqual({ id: 'weight', size: 'full', hidden: false });
  });

  it('goes back to the default layout with « Réinitialiser »', async () => {
    const user = userEvent.setup();
    setup({
      profile: me({
        mesures: {
          blocks: [
            { id: 'timeline', size: 'M', hidden: false },
            { id: 'weight', size: 'full', hidden: true },
          ],
        },
      }),
    });
    expect(shown()).toEqual(['timeline', 'corpulence']);
    await user.click(screen.getByRole('button', { name: 'Personnaliser' }));
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    await user.click(screen.getByRole('button', { name: 'Terminer' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/me/preferences/layout', { tab: 'mesures', blocks: null }));
    expect(shown()).toEqual(['weight', 'corpulence', 'timeline']);
  });

  it('never offers to hide the allergies', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient();
    queryClient.setQueryData(['me'], me());
    render(
      <QueryClientProvider client={queryClient}>
        <CustomizableGrid
          tab="recapitulatif"
          profile="md"
          blocks={{ allergies: { render: () => <p>Arachide</p> }, identity: { render: () => <p>Patient</p> } }}
        />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Personnaliser' }));
    expect(screen.queryByRole('button', { name: 'Masquer « Allergies »' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Largeur de « Allergies »')).not.toBeInTheDocument();
    expect(screen.getByText('Toujours affiché')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Masquer « Patient »' })).toBeInTheDocument();
  });

  it('moves a block with the keyboard and says so in French', async () => {
    // jsdom lays nothing out: stack the blocks one under the other
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const block = (this as HTMLElement).closest?.('[data-layout-block]');
      const index = block ? Array.from(block.parentElement!.children).indexOf(block) : 0;
      return { x: 0, y: index * 100, top: index * 100, left: 0, right: 600, bottom: index * 100 + 90, width: 600, height: 90, toJSON: () => ({}) };
    });
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Personnaliser' }));
    const handle = screen.getByRole('button', { name: 'Déplacer « Poids »' });
    handle.focus();
    await user.keyboard('[Space]');
    await waitFor(() => expect(handle).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText(/« Poids » (saisi, position 1 sur 4|en position 1 sur 4)/)).toBeInTheDocument();
    await user.keyboard('[ArrowDown]');
    await user.keyboard('[Space]');
    await waitFor(() => expect(screen.getByText(/« Poids » déposé en position 2 sur 4/)).toBeInTheDocument());

    const handles = screen.getAllByRole('button', { name: /^Déplacer/ }).map((b) => b.getAttribute('aria-label'));
    expect(handles).toEqual([
      'Déplacer « IMC de l’enfant selon l’âge »',
      'Déplacer « Poids »',
      'Déplacer « Taille »',
      'Déplacer « Toutes les mesures »',
    ]);
    await act(async () => new Promise((resolve) => setTimeout(resolve, LAYOUT_SAVE_DELAY + 50)));
    expect(sent().blocks!.map((b) => b.id)).toEqual(['bmi', 'corpulence', 'weight', 'height', 'extras', 'timeline']);
  });
});
