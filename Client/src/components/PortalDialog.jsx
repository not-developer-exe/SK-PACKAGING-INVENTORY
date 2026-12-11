import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * Viewport-level dialog shell for ERP forms and detail panels.
 * Keeps dialogs clear of transformed page containers and gives them one
 * consistent scroll, Escape-key and background-scroll behaviour.
 */
export default function PortalDialog({
  children,
  onClose,
  preventClose = false,
  labelledBy,
  describedBy,
  panelClassName = 'max-w-xl'
}) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const preventCloseRef = useRef(preventClose);

  onCloseRef.current = onClose;
  preventCloseRef.current = preventClose;

  useEffect(() => {
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const previousFocus = document.activeElement;
    const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    const computedPadding = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;

    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) body.style.paddingRight = `${computedPadding + scrollbarWidth}px`;
    dialogRef.current?.focus();

    const handleKeyDown = event => {
      if (event.key === 'Escape' && !preventCloseRef.current) {
        event.preventDefault();
        onCloseRef.current?.();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    };
  }, []);

  const handleBackdropMouseDown = event => {
    if (event.target === event.currentTarget && !preventCloseRef.current) {
      onCloseRef.current?.();
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-start justify-center overflow-y-auto overscroll-contain bg-slate-950/50 p-2 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={handleBackdropMouseDown}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`erp-dialog-panel my-auto flex max-h-[min(92dvh,900px)] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
