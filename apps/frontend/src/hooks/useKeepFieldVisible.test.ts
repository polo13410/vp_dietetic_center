import { act, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revealOffset, scrollParent, useKeepFieldVisible } from './useKeepFieldVisible';

describe('revealOffset', () => {
  // iPad landscape with the keyboard open: about 400 px left at the top of the screen
  const top = 0;
  const bottom = 400;

  it('leaves a visible field alone', () => {
    expect(revealOffset({ top: 100, bottom: 144 }, top, bottom)).toBe(0);
  });

  it('leaves a field Safari scrolled right to the edge alone', () => {
    expect(revealOffset({ top: 356, bottom: 400 }, top, bottom)).toBe(0);
  });

  it('raises a field hidden by the keyboard just above it', () => {
    expect(revealOffset({ top: 600, bottom: 644 }, top, bottom)).toBe(268);
  });

  it('brings a field above the screen back down', () => {
    expect(revealOffset({ top: -100, bottom: -56 }, top, bottom)).toBe(-124);
  });

  it('shows the top of a field taller than the free area', () => {
    expect(revealOffset({ top: 300, bottom: 900 }, top, bottom)).toBe(276);
  });
});

describe('scrollParent', () => {
  it('finds the scrolling container, null when it is the page', () => {
    const main = document.createElement('main');
    main.style.overflowY = 'auto';
    const input = document.createElement('input');
    main.append(input);
    document.body.append(main);
    expect(scrollParent(input)).toBe(main);
    main.style.overflowY = 'visible';
    expect(scrollParent(input)).toBeNull();
    main.remove();
  });
});

describe('useKeepFieldVisible', () => {
  function Form() {
    const { ref } = useKeepFieldVisible<HTMLDivElement>();
    return createElement('main', { style: { overflowY: 'auto' } }, createElement('div', { ref }, createElement('input')));
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const { container } = render(createElement(Form));
    const main = container.querySelector('main')!;
    const input = container.querySelector('input')!;
    main.scrollBy = vi.fn();
    const windowScroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    // Below the bottom of the screen (jsdom: 768 px high)
    input.getBoundingClientRect = () => ({ top: 900, bottom: 944, height: 44 }) as DOMRect;
    return { main, input, windowScroll };
  }

  it('raises a focused field hidden by the keyboard, in its container', () => {
    const { main, input, windowScroll } = setup();
    act(() => input.focus());
    act(() => vi.advanceTimersByTime(400));
    expect(main.scrollBy).toHaveBeenCalledTimes(1);
    expect(main.scrollBy).toHaveBeenCalledWith({ top: 900 + 44 - window.innerHeight + 24 });
    expect(windowScroll).not.toHaveBeenCalled();
  });

  it('scrolls the page when nothing around the field scrolls', () => {
    const { main, input, windowScroll } = setup();
    main.style.overflowY = 'visible';
    act(() => input.focus());
    act(() => vi.advanceTimersByTime(400));
    expect(windowScroll).toHaveBeenCalledExactlyOnceWith({ top: 900 + 44 - window.innerHeight + 24 });
  });

  it('never scrolls while typing', () => {
    const { main, input } = setup();
    act(() => input.focus());
    act(() => vi.advanceTimersByTime(400));
    vi.mocked(main.scrollBy).mockClear();
    for (const value of ['a', 'ab', 'abc']) fireEvent.input(input, { target: { value } });
    act(() => vi.advanceTimersByTime(1000));
    expect(main.scrollBy).not.toHaveBeenCalled();
  });
});
