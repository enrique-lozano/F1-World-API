import { sql } from 'kysely';
import { getCountryName } from '../../i18n/country-names';
import {
  LeaderboardEntryDTO,
  RecordDTO,
  RecordEntryDTO,
  RecordsEntityDTO,
  TrendNationalityWinsDTO,
  TrendPeriodDTO
} from '../../models/dto/records.dto';
import { PageMetadata, Paginator } from '../../models/pagination';
import { DbService } from '../../services/db.service';
import { HttpException } from '../../utils/custom-error';
import { ConstructorStandingService } from '../constructor-standings/constructor-standings.service';
import { DriverStandingService } from '../driver-standings/driver-standings.service';
import type {
  LeaderboardQueryParams,
  TrendGroupBy
} from './records.controller';

/** Entries (driver or constructor) of every record of the record book */
const RECORD_ENTRIES = 5;

const MS_PER_DAY = 86_400_000;

type Kind = 'driver' | 'constructor';

interface ResultRow {
  driverId: string;
  constructorId: string;
  positionText: string;
  positionOrder: number;
  /** A number, or `PL` for the cars that started from the pit lane */
  gridPosition: number | string | null;
  points: number | null;
  laps: number | null;
  time: number | null;
  raceEntry: number;
  started: number;
}

interface Race {
  season: number;
  round: number;
  eventName: string;

  /** `YYYY-MM-DD` */
  date: string | null;
  results: ResultRow[];
}

interface Streak {
  current: number;
  currentFrom: number;
  best: number;
  bestFrom: number;
  bestTo: number;
}

type Totals = Omit<LeaderboardEntryDTO, 'rank' | 'entity'>;

interface Dataset {
  races: Race[];
  drivers: Map<string, RecordsEntityDTO & { dateOfBirth: string }>;
  constructors: Map<string, RecordsEntityDTO>;
  totals: Record<Kind, Map<string, Totals>>;
  streaks: Record<'win' | 'podium' | 'points', Map<string, Streak>>;
  records: RecordDTO[];
}

const emptyTotals = (): Totals => ({
  races: 0,
  starts: 0,
  wins: 0,
  podiums: 0,
  poles: 0,
  fastestLaps: 0,
  points: 0,
  championships: 0,
  winStreak: 0
});

const isPodium = (row: ResultRow) => ['1', '2', '3'].includes(row.positionText);

/** Keys that can be used in the `sort` of the leaderboards */
const SORT_KEYS = [
  'name',
  'races',
  'starts',
  'wins',
  'podiums',
  'poles',
  'fastestLaps',
  'points',
  'championships',
  'winStreak'
] as const;

type SortKey = (typeof SORT_KEYS)[number];

/** The dataset is calculated once from the results and kept in memory: the results of the past seasons never change, and the aggregations scan the whole table */
let datasetPromise: Promise<Dataset> | undefined;

/** All-time rankings, record book and trends, calculated from the results of the main races (session `R`) */
export class RecordsService extends DbService {
  private getDataset() {
    datasetPromise ??= this.buildDataset().catch((err) => {
      datasetPromise = undefined;
      throw err;
    });

    return datasetPromise;
  }

  async getLeaderboard(
    kind: Kind,
    params: LeaderboardQueryParams
  ): Promise<PageMetadata & { data: LeaderboardEntryDTO[] }> {
    const data = await this.getDataset();
    const paginator = Paginator.fromPageQueryParams(params);
    const sortItems = (params.sort || '-wins')
      .replaceAll(' ', '')
      .split(',')
      .map((item) => {
        const descending = item.startsWith('-');
        const key = (descending ? item.slice(1) : item) as SortKey;

        if (!SORT_KEYS.includes(key)) throw HttpException.noSuchColumn(key);

        return { key, direction: descending ? -1 : 1 };
      });

    const entities = kind === 'driver' ? data.drivers : data.constructors;
    const all = [...data.totals[kind]]
      .map(([id, totals]) => ({ entity: entities.get(id)!, ...totals }))
      .sort((a, b) => {
        for (const { key, direction } of sortItems) {
          const diff = compare(a, b, key) * direction;
          if (diff) return diff;
        }

        return (
          b.wins - a.wins ||
          b.podiums - a.podiums ||
          a.entity.name.localeCompare(b.entity.name)
        );
      });

    // Ties in the main column share the position
    const main = sortItems[0].key;
    let rank = 1;
    const ranked = all.map((item, index) => {
      if (index > 0 && compare(all[index - 1], item, main) !== 0) {
        rank = index + 1;
      }

      return { rank, ...item };
    });

    const name = params.name?.toLocaleLowerCase();
    const filtered = ranked.filter(
      (item) =>
        (!name || item.entity.name.toLocaleLowerCase().includes(name)) &&
        (!params.countryId ||
          item.entity.countryId.toLowerCase() ===
            params.countryId.toLowerCase())
    );

    return {
      ...new PageMetadata(
        filtered.length,
        paginator.pageNo,
        paginator.pageSize
      ),
      data: filtered.slice(
        paginator.sqlOffset,
        paginator.sqlOffset + paginator.pageSize
      )
    };
  }

  async getRecordBook(): Promise<RecordDTO[]> {
    return (await this.getDataset()).records;
  }

  async getTrends(groupBy: TrendGroupBy): Promise<TrendPeriodDTO[]> {
    const { races } = await this.getDataset();
    const periods = new Map<
      number,
      {
        races: number;
        winners: Set<string>;
        winningConstructors: Set<string>;
        starts: number;
        retirements: number;
        moved: number;
        movedCars: number;
      }
    >();

    for (const race of races) {
      const key = periodOf(race.season, groupBy);
      let p = periods.get(key);
      if (!p) {
        p = {
          races: 0,
          winners: new Set(),
          winningConstructors: new Set(),
          starts: 0,
          retirements: 0,
          moved: 0,
          movedCars: 0
        };
        periods.set(key, p);
      }

      p.races++;

      for (const row of race.results) {
        if (row.positionText === '1') {
          p.winners.add(row.driverId);
          p.winningConstructors.add(row.constructorId);
        }

        if (row.started) p.starts++;
        if (['DNF', 'NC'].includes(row.positionText)) p.retirements++;

        const finish = Number(row.positionText);
        if (
          finish > 0 &&
          typeof row.gridPosition === 'number' &&
          row.gridPosition > 0
        ) {
          p.moved += Math.abs(row.gridPosition - finish);
          p.movedCars++;
        }
      }
    }

    return [...periods]
      .sort(([a], [b]) => a - b)
      .map(([period, p]) => ({
        period,
        races: p.races,
        distinctWinners: p.winners.size,
        distinctWinningConstructors: p.winningConstructors.size,
        starts: p.starts,
        retirements: p.retirements,
        retirementRate: round(p.starts ? p.retirements / p.starts : 0, 4),
        avgPositionChange: round(p.movedCars ? p.moved / p.movedCars : 0, 2)
      }));
  }

  async getNationalityWins(
    groupBy: TrendGroupBy
  ): Promise<TrendNationalityWinsDTO[]> {
    const { races, drivers } = await this.getDataset();
    const wins = new Map<string, number>();

    for (const race of races) {
      const winners = new Set(
        race.results
          .filter((row) => row.positionText === '1')
          .map((row) => row.driverId)
      );

      for (const driverId of winners) {
        const key = `${periodOf(race.season, groupBy)}|${drivers.get(driverId)!.countryId}`;
        wins.set(key, (wins.get(key) ?? 0) + 1);
      }
    }

    return [...wins]
      .map(([key, count]) => {
        const [period, countryId] = key.split('|');

        return {
          period: Number(period),
          countryId,
          countryName: getCountryName(countryId),
          wins: count
        };
      })
      .sort((a, b) => a.period - b.period || b.wins - a.wins);
  }

  private async buildDataset(): Promise<Dataset> {
    const [rowsRes, sessionsRes, driversRes, constructorsRes] =
      await Promise.all([
        sql<ResultRow & { sessionId: string }>`
          SELECT rr.sessionId, e.driverId, ch.constructorId, rr.positionText, rr.positionOrder,
            rr.gridPosition, rr.points, rr.laps, rr.time,
            COALESCE(rs.raceEntry, 1) AS raceEntry, COALESCE(rs.started, 1) AS started
          FROM raceResults rr
          JOIN entries e ON e.id = rr.entryId
          JOIN chassis ch ON ch.id = e.chassisId
          LEFT JOIN resultStatuses rs ON rs.code = rr.positionText
          WHERE substr(rr.sessionId, 9) = 'R'
          ORDER BY rr.sessionId, rr.positionOrder`.execute(this.db),
        sql<{ id: string; eventName: string; date: string | null }>`
          SELECT s.id, gp.fullName AS eventName, NULLIF(substr(s.startDateTime, 1, 10), '') AS date
          FROM sessions s JOIN events ev ON ev.id = s.eventId
          JOIN grandsPrix gp ON gp.id = ev.grandPrixId
          WHERE s.abbreviation = 'R'
          ORDER BY s.id`.execute(this.db),
        sql<{
          id: string;
          name: string;
          countryId: string;
          dateOfBirth: string;
        }>`SELECT id, name, nationalityCountryId AS countryId, dateOfBirth FROM drivers`.execute(
          this.db
        ),
        sql<{
          id: string;
          name: string;
          countryId: string;
        }>`SELECT id, name, countryId FROM constructors`.execute(this.db)
      ]);

    const drivers = new Map(driversRes.rows.map((d) => [d.id, d]));
    const constructors = new Map(constructorsRes.rows.map((c) => [c.id, c]));

    const resultsBySession = new Map<string, ResultRow[]>();
    for (const { sessionId, ...row } of rowsRes.rows) {
      const list = resultsBySession.get(sessionId) ?? [];
      list.push(row);
      resultsBySession.set(sessionId, list);
    }

    const races: Race[] = sessionsRes.rows
      .filter((s) => resultsBySession.has(s.id))
      .map((s) => ({
        season: Number(s.id.slice(0, 4)),
        round: Number(s.id.slice(5, 7)),
        eventName: s.eventName,
        date: s.date,
        results: resultsBySession.get(s.id)!
      }));

    const totals: Dataset['totals'] = {
      driver: new Map(),
      constructor: new Map()
    };
    const streaks: Dataset['streaks'] = {
      win: new Map(),
      podium: new Map(),
      points: new Map()
    };

    races.forEach((race, index) => {
      for (const kind of ['driver', 'constructor'] as const) {
        const perEntity = new Map<
          string,
          {
            entry: boolean;
            started: boolean;
            win: boolean;
            podiums: Set<string>;
            pole: boolean;
            points: boolean;
          }
        >();

        for (const row of race.results) {
          const id = kind === 'driver' ? row.driverId : row.constructorId;
          const flags = perEntity.get(id) ?? {
            entry: false,
            started: false,
            win: false,
            podiums: new Set<string>(),
            pole: false,
            points: false
          };
          perEntity.set(id, flags);

          flags.entry ||= row.raceEntry === 1;
          flags.started ||= row.started === 1;
          flags.win ||= row.positionText === '1';
          if (isPodium(row)) flags.podiums.add(row.positionText);
          flags.pole ||= row.gridPosition === 1;
          flags.points ||= (row.points ?? 0) > 0;
        }

        for (const [id, flags] of perEntity) {
          const t = totals[kind].get(id) ?? emptyTotals();
          totals[kind].set(id, t);

          t.races += flags.entry ? 1 : 0;
          t.starts += flags.started ? 1 : 0;
          t.wins += flags.win ? 1 : 0;
          t.podiums += flags.podiums.size;
          t.poles += flags.pole ? 1 : 0;
        }

        if (kind === 'driver') {
          const meeting = (
            condition: (f: {
              win: boolean;
              podiums: Set<string>;
              points: boolean;
            }) => boolean
          ) =>
            new Set(
              [...perEntity].filter(([, f]) => condition(f)).map(([id]) => id)
            );

          updateStreaks(
            streaks.win,
            index,
            meeting((f) => f.win)
          );
          updateStreaks(
            streaks.podium,
            index,
            meeting((f) => f.podiums.size > 0)
          );
          updateStreaks(
            streaks.points,
            index,
            meeting((f) => f.points)
          );
        }
      }
    });

    await this.addPointsFastestLapsAndChampionships(totals, races);

    for (const [id, streak] of streaks.win) {
      totals.driver.get(id)!.winStreak = streak.best;
    }

    for (const kind of ['driver', 'constructor'] as const) {
      totals[kind] = new Map(
        [...totals[kind]].filter(([id]) =>
          (kind === 'driver' ? drivers : constructors).has(id)
        )
      );
    }

    const dataset: Dataset = {
      races,
      drivers,
      constructors,
      totals,
      streaks,
      records: []
    };

    this.setConstructorWinStreaks(dataset);
    dataset.records = this.buildRecords(dataset);

    return dataset;
  }

  /** The win streak of a constructor is a streak of the team, whichever car won */
  private setConstructorWinStreaks({ races, totals }: Dataset) {
    const streaks = new Map<string, Streak>();

    races.forEach((race, index) => {
      updateStreaks(
        streaks,
        index,
        new Set(
          race.results
            .filter((r) => r.positionText === '1')
            .map((r) => r.constructorId)
        )
      );
    });

    for (const [id, streak] of streaks) {
      const t = totals.constructor.get(id);
      if (t) t.winStreak = streak.best;
    }
  }

  /** The values that need more than the main results: sprint points, fastest laps (lap times) and championships (standings) */
  private async addPointsFastestLapsAndChampionships(
    totals: Dataset['totals'],
    races: Race[]
  ) {
    const [pointsRes, fastestRes] = await Promise.all([
      sql<{
        driverId: string;
        constructorId: string;
        points: number;
      }>`
        SELECT e.driverId, ch.constructorId, TOTAL(rr.points) AS points
        FROM raceResults rr
        JOIN entries e ON e.id = rr.entryId
        JOIN chassis ch ON ch.id = e.chassisId
        GROUP BY e.driverId, ch.constructorId`.execute(this.db),
      // Fastest lap of each race: the minimum lap time of the session
      sql<{ driverId: string; constructorId: string }>`
        SELECT DISTINCT l.sessionId, e.driverId, ch.constructorId
        FROM raceLaps l
        JOIN (SELECT sessionId, MIN(time) AS best FROM raceLaps
              WHERE substr(sessionId, 9) = 'R' GROUP BY sessionId) b
          ON b.sessionId = l.sessionId AND b.best = l.time
        JOIN entries e ON e.id = l.entryId
        JOIN chassis ch ON ch.id = e.chassisId`.execute(this.db)
    ]);

    const get = (kind: Kind, id: string) => {
      let t = totals[kind].get(id);
      if (!t) {
        t = emptyTotals();
        totals[kind].set(id, t);
      }
      return t;
    };

    for (const row of pointsRes.rows) {
      get('driver', row.driverId).points += row.points;
      get('constructor', row.constructorId).points += row.points;
    }

    // A race with a tie for the fastest lap between two cars of the same constructor counts once
    const seenConstructors = new Set<string>();
    for (const row of fastestRes.rows as {
      sessionId: string;
      driverId: string;
      constructorId: string;
    }[]) {
      get('driver', row.driverId).fastestLaps++;

      const key = `${row.sessionId}/${row.constructorId}`;
      if (!seenConstructors.has(key)) {
        seenConstructors.add(key);
        get('constructor', row.constructorId).fastestLaps++;
      }
    }

    const seasons = [...new Set(races.map((r) => r.season))];
    const driverStandings = new DriverStandingService();
    const constructorStandings = new ConstructorStandingService();

    const champions = await Promise.all(
      seasons.map(async (season) => {
        const [driverChampion, constructorChampion] = await Promise.all([
          driverStandings.getDriverChampionshipResults(season),
          constructorStandings.getConstructorChampionshipResults(season)
        ]);

        return {
          driverId: driverChampion[0]?.driver?.id,
          constructorId: constructorChampion[0]?.chassisConstructor?.id
        };
      })
    );

    for (const { driverId, constructorId } of champions) {
      if (driverId) get('driver', driverId).championships++;
      if (constructorId) get('constructor', constructorId).championships++;
    }
  }

  private buildRecords({ races, drivers, streaks }: Dataset): RecordDTO[] {
    const driverOf = (id: string): RecordsEntityDTO => {
      const { name, countryId } = drivers.get(id)!;
      return { id, name, countryId };
    };
    const raceOf = (index: number, from?: number): RecordEntryDTO['race'] => ({
      season: races[index].season,
      round: races[index].round,
      eventName: races[index].eventName,
      ...(from !== undefined && from !== index
        ? { from: { season: races[from].season, round: races[from].round } }
        : {})
    });

    /** The best entry of each driver, sorted from best to worst (the earliest first in a tie) */
    const top = (
      entries: (RecordEntryDTO & { index: number })[],
      direction: 1 | -1
    ) => {
      const bestOfDriver = new Map<string, (typeof entries)[number]>();

      for (const entry of entries) {
        const current = bestOfDriver.get(entry.driver.id);
        if (!current || (entry.value - current.value) * direction > 0) {
          bestOfDriver.set(entry.driver.id, entry);
        }
      }

      return [...bestOfDriver.values()]
        .sort((a, b) => (b.value - a.value) * direction || a.index - b.index)
        .slice(0, RECORD_ENTRIES)
        .map(withoutIndex);
    };

    // Age of the winners in the day of the race
    const winnerAges: (RecordEntryDTO & { index: number })[] = [];
    // Margin between the first and the second classified
    const margins: (RecordEntryDTO & { index: number })[] = [];
    // Wins and poles of each driver in each season
    const winsInSeason = new Map<string, number>();
    const polesInSeason = new Map<string, number>();

    races.forEach((race, index) => {
      const winners = race.results.filter((r) => r.positionText === '1');
      const second = race.results.filter((r) => r.positionText === '2');

      for (const driverId of new Set(winners.map((r) => r.driverId))) {
        const key = `${race.season}|${driverId}`;
        winsInSeason.set(key, (winsInSeason.get(key) ?? 0) + 1);

        const dateOfBirth = drivers.get(driverId)?.dateOfBirth;
        if (race.date && dateOfBirth) {
          const age = Math.floor(
            (Date.parse(race.date) - Date.parse(dateOfBirth)) / MS_PER_DAY
          );
          winnerAges.push({
            driver: driverOf(driverId),
            value: age,
            race: raceOf(index),
            index
          });
        }
      }

      const poles = new Set(
        race.results.filter((r) => r.gridPosition === 1).map((r) => r.driverId)
      );
      for (const driverId of poles) {
        const key = `${race.season}|${driverId}`;
        polesInSeason.set(key, (polesInSeason.get(key) ?? 0) + 1);
      }

      // Only when the cars finished in the same lap and the times are not the gap
      if (winners.length === 1 && second.length === 1) {
        const [w] = winners;
        const [s] = second;

        if (
          w.time &&
          s.time &&
          w.laps &&
          w.laps === s.laps &&
          s.time > w.time
        ) {
          margins.push({
            driver: driverOf(w.driverId),
            value: s.time - w.time,
            race: raceOf(index),
            index
          });
        }
      }
    });

    const seasonRecord = (counts: Map<string, number>) =>
      top(
        [...counts].map(([key, value]) => {
          const [season, driverId] = key.split('|');
          // Sorting by the first race of the season in a tie
          const index = races.findIndex((r) => r.season === Number(season));

          return {
            driver: driverOf(driverId),
            value,
            race: {
              season: Number(season),
              round: null,
              eventName: null
            },
            index
          };
        }),
        1
      );

    const streakRecord = (map: Map<string, Streak>) =>
      top(
        [...map]
          .filter(([, s]) => s.best > 0)
          .map(([id, s]) => ({
            driver: driverOf(id),
            value: s.best,
            race: raceOf(s.bestTo, s.bestFrom),
            index: s.bestTo
          })),
        1
      );

    return [
      {
        key: 'youngestWinner',
        unit: 'days',
        entries: top(winnerAges, -1)
      },
      { key: 'oldestWinner', unit: 'days', entries: top(winnerAges, 1) },
      {
        key: 'longestWinStreak',
        unit: 'races',
        entries: streakRecord(streaks.win)
      },
      {
        key: 'longestPodiumStreak',
        unit: 'races',
        entries: streakRecord(streaks.podium)
      },
      {
        key: 'longestPointsStreak',
        unit: 'races',
        entries: streakRecord(streaks.points)
      },
      {
        key: 'biggestWinningMargin',
        unit: 'milliseconds',
        entries: topMargins(margins)
      },
      {
        key: 'mostWinsInSeason',
        unit: 'wins',
        entries: seasonRecord(winsInSeason)
      },
      {
        key: 'mostPolesInSeason',
        unit: 'poles',
        entries: seasonRecord(polesInSeason)
      }
    ];
  }
}

/** Adds a race to the streaks: the entities that do not meet the condition lose their current streak */
function updateStreaks(
  streaks: Map<string, Streak>,
  index: number,
  meeting: Set<string>
) {
  for (const [id, streak] of streaks) {
    if (!meeting.has(id)) streak.current = 0;
  }

  for (const id of meeting) {
    const streak = streaks.get(id) ?? {
      current: 0,
      currentFrom: index,
      best: 0,
      bestFrom: index,
      bestTo: index
    };
    streaks.set(id, streak);

    if (streak.current === 0) streak.currentFrom = index;
    streak.current++;

    if (streak.current > streak.best) {
      streak.best = streak.current;
      streak.bestFrom = streak.currentFrom;
      streak.bestTo = index;
    }
  }
}

const withoutIndex = ({
  driver,
  value,
  race
}: RecordEntryDTO & { index: number }): RecordEntryDTO => ({
  driver,
  value,
  race
});

/** The biggest margins (a driver can appear several times) */
function topMargins(margins: (RecordEntryDTO & { index: number })[]) {
  return margins
    .sort((a, b) => b.value - a.value || a.index - b.index)
    .slice(0, RECORD_ENTRIES)
    .map(withoutIndex);
}

const periodOf = (season: number, groupBy: TrendGroupBy) =>
  groupBy === 'decade' ? Math.floor(season / 10) * 10 : season;

const round = (value: number, decimals: number) =>
  Math.round(value * 10 ** decimals) / 10 ** decimals;

function compare(
  a: { entity: RecordsEntityDTO } & Totals,
  b: { entity: RecordsEntityDTO } & Totals,
  key: SortKey
) {
  return key === 'name'
    ? a.entity.name.localeCompare(b.entity.name)
    : a[key] - b[key];
}
