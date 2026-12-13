import { sql } from 'kysely';
import { IncludeParam } from '../../models/include-filter';
import type {
  ChampionshipPenalties,
  ChampionshipStandings,
  ChampionshipType,
  Championships,
  PointsExceptions,
  PointsSystems
} from '../../models/db';
import type {
  ConstructorDTO,
  DriverDTO,
  EngineManufacturerDTO
} from '../../models/dto';
import { DbService } from '../../services/db.service';
import { parseBestResults, type BestResults } from '../../utils/best-results';
import { HttpException } from '../../utils/custom-error';
import { ConstructorService } from '../constructor/constructor.service';
import { DriverService } from '../driver/driver.service';
import { EngineManufacturerService } from '../engine/engine.service';

/** A team of a championship: the chassis constructor and the engine brand */
export interface ChampionshipTeamDTO {
  /** Name used in the championship: the chassis constructor and, when it is not the maker of the engine, the engine brand (`Tyrrell-Ford`, `Ferrari`) */
  name: string;
  /** Designer of the chassis */
  chassisConstructor: ConstructorDTO | null;
  /** Brand of the engine of the cars (`engineBrand` of the entry, or its builder if it is not rebadged) */
  engineManufacturer: EngineManufacturerDTO | null;
}

export interface ChampionshipStandingDTO {
  /** Position in the standings (1 = champion). `null` if it does not meet the `positionRule` of the championship (no points until 2001, no classified finish from 2002), or if it was disqualified or excluded from it. The rows come in order anyway */
  position: number | null;
  /** Points with the rule of the best results (until 1990 only the best N results counted) and the penalties */
  points: number;
  /** Points without dropping any result */
  totalPoints: number;
  /** Races (session `R`) won */
  wins: number;
  /** Penalty in the championship: `DEDUCTION`, `DISQUALIFIED` (keeps its points, no position), `EXCLUDED` (no points, no position) or `PARTLY_EXCLUDED` (no points in some sessions). `null` if none. Its note is in `/championships/{championshipId}` */
  penalty: ChampionshipStandings['penalty'];
  /** The driver, in the drivers' championships */
  driver: DriverDTO | null;
  /** The team, in the team championships */
  team: ChampionshipTeamDTO | null;
}

export type PointsSystemDTO = PointsSystems;

export interface PointsExceptionDTO extends Omit<
  PointsExceptions,
  'championshipId'
> {
  /** Round of the session */
  round: number;
  /** Name of the Grand Prix of the session (`Belgian Grand Prix`) */
  grandPrixName: string;
  /** The driver of the result, when the exception is of one result */
  driver: { id: string; firstName: string; lastName: string } | null;
}

export interface ChampionshipPenaltyDTO extends Omit<
  ChampionshipPenalties,
  'championshipId'
> {
  /** The driver (`Michael Schumacher`) or the team (`McLaren-Mercedes`) */
  name: string;
}

export interface ChampionshipDetailDTO extends Championships {
  /** Points system of the races */
  raceSystem: PointsSystemDTO;
  /** Points system of the sprints. `null` if the season has none */
  sprintSystem: PointsSystemDTO | null;
  /** `bestResults` as blocks of rounds: the `best` events of the rounds from `fromRound` to `toRound` count. `null` if all of them count */
  bestResultsBlocks: BestResults | null;
  /** Number of rounds of the season */
  rounds: number;
  /** The races, or results, that score differently for this championship: a `factor` (`0` does not score, `0.5` half points, `2` double points), or only a note when the points do not follow the system */
  exceptions: PointsExceptionDTO[];
  /** Drivers or teams deducted points, disqualified or excluded */
  penalties: ChampionshipPenaltyDTO[];
}

export class ChampionshipService extends DbService {
  getChampionships(filters: { season?: number; type?: ChampionshipType }) {
    return this.db
      .selectFrom('championships')
      .selectAll()
      .$if(filters.season != undefined, (qb) =>
        qb.where('season', '==', filters.season!)
      )
      .$if(filters.type != undefined, (qb) =>
        qb.where('type', '==', filters.type!)
      )
      .orderBy('season')
      .orderBy('type', 'desc')
      .execute();
  }

  async getChampionship(id: string): Promise<ChampionshipDetailDTO> {
    const championship = await this.db
      .selectFrom('championships')
      .selectAll()
      .where('id', '==', id)
      .executeTakeFirst();
    if (!championship) throw HttpException.resourceNotFound('default');

    const [systems, exceptions, penalties, rounds] = await Promise.all([
      this.db
        .selectFrom('pointsSystems')
        .selectAll()
        .where('id', 'in', [
          championship.raceSystemId,
          championship.sprintSystemId ?? championship.raceSystemId
        ])
        .execute(),
      this.db
        .selectFrom('pointsExceptions')
        .innerJoin('sessions', 'sessions.id', 'pointsExceptions.sessionId')
        .innerJoin('events', 'events.id', 'sessions.eventId')
        .innerJoin('grandsPrix', 'grandsPrix.id', 'events.grandPrixId')
        .leftJoin('entries', 'entries.id', 'pointsExceptions.entryId')
        .leftJoin('drivers', 'drivers.id', 'entries.driverId')
        .where('pointsExceptions.sessionId', 'like', `${championship.season}-%`)
        .where((eb) =>
          eb.or([
            eb('pointsExceptions.championshipId', 'is', null),
            eb('pointsExceptions.championshipId', '==', id)
          ])
        )
        .select([
          'pointsExceptions.sessionId',
          'pointsExceptions.entryId',
          'pointsExceptions.factor',
          'pointsExceptions.note',
          'grandsPrix.fullName as grandPrixName',
          'drivers.id as driverId',
          'drivers.firstName',
          'drivers.lastName'
        ])
        .orderBy('pointsExceptions.sessionId')
        .execute(),
      this.db
        .selectFrom('championshipPenalties')
        .select([
          'driverId',
          'constructorId',
          'engineManufacturerId',
          'type',
          'points',
          'fromSessionId',
          'toSessionId',
          'note'
        ])
        .where('championshipId', '==', id)
        .execute(),
      this.db
        .selectFrom('events')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .where('id', 'like', `${championship.season}-%`)
        .where(
          sql<boolean>`EXISTS (SELECT 1 FROM sessions WHERE sessions.eventId = events.id AND sessions.abbreviation = 'R')`
        )
        .executeTakeFirstOrThrow()
    ]);

    const system = (systemId: string | null) =>
      systems.find((x) => x.id === systemId) ?? null;
    const [drivers, teams] = await Promise.all([
      this.getDrivers(penalties),
      this.getTeams(penalties)
    ]);

    return {
      ...championship,
      raceSystem: system(championship.raceSystemId)!,
      sprintSystem: system(championship.sprintSystemId),
      bestResultsBlocks: parseBestResults(
        championship.bestResults,
        rounds.count
      ),
      rounds: rounds.count,
      exceptions: exceptions.map((e) => ({
        sessionId: e.sessionId,
        entryId: e.entryId,
        factor: e.factor,
        note: e.note,
        round: Number(e.sessionId.slice(5, 7)),
        grandPrixName: e.grandPrixName,
        driver: e.driverId
          ? { id: e.driverId, firstName: e.firstName!, lastName: e.lastName! }
          : null
      })),
      penalties: penalties.map((p, i) => ({
        ...p,
        name: p.driverId
          ? (drivers.get(p.driverId)?.name ?? p.driverId)
          : (teams[i]?.name ?? '')
      }))
    };
  }

  /** The Formula 1 championship of a type in a season, if there is one */
  async findF1Championship(season: number, type: ChampionshipType) {
    return this.db
      .selectFrom('championships')
      .selectAll()
      .where('season', '==', season)
      .where('type', '==', type)
      .executeTakeFirst();
  }

  /**
   * The stored standings of a championship after the last event that is not
   * later than `round` (after the last event of the season if not given).
   */
  async getStandingRows(championshipId: string, round?: number) {
    const event = await this.db
      .selectFrom('championshipStandings')
      .select(({ fn }) => fn.max('eventId').as('eventId'))
      .where('championshipId', '==', championshipId)
      .$if(round != undefined, (qb) =>
        qb.where(
          'eventId',
          '<=',
          `${championshipId.split('-')[1]}-${String(round).padStart(2, '0')}`
        )
      )
      .executeTakeFirst();

    if (!event?.eventId) return [];

    return this.db
      .selectFrom('championshipStandings')
      .selectAll()
      .where('championshipId', '==', championshipId)
      .where('eventId', '==', event.eventId)
      .orderBy('positionOrder')
      .execute();
  }

  /** The standings of a championship by its id, with the details of each driver or team */
  async getStandings(
    championshipId: string,
    round?: number
  ): Promise<ChampionshipStandingDTO[]> {
    const championship = await this.db
      .selectFrom('championships')
      .select(['id', 'season', 'type'])
      .where('id', '==', championshipId)
      .executeTakeFirst();
    if (!championship) throw HttpException.resourceNotFound('default');

    const rows = await this.getStandingRows(championshipId, round);

    const [drivers, teams] = await Promise.all([
      this.getDrivers(rows),
      this.getTeams(rows)
    ]);

    return rows.map((row, i) => ({
      position: row.position,
      points: row.points,
      totalPoints: row.totalPoints,
      wins: row.wins,
      penalty: row.penalty,
      driver: row.driverId ? (drivers.get(row.driverId) ?? null) : null,
      team: row.constructorId ? teams[i] : null
    }));
  }

  /** The drivers of the rows, by id */
  async getDrivers(rows: Pick<ChampionshipStandings, 'driverId'>[]) {
    const ids = [...new Set(rows.map((r) => r.driverId).filter((x) => x))];
    if (ids.length === 0) return new Map<string, DriverDTO>();

    const drivers = (await DriverService.getDriversSelect(
      this.db.selectFrom('drivers')
    )
      .where('drivers.id', 'in', ids as string[])
      .execute()) as DriverDTO[];

    return new Map(drivers.map((d) => [d.id, d]));
  }

  /** The team of each row, in the same order (`null` for the rows of a driver) */
  async getTeams(
    rows: Pick<
      ChampionshipStandings,
      'constructorId' | 'engineManufacturerId'
    >[]
  ): Promise<(ChampionshipTeamDTO | null)[]> {
    const constructorIds = [
      ...new Set(rows.map((r) => r.constructorId).filter((x) => x))
    ] as string[];
    if (constructorIds.length === 0) return rows.map(() => null);

    const constructors = await ConstructorService.getConstructorsSelect(
      this.db.selectFrom('constructors'),
      IncludeParam.fromFieldsArray([
        'id',
        'name',
        'fullName',
        'companyId',
        'country'
      ])
    )
      .where('constructors.id', 'in', constructorIds)
      .execute();

    const brands = await EngineManufacturerService.getEngineManufacturersSelect(
      this.db.selectFrom('engineManufacturers')
    )
      .where('engineManufacturers.id', 'in', [
        ...new Set(rows.map((r) => r.engineManufacturerId!).filter((x) => x))
      ])
      .execute();

    return rows.map((r) => {
      if (!r.constructorId) return null;
      const constructor = constructors.find((c) => c.id === r.constructorId);
      const brand = brands.find((b) => b.id === r.engineManufacturerId);
      // Ferrari-Ferrari is just "Ferrari"; McLaren-Mercedes keeps both names
      const sameMaker = r.constructorId === r.engineManufacturerId;

      return {
        name:
          constructor && brand && !sameMaker
            ? `${constructor.name}-${brand.name}`
            : (constructor?.name ?? r.constructorId),
        chassisConstructor: (constructor ?? null) as ConstructorDTO | null,
        engineManufacturer: (brand ?? null) as EngineManufacturerDTO | null
      };
    });
  }
}
