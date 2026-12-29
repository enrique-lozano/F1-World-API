import { HttpException } from '../../utils/custom-error';
import { jsonArrayFrom, jsonObjectFrom } from 'kysely/helpers/sqlite';

import { SelectQueryBuilder, sql } from 'kysely';
import { IncludeParam, IncludeQueryParam } from '../../models/include-filter';
import { PageMetadata, Paginator } from '../../models/pagination';
import { Sorter } from '../../models/sorter';
import { CircuitRecordStat } from '../../models/enums';
import { Circuits, DB } from '../../models/db';
import {
  CircuitDTO,
  CircuitLayoutGeometry,
  CircuitRecordHolder,
  CircuitRecordsDTO,
  CircuitPositionChangesDTO,
  CircuitWinnerDTO
} from '../../models/dto';
import { DbService } from '../../services/db.service';
import { CountryService } from '../countries/countries.service';
import {
  CircuitController,
  CircuitQueryParams,
  CircuitRecordsQueryParams
} from './circuit.controller';

/** Who an entity of a record is, and how to reach its table from a result (`entries`) */
const recordEntities = {
  driver: {
    id: 'entries.driverId',
    name: 'drivers.name',
    join: 'JOIN drivers ON drivers.id = entries.driverId'
  },
  entrant: {
    id: 'entrantSeasons.entrantId',
    name: 'entrants.name',
    join: `JOIN entrantSeasons ON entrantSeasons.id = entries.entrantSeasonId
           JOIN entrants ON entrants.id = entrantSeasons.entrantId`
  },
  constructor: {
    id: 'chassis.constructorId',
    name: 'constructors.name',
    join: `JOIN chassis ON chassis.id = entries.chassisId
           JOIN constructors ON constructors.id = chassis.constructorId`
  }
} as const;

export type CircuitRecordEntity = keyof typeof recordEntities;

export class CircuitService
  extends DbService
  implements
    Pick<
      CircuitController,
      'get' | 'getById' | 'getRecords' | 'getWinners' | 'getPositionChanges'
    >
{
  /** First (`min`) or last (`max`) season of the events held in the circuit, `NULL` if there are none */
  private static seasonExpression(fn: 'min' | 'max') {
    return sql<number | null>`(
      SELECT ${sql.raw(fn)}(CAST(SUBSTR(events.id, 1, 4) AS INT)) FROM events
      JOIN circuitLayouts ON circuitLayouts.id = events.circuitLayoutId
      WHERE circuitLayouts.circuitId = circuits.id
    )`;
  }

  private static readonly racesExpression = sql<number>`(
    SELECT COUNT(*) FROM events
    JOIN circuitLayouts ON circuitLayouts.id = events.circuitLayoutId
    WHERE circuitLayouts.circuitId = circuits.id
  )`;

  private static readonly layoutsExpression = sql<number>`(
    SELECT COUNT(*) FROM circuitLayouts WHERE circuitLayouts.circuitId = circuits.id
  )`;

  /** Races of the circuit with a pole sitter (`gridPosition = 1`), and among them the ones that he won */
  private static poleExpression(onlyWon: boolean) {
    return sql<number>`(
      SELECT COUNT(DISTINCT raceResults.sessionId) FROM raceResults
      JOIN sessions ON sessions.id = raceResults.sessionId
      JOIN events ON events.id = sessions.eventId
      JOIN circuitLayouts ON circuitLayouts.id = events.circuitLayoutId
      WHERE circuitLayouts.circuitId = circuits.id AND sessions.abbreviation = 'R'
        AND raceResults.gridPosition = 1
        ${sql.raw(onlyWon ? `AND raceResults.positionText = '1'` : '')}
    )`;
  }

  static getCircuitsSelect<T extends keyof DB>(
    qb: SelectQueryBuilder<DB, T | 'circuits', object>,
    fieldsParam?: IncludeParam
  ) {
    fieldsParam ??= new IncludeParam();

    const allSingleFields = [
      'fullName',
      'id',
      'latitude',
      'longitude',
      'name',
      'placeName',
      'opened',
      'status',
      'timeZone',
      'type'
    ] as const;

    return (qb as SelectQueryBuilder<DB, 'circuits', object>)
      .select(fieldsParam.getFilteredFieldsArray(allSingleFields))
      .$if(fieldsParam.shouldSelectKey('names'), (qb) =>
        qb.select((eb) =>
          jsonArrayFrom(
            eb
              .selectFrom('circuitNames')
              .select(['name', 'fromYear', 'untilYear'])
              .whereRef('circuitNames.circuitId', '==', 'circuits.id')
              .orderBy('fromYear')
          ).as('names')
        )
      )
      .$if(fieldsParam.shouldSelectKey('firstSeason'), (qb) =>
        qb.select(CircuitService.seasonExpression('min').as('firstSeason'))
      )
      .$if(fieldsParam.shouldSelectKey('lastSeason'), (qb) =>
        qb.select(CircuitService.seasonExpression('max').as('lastSeason'))
      )
      .$if(fieldsParam.shouldSelectKey('races'), (qb) =>
        qb.select(CircuitService.racesExpression.as('races'))
      )
      .$if(fieldsParam.shouldSelectKey('layouts'), (qb) =>
        qb.select(CircuitService.layoutsExpression.as('layouts'))
      )
      .$if(fieldsParam.shouldSelectKeyOnlyIfAsked('poleRaces'), (qb) =>
        qb.select(CircuitService.poleExpression(false).as('poleRaces'))
      )
      .$if(fieldsParam.shouldSelectKeyOnlyIfAsked('poleWins'), (qb) =>
        qb.select(CircuitService.poleExpression(true).as('poleWins'))
      )
      .$if(fieldsParam.shouldSelectKeyOnlyIfAsked('geometry'), (qb) =>
        qb.select(
          sql<CircuitLayoutGeometry | null>`(
            SELECT circuitLayoutGeometries.geojson FROM circuitLayoutGeometries
            JOIN circuitLayouts ON circuitLayouts.id = circuitLayoutGeometries.circuitLayoutId
            WHERE circuitLayouts.circuitId = circuits.id
            ORDER BY (SELECT MAX(events.id) FROM events WHERE events.circuitLayoutId = circuitLayouts.id) DESC
            LIMIT 1
          )`.as('geometry')
        )
      )
      .$if(fieldsParam.shouldSelectObject('country'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            CountryService.getCountriesSelect(
              eb.selectFrom('countries'),
              fieldsParam?.clone('country')
            ).whereRef('circuits.countryId', '==', 'countries.alpha2Code')
          ).as('country')
        )
      ) as SelectQueryBuilder<DB, 'circuits' | T, CircuitDTO>;
  }

  async get(
    obj: CircuitQueryParams
  ): Promise<PageMetadata & { data: CircuitDTO[] }> {
    const paginator = Paginator.fromPageQueryParams(obj);
    const sorter = new Sorter<Circuits>(obj.sort || 'name');

    const mainSelect = this.db
      .selectFrom('circuits')
      .$if(obj.countryId != undefined, (qb) =>
        qb.where('circuits.countryId', '==', obj.countryId!)
      )
      .$if(obj.name != undefined, (qb) =>
        qb.where((eb) => {
          const text = `%${obj.name!.toLocaleLowerCase()}%`;

          return eb.or([
            eb(sql`LOWER(circuits.name)`, 'like', text),
            eb(sql`LOWER(circuits.fullName)`, 'like', text),
            eb(sql`LOWER(circuits.placeName)`, 'like', text)
          ]);
        })
      );

    return this.paginateSelect(
      mainSelect,
      CircuitService.getCircuitsSelect(
        mainSelect,
        IncludeParam.fromFieldQueryParam(obj)
      ),
      paginator,
      sorter,
      {
        firstSeason: CircuitService.seasonExpression('min'),
        lastSeason: CircuitService.seasonExpression('max'),
        races: CircuitService.racesExpression,
        layouts: CircuitService.layoutsExpression
      }
    ).executeTakeFirstOrThrow();
  }

  getById(id: string, fields: IncludeQueryParam = {}): Promise<CircuitDTO> {
    return CircuitService.getCircuitsSelect(
      this.db.selectFrom('circuits'),
      IncludeParam.fromFieldQueryParam(fields)
    )
      .where('id', '==', id)
      .executeTakeFirstOrThrow(() => HttpException.resourceNotFound('default'));
  }

  /** The entities with more wins, poles, podiums, fastest laps and points in the races of the circuit */
  async getRecords(
    id: string,
    { by = 'driver', limit = 3 }: CircuitRecordsQueryParams
  ): Promise<CircuitRecordsDTO> {
    await this.getById(id);

    const entity = recordEntities[by];
    const [idColumn, nameColumn] = [sql.ref(entity.id), sql.ref(entity.name)];
    const join = sql.raw(entity.join);

    // The sessions `R` of the events held in the circuit
    const races = sql`(
      SELECT sessions.id FROM sessions
      JOIN events ON events.id = sessions.eventId
      JOIN circuitLayouts ON circuitLayouts.id = events.circuitLayoutId
      WHERE circuitLayouts.circuitId = ${id} AND sessions.abbreviation = 'R'
    )`;

    // Shared drives (several drivers in the same car) have several rows with the same position
    const resultStat = async (stat: CircuitRecordStat, count: string) => {
      const { rows } = await sql<CircuitRecordHolder>`
        SELECT ${idColumn} AS id, ${nameColumn} AS name, ${sql.raw(count)} AS count
        FROM raceResults
        JOIN entries ON entries.id = raceResults.entryId
        ${join}
        WHERE raceResults.sessionId IN ${races}
        GROUP BY ${idColumn}
        HAVING ${sql.raw(count)} > 0
        ORDER BY count DESC, name
        LIMIT ${limit}`.execute(this.db);

      return [stat, rows] as const;
    };

    const fastestLaps = async () => {
      const { rows } = await sql<CircuitRecordHolder>`
        WITH best AS (
          SELECT sessionId, MIN(time) AS bestTime FROM raceLaps
          WHERE sessionId IN ${races} GROUP BY sessionId
        )
        SELECT ${idColumn} AS id, ${nameColumn} AS name, COUNT(DISTINCT raceLaps.sessionId) AS count
        FROM raceLaps
        JOIN best ON best.sessionId = raceLaps.sessionId AND best.bestTime = raceLaps.time
        JOIN entries ON entries.id = raceLaps.entryId
        ${join}
        GROUP BY ${idColumn}
        ORDER BY count DESC, name
        LIMIT ${limit}`.execute(this.db);

      return ['fastestLaps', rows] as const;
    };

    return Object.fromEntries(
      await Promise.all([
        resultStat(
          'wins',
          `COUNT(DISTINCT CASE WHEN raceResults.positionText = '1' THEN raceResults.sessionId END)`
        ),
        resultStat(
          'poles',
          `COUNT(DISTINCT CASE WHEN raceResults.gridPosition = 1 THEN raceResults.sessionId END)`
        ),
        resultStat(
          'podiums',
          `COUNT(DISTINCT CASE WHEN raceResults.positionText IN ('1', '2', '3') THEN raceResults.sessionId || '/' || raceResults.positionText END)`
        ),
        fastestLaps(),
        resultStat('points', `TOTAL(raceResults.points)`)
      ])
    ) as CircuitRecordsDTO;
  }

  /** The winner (with his team) and the pole sitter of every race of the circuit */
  async getWinners(id: string): Promise<CircuitWinnerDTO[]> {
    await this.getById(id);

    const { rows } = await sql<{
      season: number;
      round: number;
      eventName: string;
      winnerId: string | null;
      winnerName: string | null;
      teamId: string | null;
      teamName: string | null;
      poleId: string | null;
      poleName: string | null;
    }>`
      SELECT CAST(SUBSTR(events.id, 1, 4) AS INT) AS season,
        CAST(SUBSTR(events.id, 6) AS INT) AS round,
        events.name AS eventName,
        (SELECT d.id FROM raceResults r JOIN entries e ON e.id = r.entryId
          JOIN drivers d ON d.id = e.driverId
          WHERE r.sessionId = sessions.id AND r.positionText = '1' LIMIT 1) AS winnerId,
        (SELECT d.name FROM raceResults r JOIN entries e ON e.id = r.entryId
          JOIN drivers d ON d.id = e.driverId
          WHERE r.sessionId = sessions.id AND r.positionText = '1' LIMIT 1) AS winnerName,
        (SELECT es.entrantId FROM raceResults r JOIN entries e ON e.id = r.entryId
          JOIN entrantSeasons es ON es.id = e.entrantSeasonId
          WHERE r.sessionId = sessions.id AND r.positionText = '1' LIMIT 1) AS teamId,
        (SELECT en.name FROM raceResults r JOIN entries e ON e.id = r.entryId
          JOIN entrantSeasons es ON es.id = e.entrantSeasonId
          JOIN entrants en ON en.id = es.entrantId
          WHERE r.sessionId = sessions.id AND r.positionText = '1' LIMIT 1) AS teamName,
        (SELECT d.id FROM raceResults r JOIN entries e ON e.id = r.entryId
          JOIN drivers d ON d.id = e.driverId
          WHERE r.sessionId = sessions.id AND r.gridPosition = 1 LIMIT 1) AS poleId,
        (SELECT d.name FROM raceResults r JOIN entries e ON e.id = r.entryId
          JOIN drivers d ON d.id = e.driverId
          WHERE r.sessionId = sessions.id AND r.gridPosition = 1 LIMIT 1) AS poleName
      FROM sessions
      JOIN events ON events.id = sessions.eventId
      JOIN circuitLayouts ON circuitLayouts.id = events.circuitLayoutId
      WHERE circuitLayouts.circuitId = ${id} AND sessions.abbreviation = 'R'
      ORDER BY events.id`.execute(this.db);

    return rows.map((x) => ({
      season: x.season,
      round: x.round,
      eventName: x.eventName,
      winner:
        x.winnerId == null
          ? null
          : {
              id: x.winnerId,
              name: x.winnerName!,
              teamId: x.teamId!,
              teamName: x.teamName!
            },
      pole: x.poleId == null ? null : { id: x.poleId, name: x.poleName! }
    }));
  }

  /** Index of position changes of every race with lap times, calculated once for all the circuits */
  private static positionChanges?: Promise<
    Map<string, { season: number; round: number; value: number }[]>
  >;

  private getAllPositionChanges() {
    CircuitService.positionChanges ??= this.buildPositionChanges().catch(
      (err) => {
        CircuitService.positionChanges = undefined;
        throw err;
      }
    );

    return CircuitService.positionChanges;
  }

  /**
   * Drivers that changed position between two consecutive laps, per lap. The first lap and the laps in which
   * the driver stopped in the pits are left out: only the position at the end of each lap is known, so
   * these are changes of position, not overtakes.
   */
  private async buildPositionChanges() {
    const { rows } = await sql<{
      circuitId: string;
      season: number;
      round: number;
      changes: number;
      laps: number;
    }>`
      WITH l AS (
        SELECT rl.sessionId, rl.entryId, rl.lap, rl.position,
          LAG(rl.position) OVER (PARTITION BY rl.sessionId, rl.entryId ORDER BY rl.lap) AS prev,
          EXISTS (SELECT 1 FROM pitStops p WHERE p.sessionId = rl.sessionId
            AND p.entryId = rl.entryId AND p.lap = rl.lap) AS pitted
        FROM raceLaps rl
        WHERE rl.position IS NOT NULL AND SUBSTR(rl.sessionId, 9) = 'R'
          -- Without all the pit stops, a stop would count as a change of position
          AND rl.sessionId >= '1996'
      )
      SELECT cl.circuitId AS circuitId,
        CAST(SUBSTR(ev.id, 1, 4) AS INT) AS season,
        CAST(SUBSTR(ev.id, 6) AS INT) AS round,
        SUM(CASE WHEN l.lap > 1 AND l.prev IS NOT NULL AND l.prev <> l.position
          AND NOT l.pitted THEN 1 ELSE 0 END) AS changes,
        COUNT(DISTINCT CASE WHEN l.lap > 1 THEN l.lap END) AS laps
      FROM l
      JOIN sessions s ON s.id = l.sessionId
      JOIN events ev ON ev.id = s.eventId
      JOIN circuitLayouts cl ON cl.id = ev.circuitLayoutId
      GROUP BY l.sessionId
      HAVING laps >= 10
      ORDER BY ev.id`.execute(this.db);

    const byCircuit = new Map<
      string,
      { season: number; round: number; value: number }[]
    >();

    for (const r of rows) {
      const list = byCircuit.get(r.circuitId) ?? [];
      list.push({
        season: r.season,
        round: r.round,
        value: Math.round((r.changes / r.laps) * 100) / 100
      });
      byCircuit.set(r.circuitId, list);
    }

    return byCircuit;
  }

  async getPositionChanges(id: string): Promise<CircuitPositionChangesDTO> {
    await this.getById(id);

    const all = await this.getAllPositionChanges();
    const races = all.get(id) ?? [];
    const mean = (list: { value: number }[]) =>
      list.reduce((sum, x) => sum + x.value, 0) / list.length;

    if (!races.length)
      return { average: null, percentile: null, circuits: all.size, races };

    const average = mean(races);
    const lower = [...all.values()].filter((r) => mean(r) < average).length;

    return {
      average: Math.round(average * 100) / 100,
      percentile: Math.round((lower / all.size) * 100),
      circuits: all.size,
      races
    };
  }
}
