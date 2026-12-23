import { useEffect, useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ModalDialog } from '../ui/ModalDialog';

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useEffect: vi.fn(),
  useRef: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps focus and Escape in Settings when the timeout mounts behind it', () => {
  const panels: Panel[] = [];
  const doc = Object.assign(new EventTarget(), {
    activeElement: null as Panel | null,
    querySelectorAll: () => panels,
  });
  class Panel {
    focus() { doc.activeElement = this; }
    querySelectorAll() { return []; }
    contains(element: unknown) { return element === this; }
  }
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLElement', Panel);

  function mount(titleId: string, onEscape: () => void) {
    const panel = new Panel();
    // In App, the timeout precedes Settings in DOM order even if mounted later.
    panels.unshift(panel);
    const cleanups: (() => void)[] = [];
    vi.mocked(useRef).mockReturnValueOnce({ current: panel }).mockReturnValueOnce({ current: null });
    vi.mocked(useEffect).mockImplementation((effect) => {
      const cleanup = effect();
      if (cleanup) cleanups.push(cleanup);
    });
    ModalDialog({ titleId, panelClassName: '', children: null, onEscape });
    return {
      panel,
      unmount() {
        panels.splice(panels.indexOf(panel), 1);
        if (doc.activeElement === panel) doc.activeElement = null;
        cleanups.forEach((cleanup) => cleanup());
      },
    };
  }
  const keydown = (key: string) => doc.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
  const close = vi.fn();
  const cancel = vi.fn();
  const settings = mount('settings-title', close);
  const timeout = mount('step-timeout-title', cancel);
  keydown('Escape');
  expect(close).toHaveBeenCalledOnce();
  expect(cancel).not.toHaveBeenCalled();
  expect(doc.activeElement).toBe(settings.panel);
  keydown('Tab');
  expect(doc.activeElement).toBe(settings.panel);

  settings.unmount();
  expect(doc.activeElement).toBe(timeout.panel);
  keydown('Escape');
  expect(cancel).toHaveBeenCalledOnce();
  timeout.unmount();
});
