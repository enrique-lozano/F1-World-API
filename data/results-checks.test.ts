import { describe, expect, it } from 'vitest';
import { resultOrderProblems } from './results-checks';

const row = (
  entryId: string,
  positionText: string,
  laps: number | null = null,
  time: number | null = null
) => ({ entryId, positionText, laps, time });

describe('resultOrderProblems', () => {
  it('fails if a DNF has more laps than the one above', () => {
    const rows = [row('a', 'DNF', 10), row('b', 'DNF', 20)];
    expect(resultOrderProblems('R', rows, [1, 2])).toHaveLength(1);
  });

  it('adds the laps of the drivers of a shared car', () => {
    const rows = [row('a', '1', 50), row('b', '2', 20), row('c', '2', 29)];
    expect(resultOrderProblems('R', rows, [1, 2, 2])).toEqual([]);
  });

  it('fails with a position below a code', () => {
    const rows = [row('a', 'DNF'), row('b', '2')];
    expect(resultOrderProblems('R', rows, [1, 2])).toHaveLength(1);
  });

  it('fails if the non-starters are mixed', () => {
    const rows = [row('a', 'WD'), row('b', 'DNQ'), row('c', 'DNF', 3)];
    expect(resultOrderProblems('R', rows, [1, 2, 3])).toHaveLength(2);
  });

  it('checks the times of practice, but not of qualifying', () => {
    const rows = [row('a', '1', null, 90), row('b', '2', null, 80)];
    expect(resultOrderProblems('FP1', rows, [1, 2])).toHaveLength(1);
    expect(resultOrderProblems('Q1', rows, [1, 2])).toEqual([]);
  });
});
