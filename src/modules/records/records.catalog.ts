/**
 * Catalogue of records. Every record is a stream of "emissions" (a driver reaches a value in a race),
 * from which the best entries and the history of the record (who held it, since when) are derived.
 */

export type RecordCategory =
  | 'wins'
  | 'poles'
  | 'podiums'
  | 'fastestLaps'
  | 'championships'
  | 'age'
  | 'career'
  | 'races';

export type CatalogUnit =
  'count' | 'races' | 'days' | 'milliseconds' | 'percent';

export interface CatalogRow {
  driverId: string;
  positionText: string;
  gridPosition: number | string | null;
  points: number | null;
  laps: number | null;
  time: number | null;
  started: number;
}

export interface CatalogRace {
  season: number;
  round: number;
  eventName: string;
  date: string | null;
  sessionId: string;
  grandPrixId: string;
  results: CatalogRow[];
}

export interface CatalogInput {
  races: CatalogRace[];
  drivers: Map<string, { dateOfBirth: string; countryId: string }>;
  /** Champion driver of each season */
  champions: Map<number, string>;
  /** Drivers that set the fastest lap of each race (by session id) */
  fastestLaps: Map<string, Set<string>>;
}

interface Fact {
  started: boolean;
  win: boolean;
  podium: boolean;
  pole: boolean;
  front: boolean;
  points: boolean;
  /** Took the start and did not finish (or was not classified) */
  retired: boolean;
  grid: number | null;
  finish: number | null;
}

interface Emission {
  race: number;
  driverId: string;
  value: number;
  /** First race of a streak */
  from?: number;
}

export const RECORD_IDS = [
  'wins',
  'winsInSeason',
  'winStreak',
  'winPct',
  'winPctInSeason',
  'winsAtSameGp',
  'winsFromPole',
  'poles',
  'polesInSeason',
  'poleStreak',
  'frontRows',
  'podiums',
  'podiumsInSeason',
  'podiumStreak',
  'pointsStreak',
  'fastestLaps',
  'hatTricks',
  'championships',
  'consecutiveTitles',
  'youngestChampion',
  'oldestChampion',
  'youngestWinner',
  'oldestWinner',
  'youngestPodium',
  'oldestPodium',
  'youngestPole',
  'youngestScorer',
  'oldestScorer',
  'youngestStarter',
  'oldestStarter',
  'starts',
  'seasons',
  'consecutiveStarts',
  'startsBeforeFirstWin',
  'startsBeforeFirstPodium',
  'racesWithoutWin',
  'racesWithoutPodium',
  'dnfs',
  'winningMargin',
  'smallestWinningMargin',
  'biggestClimb',
  'longestRace'
] as const;

export type RecordId = (typeof RECORD_IDS)[number];

const MS_PER_DAY = 86_400_000;

/** Minimum starts for a percentage to count (a driver with 1 start and 1 win would hold it) */
const MIN_STARTS_PCT = 20;
const MIN_STARTS_PCT_SEASON = 8;

interface Ctx extends CatalogInput {
  facts: Map<string, Fact>[];
}

interface Spec {
  id: RecordId;
  category: RecordCategory;
  unit: CatalogUnit;
  lowerIsBetter?: boolean;
  emissions: (ctx: Ctx) => Emission[];
}

const num = (value: string | number | null) =>
  typeof value === 'number' ? value : null;

function buildFacts(races: CatalogRace[]) {
  return races.map((race) => {
    const facts = new Map<string, Fact>();

    for (const row of race.results) {
      const f = facts.get(row.driverId) ?? {
        started: false,
        win: false,
        podium: false,
        pole: false,
        front: false,
        points: false,
        retired: false,
        grid: null,
        finish: null
      };
      facts.set(row.driverId, f);

      const grid = num(row.gridPosition);
      const finish = /^\d+$/.test(row.positionText)
        ? Number(row.positionText)
        : null;

      f.started ||= row.started === 1;
      f.win ||= row.positionText === '1';
      f.podium ||= ['1', '2', '3'].includes(row.positionText);
      f.pole ||= grid === 1;
      f.front ||= grid === 1 || grid === 2;
      f.points ||= (row.points ?? 0) > 0;
      f.retired ||=
        row.started === 1 && ['DNF', 'NC'].includes(row.positionText);
      f.grid ??= grid;
      f.finish = f.finish === null ? finish : Math.min(f.finish, finish ?? 99);
    }

    return facts;
  });
}

/** Running count of the races in which the condition holds, per driver (and per `key`, if any) */
const running =
  (pred: (f: Fact) => boolean, key: (race: CatalogRace) => string = () => '') =>
  ({ races, facts }: Ctx) => {
    const counts = new Map<string, number>();
    const out: Emission[] = [];

    races.forEach((race, index) => {
      for (const [driverId, f] of facts[index]) {
        if (!pred(f)) continue;
        const k = `${driverId}|${key(race)}`;
        const value = (counts.get(k) ?? 0) + 1;
        counts.set(k, value);
        out.push({ race: index, driverId, value });
      }
    });

    return out;
  };

const streak =
  (pred: (f: Fact) => boolean) =>
  ({ races, facts }: Ctx) => {
    const current = new Map<string, { n: number; from: number }>();
    const out: Emission[] = [];

    races.forEach((_, index) => {
      for (const [driverId, f] of facts[index]) {
        if (!f.started) continue;
        if (!pred(f)) {
          current.delete(driverId);
          continue;
        }

        const s = current.get(driverId) ?? { n: 0, from: index };
        s.n++;
        current.set(driverId, s);
        out.push({ race: index, driverId, value: s.n, from: s.from });
      }
    });

    return out;
  };

/** Starts of a driver while a condition has not happened yet (`starts before the first win`) */
const startsBefore =
  (pred: (f: Fact) => boolean) =>
  ({ races, facts }: Ctx) => {
    const counts = new Map<string, number>();
    const done = new Set<string>();
    const out: Emission[] = [];

    races.forEach((_, index) => {
      for (const [driverId, f] of facts[index]) {
        if (!f.started || done.has(driverId)) continue;
        if (pred(f)) {
          done.add(driverId);
          continue;
        }

        const value = (counts.get(driverId) ?? 0) + 1;
        counts.set(driverId, value);
        out.push({ race: index, driverId, value });
      }
    });

    return out;
  };

/** Wins (or any condition) as a percentage of the starts, once there are enough starts */
const percentage =
  (
    pred: (f: Fact) => boolean,
    min: number,
    key: (race: CatalogRace) => string = () => ''
  ) =>
  ({ races, facts }: Ctx) => {
    const starts = new Map<string, number>();
    const hits = new Map<string, number>();
    const out: Emission[] = [];

    races.forEach((race, index) => {
      for (const [driverId, f] of facts[index]) {
        if (!f.started) continue;
        const k = `${driverId}|${key(race)}`;
        const s = (starts.get(k) ?? 0) + 1;
        const h = (hits.get(k) ?? 0) + (pred(f) ? 1 : 0);
        starts.set(k, s);
        hits.set(k, h);

        if (s >= min)
          out.push({
            race: index,
            driverId,
            value: Math.round((h / s) * 10_000) / 100
          });
      }
    });

    return out;
  };

const ageOf = (ctx: Ctx, race: number, driverId: string) => {
  const date = ctx.races[race].date;
  const birth = ctx.drivers.get(driverId)?.dateOfBirth;
  if (!date || !birth) return null;

  return Math.floor((Date.parse(date) - Date.parse(birth)) / MS_PER_DAY);
};

/** Age of the drivers in the races in which the condition holds */
const age = (pred: (f: Fact) => boolean) => (ctx: Ctx) => {
  const out: Emission[] = [];

  ctx.races.forEach((_, index) => {
    for (const [driverId, f] of ctx.facts[index]) {
      if (!pred(f)) continue;
      const value = ageOf(ctx, index, driverId);
      if (value !== null) out.push({ race: index, driverId, value });
    }
  });

  return out;
};

const lastRaceOfSeasons = (races: CatalogRace[]) => {
  const last = new Map<number, number>();
  races.forEach((r, i) => last.set(r.season, i));
  return last;
};

/** Gap between the winner and the second, in the races where both finished in the same lap */
const winningMargins = ({ races }: Ctx): Emission[] =>
  races.flatMap((race, index) => {
    const winners = race.results.filter((r) => r.positionText === '1');
    const second = race.results.filter((r) => r.positionText === '2');
    if (winners.length !== 1 || second.length !== 1) return [];
    const [w] = winners;
    const [s] = second;

    // Only when the cars finished in the same lap and the times are not the gap
    return w.time && s.time && w.laps && w.laps === s.laps && s.time > w.time
      ? [{ race: index, driverId: w.driverId, value: s.time - w.time }]
      : [];
  });

/** Races in a row in which the driver took the start, without missing a single one of the calendar */
const consecutiveStarts = ({ races, facts }: Ctx): Emission[] => {
  const current = new Map<string, { n: number; from: number; last: number }>();
  const out: Emission[] = [];

  races.forEach((_, index) => {
    for (const [driverId, f] of facts[index]) {
      if (!f.started) continue;
      const previous = current.get(driverId);
      const s =
        previous && previous.last === index - 1
          ? previous
          : { n: 0, from: index, last: index };
      s.n++;
      s.last = index;
      current.set(driverId, s);
      out.push({ race: index, driverId, value: s.n, from: s.from });
    }
  });

  return out;
};

const SPECS: Spec[] = [
  {
    id: 'wins',
    category: 'wins',
    unit: 'count',
    emissions: running((f) => f.win)
  },
  {
    id: 'winsInSeason',
    category: 'wins',
    unit: 'count',
    emissions: running(
      (f) => f.win,
      (r) => String(r.season)
    )
  },
  {
    id: 'winStreak',
    category: 'wins',
    unit: 'races',
    emissions: streak((f) => f.win)
  },
  {
    id: 'winPct',
    category: 'wins',
    unit: 'percent',
    emissions: percentage((f) => f.win, MIN_STARTS_PCT)
  },
  {
    id: 'winPctInSeason',
    category: 'wins',
    unit: 'percent',
    emissions: percentage(
      (f) => f.win,
      MIN_STARTS_PCT_SEASON,
      (r) => String(r.season)
    )
  },
  {
    id: 'winsAtSameGp',
    category: 'wins',
    unit: 'count',
    emissions: running(
      (f) => f.win,
      (r) => r.grandPrixId
    )
  },
  {
    id: 'winsFromPole',
    category: 'wins',
    unit: 'count',
    emissions: running((f) => f.win && f.pole)
  },
  {
    id: 'poles',
    category: 'poles',
    unit: 'count',
    emissions: running((f) => f.pole)
  },
  {
    id: 'polesInSeason',
    category: 'poles',
    unit: 'count',
    emissions: running(
      (f) => f.pole,
      (r) => String(r.season)
    )
  },
  {
    id: 'poleStreak',
    category: 'poles',
    unit: 'races',
    emissions: streak((f) => f.pole)
  },
  {
    id: 'frontRows',
    category: 'poles',
    unit: 'count',
    emissions: running((f) => f.front)
  },
  {
    id: 'podiums',
    category: 'podiums',
    unit: 'count',
    emissions: running((f) => f.podium)
  },
  {
    id: 'podiumsInSeason',
    category: 'podiums',
    unit: 'count',
    emissions: running(
      (f) => f.podium,
      (r) => String(r.season)
    )
  },
  {
    id: 'podiumStreak',
    category: 'podiums',
    unit: 'races',
    emissions: streak((f) => f.podium)
  },
  {
    id: 'pointsStreak',
    category: 'podiums',
    unit: 'races',
    emissions: streak((f) => f.points)
  },
  {
    id: 'fastestLaps',
    category: 'fastestLaps',
    unit: 'count',
    emissions: ({ races, fastestLaps }) => {
      const counts = new Map<string, number>();
      const out: Emission[] = [];

      races.forEach((race, index) => {
        for (const driverId of fastestLaps.get(race.sessionId) ?? []) {
          const value = (counts.get(driverId) ?? 0) + 1;
          counts.set(driverId, value);
          out.push({ race: index, driverId, value });
        }
      });

      return out;
    }
  },
  {
    id: 'hatTricks',
    category: 'fastestLaps',
    unit: 'count',
    emissions: ({ races, facts, fastestLaps }) => {
      const counts = new Map<string, number>();
      const out: Emission[] = [];

      races.forEach((race, index) => {
        for (const [driverId, f] of facts[index]) {
          if (!f.win || !f.pole) continue;
          if (!fastestLaps.get(race.sessionId)?.has(driverId)) continue;
          const value = (counts.get(driverId) ?? 0) + 1;
          counts.set(driverId, value);
          out.push({ race: index, driverId, value });
        }
      });

      return out;
    }
  },
  {
    id: 'championships',
    category: 'championships',
    unit: 'count',
    emissions: ({ races, champions }) => {
      const last = lastRaceOfSeasons(races);
      const counts = new Map<string, number>();

      return [...last].flatMap(([season, race]) => {
        const driverId = champions.get(season);
        if (!driverId) return [];
        const value = (counts.get(driverId) ?? 0) + 1;
        counts.set(driverId, value);
        return [{ race, driverId, value }];
      });
    }
  },
  {
    id: 'consecutiveTitles',
    category: 'championships',
    unit: 'count',
    emissions: ({ races, champions }) => {
      const last = lastRaceOfSeasons(races);
      const seasons = [...last.keys()].sort((a, b) => a - b);
      let holder: string | undefined;
      let n = 0;
      let from = 0;
      const out: Emission[] = [];

      for (const season of seasons) {
        const driverId = champions.get(season);
        if (!driverId) {
          holder = undefined;
          continue;
        }

        if (driverId === holder) n++;
        else {
          holder = driverId;
          n = 1;
          from = last.get(season)!;
        }

        out.push({ race: last.get(season)!, driverId, value: n, from });
      }

      return out;
    }
  },
  {
    id: 'youngestChampion',
    category: 'championships',
    unit: 'days',
    lowerIsBetter: true,
    emissions: (ctx) =>
      [...lastRaceOfSeasons(ctx.races)].flatMap(([season, race]) => {
        const driverId = ctx.champions.get(season);
        const value = driverId && ageOf(ctx, race, driverId);
        return driverId && value ? [{ race, driverId, value }] : [];
      })
  },
  {
    id: 'oldestChampion',
    category: 'championships',
    unit: 'days',
    emissions: (ctx) =>
      [...lastRaceOfSeasons(ctx.races)].flatMap(([season, race]) => {
        const driverId = ctx.champions.get(season);
        const value = driverId && ageOf(ctx, race, driverId);
        return driverId && value ? [{ race, driverId, value }] : [];
      })
  },
  {
    id: 'youngestWinner',
    category: 'age',
    unit: 'days',
    lowerIsBetter: true,
    emissions: age((f) => f.win)
  },
  {
    id: 'oldestWinner',
    category: 'age',
    unit: 'days',
    emissions: age((f) => f.win)
  },
  {
    id: 'youngestPodium',
    category: 'age',
    unit: 'days',
    lowerIsBetter: true,
    emissions: age((f) => f.podium)
  },
  {
    id: 'oldestPodium',
    category: 'age',
    unit: 'days',
    emissions: age((f) => f.podium)
  },
  {
    id: 'youngestPole',
    category: 'age',
    unit: 'days',
    lowerIsBetter: true,
    emissions: age((f) => f.pole)
  },
  {
    id: 'youngestScorer',
    category: 'age',
    unit: 'days',
    lowerIsBetter: true,
    emissions: age((f) => f.points)
  },
  {
    id: 'oldestScorer',
    category: 'age',
    unit: 'days',
    emissions: age((f) => f.points)
  },
  {
    id: 'youngestStarter',
    category: 'age',
    unit: 'days',
    lowerIsBetter: true,
    emissions: age((f) => f.started)
  },
  {
    id: 'oldestStarter',
    category: 'age',
    unit: 'days',
    emissions: age((f) => f.started)
  },
  {
    id: 'starts',
    category: 'career',
    unit: 'count',
    emissions: running((f) => f.started)
  },
  {
    id: 'seasons',
    category: 'career',
    unit: 'count',
    emissions: ({ races, facts }) => {
      const seen = new Map<string, Set<number>>();
      const out: Emission[] = [];

      races.forEach((race, index) => {
        for (const [driverId, f] of facts[index]) {
          if (!f.started) continue;
          const set = seen.get(driverId) ?? new Set<number>();
          seen.set(driverId, set);
          if (set.has(race.season)) continue;
          set.add(race.season);
          out.push({ race: index, driverId, value: set.size });
        }
      });

      return out;
    }
  },
  {
    id: 'consecutiveStarts',
    category: 'career',
    unit: 'races',
    emissions: consecutiveStarts
  },
  {
    id: 'startsBeforeFirstWin',
    category: 'career',
    unit: 'count',
    emissions: startsBefore((f) => f.win)
  },
  {
    id: 'startsBeforeFirstPodium',
    category: 'career',
    unit: 'count',
    emissions: startsBefore((f) => f.podium)
  },
  {
    id: 'racesWithoutWin',
    category: 'career',
    unit: 'races',
    emissions: streak((f) => !f.win)
  },
  {
    id: 'racesWithoutPodium',
    category: 'career',
    unit: 'races',
    emissions: streak((f) => !f.podium)
  },
  {
    id: 'dnfs',
    category: 'career',
    unit: 'count',
    emissions: running((f) => f.retired)
  },
  {
    id: 'winningMargin',
    category: 'races',
    unit: 'milliseconds',
    emissions: winningMargins
  },
  {
    id: 'smallestWinningMargin',
    category: 'races',
    unit: 'milliseconds',
    lowerIsBetter: true,
    emissions: winningMargins
  },
  {
    id: 'biggestClimb',
    category: 'races',
    unit: 'count',
    emissions: ({ races, facts }) =>
      races.flatMap((_, index) =>
        [...facts[index]].flatMap(([driverId, f]) =>
          f.finish && f.grid && f.grid - f.finish > 0
            ? [{ race: index, driverId, value: f.grid - f.finish }]
            : []
        )
      )
  },
  {
    id: 'longestRace',
    category: 'races',
    unit: 'milliseconds',
    emissions: ({ races }) =>
      races.flatMap((race, index) => {
        const winners = race.results.filter((r) => r.positionText === '1');
        const [w] = winners;
        return winners.length === 1 && w.time
          ? [{ race: index, driverId: w.driverId, value: w.time }]
          : [];
      })
  }
];

export const catalogSpec = (id: string) => SPECS.find((s) => s.id === id);

export interface CatalogEntry {
  driverId: string;
  value: number;
  race: number;
  from?: number;
}

export interface HistoryItem extends CatalogEntry {
  kind: 'record' | 'tie';
}

export class Catalog {
  private facts: Map<string, Fact>[];
  private cache = new Map<string, Emission[]>();

  constructor(private input: CatalogInput) {
    this.facts = buildFacts(input.races);
  }

  get races() {
    return this.input.races;
  }

  get specs() {
    return SPECS;
  }

  private emissions(spec: Spec) {
    let list = this.cache.get(spec.id);
    if (!list) {
      list = spec.emissions({ ...this.input, facts: this.facts });
      this.cache.set(spec.id, list);
    }
    return list;
  }

  private filtered(spec: Spec, countryId?: string) {
    const country = countryId?.toLowerCase();
    const list = this.emissions(spec);

    return country
      ? list.filter(
          (e) =>
            this.input.drivers.get(e.driverId)?.countryId.toLowerCase() ===
            country
        )
      : list;
  }

  /** Best entry of each driver, best first (the earliest first in a tie) */
  entries(spec: Spec, limit: number, countryId?: string): CatalogEntry[] {
    const direction = spec.lowerIsBetter ? -1 : 1;
    const best = new Map<string, Emission>();

    for (const e of this.filtered(spec, countryId)) {
      const current = best.get(e.driverId);
      if (!current || (e.value - current.value) * direction > 0)
        best.set(e.driverId, e);
    }

    return [...best.values()]
      .sort((a, b) => (b.value - a.value) * direction || a.race - b.race)
      .slice(0, limit)
      .map(({ driverId, value, race, from }) => ({
        driverId,
        value,
        race,
        ...(from !== undefined && from !== race ? { from } : {})
      }));
  }

  /** Every time the record was set or equalled, in order */
  history(spec: Spec, countryId?: string): HistoryItem[] {
    const direction = spec.lowerIsBetter ? -1 : 1;
    const byRace = new Map<number, Emission[]>();

    for (const e of this.filtered(spec, countryId)) {
      const list = byRace.get(e.race) ?? [];
      list.push(e);
      byRace.set(e.race, list);
    }

    const out: HistoryItem[] = [];
    let best: number | undefined;
    let holders = new Set<string>();

    for (const race of [...byRace.keys()].sort((a, b) => a - b)) {
      const list = byRace.get(race)!;
      const top = list.reduce((a, b) =>
        (b.value - a.value) * direction > 0 ? b : a
      );
      const tops = list.filter((e) => e.value === top.value);

      if (best === undefined || (top.value - best) * direction > 0) {
        best = top.value;
        holders = new Set([top.driverId]);
        out.push({
          kind: 'record',
          driverId: top.driverId,
          value: top.value,
          race,
          from: top.from
        });
        for (const t of tops.slice(1)) {
          holders.add(t.driverId);
          out.push({ kind: 'tie', driverId: t.driverId, value: t.value, race });
        }
      } else if (top.value === best) {
        for (const t of tops) {
          if (holders.has(t.driverId)) continue;
          holders.add(t.driverId);
          out.push({
            kind: 'tie',
            driverId: t.driverId,
            value: t.value,
            race,
            from: t.from
          });
        }
      }
    }

    return out;
  }
}
