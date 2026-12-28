import { useEffect, useRef } from 'react';
import { renderSync } from '@/js/features/sync-export/sync/index.js';

/**
 * React route host for Sync Competitions (Genius Sports & Fotogrit),
 * preserving existing sync runner, cooldowns, and egress guardrails.
 */
export function SyncPage() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    void renderSync(el);
    return () => {
      el.innerHTML = '';
    };
  }, []);

  return <div ref={hostRef} />;
}
