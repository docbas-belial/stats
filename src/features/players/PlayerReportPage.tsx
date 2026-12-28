import { useEffect, useRef } from 'react';
import { renderPlayerReportPage } from '@/js/features/players/report/index.js';

/**
 * React route host for Player Report, preserving fixed-pixel `1120x630` and
 * `1080x1350` html-to-image export card containers in `report-cards/`.
 */
export function PlayerReportPage() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    void renderPlayerReportPage(el);
    return () => {
      el.innerHTML = '';
    };
  }, []);

  return <div ref={hostRef} />;
}
