import { useEffect, useRef } from 'react';
import { renderShotChartPage } from '@/js/features/stats/shot-chart/index.js';

/**
 * React shell hosting the Shooting Chart view while keeping lazy match_shots
 * caching and coordinate normalization intact in `src/js/features/stats/shot-chart/`.
 */
export function ShotChartPage() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    void renderShotChartPage(el);
    return () => {
      el.innerHTML = '';
    };
  }, []);

  return <div ref={hostRef} />;
}
