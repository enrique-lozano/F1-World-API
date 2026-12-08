import { describe, expect, test } from 'vitest';
import {
  LeaderboardEntryDTO,
  RecentRecordDTO,
  RecordCatalogItemDTO,
  RecordHistoryItemDTO,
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

  test('A custom scoring system recalculates the points of the careers', async () => {
    const res = await getUrlResponseForTesting<Page>(
      '/records/leaderboards/drivers',
      { pageSize: '1', sort: '-points', scoring: '1' }
    );

    // One point per win: the ranking by points is the ranking by wins
    expect(res.data[0].entity.id).toBe('lewis-hamilton');
    expect(res.data[0].points).toBe(res.data[0].wins);

    await getUrlForTesting('/records/leaderboards/drivers', {
      scoring: '1,x'
    }).expect(400);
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

  describe('Catalogue of records', () => {
    test('The catalogue lists the records with their holders', async () => {
      const res = await getUrlResponseForTesting<RecordCatalogItemDTO[]>(
        '/records/catalog',
        { limit: '3' }
      );
      const byId = new Map(res.map((r) => [r.id, r]));

      expect(res.length).toBeGreaterThanOrEqual(30);
      expect(byId.get('wins')?.entries[0]).toMatchObject({
        driver: { id: 'lewis-hamilton' },
        value: expect.any(Number)
      });
      expect(byId.get('wins')?.entries).toHaveLength(3);
      expect(byId.get('winsInSeason')?.entries[0].value).toBe(19);
      expect(byId.get('youngestWinner')?.entries[0].driver.id).toBe(
        'max-verstappen'
      );
      expect(byId.get('youngestWinner')?.lowerIsBetter).toBe(true);
      expect(byId.get('winStreak')?.entries[0].race.date).toBeTruthy();

      const top = (id: string) => byId.get(id)?.entries[0];
      expect(top('winsFromPole')?.driver.id).toBe('lewis-hamilton');
      expect(top('hatTricks')?.driver.id).toBe('michael-schumacher');
      expect(top('dnfs')?.driver.id).toBe('de-cesaris');
      expect(top('racesWithoutWin')?.driver.id).toBe('de-cesaris');
      expect(top('consecutiveStarts')?.value).toBeGreaterThan(200);
      expect(top('youngestScorer')?.driver.id).toBe('max-verstappen');
      expect(byId.get('smallestWinningMargin')?.lowerIsBetter).toBe(true);
      expect(top('smallestWinningMargin')?.value).toBeLessThan(
        top('winningMargin')!.value
      );
    });

    test('The values of the catalogue match the leaderboard', async () => {
      const board = await getUrlResponseForTesting<Page>(
        '/records/leaderboards/drivers',
        { pageSize: '1', sort: '-poles' }
      );
      const item = await getUrlResponseForTesting<RecordCatalogItemDTO>(
        '/records/catalog/poles',
        { limit: '1' }
      );

      expect(item.entries[0].driver.id).toBe(board.data[0].entity.id);
      expect(item.entries[0].value).toBe(board.data[0].poles);
    });

    test('Only the drivers of a country compete', async () => {
      const item = await getUrlResponseForTesting<RecordCatalogItemDTO>(
        '/records/catalog/wins',
        { countryId: 'ES', limit: '2' }
      );

      expect(item.entries.map((e) => e.driver.country.alpha2Code)).toEqual([
        'ES',
        'ES'
      ]);
      expect(item.entries[0].driver.id).toBe('alonso');
    });

    test('The history ends with the current holder and only goes up', async () => {
      const history = await getUrlResponseForTesting<RecordHistoryItemDTO[]>(
        '/records/catalog/wins/history'
      );
      const records = history.filter((h) => h.kind === 'record');

      expect(history[0]).toMatchObject({ kind: 'record', value: 1 });
      expect(records.at(-1)?.driver.id).toBe('lewis-hamilton');
      expect(records.map((h) => h.value)).toEqual(
        [...records.map((h) => h.value)].sort((a, b) => a - b)
      );
    });

    test('An unknown record is a 404', async () => {
      const res = await getUrlResponseForTesting<{ status: number }>(
        '/records/catalog/nope'
      );

      expect(res.status).toBe(404);
    });

    test('The recent records are the newest first', async () => {
      const res = await getUrlResponseForTesting<RecentRecordDTO[]>(
        '/records/recent',
        { limit: '4' }
      );

      expect(res).toHaveLength(4);
      const dates = res.map((r) => r.race.date ?? '');
      expect(dates).toEqual([...dates].sort().reverse());
    });
  });
});
