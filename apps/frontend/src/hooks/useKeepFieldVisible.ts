import { type KeyboardEvent, useEffect, useState } from 'react';

const MARGIN = 24;
/** Time for the iPad keyboard to slide up (and Safari to scroll) before measuring what it hides */
const KEYBOARD_DELAY = 350;

/**
 * How far to scroll so a field is visible between `top` and `bottom` (the part of the screen the
 * keyboard leaves free): 0 when it already is, else just enough to bring it `MARGIN` inside the
 * edge it crossed. Small moves only: a field Safari has already scrolled into view stays put.
 */
export function revealOffset(field: { top: number; bottom: number }, top: number, bottom: number): number {
  if (field.top >= top && field.bottom <= bottom) return 0;
  // Above the free area, or taller than it: show its top
  if (field.top < top || field.bottom - field.top > bottom - top - 2 * MARGIN) return field.top - top - MARGIN;
  return field.bottom - bottom + MARGIN;
}

/** What scrolls the field when it is not the page: a dialog. */
export function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * Keeps the field being typed in visible above the iPad's virtual keyboard (docs/DESIGN.md § 5).
 * The keyboard covers the page (or the dialog) without resizing it: once a field is focused, and
 * when the keyboard opens further, this scrolls it just above the keyboard if Safari
 * left it hidden. Never while typing: Safari keeps the caret visible itself, and scrolling on
 * every key made the page jump. `keyboardInset` is the height hidden by the keyboard, to add
 * below the content so the last field can rise.
 * `ref` is a callback ref, so it also works on an element mounted later (a dialog's content).
 */
export function useKeepFieldVisible<T extends HTMLElement>() {
  const [root, setRoot] = useState<T | null>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    if (!root) return;
    const viewport = window.visualViewport;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inset = 0;

    const reveal = () => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement) || !root.contains(el) || !el.matches('input, textarea, select')) return;
      const scroller = scrollParent(el);
      const screenTop = viewport?.offsetTop ?? 0;
      const bottom = screenTop + (viewport?.height ?? window.innerHeight);
      // The sticky header hides the top of the page, not of a dialog
      const header = scroller ? 0 : parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const top = Math.max(screenTop, header);
      const rect = el.getBoundingClientRect();
      if (rect.height === 0) return; // not laid out (hidden)
      const offset = revealOffset(rect, top, bottom);
      // Instant: a smooth scroll measured while Safari scrolls too lands anywhere
      if (offset !== 0) (scroller ?? window).scrollBy?.({ top: offset });
    };
    const revealLater = () => {
      clearTimeout(timer);
      timer = setTimeout(reveal, KEYBOARD_DELAY);
    };
    const onResize = () => {
      if (!viewport) return;
      // Zooming also shrinks the visual viewport: only count the keyboard at normal scale
      const hidden = viewport.scale > 1.01 ? 0 : window.innerHeight - viewport.height - viewport.offsetTop;
      const next = Math.max(0, Math.round(hidden));
      if (next === inset) return;
      const opened = next > inset;
      inset = next;
      setKeyboardInset(next);
      // Only when the keyboard covers more: other resizes (closing it, toolbars) hide nothing new
      if (opened) revealLater();
    };

    root.addEventListener('focusin', revealLater);
    viewport?.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      root.removeEventListener('focusin', revealLater);
      viewport?.removeEventListener('resize', onResize);
    };
  }, [root]);

  return { ref: setRoot, node: root, keyboardInset };
}

/**
 * On a form: the keyboard's « Suivant » / Enter key goes to the next field, like on paper, and
 * only submits from the last one. Text areas keep Enter for new lines.
 */
export function focusNextOnEnter(event: KeyboardEvent<HTMLFormElement>) {
  const target = event.target;
  if (event.key !== 'Enter' || !(target instanceof HTMLInputElement) || event.nativeEvent.isComposing) return;
  const fields = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('input:not([type=hidden]):not(:disabled), textarea:not(:disabled)'),
  );
  const next = fields[fields.indexOf(target) + 1];
  if (!next) return;
  event.preventDefault();
  next.focus();
}
