import { IncludeParam } from '../../models/include-filter';
import type {
  ChampionshipAdjustments,
  ChampionshipCountedResults,
  ChampionshipSessions,
  ChampionshipStandings,
  ChampionshipType,
  Championships,
  PointsSystems,
  ResultExclusions
} from '../../models/db';
import type {
  ConstructorDTO,
  DriverDTO,
  EngineManufacturerDTO
} from '../../models/dto';
import { DbService } from '../../services/db.service';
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
  /** Position in the standings (1 = champion). `null` if it does not meet the `classified` rule of the championship (no points until 2001, no classified finish from 2002), or if it was disqualified or excluded from it. The rows come in order anyway */
  position: number | null;
  /** Points with the rule of the best results (until 1990 only the best N results counted) and the adjustments */
  points: number;
  /** Points without dropping any result */
  totalPoints: number;
  /** Races (session `R`) won */
  wins: number;
  /** Adjustment of the championship: `POINT_DEDUCTION`, `DISQUALIFIED` (keeps its points, no position), `EXCLUDED` (no points, no position) or `PARTLY_EXCLUDED` (no points in some sessions). `null` if none */
  adjustment: ChampionshipStandings['adjustment'];
  /** The driver, in the drivers' championships */
  driver: DriverDTO | null;
  /** The team, in the team championships */
  team: ChampionshipTeamDTO | null;
}

export interface PointsSystemDTO extends PointsSystems {
  /** Points of each position: the first item is the points of the winner */
  points: number[];
}

export interface ChampionshipDetailDTO extends Championships {
  /** The systems of the championship: the default ones of the races and sprints, and those of its exceptions */
  pointsSystems: PointsSystemDTO[];
  /** Only the best results count: the `best` events of the rounds from `fromRound` to `toRound` (`99` = the last one). Empty if all of them count */
  countedResults: Omit<ChampionshipCountedResults, 'championshipId'>[];
  /** The sessions that score differently from the default: another system, a factor (`0` does not score, `0.5` half points, `2` double points), cars of another class that keep their places, or a note on a race whose points do not follow the system */
  sessions: Omit<ChampionshipSessions, 'championshipId'>[];
  /** Results that do not score for the championship */
  resultExclusions: Omit<ResultExclusions, 'championshipId'>[];
  /** Drivers or teams deducted points, disqualified or excluded */
  adjustments: Omit<ChampionshipAdjustments, 'championshipId'>[];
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

    const systemIds = [
      championship.raceSystemId,
      ...(championship.sprintSystemId ? [championship.sprintSystemId] : [])
    ];
    const [sessions, countedResults, adjustments, exclusions] =
      await Promise.all([
        this.db
          .selectFrom('championshipSessions')
          .select([
            'sessionId',
            'pointsSystemId',
            'factor',
            'redistributeIneligible',
            'note'
          ])
          .where('championshipId', '==', id)
          .orderBy('sessionId')
          .execute(),
        this.db
          .selectFrom('championshipCountedResults')
          .select(['fromRound', 'toRound', 'best'])
          .where('championshipId', '==', id)
          .orderBy('fromRound')
          .execute(),
        this.db
          .selectFrom('championshipAdjustments')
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
          .selectFrom('resultExclusions')
          .select(['sessionId', 'entryId', 'reason'])
          .where('championshipId', '==', id)
          .orderBy('sessionId')
          .execute()
      ]);

    for (const s of sessions) {
      if (s.pointsSystemId) systemIds.push(s.pointsSystemId);
    }

    return {
      ...championship,
      pointsSystems: await this.getPointsSystems([...new Set(systemIds)]),
      countedResults,
      sessions,
      resultExclusions: exclusions,
      adjustments
    };
  }

  private async getPointsSystems(ids: string[]) {
    const [systems, positions] = await Promise.all([
      this.db
        .selectFrom('pointsSystems')
        .selectAll()
        .where('id', 'in', ids)
        .execute(),
      this.db
        .selectFrom('pointsSystemPositions')
        .selectAll()
        .where('pointsSystemId', 'in', ids)
        .orderBy('position')
        .execute()
    ]);

    return systems.map((s) => ({
      ...s,
      points: positions
        .filter((p) => p.pointsSystemId === s.id)
        .map((p) => p.points)
    }));
  }

  /** The Formula 1 championship of a type in a season, if there is one */
  async findF1Championship(season: number, type: ChampionshipType) {
    return this.db
      .selectFrom('championships')
      .selectAll()
      .where('seriesId', '==', 'f1')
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
      adjustment: row.adjustment,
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
