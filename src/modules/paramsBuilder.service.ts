import { SelectQueryBuilder, sql } from 'kysely';
import {
  ResultsFiltersQueryParams,
  SessionEntryQueryParams,
  SessionQueryParams
} from '../models/query-params';
import { DB } from '../models/db';
import { DbService } from '../services/db.service';
import {
  getRoundFromIdColumn,
  getSeasonFromIdColumn,
  getSessionIdFromIdColumn
} from '../utils/f1-sql-common-utils';

type resultsTables = 'qualifyingResults' | 'raceResults' | 'fpResults';

type entryTables = resultsTables | 'raceLaps' | 'pitStops' | 'stints';

type sessionTables = entryTables | 'weatherPeriods' | 'raceNeutralisations';

export class ParamsBuilderService extends DbService {
  getSessionsWithParamas<T extends sessionTables | 'sessions'>(
    fromTable: T,
    obj: SessionQueryParams
  ) {
    let columnToGet = `${fromTable}.sessionId`;

    if (fromTable == 'sessions') columnToGet = 'id';

    return this.db
      .selectFrom(fromTable)
      .$if(obj.season != undefined, (qb) =>
        qb.where(getSeasonFromIdColumn(columnToGet), '==', obj.season!)
      )
      .$if(obj.round != undefined, (qb) =>
        qb.where(getRoundFromIdColumn(columnToGet), '==', obj.round!)
      )
      .$if(obj.session != undefined, (qb) =>
        qb.where(getSessionIdFromIdColumn(columnToGet), '=', obj.session!)
      );
  }

  getSessionEntriesWithParams<T extends entryTables>(
    fromTable: T,
    obj: SessionEntryQueryParams
  ): SelectQueryBuilder<DB, T, Partial<unknown>> {
    return this.getSessionsWithParamas(fromTable as any, obj)
      .$if(
        obj.driverId != undefined ||
          obj.constructorId != undefined ||
          obj.entrantId != undefined,
        (qb) => qb.innerJoin('entries', 'entries.id', `${fromTable}.entryId`)
      )
      .$if(obj.entrantId != undefined, (qb) =>
        qb
          .innerJoin(
            'entrantSeasons',
            'entrantSeasons.id',
            'entries.entrantSeasonId'
          )
          .where('entrantSeasons.entrantId', '==', obj.entrantId!)
      )
      .$if(obj.driverId != undefined, (qb) =>
        qb.where('entries.driverId', '==', obj.driverId!)
      )
      .$if(obj.constructorId != undefined, (qb) =>
        qb
          .innerJoin('chassis', 'chassis.id', 'entries.chassisId')
          .where('chassis.constructorId', '==', obj.constructorId!)
      ) as unknown as SelectQueryBuilder<DB, T, Partial<unknown>>;
  }

  getResultsWithParamas<T extends resultsTables>(
    fromTable: T,
    obj: ResultsFiltersQueryParams
  ): SelectQueryBuilder<DB, T, Partial<unknown>> {
    return (
      this.getSessionEntriesWithParams(fromTable as any, obj)
        // Only the finishing positions: the codes (`DNF`, `DSQ`...) never match
        .$if(obj.maxPos != undefined || obj.minPos != undefined, (qb) =>
          qb.where(sql<boolean>`positionText GLOB '[0-9]*'`)
        )
        .$if(obj.maxPos != undefined, (qb) =>
          qb.where(
            sql<boolean>`CAST(positionText AS INTEGER) <= ${obj.maxPos!}`
          )
        )
        .$if(obj.minPos != undefined, (qb) =>
          qb.where(
            sql<boolean>`CAST(positionText AS INTEGER) >= ${obj.minPos!}`
          )
        )
        .$if(obj.positionText != undefined, (qb) =>
          qb.where('positionText', '==', obj.positionText!)
        ) as any
    );
  }
}
