import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChartTip } from './ChartTip';

describe('ChartTip', () => {
  afterEach(() => vi.restoreAllMocks());

  it('goes under the mark when the box has no room above it', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80);
    const { rerender } = render(<ChartTip anchor={{ left: 100, top: 20, height: 24, width: 400 }}>Tip</ChartTip>);
    expect(screen.getByRole('tooltip')).toHaveStyle({ top: '44px' });
    expect(screen.getByRole('tooltip')).not.toHaveClass('-translate-y-full');

    rerender(<ChartTip anchor={{ left: 100, top: 200, height: 24, width: 400 }}>Tip</ChartTip>);
    expect(screen.getByRole('tooltip')).toHaveStyle({ top: '200px' });
    expect(screen.getByRole('tooltip')).toHaveClass('-translate-y-full');
  });
});
