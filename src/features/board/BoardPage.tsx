import { useEffect, useRef } from 'react';
import { renderBoardPage } from '@/js/features/board/index.js';
import { stopBoardPlay } from '@/js/features/board/player.js';

/**
 * React route host for the Digital Strategy Board, keeping SVG canvas events,
 * play animation loop, PNG/video export, and private cloud sync intact.
 */
export function BoardPage() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    void renderBoardPage(el);
    return () => {
      stopBoardPlay();
      el.innerHTML = '';
    };
  }, []);

  return <div ref={hostRef} />;
}
