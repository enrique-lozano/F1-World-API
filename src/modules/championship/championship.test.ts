import { describe, expect, test } from 'vitest';
import type { Championships } from '../../models/db';
import type { RaceResultDTO } from '../../models/dto';
import { getUrlResponseForTesting } from '../../utils/test/test-utils';
import { CONSTRUCTORS_CHAMPIONS, DRIVERS_CHAMPIONS } from './champions.fixture';
import type {
  ChampionshipDetailDTO,
  ChampionshipStandingDTO
} from './championship.service';

const standings = (id: string, query?: Record<string, string>) =>
  getUrlResponseForTesting<ChampionshipStandingDTO[]>(
    `/championships/${id}/standings`,
    query
  );

const driver = (res: ChampionshipStandingDTO[], id: string) =>
  res.find((x) => x.driver?.id === id);

const team = (res: ChampionshipStandingDTO[], constructorId: string) =>
  res.find((x) => x.team?.chassisConstructor?.id === constructorId);

describe('Championships', () => {
  test('One drivers championship per season, and one of constructors from 1958', async () => {
    const all =
      await getUrlResponseForTesting<Championships[]>('/championships');
    expect(all.filter((c) => c.type === 'DRIVERS').length).toBe(
      Object.keys(DRIVERS_CHAMPIONS).length
    );
    expect(all.filter((c) => c.type === 'CONSTRUCTORS').length).toBe(
      Object.keys(CONSTRUCTORS_CHAMPIONS).length
    );

    const of1957 = await getUrlResponseForTesting<Championships[]>(
      '/championships',
      { season: '1957' }
    );
    expect(of1957.map((c) => c.id)).toEqual(['f1-1957-drivers']);
  });

  test('A championship comes with its rules', async () => {
    const res = await getUrlResponseForTesting<ChampionshipDetailDTO>(
      '/championships/f1-1967-drivers'
    );

    expect(res.bestResults).toBe('5 of 1-6 + 4 of 7-11');
    expect(res.bestResultsBlocks).toEqual([
      { fromRound: 1, toRound: 6, best: 5 },
      { fromRound: 7, toRound: 11, best: 4 }
    ]);
    expect(res.raceSystem.points).toEqual([9, 6, 4, 3, 2, 1]);
    expect(res.sprintSystem).toBeNull();

    const of2014 = await getUrlResponseForTesting<ChampionshipDetailDTO>(
      '/championships/f1-2014-drivers'
    );
    expect(of2014.exceptions).toMatchObject([
      { sessionId: '2014-19-R', factor: 2, round: 19, entryId: null }
    ]);

    // An exception of one result, with its driver, and a penalty with its name
    const of1963 = await getUrlResponseForTesting<ChampionshipDetailDTO>(
      '/championships/f1-1963-constructors'
    );
    expect(of1963.exceptions).toMatchObject([
      { sessionId: '1963-04-R', factor: 0, driver: { id: 'graham-hill' } }
    ]);
    const of2007 = await getUrlResponseForTesting<ChampionshipDetailDTO>(
      '/championships/f1-2007-constructors'
    );
    expect(of2007.penalties).toMatchObject([
      { type: 'EXCLUDED', name: 'McLaren-Mercedes' }
    ]);
  });

  test('An unknown championship is a 404', async () => {
    const res = await getUrlResponseForTesting<{ status: number }>(
      '/championships/f1-1949-drivers/standings'
    );
    expect(res).toMatchObject({ status: 404 });
  });

  test('The champion and the points of every drivers championship match the official ones', async () => {
    for (const [season, [driverId, points]] of Object.entries(
      DRIVERS_CHAMPIONS
    )) {
      const [first] = await standings(`f1-${season}-drivers`);
      expect([first.position, first.driver?.id, first.points], season).toEqual([
        1,
        driverId,
        points
      ]);
    }
  });

  test('The champion and the points of every constructors championship match the official ones', async () => {
    for (const [season, [constructorId, engineId, points]] of Object.entries(
      CONSTRUCTORS_CHAMPIONS
    )) {
      const [first] = await standings(`f1-${season}-constructors`);
      expect(
        [
          first.position,
          first.team?.chassisConstructor?.id,
          first.team?.engineManufacturer?.id,
          first.points
        ],
        season
      ).toEqual([1, constructorId, engineId, points]);
    }
  });

  test('1958 constructors: the whole table', async () => {
    const res = await standings('f1-1958-constructors');

    // The Indianapolis 500 does not count, nor the shared cars, and the F2 cars of Germany kept their places
    expect(
      res
        .filter((x) => x.position !== null)
        .map((x) => [x.team?.name, x.points])
    ).toEqual([
      ['Vanwall', 48],
      ['Ferrari', 40],
      ['Cooper-Climax', 31],
      ['BRM', 18],
      ['Maserati', 6],
      ['Lotus-Climax', 3]
    ]);
    expect(res.find((x) => x.team?.name === 'Vanwall')?.totalPoints).toBe(57);
    // The teams without points have a row, without position
    expect(res.some((x) => x.position === null)).toBe(true);
  });

  test('Schumacher 1997: disqualified, he keeps his points but has no position', async () => {
    const res = await standings('f1-1997-drivers');

    expect(res[0]).toMatchObject({ position: 1, points: 81 });
    expect(res[0].driver?.id).toBe('jacques-villeneuve');
    expect(driver(res, 'michael-schumacher')).toMatchObject({
      position: null,
      points: 78,
      penalty: 'DISQUALIFIED'
    });
  });

  test('Racing Point 2020: 15 points deducted', async () => {
    const res = await standings('f1-2020-constructors');
    expect(team(res, 'racing-point')).toMatchObject({
      position: 4,
      points: 195,
      penalty: 'DEDUCTION'
    });
  });

  test('Force India 2018: excluded until Hungary, it only keeps the points from Belgium', async () => {
    const res = await standings('f1-2018-constructors');
    expect(team(res, 'force-india')).toMatchObject({
      position: 7,
      points: 52,
      penalty: 'PARTLY_EXCLUDED'
    });
  });

  test('Until 2001 only the drivers with points have a position; from 2002, those with a classified finish', async () => {
    const res1990 = await standings('f1-1990-drivers');
    const withoutPoints = res1990.filter((x) => x.points === 0);
    expect(withoutPoints.length).toBeGreaterThan(0);
    expect(withoutPoints.every((x) => x.position === null)).toBe(true);

    const res2021 = await standings('f1-2021-drivers');
    expect(driver(res2021, 'mazepin')).toMatchObject({
      position: 21,
      points: 0
    });
  });

  test('The standings after a round', async () => {
    const res = await standings('f1-2021-drivers', { round: '1' });
    expect(res[0].driver?.id).toBe('lewis-hamilton');
    expect(res[0].points).toBe(25);
  });

  test('pointsGained of the race results is calculated with the best results rule', async () => {
    // Prost 1989, Portuguese GP: 6 points, that replace a 2 of the best 11
    const portugal = await getUrlResponseForTesting<RaceResultDTO[]>(
      '/sessions/1989/13/R/results',
      { include: 'points,pointsGained,entry.driver.id' }
    );
    expect(portugal.find((x) => x.points === 6)).toMatchObject({
      pointsGained: 4
    });

    // Ascari 1953, German GP: the point of the fastest lap, out of his best 4 results
    const germany = await getUrlResponseForTesting<RaceResultDTO[]>(
      '/sessions/1953/7/R/results',
      { include: 'points,pointsGained,positionText' }
    );
    expect(germany.find((x) => x.points === 1)).toMatchObject({
      pointsGained: 0
    });
  });
});
