import { useEffect, useRef } from 'react';
import { renderReports } from '@/js/features/sync-export/export/index.js';

/**
 * React route host for Report & Export, preserving html-to-image styling,
 * print popup PDF export, and CSV/JSON backup downloads.
 */
export function ExportPage() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    void renderReports(el);
    return () => {
      el.onchange = null;
      el.onclick = null;
      el.innerHTML = '';
    };
  }, []);

  return <div ref={hostRef} />;
}
