import type { MouseEvent } from 'react';

interface FibaFullCourtSvgProps {
  className?: string;
  onClick?: (event: MouseEvent<SVGSVGElement>) => void;
}

/**
 * FIBA full basketball court SVG (28m x 15m -> 2800x1500, 100 units = 1m).
 */
export function FibaFullCourtSvg({ className = 'block h-full w-full', onClick }: FibaFullCourtSvgProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 2800 1500"
      preserveAspectRatio="xMidYMid meet"
      onClick={onClick}
    >
      <rect x="0" y="0" width="2800" height="1500" fill="#0f1115" />
      <rect x="1" y="1" width="2798" height="1498" fill="none" stroke="#334155" strokeWidth="5" />
      <line x1="1400" y1="0" x2="1400" y2="1500" stroke="#334155" strokeWidth="5" />
      <circle cx="1400" cy="750" r="180" fill="none" stroke="#334155" strokeWidth="5" />
      <rect x="0" y="505" width="580" height="490" fill="rgba(59,130,246,0.06)" stroke="#334155" strokeWidth="5" />
      <path d="M 580 570 A 180 180 0 0 1 580 930" fill="none" stroke="#334155" strokeWidth="5" />
      <path d="M 580 570 A 180 180 0 0 0 580 930" fill="none" stroke="#334155" strokeWidth="5" strokeDasharray="24 24" />
      <path d="M 0 90 L 299 90 A 675 675 0 0 1 299 1410 L 0 1410" fill="none" stroke="#475569" strokeWidth="5" />
      <path d="M 120 625 L 157.5 625 A 125 125 0 0 1 157.5 875 L 120 875" fill="none" stroke="#334155" strokeWidth="4" />
      <line x1="120" y1="660" x2="120" y2="840" stroke="#94a3b8" strokeWidth="8" />
      <circle cx="157.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" strokeWidth="7" />
      <rect x="2220" y="505" width="580" height="490" fill="rgba(239,68,68,0.06)" stroke="#334155" strokeWidth="5" />
      <path d="M 2220 570 A 180 180 0 0 0 2220 930" fill="none" stroke="#334155" strokeWidth="5" />
      <path d="M 2220 570 A 180 180 0 0 1 2220 930" fill="none" stroke="#334155" strokeWidth="5" strokeDasharray="24 24" />
      <path d="M 2800 90 L 2501 90 A 675 675 0 0 0 2501 1410 L 2800 1410" fill="none" stroke="#475569" strokeWidth="5" />
      <path d="M 2680 625 L 2642.5 625 A 125 125 0 0 0 2642.5 875 L 2680 875" fill="none" stroke="#334155" strokeWidth="4" />
      <line x1="2680" y1="660" x2="2680" y2="840" stroke="#94a3b8" strokeWidth="8" />
      <circle cx="2642.5" cy="750" r="22.5" fill="none" stroke="#f59e0b" strokeWidth="7" />
    </svg>
  );
}
