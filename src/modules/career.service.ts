import { sql } from 'kysely';
import { CareerStats, SeasonStats } from '../models/dto';
import { DbService } from '../services/db.service';
import { getSessionIdFromIdColumn } from '../utils/f1-sql-common-utils';

/**
 * Entity (driver, constructor or entrant) whose career we want to get. A driver
 * is identified by `entries.driverId`, a constructor by `chassis.constructorId`
 * (the chassis of the entry) and an entrant by `entrantSeasons.entrantId` (the
 * entrant season of the entry).
 */
export type CareerEntityColumn = 'driverId' | 'constructorId' | 'entrantId';

/** Column that holds the ID of the entity */
const entityColumn = (column: CareerEntityColumn) =>
  sql.ref(
    column === 'driverId'
      ? 'entries.driverId'
      : column === 'constructorId'
        ? 'chassis.constructorId'
        : 'entrantSeasons.entrantId'
  );

/** Joins (after `entries`) needed to reach the column of the entity */
const extraJoins = (column: CareerEntityColumn) =>
  column === 'constructorId'
    ? sql` INNER JOIN chassis ON chassis.id = entries.chassisId`
    : column === 'entrantId'
      ? sql` INNER JOIN entrantSeasons ON entrantSeasons.id = entries.entrantSeasonId`
      : sql``;

/** Joins of a results table (or laps...) needed to reach the column of the entity */
const entryJoins = (table: string, column: CareerEntityColumn) =>
  sql`INNER JOIN entries ON entries.id = ${sql.ref(`${table}.entryId`)}${extraJoins(column)}`;

const resultsTables = [
  'raceResults',
  'qualifyingResults',
  'fpResults'
] as const;

/** Statistics and seasons of a driver, constructor or entrant, calculated from the results of its entries */
export class CareerService extends DbService {
  /**
   * SQL expression with the first (`min`) or last (`max`) season in which an
   * entity had at least one entry, that is, appears in the results of a race,
   * qualifying or free practice session.
   *
   * @param column The entity: a driver or a constructor
   * @param entityIdRef Reference to the column with the ID of the entity in the outer query (e.g. `drivers.id`)
   */
  static entrySeasonExpression(
    column: CareerEntityColumn,
    entityIdRef: string,
    aggregate: 'min' | 'max'
  ) {
    const agg = sql.raw(aggregate);

    // The session IDs start with the season ("2021-01-R"), so the first/last ID is from the first/last season
    const perTable = resultsTables.map(
      (table) =>
        sql`SELECT ${agg}(${sql.ref(`${table}.sessionId`)}) AS sessionId FROM ${sql.table(table)} ${entryJoins(table, column)} WHERE ${entityColumn(column)} = ${sql.ref(entityIdRef)}`
    );

    return sql<
      number | null
    >`(SELECT CAST(substr(${agg}(sessionId), 1, 4) AS INT) FROM (${sql.join(perTable, sql` UNION ALL `)}))`;
  }

  /** Seasons in which the entity had at least one entry (race, qualifying or free practice result), in ascending order */
  async getEntrySeasons(column: CareerEntityColumn, entityId: string) {
    const perTable = resultsTables.map(
      (table) =>
        sql`SELECT DISTINCT CAST(substr(${sql.ref(`${table}.sessionId`)}, 1, 4) AS INT) AS season FROM ${sql.table(table)} ${entryJoins(table, column)} WHERE ${entityColumn(column)} = ${entityId}`
    );

    const res = await sql<{
      season: number;
    }>`SELECT season FROM (${sql.join(perTable, sql` UNION `)}) ORDER BY season`.execute(
      this.db
    );

    return res.rows.map((x) => x.season);
  }

  /** Career statistics of a driver or a constructor. See `CareerStats` for the exact definition of each value */
  async getStats(
    column: CareerEntityColumn,
    entityId: string | string[]
  ): Promise<CareerStats> {
    const ids = [entityId].flat();
    const isRace = sql`${getSessionIdFromIdColumn('raceResults.sessionId')} = 'R'`;

    const stats = await this.db
      .selectFrom('raceResults')
      .innerJoin('entries', 'entries.id', 'raceResults.entryId')
      .leftJoin(
        'resultStatuses',
        'resultStatuses.code',
        'raceResults.positionText'
      )
      .$if(column === 'constructorId', (qb) =>
        qb.innerJoin('chassis', 'chassis.id', 'entries.chassisId')
      )
      .$if(column === 'entrantId', (qb) =>
        qb.innerJoin(
          'entrantSeasons',
          'entrantSeasons.id',
          'entries.entrantSeasonId'
        )
      )
      .where(entityColumn(column), 'in', ids)
      .select([
        // A finishing position is always a race entry and a start; the codes say it in `resultStatuses`
        sql<number>`COUNT(DISTINCT CASE WHEN ${isRace} AND COALESCE(resultStatuses.raceEntry, 1) = 1 THEN raceResults.sessionId END)`.as(
          'races'
        ),
        sql<number>`COUNT(DISTINCT CASE WHEN ${isRace} AND COALESCE(resultStatuses.started, 1) = 1 THEN raceResults.sessionId END)`.as(
          'starts'
        ),
        sql<number>`COUNT(DISTINCT CASE WHEN ${isRace} AND raceResults.positionText = '1' THEN raceResults.sessionId END)`.as(
          'wins'
        ),
        // Shared drives (several drivers in the same car) have several rows with the same position
        sql<number>`COUNT(DISTINCT CASE WHEN ${isRace} AND raceResults.positionText IN ('1', '2', '3') THEN raceResults.sessionId || '/' || raceResults.positionText END)`.as(
          'podiums'
        ),
        sql<number>`COUNT(DISTINCT CASE WHEN ${isRace} AND raceResults.gridPosition = 1 THEN raceResults.sessionId END)`.as(
          'poles'
        ),
        sql<number>`TOTAL(raceResults.points)`.as('points')
      ])
      .executeTakeFirstOrThrow();

    return {
      ...stats,
      fastestLaps: await this.countFastestLaps(column, ids)
    };
  }

  /** Statistics of every season in which the entity had a race entry, in ascending order. See `SeasonStats` */
  async getSeasonStats(
    column: CareerEntityColumn,
    entityId: string
  ): Promise<SeasonStats[]> {
    const isRace = sql`${getSessionIdFromIdColumn('raceResults.sessionId')} = 'R'`;

    // One row per race of the entity, with what its cars did in it
    const res = await sql<Omit<SeasonStats, 'maxPoints' | 'qualifyingGap'>>`
      SELECT
        season,
        SUM(isEntry) AS races,
        SUM(started) AS starts,
        SUM(won) AS wins,
        SUM(podiums) AS podiums,
        SUM(pole) AS poles,
        SUM(oneTwo) AS oneTwos,
        TOTAL(points) AS points
      FROM (
        SELECT
          CAST(substr(raceResults.sessionId, 1, 4) AS INT) AS season,
          MAX(COALESCE(resultStatuses.raceEntry, 1)) AS isEntry,
          MAX(COALESCE(resultStatuses.started, 1)) AS started,
          MAX(raceResults.positionText = '1') AS won,
          COUNT(DISTINCT CASE WHEN raceResults.positionText IN ('1', '2', '3') THEN raceResults.positionText END) AS podiums,
          MAX(raceResults.gridPosition = 1) AS pole,
          MAX(raceResults.positionText = '1') * MAX(raceResults.positionText = '2') AS oneTwo,
          TOTAL(raceResults.points) AS points
        FROM raceResults
        ${entryJoins('raceResults', column)}
        LEFT JOIN resultStatuses ON resultStatuses.code = raceResults.positionText
        WHERE ${entityColumn(column)} = ${entityId} AND ${isRace}
        GROUP BY raceResults.sessionId
      )
      GROUP BY season
      ORDER BY season`.execute(this.db);

    const [maxPoints, gaps] = await Promise.all([
      this.getMaxPoints(),
      this.getQualifyingGaps(column, entityId)
    ]);

    return res.rows.map((row) => ({
      ...row,
      maxPoints: maxPoints.get(row.season) ?? 0,
      qualifyingGap: gaps.get(row.season) ?? null
    }));
  }

  /** Points of the first and second places of every race and sprint of each season */
  private async getMaxPoints() {
    const res = await sql<{ season: number; maxPoints: number }>`
      SELECT season, TOTAL(best) AS maxPoints FROM (
        SELECT CAST(substr(sessionId, 1, 4) AS INT) AS season,
          MAX(CASE WHEN positionText = '1' THEN points END) +
          COALESCE(MAX(CASE WHEN positionText = '2' THEN points END), 0) AS best
        FROM raceResults
        WHERE substr(sessionId, 9) IN ('R', 'SR')
        GROUP BY sessionId
      ) GROUP BY season`.execute(this.db);

    return new Map(res.rows.map((r) => [r.season, r.maxPoints]));
  }

  /** Average gap (%) between the best qualifying lap of the entity and the pole, by season */
  private async getQualifyingGaps(
    column: CareerEntityColumn,
    entityId: string
  ) {
    const res = await sql<{ season: number; gap: number }>`
      WITH q AS (
        SELECT substr(sessionId, 1, 7) AS race, entryId, MIN(time) AS t
        FROM qualifyingResults
        WHERE time IS NOT NULL AND substr(sessionId, 9) IN ('Q', 'Q1', 'Q2', 'Q3')
        GROUP BY race, entryId
      ), pole AS (SELECT race, MIN(t) AS p FROM q GROUP BY race)
      SELECT CAST(substr(best.race, 1, 4) AS INT) AS season,
        AVG((best.t * 1.0 / pole.p - 1) * 100) AS gap
      FROM (
        SELECT q.race, MIN(q.t) AS t FROM q
        ${entryJoins('q', column)}
        WHERE ${entityColumn(column)} = ${entityId}
        GROUP BY q.race
      ) best JOIN pole ON pole.race = best.race
      GROUP BY season`.execute(this.db);

    return new Map(
      res.rows.map((r) => [r.season, Math.round(r.gap * 1000) / 1000])
    );
  }

  /** Number of races (session `R`) in which the entity set the fastest lap */
  private async countFastestLaps(column: CareerEntityColumn, ids: string[]) {
    const res = await this.db
      .with('entityBestLaps', (db) =>
        db
          .selectFrom('raceLaps')
          .innerJoin('entries', 'entries.id', 'raceLaps.entryId')
          .$if(column === 'constructorId', (qb) =>
            qb.innerJoin('chassis', 'chassis.id', 'entries.chassisId')
          )
          .$if(column === 'entrantId', (qb) =>
            qb.innerJoin(
              'entrantSeasons',
              'entrantSeasons.id',
              'entries.entrantSeasonId'
            )
          )
          .where(entityColumn(column), 'in', ids)
          .where(getSessionIdFromIdColumn('raceLaps.sessionId'), '==', 'R')
          .groupBy('raceLaps.sessionId')
          .select(({ fn }) => [
            'raceLaps.sessionId',
            fn.min<number>('raceLaps.time').as('bestTime')
          ])
      )
      .selectFrom('entityBestLaps')
      .where(({ eb, selectFrom }) =>
        eb(
          'entityBestLaps.bestTime',
          '==',
          selectFrom('raceLaps')
            .select(({ fn }) => fn.min<number>('raceLaps.time').as('minTime'))
            .whereRef('raceLaps.sessionId', '==', 'entityBestLaps.sessionId')
        )
      )
      .select(({ fn }) => fn.countAll<number>().as('fastestLaps'))
      .executeTakeFirstOrThrow();

    return res.fastestLaps;
  }
}
