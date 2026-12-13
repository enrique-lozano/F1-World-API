import { SelectQueryBuilder, sql } from 'kysely';
import { jsonObjectFrom } from 'kysely/helpers/sqlite';
import { IncludeParam, IncludeQueryParam } from '../../models/include-filter';
import { PageMetadata, Paginator } from '../../models/pagination';
import { Sorter } from '../../models/sorter';
import { SuccessionType } from '../../models/enums';
import { DB, Entrants } from '../../models/db';
import {
  CareerStats,
  ConstructorsTitle,
  EntrantChampionship,
  EntrantConstructorUsage,
  EntrantDTO,
  EntrantLineage,
  EntrantLineageItem,
  EntrantNameUsage,
  EntrantSeasonDTO,
  SeasonStats
} from '../../models/dto';
import { DbService } from '../../services/db.service';
import { HttpException } from '../../utils/custom-error';
import { toSeasonRanges } from '../../utils/functions/rangeUtils';
import { CareerService } from '../career.service';
import {
  ConstructorStandingService,
  FIRST_CONSTRUCTORS_SEASON
} from '../constructor-standings/constructor-standings.service';
import { CompanyService } from '../company/company.service';
import { ConstructorService } from '../constructor/constructor.service';
import { CountryService } from '../countries/countries.service';
import { EntrantSeasonService } from './entrantSeason.service';
import type { ConstructorChampResult } from '../constructor-standings/constructor-standings.controller';
import type {
  EntrantController,
  EntrantQueryParams
} from './entrant.controller';

/** Calculated standings of each season, kept in memory: the data is read-only */
const standingsCache = new Map<number, Promise<ConstructorChampResult[]>>();

export class EntrantService
  extends DbService
  implements
    Pick<
      EntrantController,
      | 'get'
      | 'getById'
      | 'getSeasons'
      | 'getNames'
      | 'getLineage'
      | 'getConstructors'
      | 'getStats'
      | 'getChampionships'
      | 'getSeasonStats'
      | 'getTitles'
    >
{
  static getEntrantsSelect<T extends keyof DB>(
    qb: SelectQueryBuilder<DB, T | 'entrants', object>,
    fieldsParam?: IncludeParam
  ) {
    fieldsParam ??= new IncludeParam();

    const allSingleFields = ['id', 'name'] as const;

    return (qb as SelectQueryBuilder<DB, 'entrants', object>)
      .select(
        fieldsParam.getFilteredFieldsArrayWithPrefix(
          allSingleFields,
          'entrants.'
        )
      )
      .$if(fieldsParam.shouldSelectObject('company'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            CompanyService.getCompaniesSelect(
              eb.selectFrom('companies'),
              fieldsParam?.clone('company')
            ).whereRef('entrants.companyId', '==', 'companies.id')
          ).as('company')
        )
      )
      .$if(fieldsParam.shouldSelectObject('licenceCountry'), (qb) =>
        qb.select((eb) =>
          jsonObjectFrom(
            CountryService.getCountriesSelect(
              eb.selectFrom('countries'),
              fieldsParam?.clone('licenceCountry')
            ).where(
              'countries.alpha2Code',
              '==',
              sql<string>`(
                SELECT entrantSeasons.licenceCountryId FROM entrantSeasons
                WHERE entrantSeasons.entrantId = entrants.id AND entrantSeasons.licenceCountryId IS NOT NULL
                ORDER BY entrantSeasons.season DESC
                LIMIT 1
              )`
            )
          ).as('licenceCountry')
        )
      )
      .$if(fieldsParam.shouldSelectKey('firstSeason'), (qb) =>
        qb.select(EntrantService.seasonExpression('min').as('firstSeason'))
      )
      .$if(fieldsParam.shouldSelectKey('lastSeason'), (qb) =>
        qb.select(EntrantService.seasonExpression('max').as('lastSeason'))
      )
      .$if(fieldsParam.shouldSelectKey('latestEntrantName'), (qb) =>
        qb.select(
          sql<string | null>`(
            SELECT entries.entrantName FROM entries
            INNER JOIN entrantSeasons ON entrantSeasons.id = entries.entrantSeasonId
            WHERE entrantSeasons.entrantId = entrants.id
            ORDER BY entrantSeasons.season DESC, CAST(entries.id AS INT) DESC
            LIMIT 1
          )`.as('latestEntrantName')
        )
      ) as SelectQueryBuilder<DB, 'entrants' | T, EntrantDTO>;
  }

  private static seasonExpression(aggregate: 'min' | 'max') {
    return sql<
      number | null
    >`(SELECT ${sql.raw(aggregate)}(entrantSeasons.season) FROM entrantSeasons WHERE entrantSeasons.entrantId = entrants.id)`;
  }

  async get(
    obj: EntrantQueryParams
  ): Promise<PageMetadata & { data: EntrantDTO[] }> {
    const paginator = Paginator.fromPageQueryParams(obj);
    const sorter = new Sorter<Entrants>(obj.sort || 'name');

    const mainSelect = this.db
      .selectFrom('entrants')
      .$if(obj.name != undefined, (qb) =>
        qb.where(
          sql`LOWER(entrants.name)`,
          'like',
          `%${obj.name!.toLocaleLowerCase()}%`
        )
      )
      .$if(obj.lastSeasonFrom != undefined, (qb) =>
        qb.where(
          EntrantService.seasonExpression('max'),
          '>=',
          obj.lastSeasonFrom!
        )
      )
      .$if(obj.season != undefined, (qb) =>
        qb.where(({ exists, selectFrom }) =>
          exists(
            selectFrom('entrantSeasons')
              .select('entrantSeasons.id')
              .whereRef('entrantSeasons.entrantId', '==', 'entrants.id')
              .where('entrantSeasons.season', '==', obj.season!)
          )
        )
      );

    return this.paginateSelect(
      mainSelect,
      EntrantService.getEntrantsSelect(
        mainSelect,
        IncludeParam.fromFieldQueryParam(obj)
      ),
      paginator,
      sorter,
      {
        firstSeason: EntrantService.seasonExpression('min'),
        lastSeason: EntrantService.seasonExpression('max')
      }
    ).executeTakeFirstOrThrow();
  }

  getById(id: string, fields?: IncludeQueryParam): Promise<EntrantDTO> {
    return EntrantService.getEntrantsSelect(
      this.db.selectFrom('entrants'),
      IncludeParam.fromFieldQueryParam(fields ?? {})
    )
      .where('entrants.id', '==', id)
      .executeTakeFirstOrThrow(() => HttpException.resourceNotFound('default'));
  }

  async getSeasons(
    id: string,
    fields?: IncludeQueryParam
  ): Promise<EntrantSeasonDTO[]> {
    await this.checkExists(id);

    return EntrantSeasonService.getEntrantSeasonsSelect(
      this.db.selectFrom('entrantSeasons'),
      IncludeParam.fromFieldQueryParam(fields ?? {})
    )
      .where('entrantSeasons.entrantId', '==', id)
      .orderBy('entrantSeasons.season')
      .execute();
  }

  async getNames(id: string): Promise<EntrantNameUsage[]> {
    await this.checkExists(id);

    const rows = await this.db
      .selectFrom('entries')
      .innerJoin(
        'entrantSeasons',
        'entrantSeasons.id',
        'entries.entrantSeasonId'
      )
      .where('entrantSeasons.entrantId', '==', id)
      .groupBy(['entries.entrantName', 'entrantSeasons.season'])
      .select([
        'entries.entrantName as name',
        'entrantSeasons.season',
        sql<number>`MIN(CAST(entries.id AS INT))`.as('firstEntry')
      ])
      .orderBy('entrantSeasons.season')
      .orderBy('firstEntry')
      .execute();

    const names = new Map<string, number[]>();
    for (const row of rows) {
      names.set(row.name, [...(names.get(row.name) ?? []), row.season]);
    }

    return [...names.entries()].map(([name, seasons]) => ({
      name,
      ranges: seasons.reduce<{ from: number; to: number }[]>((ranges, s) => {
        const last = ranges[ranges.length - 1];
        if (last && s <= last.to + 1) last.to = s;
        else ranges.push({ from: s, to: s });
        return ranges;
      }, [])
    }));
  }

  async getLineage(id: string): Promise<EntrantLineage> {
    await this.checkExists(id);

    const successions = await this.db
      .selectFrom('entrantSuccessions')
      .selectAll()
      .orderBy('year')
      .execute();

    type Handover = { entrantId: string; year: number; type: SuccessionType };
    const walk = (from: 'predecessorId' | 'successorId') => {
      const visited = new Set<string>([id]);
      const chain: Handover[] = [];
      let frontier = [id];

      while (frontier.length > 0) {
        const next: string[] = [];
        for (const current of frontier) {
          for (const s of successions.filter((x) => x[from] === current)) {
            const other =
              from === 'predecessorId' ? s.successorId : s.predecessorId;
            if (visited.has(other)) continue;
            visited.add(other);
            chain.push({ entrantId: other, year: s.year, type: s.type });
            next.push(other);
          }
        }
        frontier = next;
      }

      return chain;
    };

    const successors = walk('predecessorId');
    // For the predecessors, the handover is the one that goes from that entrant to the next one
    const predecessors = walk('successorId');

    const ids = [...successors, ...predecessors].map((x) => x.entrantId);
    const entrants = ids.length
      ? await EntrantService.getEntrantsSelect(this.db.selectFrom('entrants'))
          .where('entrants.id', 'in', ids)
          .execute()
      : [];
    const byId = new Map(entrants.map((e) => [e.id, e]));

    const toItems = (chain: Handover[]): EntrantLineageItem[] =>
      chain.map((x) => ({
        entrant: byId.get(x.entrantId) as EntrantDTO,
        year: x.year,
        type: x.type
      }));

    return {
      predecessors: toItems(predecessors),
      successors: toItems(successors)
    };
  }

  async getConstructors(id: string): Promise<EntrantConstructorUsage[]> {
    await this.checkExists(id);

    const rows = await this.db
      .selectFrom('entries')
      .innerJoin(
        'entrantSeasons',
        'entrantSeasons.id',
        'entries.entrantSeasonId'
      )
      .innerJoin('chassis', 'chassis.id', 'entries.chassisId')
      .where('entrantSeasons.entrantId', '==', id)
      .select([
        'chassis.constructorId',
        'entrantSeasons.season',
        sql<number>`entrantSeasons.ownConstructorId = chassis.constructorId`.as(
          'works'
        )
      ])
      .distinct()
      .orderBy('entrantSeasons.season')
      .execute();

    const seasonsByConstructor = new Map<
      string,
      { seasons: number[]; works: boolean }
    >();
    for (const row of rows) {
      const usage = seasonsByConstructor.get(row.constructorId) ?? {
        seasons: [],
        works: false
      };
      if (!usage.seasons.includes(row.season)) usage.seasons.push(row.season);
      usage.works ||= !!row.works;
      seasonsByConstructor.set(row.constructorId, usage);
    }

    const constructors = seasonsByConstructor.size
      ? await ConstructorService.getConstructorsSelect(
          this.db.selectFrom('constructors')
        )
          .where('constructors.id', 'in', [...seasonsByConstructor.keys()])
          .execute()
      : [];

    return [...seasonsByConstructor.entries()]
      .map(([constructorId, { seasons, works }]) => ({
        chassisConstructor: constructors.find((c) => c.id === constructorId)!,
        ranges: toSeasonRanges(seasons),
        works
      }))
      .sort((a, b) => a.ranges[0].from - b.ranges[0].from);
  }

  async getStats(
    id: string,
    includePredecessors?: boolean
  ): Promise<CareerStats> {
    const lineage = includePredecessors ? await this.getLineage(id) : null;
    await this.checkExists(id);

    return new CareerService().getStats('entrantId', [
      id,
      ...(lineage?.predecessors.map((x) => x.entrant.id) ?? [])
    ]);
  }

  async getSeasonStats(id: string): Promise<SeasonStats[]> {
    await this.checkExists(id);

    return new CareerService().getSeasonStats('entrantId', id);
  }

  async getTitles(id: string): Promise<ConstructorsTitle[]> {
    const standings = new ConstructorStandingService();
    const titles: ConstructorsTitle[] = [];

    for (const c of await this.getChampionships(id)) {
      if (c.position !== 1) continue;
      const title = await standings.getTitle(c.season, c.constructor.id);
      if (title) titles.push(title);
    }

    return titles;
  }

  async getChampionships(id: string): Promise<EntrantChampionship[]> {
    await this.checkExists(id);

    const seasons = await this.db
      .selectFrom('entrantSeasons')
      .innerJoin(
        'constructors',
        'constructors.id',
        'entrantSeasons.ownConstructorId'
      )
      .where('entrantSeasons.entrantId', '==', id)
      .where('entrantSeasons.season', '>=', FIRST_CONSTRUCTORS_SEASON)
      .select([
        'entrantSeasons.season',
        'constructors.id as constructorId',
        'constructors.name as constructorName'
      ])
      .orderBy('entrantSeasons.season')
      .execute();

    const championships: EntrantChampionship[] = [];
    for (const s of seasons) {
      let standings = standingsCache.get(s.season);
      if (!standings) {
        standings = new ConstructorStandingService()
          .getConstructorChampionshipResults(s.season)
          .catch((e) => {
            standingsCache.delete(s.season);
            throw e;
          });
        standingsCache.set(s.season, standings);
      }

      // The rows come in order: the first one is the best placed engine of the constructor
      const best = (await standings).find(
        (r) => r.chassisConstructor?.id === s.constructorId
      );
      if (!best) continue;

      championships.push({
        season: s.season,
        position: best.position,
        points: best.points,
        wins: best.wins,
        constructor: { id: s.constructorId, name: s.constructorName }
      });
    }

    return championships;
  }

  private async checkExists(id: string) {
    await this.db
      .selectFrom('entrants')
      .select('id')
      .where('id', '==', id)
      .executeTakeFirstOrThrow(() => HttpException.resourceNotFound('default'));
  }
}
