import { describe, it, expect } from 'vitest';
import {
  computeShotZones,
  buildHalfCourtSvgMarkup,
  buildHexHeatmapMarkup,
  extractShotHalfCourtPoint,
} from '../src/js/services/shot-heatmap.js';

describe('computeShotZones', () => {
  it('classifies all 10 FIBA zones accurately and computes rounded FG%', () => {
    const pts = [
      // 1. restricted_paint (dist <= 235 from (750, 1242.5))
      { x: 750, y: 1200, made: true, is3pt: false },
      { x: 750, y: 1242.5, made: false, is3pt: false },
      // 2. left_midrange (outside rim, x < 750, y >= 1035)
      { x: 300, y: 1100, made: true, is3pt: false },
      // 3. right_midrange (outside rim, x >= 750, y >= 1035)
      { x: 1200, y: 1100, made: false, is3pt: false },
      // 4. left_elbow (outside rim, x < 750, y < 1035)
      { x: 480, y: 800, made: true, is3pt: false },
      // 5. right_elbow (outside rim, x >= 750, y < 1035)
      { x: 1020, y: 800, made: true, is3pt: false },
      // 6. left_corner_3 (is3pt, x < 750, y >= 1101)
      { x: 50, y: 1250, made: true, is3pt: true },
      // 7. right_corner_3 (is3pt, x >= 750, y >= 1101)
      { x: 1450, y: 1250, made: false, is3pt: true },
      // 8. right_wing_3 (is3pt, y < 1101, angleDeg < 64) -> atan2(442.5, 600) ~= 36.4 deg
      { x: 1350, y: 800, made: true, is3pt: true },
      // 9. top_key_3 (is3pt, y < 1101, 64 <= angleDeg <= 116) -> atan2(742.5, 0) = 90 deg
      { x: 750, y: 500, made: true, is3pt: true },
      { x: 750, y: 500, made: false, is3pt: true },
      { x: 750, y: 500, made: false, is3pt: true },
      // 10. left_wing_3 (is3pt, y < 1101, angleDeg > 116) -> atan2(442.5, -600) ~= 143.6 deg
      { x: 150, y: 800, made: false, is3pt: true },
    ];

    const zones = Object.fromEntries(computeShotZones(pts).map(z => [z.id, z]));
    expect(zones.restricted_paint).toMatchObject({ att: 2, made: 1, pct: 50 });
    expect(zones.left_midrange).toMatchObject({ att: 1, made: 1, pct: 100 });
    expect(zones.right_midrange).toMatchObject({ att: 1, made: 0, pct: 0 });
    expect(zones.left_elbow).toMatchObject({ att: 1, made: 1, pct: 100 });
    expect(zones.right_elbow).toMatchObject({ att: 1, made: 1, pct: 100 });
    expect(zones.left_corner_3).toMatchObject({ att: 1, made: 1, pct: 100 });
    expect(zones.right_corner_3).toMatchObject({ att: 1, made: 0, pct: 0 });
    expect(zones.right_wing_3).toMatchObject({ att: 1, made: 1, pct: 100 });
    expect(zones.top_key_3).toMatchObject({ att: 3, made: 1, pct: 33 });
    expect(zones.left_wing_3).toMatchObject({ att: 1, made: 0, pct: 0 });
  });

  it('excludes Free Throws and returns pct=null for unattempted zones', () => {
    const ft = extractShotHalfCourtPoint({ nx: 20, ny: 50, made: true, shotDesc: 'FT' });
    expect(ft.isFt).toBe(true);

    const zones = computeShotZones([
      ft,
      { x: 750, y: 1200, made: true, is3pt: false, isFt: true },
      { x: 750, y: 1200, made: true, is3pt: false },
    ]);

    const paint = zones.find(z => z.id === 'restricted_paint');
    const topKey = zones.find(z => z.id === 'top_key_3');
    expect(paint).toMatchObject({ att: 1, made: 1, pct: 100 });
    expect(topKey).toMatchObject({ att: 0, made: 0, pct: null });
  });
});

describe('SVG zone label overlay', () => {
  it('renders zoneLabelsMarkup above court lines in buildHalfCourtSvgMarkup', () => {
    const svg = buildHalfCourtSvgMarkup({
      hexMarkup: '<g id="hex-layer"></g>',
      shotDotsMarkup: '<g id="dots-layer"></g>',
      zoneLabelsMarkup: '<g id="zone-layer"></g>',
    });
    const courtIdx = svg.indexOf('FIBA Half-Court Line Overlay');
    const dotsIdx = svg.indexOf('id="dots-layer"');
    const zoneIdx = svg.indexOf('id="zone-layer"');
    expect(courtIdx).toBeGreaterThan(-1);
    expect(dotsIdx).toBeGreaterThan(courtIdx);
    expect(zoneIdx).toBeGreaterThan(dotsIdx);
  });

  it('renders floating 2-line halo zone labels only for zones with attempts and respects showZonePct', () => {
    const shots = [
      // Paint / Rim: 1/2 -> 50.0% (side-by-side at x=660 & x=845, y=1345)
      { nx: 7.2, ny: 50, made: true, shotDesc: '2PT' },
      { nx: 7.2, ny: 50, made: false, shotDesc: '2PT' },
      // Left Corner 3: 1/1 -> 100.0% (stacked at x=68, y=1265 within viewBox -60..1560)
      { nx: 5, ny: 97, made: true, shotDesc: '3PT' },
    ];

    const withZones = buildHexHeatmapMarkup({ shots, infoElementId: 'test-info' });
    expect(withZones).toContain('1/2');
    expect(withZones).toContain('50.0%');
    expect(withZones).toContain('1/1');
    expect(withZones).toContain('100.0%');
    expect(withZones).toContain('paint-order="stroke"');
    expect(withZones).toContain('stroke="#0b1120"');
    expect(withZones).toContain('stroke-width="9"');
    expect(withZones).toContain('tabular-nums');
    expect(withZones).toContain('x="660" y="1345"');
    expect(withZones).toContain('x="845" y="1345"');
    expect(withZones).toContain('x="68" y="1265" dy="-18"');
    expect(withZones).toContain('Paint / Rim: 1/2 FG (50.0%)');
    expect(withZones).toContain('Left Corner 3: 1/1 FG (100.0%)');
    expect(withZones).not.toContain('NaN%');
    expect(withZones).not.toContain('Right Corner 3');

    const withoutZones = buildHexHeatmapMarkup({ shots, infoElementId: 'test-info', showZonePct: false });
    expect(withoutZones).not.toContain('Paint / Rim:');
    expect(withoutZones).not.toContain('paint-order="stroke"');
    expect(withoutZones).toContain('Hover or tap a hexagon zone');

    const exportClean = buildHexHeatmapMarkup({ shots, infoElementId: 'test-info', showZonePct: true, showInfoText: false });
    expect(exportClean).toContain('50.0%');
    expect(exportClean).not.toContain('Hover or tap a hexagon zone');
  });
});
