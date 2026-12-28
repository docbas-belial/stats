import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

interface ModalOptions {
  title: string;
  content: ReactNode;
  confirmLabel?: string;
  onConfirm?: () => void;
  hideFooter?: boolean;
}

interface ModalContextValue {
  openModal: (options: ModalOptions) => void;
  closeModal: () => void;
}

const ModalContext = createContext<ModalContextValue | null>(null);

export function ModalProvider({ children }: { children: ReactNode }) {
  const [modal, setModal] = useState<ModalOptions | null>(null);

  const openModal = useCallback((options: ModalOptions) => {
    setModal(options);
  }, []);

  const closeModal = useCallback(() => {
    setModal(null);
  }, []);

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modal, closeModal]);

  return (
    <ModalContext.Provider value={{ openModal, closeModal }}>
      {children}
      {/* Separate root so legacy innerHTML writes to #modal-root never break React reconciliation */}
      <div id="modal-root" />
      <div id="react-modal-root">
        {modal && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/80 p-0 sm:items-center sm:p-4"
            onClick={(event) => {
              if (event.target === event.currentTarget) closeModal();
            }}
          >
            <div
              className="relative max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-b-0 border-border-subtle bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-slate-100 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-xl sm:border-b sm:p-5"
              role="dialog"
              aria-modal="true"
              aria-label={modal.title}
            >
              <div className="mb-4 flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
                <div className="min-w-0 truncate text-base font-bold text-slate-100">{modal.title}</div>
                <button
                  type="button"
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-slate-400 transition-colors hover:bg-elevated hover:text-slate-100 sm:h-8 sm:w-8 sm:min-h-0 sm:min-w-0"
                  onClick={closeModal}
                  aria-label="Close modal"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6L6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <div>{modal.content}</div>
              {!modal.hideFooter && (
              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
                <button
                  type="button"
                  className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none"
                  onClick={closeModal}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={`inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg px-3.5 py-2 text-sm font-medium transition-colors sm:min-h-0 sm:flex-none ${
                    modal.onConfirm
                      ? 'border border-transparent bg-brand text-white hover:bg-blue-500'
                      : 'border border-border-subtle bg-elevated text-slate-100 hover:bg-slate-800'
                  }`}
                  onClick={() => {
                    if (modal.onConfirm) {
                      modal.onConfirm();
                    } else {
                      closeModal();
                    }
                  }}
                >
                  {modal.confirmLabel || 'Save'}
                </button>
              </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalContext.Provider>
  );
}

export function useModal() {
  const ctx = useContext(ModalContext);
  if (!ctx) throw new Error('useModal must be used within ModalProvider');
  return ctx;
}
