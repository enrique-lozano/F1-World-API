import Database from 'better-sqlite3';

/**
 * Calculates the tables of the championships that have no CSV, from the rules
 * (`championships`, `pointsSystems`, `championshipSessions`...) and the race
 * and sprint results:
 *
 * - `resultPoints`: the points of each result in each championship.
 * - `championshipStandings`: the standings of each championship after each event.
 *
 * It also checks the `points` of every result against the points system of
 * its drivers' championship. The `points` stay as data (history does not
 * always follow the scales), but a race that does not follow its system must
 * be documented with a note in `championshipSessions`; otherwise the import fails.
 */

type Championship = {
  id: string;
  seriesId: string;
  season: number;
  type: 'DRIVERS' | 'CONSTRUCTORS';
  raceSystemId: string;
  sprintSystemId: string | null;
  teamScoring: 'SUM' | 'BEST_CAR' | null;
  classified: 'HAS_POINTS' | 'HAS_FINISH';
};

type PointsSystem = {
  id: string;
  fastestLap: 'NONE' | 'SHARED' | 'TOP_TEN' | 'TOP_TEN_HALF_RACE';
  fastestLapPoints: number;
  sharedDrive:
    'SHARED' | 'SHARED_MULTI' | 'SHARED_HIGHEST_FINISH' | 'NONE' | 'FULL';
  scale: number[];
};

type SessionException = {
  pointsSystemId: string | null;
  factor: number | null;
  redistributeIneligible: number | null;
  note: string | null;
};

type Adjustment = {
  championshipId: string;
  driverId: string | null;
  constructorId: string | null;
  engineManufacturerId: string | null;
  type: 'POINT_DEDUCTION' | 'DISQUALIFIED' | 'EXCLUDED';
  points: number | null;
  fromSessionId: string | null;
  toSessionId: string | null;
};

type Result = {
  sessionId: string;
  entryId: string;
  positionText: string;
  points: number | null;
  driverId: string;
  constructorId: string;
  engineManufacturerId: string;
};

type Session = {
  id: string;
  eventId: string;
  abbreviation: 'R' | 'SR';
  season: number;
  round: number;
  results: Result[];
};

/** How a session scores for a championship */
type Setup = {
  system: PointsSystem | null;
  factor: number;
  redistribute: boolean;
  exception?: SessionException;
};

type Adjusted =
  'POINT_DEDUCTION' | 'DISQUALIFIED' | 'EXCLUDED' | 'PARTLY_EXCLUDED';

/** A driver or a team in a championship */
type Competitor = {
  key: string;
  driverId: string | null;
  constructorId: string | null;
  engineManufacturerId: string | null;
  /** Points of each round (the results of the event added up) */
  rounds: Map<number, number>;
  /** Rounds in which it had a result in a session that scores */
  present: Set<number>;
};

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

const position = (positionText: string) =>
  /^[1-9][0-9]*$/.test(positionText) ? Number(positionText) : null;

export function calculateChampionships(db: Database.Database) {
  const data = load(db);

  const problems = checkPoints(data);
  if (problems.length > 0) {
    throw new Error(
      `Race results whose points do not follow their points system (document them with a note in championshipSessions.csv):\n - ${problems.join('\n - ')}`
    );
  }

  const insertPoints = db.prepare(
    `INSERT INTO resultPoints (championshipId, sessionId, entryId, points, pointsGained, counted)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertStanding = db.prepare(
    `INSERT INTO championshipStandings (championshipId, eventId, driverId, constructorId, engineManufacturerId,
       positionOrder, position, points, totalPoints, wins, adjustment)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let pointRows = 0;
  let standingRows = 0;

  db.transaction(() => {
    for (const championship of data.championships) {
      const { results, standings } = calculate(data, championship);

      for (const r of results) {
        insertPoints.run(
          championship.id,
          r.sessionId,
          r.entryId,
          r.points,
          r.pointsGained,
          r.counted ? 1 : 0
        );
      }
      for (const s of standings) {
        insertStanding.run(
          championship.id,
          s.eventId,
          s.driverId,
          s.constructorId,
          s.engineManufacturerId,
          s.positionOrder,
          s.position,
          s.points,
          s.totalPoints,
          s.wins,
          s.adjustment
        );
      }
      pointRows += results.length;
      standingRows += standings.length;
    }
  })();

  return { pointRows, standingRows };
}

type Data = ReturnType<typeof load>;

function load(db: Database.Database) {
  const all = <T>(query: string) => db.prepare(query).all() as T[];

  const systems = new Map<string, PointsSystem>();
  for (const s of all<Omit<PointsSystem, 'scale'>>(
    'SELECT id, fastestLap, fastestLapPoints, sharedDrive FROM pointsSystems'
  )) {
    systems.set(s.id, { ...s, scale: [] });
  }
  for (const p of all<{
    pointsSystemId: string;
    position: number;
    points: number;
  }>('SELECT * FROM pointsSystemPositions ORDER BY pointsSystemId, position')) {
    const scale = systems.get(p.pointsSystemId)!.scale;
    if (scale.length !== p.position - 1) {
      throw new Error(
        `Points system ${p.pointsSystemId} skips position ${scale.length + 1}`
      );
    }
    scale.push(p.points);
  }

  const counted = new Map<
    string,
    { fromRound: number; toRound: number; best: number }[]
  >();
  for (const c of all<{
    championshipId: string;
    fromRound: number;
    toRound: number;
    best: number;
  }>(
    'SELECT * FROM championshipCountedResults ORDER BY championshipId, fromRound'
  )) {
    counted.set(c.championshipId, [
      ...(counted.get(c.championshipId) ?? []),
      c
    ]);
  }

  const exceptions = new Map<string, SessionException>();
  for (const e of all<
    SessionException & { championshipId: string; sessionId: string }
  >('SELECT * FROM championshipSessions')) {
    exceptions.set(`${e.championshipId}|${e.sessionId}`, e);
  }

  const exclusions = new Set(
    all<{ sessionId: string; entryId: string; championshipId: string }>(
      'SELECT * FROM resultExclusions'
    ).map((x) => `${x.sessionId}|${x.entryId}|${x.championshipId}`)
  );

  const otherClass = new Set(
    all<{ entryId: string }>('SELECT entryId FROM entryClasses').map(
      (x) => x.entryId
    )
  );

  const sessions = new Map<string, Session>();
  for (const s of all<{
    id: string;
    eventId: string;
    abbreviation: 'R' | 'SR';
  }>(
    `SELECT id, eventId, abbreviation FROM sessions WHERE abbreviation IN ('R', 'SR') ORDER BY id`
  )) {
    sessions.set(s.id, {
      ...s,
      season: Number(s.id.slice(0, 4)),
      round: Number(s.id.slice(5, 7)),
      results: []
    });
  }
  for (const r of all<Result>(
    `SELECT r.sessionId, r.entryId, r.positionText, r.points, e.driverId, c.constructorId,
       COALESCE(e.engineBrandId, engines.manufacturerId) AS engineManufacturerId
     FROM raceResults r
     JOIN entries e ON e.id = r.entryId
     JOIN chassis c ON c.id = e.chassisId
     JOIN engines ON engines.id = e.engineId
     ORDER BY r.sessionId, r.positionOrder`
  )) {
    sessions.get(r.sessionId)?.results.push(r);
  }

  const bySeason = new Map<number, Session[]>();
  for (const s of sessions.values()) {
    bySeason.set(s.season, [...(bySeason.get(s.season) ?? []), s]);
  }

  return {
    championships: all<Championship>(
      'SELECT * FROM championships ORDER BY season, type'
    ),
    systems,
    counted,
    exceptions,
    exclusions,
    otherClass,
    sessions: bySeason,
    adjustments: all<Adjustment>('SELECT * FROM championshipAdjustments')
  };
}

function setup(
  data: Data,
  championship: Championship,
  session: Session
): Setup {
  const exception = data.exceptions.get(`${championship.id}|${session.id}`);
  const systemId =
    exception?.pointsSystemId ??
    (session.abbreviation === 'SR'
      ? championship.sprintSystemId
      : championship.raceSystemId);

  return {
    system: systemId ? data.systems.get(systemId)! : null,
    factor: exception?.factor ?? 1,
    redistribute: exception?.redistributeIneligible !== 0,
    exception
  };
}

const scores = (s: Setup) => s.system !== null && s.factor > 0;

/**
 * The points of each result from the scale of the system alone (no fastest
 * lap): the cars of another class do not score and, if `redistribute`, give
 * their places to the cars behind; shared cars follow `sharedDrive`.
 */
function positionPoints(
  data: Data,
  championshipId: string,
  session: Session,
  { system, factor, redistribute }: Setup
) {
  const out = new Map(session.results.map((r) => [r.entryId, 0]));
  if (!system || factor === 0) return out;

  const ineligible = session.results
    .filter((r) => data.otherClass.has(r.entryId))
    .map((r) => position(r.positionText))
    .filter((p) => p !== null);

  const groups = new Map<number, Result[]>();
  for (const r of session.results) {
    const p = position(r.positionText);
    if (p === null || data.otherClass.has(r.entryId)) continue;
    const rank = redistribute ? p - ineligible.filter((q) => q < p).length : p;
    groups.set(rank, [...(groups.get(rank) ?? []), r]);
  }

  for (const [rank, cars] of groups) {
    let pts = (system.scale[rank - 1] ?? 0) * factor;
    if (cars.length > 1 && system.sharedDrive === 'NONE') pts = 0;
    const share = system.sharedDrive === 'FULL' ? pts : pts / cars.length;

    for (const r of cars) {
      const excluded = data.exclusions.has(
        `${session.id}|${r.entryId}|${championshipId}`
      );
      out.set(r.entryId, excluded ? 0 : share);
    }
  }

  if (system.sharedDrive === 'SHARED_HIGHEST_FINISH') {
    // A driver in several cars only scores with the one that gives him the most
    const best = new Map<string, string>();
    for (const r of session.results) {
      const current = best.get(r.driverId);
      if (
        out.get(r.entryId)! > 0 &&
        (!current || out.get(r.entryId)! > out.get(current)!)
      ) {
        best.set(r.driverId, r.entryId);
      }
    }
    for (const r of session.results) {
      if (out.get(r.entryId)! > 0 && best.get(r.driverId) !== r.entryId)
        out.set(r.entryId, 0);
    }
  }

  return out;
}

/** The race and sprint results whose `points` do not follow the system of their drivers' championship */
function checkPoints(data: Data) {
  const problems: string[] = [];

  for (const championship of data.championships) {
    if (championship.type !== 'DRIVERS') continue;

    for (const session of data.sessions.get(championship.season) ?? []) {
      const s = setup(data, championship, session);
      // A session with a note is a known exception
      if (s.exception?.note) continue;

      const expected = positionPoints(data, championship.id, session, s);
      const diff = new Map<string, number>();
      for (const r of session.results) {
        const d = (r.points ?? 0) - expected.get(r.entryId)!;
        if (Math.abs(d) > 0.011) diff.set(r.entryId, d);
      }

      const system = s.system;
      const fastestLap =
        system && system.fastestLap !== 'NONE'
          ? system.fastestLapPoints * s.factor
          : 0;
      const topTen = system?.fastestLap.startsWith('TOP_TEN') ?? false;
      const total = [...diff.values()].reduce((a, b) => a + b, 0);
      const describe = () =>
        [...diff]
          .map(([entry, d]) => `${entry} ${d > 0 ? '+' : ''}${round6(d)}`)
          .join(', ');

      if (diff.size > 0) {
        // What is left must be the point of the fastest lap (split if it was shared)
        const isFastestLap =
          [...diff.values()].every((d) => d > 0) &&
          Math.abs(total - fastestLap) < 0.03;
        if (!isFastestLap) {
          problems.push(`${session.id}: ${describe()}`);
        } else if (topTen) {
          const outside = session.results.filter(
            (r) =>
              diff.has(r.entryId) && !((position(r.positionText) ?? 99) <= 10)
          );
          if (outside.length > 0) {
            problems.push(
              `${session.id}: fastest lap point outside the top 10 (${outside.map((r) => r.entryId).join(', ')})`
            );
          }
        }
      } else if (fastestLap > 0 && !topTen) {
        problems.push(`${session.id}: no fastest lap point found`);
      }
    }
  }

  return problems;
}

/** Points of a competitor with the best results rule, and the rounds that count */
function bestResults(
  rounds: Map<number, number>,
  rule: { fromRound: number; toRound: number; best: number }[] | undefined
) {
  if (!rule) {
    return {
      points: [...rounds.values()].reduce((a, b) => a + b, 0),
      counted: new Set(rounds.keys())
    };
  }

  let points = 0;
  const counted = new Set<number>();
  for (const block of rule) {
    const best = [...rounds]
      .filter(([round]) => round >= block.fromRound && round <= block.toRound)
      // The best results first; between equal ones, the earliest
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, block.best);
    for (const [round, pts] of best) {
      points += pts;
      counted.add(round);
    }
  }
  return { points, counted };
}

function calculate(data: Data, championship: Championship) {
  const isTeam = championship.type !== 'DRIVERS';
  const drivers = data.championships.find(
    (c) =>
      c.type === 'DRIVERS' &&
      c.seriesId === championship.seriesId &&
      c.season === championship.season
  );
  const keyOf = (r: Result) =>
    isTeam ? `${r.constructorId}|${r.engineManufacturerId}` : r.driverId;

  const sessions = data.sessions.get(championship.season) ?? [];
  const competitors = new Map<string, Competitor>();
  const results: {
    sessionId: string;
    entryId: string;
    key: string;
    round: number;
    points: number;
    pointsGained: number;
    counted: boolean;
  }[] = [];

  // Finishing positions in the races (R), for the ties, and the wins
  const finishes = new Map<
    string,
    { round: number; position: number; race: boolean }[]
  >();

  for (const session of sessions) {
    const s = setup(data, championship, session);
    if (!scores(s)) continue;

    // Team championships take the points of the drivers when they score with the same system
    const driversSetup = drivers ? setup(data, drivers, session) : undefined;
    const sameAsDrivers =
      isTeam &&
      driversSetup?.system === s.system &&
      driversSetup?.factor === s.factor;
    const fromScale =
      isTeam && !sameAsDrivers
        ? positionPoints(data, championship.id, session, s)
        : undefined;

    const sessionResults: (typeof results)[number][] = [];
    for (const r of session.results) {
      if (data.otherClass.has(r.entryId)) continue;

      const key = keyOf(r);
      if (!competitors.has(key)) {
        competitors.set(key, {
          key,
          driverId: isTeam ? null : r.driverId,
          constructorId: isTeam ? r.constructorId : null,
          engineManufacturerId: isTeam ? r.engineManufacturerId : null,
          rounds: new Map(),
          present: new Set()
        });
      }
      competitors.get(key)!.present.add(session.round);

      const excluded = data.exclusions.has(
        `${session.id}|${r.entryId}|${championship.id}`
      );
      const points = excluded
        ? 0
        : fromScale
          ? fromScale.get(r.entryId)!
          : (r.points ?? 0);
      sessionResults.push({
        sessionId: session.id,
        entryId: r.entryId,
        key,
        round: session.round,
        points,
        pointsGained: 0,
        counted: false
      });

      const p = position(r.positionText);
      if (p !== null && !excluded) {
        finishes.set(key, [
          ...(finishes.get(key) ?? []),
          {
            round: session.round,
            position: p,
            race: session.abbreviation === 'R'
          }
        ]);
      }
    }

    if (championship.teamScoring === 'BEST_CAR') {
      // Only the car of the team that scores the most counts (the best placed one)
      const best = new Map<string, (typeof sessionResults)[number]>();
      for (const r of sessionResults) {
        if (!best.has(r.key) || r.points > best.get(r.key)!.points)
          best.set(r.key, r);
      }
      for (const r of sessionResults) if (best.get(r.key) !== r) r.points = 0;
    }

    results.push(...sessionResults);
  }

  // Exclusions of a driver or a team from the whole championship or from some sessions
  const roundOf = (sessionId: string | null, fallback: number) =>
    sessionId ? Number(sessionId.slice(5, 7)) : fallback;
  const adjustments = new Map<
    string,
    { status: Adjusted; deduction: number; voided: (round: number) => boolean }
  >();
  for (const a of data.adjustments) {
    if (a.championshipId !== championship.id) continue;
    const key = a.driverId ?? `${a.constructorId}|${a.engineManufacturerId}`;
    const current = adjustments.get(key) ?? {
      status: a.type,
      deduction: 0,
      voided: () => false
    };

    if (a.type === 'EXCLUDED') {
      const from = roundOf(a.fromSessionId, 1);
      const to = roundOf(a.toSessionId, 99);
      const previous = current.voided;
      current.voided = (round) =>
        previous(round) || (round >= from && round <= to);
      current.status =
        a.fromSessionId || a.toSessionId ? 'PARTLY_EXCLUDED' : 'EXCLUDED';
    } else if (a.type === 'POINT_DEDUCTION') {
      current.deduction += a.points!;
      if (current.status !== 'EXCLUDED' && current.status !== 'DISQUALIFIED')
        current.status = 'POINT_DEDUCTION';
    } else {
      current.status = 'DISQUALIFIED';
    }
    adjustments.set(key, current);
  }

  for (const r of results) {
    if (adjustments.get(r.key)?.voided(r.round)) r.points = 0;
    const c = competitors.get(r.key)!;
    c.rounds.set(r.round, (c.rounds.get(r.round) ?? 0) + r.points);
  }

  const rule = data.counted.get(championship.id);
  const events = [
    ...new Map(
      sessions
        .filter((s) => scores(setup(data, championship, s)))
        .map((s) => [s.round, s.eventId])
    )
  ];

  const standings: {
    eventId: string;
    driverId: string | null;
    constructorId: string | null;
    engineManufacturerId: string | null;
    positionOrder: number;
    position: number | null;
    points: number;
    totalPoints: number;
    wins: number;
    adjustment: Adjusted | null;
  }[] = [];

  /** Points with the best results rule after each round, before the deductions */
  const pointsAfter = new Map<string, Map<number, number>>();

  for (const [round, eventId] of events) {
    const rows = [...competitors.values()]
      .filter((c) => [...c.present].some((r) => r <= round))
      .map((c) => {
        const rounds = new Map([...c.rounds].filter(([r]) => r <= round));
        const adjustment = adjustments.get(c.key);
        const { points } = bestResults(rounds, rule);
        const totalPoints = [...rounds.values()].reduce((a, b) => a + b, 0);
        const deduction = adjustment?.deduction ?? 0;
        const mine = (finishes.get(c.key) ?? []).filter(
          (f) => f.round <= round
        );

        if (!pointsAfter.has(c.key)) pointsAfter.set(c.key, new Map());
        pointsAfter.get(c.key)!.set(round, points);

        const out =
          adjustment?.status === 'DISQUALIFIED' ||
          adjustment?.status === 'EXCLUDED';
        const classified =
          !out &&
          (championship.classified === 'HAS_POINTS'
            ? points - deduction > 0
            : mine.length > 0);

        return {
          c,
          classified,
          points: round6(points - deduction),
          totalPoints: round6(totalPoints - deduction),
          wins: new Set(
            mine.filter((f) => f.race && f.position === 1).map((f) => f.round)
          ).size,
          // Countback: how many times it finished 1st, 2nd, 3rd... in the races
          countback: mine
            .filter((f) => f.race)
            .reduce((acc, f) => {
              acc[f.position - 1] = (acc[f.position - 1] ?? 0) + 1;
              return acc;
            }, [] as number[]),
          adjustment: adjustment?.status ?? null
        };
      });

    rows.sort((a, b) => {
      if (a.classified !== b.classified) return a.classified ? -1 : 1;
      if (a.points !== b.points) return b.points - a.points;
      const length = Math.max(a.countback.length, b.countback.length);
      for (let i = 0; i < length; i++) {
        const d = (b.countback[i] ?? 0) - (a.countback[i] ?? 0);
        if (d !== 0) return d;
      }
      return a.c.key.localeCompare(b.c.key);
    });

    rows.forEach((row, index) => {
      standings.push({
        eventId,
        driverId: row.c.driverId,
        constructorId: row.c.constructorId,
        engineManufacturerId: row.c.engineManufacturerId,
        positionOrder: index + 1,
        position: row.classified ? index + 1 : null,
        points: row.points,
        totalPoints: row.totalPoints,
        wins: row.wins,
        adjustment: row.adjustment
      });
    });
  }

  // What each result added when it happened, and whether its event counts at the end
  const finalCounted = new Map(
    [...competitors.values()].map((c) => [
      c.key,
      bestResults(c.rounds, rule).counted
    ])
  );
  const rounds = events.map(([round]) => round);
  for (const r of results) {
    const c = competitors.get(r.key)!;
    const after = pointsAfter.get(r.key)!;
    const previousRound = rounds.filter((x) => x < r.round).at(-1);
    const gained =
      after.get(r.round)! -
      (previousRound === undefined ? 0 : (after.get(previousRound) ?? 0));
    const eventPoints = c.rounds.get(r.round)!;

    r.pointsGained =
      eventPoints > 0 ? round6((gained * r.points) / eventPoints) : 0;
    r.counted =
      finalCounted.get(r.key)!.has(r.round) &&
      !adjustments.get(r.key)?.voided(r.round);
    r.points = round6(r.points);
  }

  return { results, standings };
}
