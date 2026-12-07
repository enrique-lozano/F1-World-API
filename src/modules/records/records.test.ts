import { describe, expect, test } from 'vitest';
import {
  LeaderboardEntryDTO,
  RecordDTO,
  RecordKey,
  TrendNationalityWinsDTO,
  TrendPeriodDTO
} from '../../models/dto/records.dto';
import { PageMetadata } from '../../models/pagination';
import {
  getUrlForTesting,
  getUrlResponseForTesting
} from '../../utils/test/test-utils';

type Page = PageMetadata & { data: LeaderboardEntryDTO[] };

describe('Test records functionality', () => {
  test('The drivers leaderboard is sorted by wins by default', async () => {
    const res = await getUrlResponseForTesting<Page>(
      '/records/leaderboards/drivers',
      { pageSize: '3' }
    );

    expect(res.data.map((x) => x.entity.id)).toEqual([
      'lewis-hamilton',
      'michael-schumacher',
      'max-verstappen'
    ]);
    expect(res.data[0].rank).toBe(1);
    expect(res.data[0].wins).toBeGreaterThanOrEqual(103);
    expect(res.data[0].championships).toBe(7);
    expect(res.data[1].championships).toBe(7);
    expect(res.data[0].winStreak).toBeGreaterThan(1);
    expect(res.totalElements).toBeGreaterThan(700);
  });

  test('The leaderboard totals match the stats of the driver', async () => {
    const stats = await getUrlResponseForTesting<
      Omit<LeaderboardEntryDTO, 'rank' | 'entity' | 'winStreak'>
    >('/drivers/alonso/stats');
    const res = await getUrlResponseForTesting<Page>(
      '/records/leaderboards/drivers',
      { name: 'Fernando Alonso' }
    );

    const { rank, entity, winStreak, ...totals } = res.data[0];
    expect(entity.id).toBe('alonso');
    expect(rank).toBeGreaterThan(1);
    expect(winStreak).toBeGreaterThan(0);
    expect(totals).toEqual(stats);
  });

  test('Filtering keeps the all-time rank and sorting changes it', async () => {
    const byWins = await getUrlResponseForTesting<Page>(
      '/records/leaderboards/drivers',
      { name: 'verstappen' }
    );
    expect(byWins.data[0].rank).toBe(3);

    const byStarts = await getUrlResponseForTesting<Page>(
      '/records/leaderboards/drivers',
      { sort: '-starts', pageSize: '2' }
    );
    const starts = byStarts.data.map((x) => x.starts);
    expect(starts[0]).toBeGreaterThanOrEqual(starts[1]);
    expect(byStarts.data[0].rank).toBe(1);
  });

  test('The leaderboards are paginated', async () => {
    const res = await getUrlResponseForTesting<Page>(
      '/records/leaderboards/drivers',
      { pageNo: '1', pageSize: '5' }
    );

    expect(res.currentPage).toBe(1);
    expect(res.data.length).toBe(5);
    expect(res.data[0].rank).toBeGreaterThan(1);
  });

  test('Sorting by an unknown column is a client error', async () => {
    const res = await getUrlForTesting('/records/leaderboards/drivers', {
      sort: 'foo'
    }).expect(400);

    expect(res.body.code).toBe('NO_SUCH_COLUMN');
  });

  test('The constructors leaderboard has Ferrari on top', async () => {
    const res = await getUrlResponseForTesting<Page>(
      '/records/leaderboards/constructors',
      { pageSize: '1' }
    );
    const stats = await getUrlResponseForTesting<
      Omit<LeaderboardEntryDTO, 'rank' | 'entity' | 'winStreak'>
    >('/constructors/ferrari/stats');

    expect(res.data[0].entity.id).toBe('ferrari');
    expect(res.data[0].wins).toBe(stats.wins);
    expect(res.data[0].championships).toBe(stats.championships);
  });

  test('The record book has the expected holders', async () => {
    const res = await getUrlResponseForTesting<RecordDTO[]>('/records/book');
    const byKey = Object.fromEntries(res.map((r) => [r.key, r])) as Record<
      RecordKey,
      RecordDTO
    >;

    expect(res.length).toBe(8);
    expect(byKey.youngestWinner.entries[0].driver.id).toBe('max-verstappen');
    expect(byKey.youngestWinner.entries[0].race.season).toBe(2016);
    expect(byKey.youngestWinner.entries[0].race.eventName).toBe(
      'Spanish Grand Prix'
    );
    expect(byKey.oldestWinner.entries[0].driver.id).toBe('fagioli');
    expect(byKey.longestWinStreak.entries[0].value).toBeGreaterThanOrEqual(10);
    expect(byKey.longestWinStreak.entries[0].race.from).toBeDefined();
    expect(byKey.mostWinsInSeason.entries[0].value).toBeGreaterThanOrEqual(15);
    expect(byKey.mostWinsInSeason.entries[0].race.round).toBeNull();

    for (const record of res) {
      const values = record.entries.map((e) => e.value);
      expect(values.length).toBeGreaterThan(0);
      expect(values.length).toBeLessThanOrEqual(5);
      expect(values).toEqual(
        [...values].sort((a, b) =>
          record.key === 'youngestWinner' ? a - b : b - a
        )
      );
    }
  });

  test('The trends are grouped by season or decade', async () => {
    const seasons =
      await getUrlResponseForTesting<TrendPeriodDTO[]>('/records/trends');
    const decades = await getUrlResponseForTesting<TrendPeriodDTO[]>(
      '/records/trends',
      { groupBy: 'decade' }
    );

    expect(seasons[0].period).toBe(1950);
    expect(seasons.find((s) => s.period === 2021)?.races).toBe(22);
    expect(decades[0].period).toBe(1950);
    expect(decades.every((d) => d.period % 10 === 0)).toBe(true);
    expect(decades.reduce((sum, d) => sum + d.races, 0)).toBe(
      seasons.reduce((sum, s) => sum + s.races, 0)
    );

    for (const s of seasons) {
      expect(s.retirementRate).toBeGreaterThanOrEqual(0);
      expect(s.retirementRate).toBeLessThanOrEqual(1);
      expect(s.distinctWinners).toBeGreaterThan(0);
      expect(s.avgPositionChange).toBeGreaterThan(0);
    }
  });

  test('Wins by nationality add up to the number of races and are translated', async () => {
    const wins = await getUrlResponseForTesting<TrendNationalityWinsDTO[]>(
      '/records/trends/nationalities',
      { groupBy: 'decade', locale: 'es' }
    );
    const trends = await getUrlResponseForTesting<TrendPeriodDTO[]>(
      '/records/trends',
      { groupBy: 'decade' }
    );

    expect(wins.some((w) => w.countryId === 'GB')).toBe(true);
    expect(wins.find((w) => w.countryId === 'DE')?.countryName).toBe(
      'Alemania'
    );

    const sprintRaces = wins.reduce((sum, w) => sum + w.wins, 0);
    expect(sprintRaces).toBeGreaterThanOrEqual(
      trends.reduce((sum, d) => sum + d.races, 0)
    );
  });
});
