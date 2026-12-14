import { SelectQueryBuilder, sql } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/sqlite';
import { Get, Path, Queries, Route, Tags } from 'tsoa';
import { IncludeParam, IncludeQueryParam } from '../../models/include-filter';
import { PageMetadata, Paginator } from '../../models/pagination';
import { ResultsFiltersQueryParams } from '../../models/query-params';
import { Sorter } from '../../models/sorter';
import { DB, RaceResults } from '../../models/db';
import { RaceResultDTO } from '../../models/dto';
import { DbService } from '../../services/db.service';
import { HttpException } from '../../utils/custom-error';
import { ParamsBuilderService } from '../paramsBuilder.service';
import { EntryService } from '../entries/entry.service';
import { SessionService } from '../session/session.service';

export interface RaceResultQueryParams extends ResultsFiltersQueryParams {
  /** Only the results that started from this position of the grid or a better one. The pit lane starts (`PL`) are excluded */
  maxGridPos?: number;

  /** Only the results that started from this position of the grid or a worse one. The pit lane starts (`PL`) are excluded */
  minGridPos?: number;

  /** If `true`, return only the results of the entries that set the fastest lap of their session (the minimum lap time). Only available for the races with lap times (1996 onwards) */
  fastestLap?: boolean;

  /** If `true`, return only the results of entries that started the race (as determined by the result status) */
  hasStarted?: boolean;

  /** Return only the results of the races whose event name contains this text (case insensitive), e.g. `monaco` */
  eventName?: string;
}

@Route('races/results')
@Tags('Races')
export class RaceResultService extends DbService {
  static getRaceResultSelect<T extends keyof DB>(
    qb: SelectQueryBuilder<DB, T | 'raceResults', object>,
    fieldsParam?: IncludeParam
  ) {
    fieldsParam ??= new IncludeParam();

    const allSingleFields = [
      'gridPenalty',
      'gridPosition',
      'laps',
      'points',
      'positionText',
      'positionOrder',
      'time',
      'timePenalty',
      'retirementReasonId'
    ] as const;

    return (qb as SelectQueryBuilder<DB, 'raceResults', object>)
      .select(fieldsParam.getFilteredFieldsArray(allSingleFields))
      .$if(fieldsParam.shouldSelectKey('sharedCar'), (qb) =>
        qb.select(
          // Another row of the same session in the same position and with the same car number: a car driven by
          // several drivers. Two cars tied in the same position would have different numbers.
          sql<boolean>`EXISTS (
            SELECT 1 FROM raceResults AS other
            JOIN entries AS otherEntry ON otherEntry.id = other.entryId
            JOIN entries AS entry ON entry.id = raceResults.entryId
            WHERE other.sessionId = raceResults.sessionId
              AND other.positionOrder = raceResults.positionOrder
              AND other.entryId != raceResults.entryId
              AND otherEntry.driverNumber = entry.driverNumber
          )`.as('sharedCar')
        )
      )
      .$if(fieldsParam.shouldSelectKey('pointsGained'), (qb) =>
        qb.select(
          // In the drivers' championship of the season (calculated by the import)
          sql<number | null>`(
            SELECT resultPoints.pointsGained FROM resultPoints
            JOIN championships ON championships.id = resultPoints.championshipId
            WHERE championships.type = 'DRIVERS'
              AND resultPoints.sessionId = raceResults.sessionId
              AND resultPoints.entryId = raceResults.entryId
          )`.as('pointsGained')
        )
      )
      .$if(fieldsParam.shouldSelectKey('reasonRetired'), (qb) =>
        qb.select(
          sql<string | null>`(
            SELECT name FROM retirementReasons WHERE id = raceResults.retirementReasonId
          )`.as('reasonRetired')
        )
      )
      .$if(fieldsParam.shouldSelectKey('retirementCategory'), (qb) =>
        qb.select(
          sql<string | null>`(
            SELECT category FROM retirementReasons WHERE id = raceResults.retirementReasonId
          )`.as('retirementCategory')
        )
      )
      .$if(fieldsParam.shouldSelectObject('session'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            SessionService.getSessionSelect(
              eb.selectFrom('sessions'),
              fieldsParam?.clone('session')
            ).whereRef('raceResults.sessionId', '==', 'sessions.id')
          ).as('session')
        )
      )
      .$if(fieldsParam.shouldSelectObject('entry'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            EntryService.getEntrySelect(
              eb.selectFrom('entries'),
              fieldsParam?.clone('entry')
            ).whereRef('raceResults.entryId', '==', 'entries.id')
          ).as('entry')
        )
      ) as SelectQueryBuilder<DB, 'raceResults' | T, RaceResultDTO>;
  }

  private getResultsWithParams(obj: RaceResultQueryParams) {
    let qb = new ParamsBuilderService().getResultsWithParamas(
      'raceResults',
      obj
    );

    if (obj.hasStarted === true) {
      qb = qb.leftJoin('resultStatuses', (join) =>
        join.onRef('raceResults.positionText', '==', 'resultStatuses.code')
      );
    }

    return (
      qb
        // `typeof`: 'PL' is a text, greater than any number for SQLite
        .$if(obj.maxGridPos != undefined || obj.minGridPos != undefined, (qb) =>
          qb.where(sql`typeof(gridPosition)`, '=', 'integer')
        )
        .$if(obj.maxGridPos != undefined, (qb) =>
          qb.where('gridPosition', '<=', obj.maxGridPos!)
        )
        .$if(obj.minGridPos != undefined, (qb) =>
          qb.where('gridPosition', '>=', obj.minGridPos!)
        )
        .$if(obj.fastestLap === true, (qb) =>
          qb.where(
            // Each minimum is calculated once per result (comparing the laps one by one is much slower)
            sql<boolean>`(
            SELECT MIN(time) FROM raceLaps
            WHERE raceLaps.sessionId = raceResults.sessionId
              AND raceLaps.entryId = raceResults.entryId
          ) = (
            SELECT MIN(time) FROM raceLaps AS sessionLaps
            WHERE sessionLaps.sessionId = raceResults.sessionId
          )`
          )
        )
        .$if(!!obj.eventName?.trim(), (qb) =>
          qb.where(
            sql<boolean>`EXISTS (
            SELECT 1 FROM events
            WHERE events.id = substr(raceResults.sessionId, 1, 7)
              AND LOWER(events.name) LIKE ${`%${obj.eventName!.trim().toLowerCase()}%`}
          )`
          )
        )
        .$if(obj.hasStarted === true, (qb) =>
          qb.where(
            sql<boolean>`(COALESCE(raceResults.positionText GLOB '[1-9]*', 0) = 1 OR COALESCE(resultStatuses.started, 0) = 1)`
          )
        )
    );
  }

  /** Get driver race results based on some filters */
  @Get('/')
  async getRacesResults(
    @Queries() obj: RaceResultQueryParams
  ): Promise<PageMetadata & { data: RaceResultDTO[] }> {
    const paginator = Paginator.fromPageQueryParams(obj);
    const sorter = new Sorter<RaceResults>(obj.sort || 'sessionId');

    const mainSelect = this.getResultsWithParams(obj);

    return this.paginateSelect(
      mainSelect,
      RaceResultService.getRaceResultSelect(
        mainSelect,
        IncludeParam.fromFieldQueryParam(obj)
      ),
      paginator,
      sorter
    ).executeTakeFirstOrThrow();
  }

  /** Gets info about the results of a certain race */
  async getRaceResults(
    @Path() season: number,
    @Path() round: number,
    @Path() session: string,
    @Queries() fields: IncludeQueryParam
  ): Promise<RaceResultDTO[]> {
    const raceResultInDB: RaceResultDTO[] =
      await RaceResultService.getRaceResultSelect(
        this.getResultsWithParams({ session, season, round }),
        IncludeParam.fromFieldQueryParam(fields)
      )
        .orderBy('positionOrder', 'asc')
        .execute();

    if (!raceResultInDB || raceResultInDB.length === 0) {
      throw HttpException.resourceNotFound('results');
    }

    return raceResultInDB;
  }

  /** Gets info about the result obtained by a driver in a certain race */
  async getDriverRaceResult(
    @Path() season: number,
    @Path() round: number,
    @Path() session: string,
    @Path() driverId: string,
    @Queries() fields: IncludeQueryParam
  ): Promise<RaceResultDTO> {
    return RaceResultService.getRaceResultSelect(
      this.getResultsWithParams({ session, season, round, driverId }),
      IncludeParam.fromFieldQueryParam(fields)
    ).executeTakeFirstOrThrow(() =>
      HttpException.resourceNotFound('driver_result')
    );
  }
}
