import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// All modal backdrops share z-50. DOM order, not effect order, determines which is on top.
function topDialog(): HTMLElement | undefined {
  const panels = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  return panels[panels.length - 1];
}

function focusDialog(panel: HTMLElement) {
  (focusableElements(panel)[0] ?? panel).focus();
}

export function ModalDialog({
  titleId,
  descriptionId,
  children,
  onEscape,
  onBackdrop,
  panelClassName,
}: {
  titleId: string;
  descriptionId?: string;
  children: ReactNode;
  onEscape?: () => void;
  onBackdrop?: () => void;
  panelClassName: string;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel && topDialog() === panel) focusDialog(panel);

    return () => {
      const next = topDialog();
      if (next?.contains(document.activeElement)) return;
      if (next && !next.contains(previousFocusRef.current)) focusDialog(next);
      else previousFocusRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.key !== 'Tab' && event.key !== 'Escape')) return;
      const panel = panelRef.current;
      if (!panel || panel !== topDialog()) return;
      if (event.key === 'Escape' && onEscape) {
        event.preventDefault();
        onEscape();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = focusableElements(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onEscape]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onBackdrop?.();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className={panelClassName}
      >
        {children}
      </div>
    </div>
  );
}

function focusableElements(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getClientRects().length > 0 && window.getComputedStyle(element).visibility !== 'hidden',
  );
}
