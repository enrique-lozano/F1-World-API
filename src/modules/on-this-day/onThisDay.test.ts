import { describe, expect, test } from 'vitest';
import {
  getUrlForTesting,
  getUrlResponseForTesting
} from '../../utils/test/test-utils';
import { OnThisDayDTO } from './onThisDay.dto';

describe('Test on this day functionality', () => {
  test('Invalid month or day trigger validation errors', async () => {
    await getUrlForTesting('/on-this-day', { month: '13', day: '1' }).expect(
      422
    );
    await getUrlForTesting('/on-this-day', { month: '1', day: '0' }).expect(
      422
    );
    await getUrlForTesting('/on-this-day', { month: 'x' }).expect(422);
  });

  test('Defaults to today', async () => {
    const now = new Date();
    const res = await getUrlResponseForTesting<OnThisDayDTO>('/on-this-day');

    expect(res.month).toBe(now.getUTCMonth() + 1);
    expect(res.day).toBe(now.getUTCDate());
  });

  test('Returns the races held on a day, with the winner', async () => {
    // 1950 British GP, the first race of the championship
    const res = await getUrlResponseForTesting<OnThisDayDTO>('/on-this-day', {
      month: '5',
      day: '13'
    });

    const race = res.races.find((r) => r.season === 1950 && r.round === 1);
    expect(race).toBeDefined();
    expect(race?.year).toBe(1950);
    expect(race?.winner?.id).toBeTruthy();
    expect(race?.countryCode).toBeTruthy();
  });

  test('Returns the drivers born on a day', async () => {
    const res = await getUrlResponseForTesting<OnThisDayDTO>('/on-this-day', {
      month: '1',
      day: '7'
    });

    expect(res.births.length).toBeGreaterThan(0);
    for (const b of res.births) {
      expect(b.id).toBeTruthy();
      expect(b.year).toBeGreaterThan(1800);
    }
    // youngest first
    const years = res.births.map((b) => b.year);
    expect(years).toEqual([...years].sort((a, b) => b - a));
  });

  test('A day without anything returns empty lists', async () => {
    const res = await getUrlResponseForTesting<OnThisDayDTO>('/on-this-day', {
      month: '4',
      day: '31'
    });

    expect(res.races).toEqual([]);
    expect(res.births).toEqual([]);
  });
});
