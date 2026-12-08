import { SelectQueryBuilder, sql } from 'kysely';
import { jsonArrayFrom, jsonObjectFrom } from 'kysely/helpers/sqlite';
import { IncludeParam, IncludeQueryParam } from '../../models/include-filter';
import { PageMetadata, Paginator } from '../../models/pagination';
import { Sorter } from '../../models/sorter';
import { CircuitLayouts, DB } from '../../models/db';
import {
  CircuitLayoutDTO,
  CircuitLayoutGeometry,
  CircuitLayoutRecordDTO
} from '../../models/dto';
import { DbService } from '../../services/db.service';
import {
  getRoundFromIdColumn,
  getSeasonFromIdColumn
} from '../../utils/f1-sql-common-utils';
import { HttpException } from '../../utils/custom-error';
import { CircuitService } from '../circuit/circuit.service';
import { CountryService } from '../countries/countries.service';
import {
  CircuitLayoutController,
  CircuitLayoutQueryParams
} from './circuitLayout.controller';

export class CircuitLayoutService
  extends DbService
  implements
    Pick<
      CircuitLayoutController,
      'get' | 'getById' | 'getGeometry' | 'getRecordHistory'
    >
{
  /** First (`min`) or last (`max`) season of the events held on the layout */
  private static seasonExpression(fn: 'min' | 'max') {
    return sql<number>`(
      SELECT ${sql.raw(fn)}(CAST(SUBSTR(events.id, 1, 4) AS INT)) FROM events
      WHERE events.circuitLayoutId = circuitLayouts.id
    )`;
  }

  static getCircuitLayoutsSelect<T extends keyof DB>(
    qb: SelectQueryBuilder<DB, T | 'circuitLayouts', object>,
    fieldsParam?: IncludeParam
  ) {
    fieldsParam ??= new IncludeParam();

    const allSingleFields = [
      'id',
      'name',
      'length',
      'turns',
      'direction'
    ] as const;

    return (qb as SelectQueryBuilder<DB, 'circuitLayouts', object>)
      .select(
        fieldsParam.getFilteredFieldsArrayWithPrefix(
          allSingleFields,
          'circuitLayouts.'
        )
      )
      .$if(fieldsParam.shouldSelectKey('firstSeason'), (qb) =>
        qb.select(
          CircuitLayoutService.seasonExpression('min').as('firstSeason')
        )
      )
      .$if(fieldsParam.shouldSelectKey('lastSeason'), (qb) =>
        qb.select(CircuitLayoutService.seasonExpression('max').as('lastSeason'))
      )
      .$if(fieldsParam.shouldSelectKey('hasGeometry'), (qb) =>
        qb.select(
          sql<number>`EXISTS (
            SELECT 1 FROM circuitLayoutGeometries
            WHERE circuitLayoutGeometries.circuitLayoutId = circuitLayouts.id
          )`.as('hasGeometry')
        )
      )
      .$if(fieldsParam.shouldSelectKey('seasons'), (qb) =>
        qb.select(
          sql<number[]>`(
            SELECT json_group_array(season) FROM (
              SELECT DISTINCT CAST(SUBSTR(events.id, 1, 4) AS INT) AS season FROM events
              WHERE events.circuitLayoutId = circuitLayouts.id ORDER BY season
            )
          )`.as('seasons')
        )
      )
      .$if(fieldsParam.shouldSelectObjectOnlyIfAsked('lapRecord'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            eb
              .selectFrom('raceLaps')
              .innerJoin('sessions', 'sessions.id', 'raceLaps.sessionId')
              .innerJoin('events', 'events.id', 'sessions.eventId')
              .innerJoin('entries', 'entries.id', 'raceLaps.entryId')
              .innerJoin('drivers', 'drivers.id', 'entries.driverId')
              .whereRef('events.circuitLayoutId', '==', 'circuitLayouts.id')
              .where('sessions.abbreviation', '==', 'R')
              .where('raceLaps.time', 'is not', null)
              .select([
                'raceLaps.time as time',
                'drivers.id as driverId',
                'drivers.name as driverName',
                'events.name as eventName',
                getSeasonFromIdColumn('events.id').as('season'),
                getRoundFromIdColumn('events.id').as('round')
              ])
              .select((eb) =>
                jsonObjectFrom(
                  CountryService.getCountriesSelect(
                    eb.selectFrom('countries')
                  ).whereRef(
                    'countries.alpha2Code',
                    '==',
                    'drivers.nationalityCountryId'
                  )
                ).as('driverCountry')
              )
              .orderBy('raceLaps.time')
              .limit(1)
          ).as('lapRecord')
        )
      )
      .$if(fieldsParam.shouldSelectObjectOnlyIfAsked('trackRecord'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            eb
              .selectFrom('qualifyingResults')
              .innerJoin(
                'sessions',
                'sessions.id',
                'qualifyingResults.sessionId'
              )
              .innerJoin('events', 'events.id', 'sessions.eventId')
              .innerJoin('entries', 'entries.id', 'qualifyingResults.entryId')
              .innerJoin('drivers', 'drivers.id', 'entries.driverId')
              .whereRef('events.circuitLayoutId', '==', 'circuitLayouts.id')
              // Sprint qualifying is a different session with its own times
              .where(sql<boolean>`sessions.abbreviation NOT LIKE 'SQ%'`)
              .where('qualifyingResults.time', 'is not', null)
              .select([
                'qualifyingResults.time as time',
                'drivers.id as driverId',
                'drivers.name as driverName',
                'events.name as eventName',
                getSeasonFromIdColumn('events.id').as('season'),
                getRoundFromIdColumn('events.id').as('round')
              ])
              .select((eb) =>
                jsonObjectFrom(
                  CountryService.getCountriesSelect(
                    eb.selectFrom('countries')
                  ).whereRef(
                    'countries.alpha2Code',
                    '==',
                    'drivers.nationalityCountryId'
                  )
                ).as('driverCountry')
              )
              .orderBy('qualifyingResults.time')
              .limit(1)
          ).as('trackRecord')
        )
      )
      .$if(fieldsParam.shouldSelectKey('corners'), (qb) =>
        qb.select((eb) =>
          jsonArrayFrom(
            eb
              .selectFrom('circuitLayoutCorners')
              .select(['number', 'name', 'distance'])
              .whereRef(
                'circuitLayoutCorners.circuitLayoutId',
                '==',
                'circuitLayouts.id'
              )
              .orderBy('number')
          ).as('corners')
        )
      )
      .$if(fieldsParam.shouldSelectKey('sectors'), (qb) =>
        qb.select((eb) =>
          jsonArrayFrom(
            eb
              .selectFrom('circuitLayoutSectors')
              .select(['sector', 'fromSeason', 'untilSeason', 'distance'])
              .whereRef(
                'circuitLayoutSectors.circuitLayoutId',
                '==',
                'circuitLayouts.id'
              )
              .orderBy('sector')
              .orderBy('fromSeason')
          ).as('sectors')
        )
      )
      .$if(fieldsParam.shouldSelectObject('circuit'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            CircuitService.getCircuitsSelect(
              eb.selectFrom('circuits'),
              fieldsParam?.clone('circuit')
            ).whereRef('circuitLayouts.circuitId', '==', 'circuits.id')
          ).as('circuit')
        )
      ) as SelectQueryBuilder<DB, 'circuitLayouts' | T, CircuitLayoutDTO>;
  }

  async get(
    obj: CircuitLayoutQueryParams
  ): Promise<PageMetadata & { data: CircuitLayoutDTO[] }> {
    const paginator = Paginator.fromPageQueryParams(obj);
    const sorter = new Sorter<CircuitLayouts>(obj.sort || 'id');

    const mainSelect = this.db
      .selectFrom('circuitLayouts')
      .$if(obj.circuitId != undefined, (qb) =>
        qb.where('circuitLayouts.circuitId', '==', obj.circuitId!)
      );

    return this.paginateSelect(
      mainSelect,
      CircuitLayoutService.getCircuitLayoutsSelect(
        mainSelect,
        IncludeParam.fromFieldQueryParam(obj)
      ),
      paginator,
      sorter,
      {
        firstSeason: CircuitLayoutService.seasonExpression('min'),
        lastSeason: CircuitLayoutService.seasonExpression('max')
      }
    ).executeTakeFirstOrThrow();
  }

  getById(id: string, fields: IncludeQueryParam): Promise<CircuitLayoutDTO> {
    return CircuitLayoutService.getCircuitLayoutsSelect(
      this.db.selectFrom('circuitLayouts'),
      IncludeParam.fromFieldQueryParam(fields)
    )
      .where('circuitLayouts.id', '==', id)
      .executeTakeFirstOrThrow(() => HttpException.resourceNotFound('default'));
  }

  /** The shape of a layout. It does not exist (404) for the layouts whose shape is not known yet */
  async getGeometry(id: string): Promise<CircuitLayoutGeometry> {
    const row = await this.db
      .selectFrom('circuitLayoutGeometries')
      .select('geojson')
      .where('circuitLayoutId', '==', id)
      .executeTakeFirstOrThrow(() => HttpException.resourceNotFound('default'));

    // The JSON results plugin of the database service has already parsed it
    return row.geojson as unknown as CircuitLayoutGeometry;
  }

  /** Every race (or qualifying) of the layout that beat the best time of the previous ones */
  async getRecordHistory(
    id: string,
    type: 'lap' | 'track'
  ): Promise<CircuitLayoutRecordDTO[]> {
    await this.db
      .selectFrom('circuitLayouts')
      .select('id')
      .where('id', '==', id)
      .executeTakeFirstOrThrow(() => HttpException.resourceNotFound('default'));

    const table = type === 'lap' ? 'raceLaps' : 'qualifyingResults';
    const sessionFilter =
      type === 'lap'
        ? sql`sessions.abbreviation = 'R'`
        : sql`sessions.abbreviation NOT LIKE 'SQ%'`;

    const { rows } = await sql<
      Omit<CircuitLayoutRecordDTO, 'driverCountry'> & {
        sessionId: string;
        n: number;
        alpha2Code: string | null;
        alpha3Code: string;
        region: string;
        subregion: string | null;
        commonName: string;
      }
    >`
      SELECT * FROM (
        SELECT t.sessionId AS sessionId, t.time AS time,
          drivers.id AS driverId, drivers.name AS driverName,
          cn.alpha2Code AS alpha2Code, cn.alpha3Code AS alpha3Code,
          cn.region AS region, cn.subregion AS subregion,
          CASE WHEN cn.alpha2Code IS NOT NULL THEN country_name(cn.alpha2Code) END AS commonName,
          events.name AS eventName,
          CAST(SUBSTR(events.id, 1, 4) AS INT) AS season,
          CAST(SUBSTR(events.id, 6) AS INT) AS round,
          ROW_NUMBER() OVER (PARTITION BY t.sessionId ORDER BY t.time) AS n
        FROM ${sql.table(table)} t
        JOIN sessions ON sessions.id = t.sessionId
        JOIN events ON events.id = sessions.eventId
        JOIN entries ON entries.id = t.entryId
        JOIN drivers ON drivers.id = entries.driverId
        LEFT JOIN countries cn ON cn.alpha2Code = drivers.nationalityCountryId
        WHERE events.circuitLayoutId = ${id} AND ${sessionFilter} AND t.time IS NOT NULL
      ) WHERE n = 1
      ORDER BY season, round, sessionId`.execute(this.db);

    const history: CircuitLayoutRecordDTO[] = [];
    let best = Infinity;

    for (const r of rows) {
      const row: CircuitLayoutRecordDTO = {
        time: r.time,
        driverId: r.driverId,
        driverName: r.driverName,
        driverCountry: r.alpha2Code
          ? {
              alpha2Code: r.alpha2Code,
              alpha3Code: r.alpha3Code,
              region: r.region,
              subregion: r.subregion,
              commonName: r.commonName
            }
          : null,
        eventName: r.eventName,
        season: r.season,
        round: r.round
      };

      if (row.time < best) {
        best = row.time;
        const last = history.at(-1);
        // Several sessions of the same event (Q1, Q2, Q3) count as one record
        if (last?.season === row.season && last.round === row.round) {
          history[history.length - 1] = row;
        } else {
          history.push(row);
        }
      }
    }

    return history;
  }
}
