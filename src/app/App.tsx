import { useEffect, useRef } from 'react';
import { AppShell, AuthGate, DbInitScreen, ModalProvider, ToastProvider } from '@/components/shell';
import { initApp } from '@/js/app/main.js';

export function App() {
  const bootedRef = useRef(false);

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    void initApp();
  }, []);

  return (
    <ToastProvider>
      <ModalProvider>
        <AuthGate />
        <DbInitScreen />
        <AppShell />
      </ModalProvider>
    </ToastProvider>
  );
}
