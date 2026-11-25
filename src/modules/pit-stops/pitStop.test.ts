import { describe, expect, test } from 'vitest';
import { PaginatedItems } from '../../models/pagination';
import { PitStopDTO } from '../../models/dto';
import {
  getUrlForTesting,
  getUrlResponseForTesting
} from '../../utils/test/test-utils';

const endPoint = '/pit-stops';

describe('Test pit stops functionality', () => {
  test('Laps should trigger validation errors', async () => {
    await getUrlForTesting(endPoint, {
      season: 'ddcc'
    }).expect(422);
  });

  test('Get all pit stops without filters', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      {}
    );

    expect(res.totalElements).toBeGreaterThan(11);
    expect(res.data.length).toBe(10);
  });

  test('Filter the pit stops of a race', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      {
        season: '2020',
        round: '2',
        session: 'R',
        pageSize: '100',
        include: 'lap,session.id'
      }
    );

    expect(res.totalElements).toBe(21);
    expect(res.data.length).toBe(21);
    expect(res.data.every((x) => x.session?.id === '2020-02-R')).toBe(true);

    // Sorted by lap by default
    const laps = res.data.map((x) => x.lap);
    expect(laps).toEqual([...laps].sort((a, b) => a - b));
  });

  test('Filter the pit stops of a driver in a race', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      {
        season: '2020',
        round: '2',
        session: 'R',
        driverId: 'lewis-hamilton',
        include: 'lap,entry.driver.id'
      }
    );

    expect(res.totalElements).toBe(1);
    expect(res.data[0]).toEqual({
      lap: 27,
      entry: { driver: { id: 'lewis-hamilton' } }
    });
  });

  test('Filter the pit stops by lap', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      { season: '2020', round: '2', session: 'R', lap: '24' }
    );

    expect(res.totalElements).toBe(2);
    expect(res.data.every((x) => x.lap === 24)).toBe(true);
  });

  test('The pit stops of a session accept the include param', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      '/sessions/2020/2/R/pit-stops',
      { include: 'lap', pageSize: '2' }
    );

    expect(res.totalElements).toBe(21);
    expect(res.data).toEqual([{ lap: 1 }, { lap: 24 }]);
  });

  test('A normal pit stop has no annotation', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      {
        season: '2011',
        round: '12',
        session: 'R',
        driverId: 'glock',
        include: 'lap,annotation,penaltySeconds'
      }
    );

    expect(res.data).toEqual([
      { lap: 1, annotation: null, penaltySeconds: null },
      { lap: 6, annotation: 'DRIVE_THROUGH', penaltySeconds: null },
      { lap: 14, annotation: null, penaltySeconds: null },
      { lap: 35, annotation: null, penaltySeconds: null }
    ]);
  });

  test('The penalties served in the pit lane have their seconds', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      {
        season: '2011',
        round: '2',
        session: 'R',
        lap: '20',
        include: 'annotation,penaltySeconds,entry.id'
      }
    );

    expect(res.data).toContainEqual({
      annotation: 'STOP_GO',
      penaltySeconds: 10,
      entry: { id: '2011-BUE' }
    });

    const timePenalty = await getUrlResponseForTesting<
      PaginatedItems<PitStopDTO>
    >(endPoint, {
      season: '2015',
      round: '3',
      session: 'R',
      lap: '17',
      include: 'annotation,penaltySeconds,entry.id'
    });

    expect(timePenalty.data).toContainEqual({
      annotation: 'TIME_PENALTY',
      penaltySeconds: 5,
      entry: { id: '2015-MER' }
    });
  });

  test('The annotation and its seconds are in the default response', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      { season: '2011', round: '12', session: 'R', pageSize: '100' }
    );

    expect(res.data.every((x) => 'annotation' in x)).toBe(true);
    expect(res.data.every((x) => 'penaltySeconds' in x)).toBe(true);
    expect(res.data.filter((x) => x.annotation).length).toBe(3);
  });

  test('The stored codes are returned with the names of the API', async () => {
    const res = await getUrlResponseForTesting<PaginatedItems<PitStopDTO>>(
      endPoint,
      {
        season: '2017',
        round: '8',
        session: 'R',
        lap: '17',
        pageSize: '100',
        include: 'annotation,penaltySeconds'
      }
    );

    expect(res.data.filter((x) => x.annotation == 'FORCED_PASS').length).toBe(
      17
    );
    expect(res.data.some((x) => x.penaltySeconds != null)).toBe(false);
  });
});
