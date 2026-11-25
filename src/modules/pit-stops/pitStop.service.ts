import { SelectQueryBuilder, sql } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/sqlite';
import { IncludeParam } from '../../models/include-filter';
import { PageMetadata, Paginator } from '../../models/pagination';
import { Sorter } from '../../models/sorter';
import { DB, PitStops } from '../../models/db';
import { PitStopDTO } from '../../models/dto';
import { PitStopAnnotation } from '../../models/enums';
import { DbService } from '../../services/db.service';
import { ParamsBuilderService } from '../paramsBuilder.service';
import { EntryService } from '../entries/entry.service';
import { SessionService } from '../session/session.service';
import { PitStopController, PitStopQueryParams } from './pitStop.controller';

export class PitStopService
  extends DbService
  implements Pick<PitStopController, 'get'>
{
  static getPitStopsSelect<T extends keyof DB>(
    qb: SelectQueryBuilder<DB, T | 'pitStops', object>,
    fieldsParam?: IncludeParam
  ) {
    fieldsParam ??= new IncludeParam();

    const allSingleFields = ['lap', 'time', 'timeOfDay'] as const;

    // The stored value has the seconds of the penalty as suffix (`T_PENALTY_5`, `STOP_GO_10`)
    const annotation = sql<PitStopAnnotation | null>`CASE
      WHEN pitStops.annotation GLOB 'STOP_GO_*' THEN 'STOP_GO'
      WHEN pitStops.annotation GLOB 'T_PENALTY_*' THEN 'TIME_PENALTY'
      ELSE pitStops.annotation
    END`;
    const penaltySeconds = sql<number | null>`CASE
      WHEN pitStops.annotation GLOB 'STOP_GO_*' THEN CAST(substr(pitStops.annotation, 9) AS INTEGER)
      WHEN pitStops.annotation GLOB 'T_PENALTY_*' THEN CAST(substr(pitStops.annotation, 11) AS INTEGER)
    END`;

    return (qb as SelectQueryBuilder<DB, 'pitStops', object>)
      .select(fieldsParam.getFilteredFieldsArray(allSingleFields))
      .$if(fieldsParam.shouldSelectKey('annotation'), (qb) =>
        qb.select(annotation.as('annotation'))
      )
      .$if(fieldsParam.shouldSelectKey('penaltySeconds'), (qb) =>
        qb.select(penaltySeconds.as('penaltySeconds'))
      )
      .$if(fieldsParam.shouldSelectObject('entry'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            EntryService.getEntrySelect(
              eb.selectFrom('entries'),
              fieldsParam?.clone('entry')
            ).whereRef('pitStops.entryId', '==', 'entries.id')
          ).as('entry')
        )
      )
      .$if(fieldsParam.shouldSelectObject('session'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            SessionService.getSessionSelect(
              eb.selectFrom('sessions'),
              fieldsParam?.clone('session')
            ).whereRef('pitStops.sessionId', '==', 'sessions.id')
          ).as('session')
        )
      ) as SelectQueryBuilder<DB, 'pitStops' | T, PitStopDTO>;
  }

  async get(
    obj: PitStopQueryParams
  ): Promise<PageMetadata & { data: PitStopDTO[] }> {
    const paginator = Paginator.fromPageQueryParams(obj);
    const sorter = new Sorter<PitStops>(obj.sort || 'sessionId,lap');

    const mainSelect = new ParamsBuilderService()
      .getSessionEntriesWithParams('pitStops', obj)
      .$if(obj.lap != undefined, (qb) =>
        qb.where('pitStops.lap', '==', obj.lap!)
      );

    return this.paginateSelect(
      mainSelect,
      PitStopService.getPitStopsSelect(
        mainSelect,
        IncludeParam.fromFieldQueryParam(obj)
      ),
      paginator,
      sorter
    ).executeTakeFirstOrThrow();
  }
}
