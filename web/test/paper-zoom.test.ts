// Zoom im LaTeX-Editor (src/paper/zoom.ts): Stufen, Grenzen, Mausrad
import { describe, expect, it } from 'vitest';
import { clampZoom, stepZoom, wheelZoom, ZOOM_MAX, ZOOM_MIN } from '../src/paper/zoom';

describe('Zoom im LaTeX-Editor', () => {
  it('geht stufenweise hinauf und hinab, auch von Zwischenwerten', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(1.37, 1)).toBe(1.5);
    expect(stepZoom(1.37, -1)).toBe(1.25);
  });
  it('bleibt in den Grenzen', () => {
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    expect(clampZoom(99)).toBe(ZOOM_MAX);
    expect(wheelZoom(ZOOM_MIN, 5000)).toBe(ZOOM_MIN);
  });
  it('Mausrad: hin und zurück ergibt wieder den Ausgangswert', () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1);
    expect(wheelZoom(wheelZoom(1, -100), 100)).toBeCloseTo(1);
  });
});
