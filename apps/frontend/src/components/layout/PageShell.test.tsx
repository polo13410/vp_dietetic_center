import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PageShell } from './PageShell';

describe('PageShell', () => {
  it('uses the width of the screen, up to 1920 px', () => {
    render(<PageShell>contenu</PageShell>);
    expect(screen.getByText('contenu')).toHaveClass('mx-auto', 'w-full', 'max-w-[120rem]');
  });
});
