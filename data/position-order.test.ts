import { describe, expect, it } from 'vitest';
import { positionOrders } from './position-order';

const row = (positionText: string, driverNumber = 1) => ({
  positionText,
  driverNumber
});

describe('positionOrders', () => {
  it('ties the rows with the same position and counts on from them', () => {
    const rows = [row('9'), row('10'), row('10'), row('11')];
    expect(positionOrders(rows)).toEqual([1, 2, 2, 3]);
  });

  it('ties the same code only for the same car number', () => {
    const rows = [row('DNF', 9), row('DNF', 9), row('DNF', 12)];
    expect(positionOrders(rows)).toEqual([1, 1, 2]);
  });

  it('does not tie the drivers that did not take the start', () => {
    const rows = [row('DNQ', 4), row('DNQ', 4)];
    expect(positionOrders(rows)).toEqual([1, 2]);
  });

  it('fails when the positions are not sorted', () => {
    expect(() => positionOrders([row('2'), row('1')])).toThrow('below');
  });

  it('fails without positionText', () => {
    expect(() => positionOrders([row('')])).toThrow('no positionText');
  });

  it('fails if a DNF has more laps than the one above', () => {
    const row = (laps: number) => ({
      positionText: 'DNF',
      driverNumber: laps,
      laps
    });
    expect(() => positionOrders([row(10), row(20)])).toThrow('more laps');
  });
});
