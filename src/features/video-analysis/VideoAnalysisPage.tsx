import { useEffect, useRef } from 'react';
import { cleanupVideoAnalysis, renderVideoAnalysis } from '@/js/features/video-analysis/index.js';

/**
 * React route host for the Video Analysis studio, keeping video playback,
 * FFmpeg export, ONNX detection, timeline, and telestrator decoupled.
 */
export function VideoAnalysisPage() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    void renderVideoAnalysis(el);
    return () => {
      cleanupVideoAnalysis();
      el.innerHTML = '';
    };
  }, []);

  return <div ref={hostRef} />;
}
