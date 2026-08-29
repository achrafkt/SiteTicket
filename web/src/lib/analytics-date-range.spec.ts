import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { presetToRange } from './analytics-date-range';

const NOW = new Date('2026-03-15T12:00:00.000Z');

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// `to` is always `NOW`'s local calendar day. Computed rather than hardcoded
// so this test doesn't depend on the runner's timezone (setHours/setDate
// operate in local time, same as the source).
const TO = isoDay(NOW);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('presetToRange', () => {
  it("retourne un objet vide pour le préréglage 'all'", () => {
    expect(presetToRange('all')).toEqual({});
  });

  it("calcule from/to pour '7d'", () => {
    const from = new Date(NOW);
    from.setDate(from.getDate() - 7);
    expect(presetToRange('7d')).toEqual({ from: isoDay(from), to: TO });
  });

  it("calcule from/to pour '30d'", () => {
    const from = new Date(NOW);
    from.setDate(from.getDate() - 30);
    expect(presetToRange('30d')).toEqual({ from: isoDay(from), to: TO });
  });

  it("calcule from/to pour '90d'", () => {
    const from = new Date(NOW);
    from.setDate(from.getDate() - 90);
    expect(presetToRange('90d')).toEqual({ from: isoDay(from), to: TO });
  });

  it("calcule from = début de l'année civile pour 'year'", () => {
    const from = new Date(NOW);
    from.setMonth(0, 1);
    from.setHours(0, 0, 0, 0);
    expect(presetToRange('year')).toEqual({ from: isoDay(from), to: TO });
  });
});
