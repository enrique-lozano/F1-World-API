import { Get, Path, Queries, Query, Response, Route, Tags } from 'tsoa';
import { CommonController } from '../../controllers/common.controller';
import {
  LeaderboardEntryDTO,
  RecentRecordDTO,
  RecordCatalogItemDTO,
  RecordDTO,
  RecordHistoryItemDTO,
  TrendNationalityWinsDTO,
  TrendPeriodDTO
} from '../../models/dto/records.dto';
import { PageMetadata, PageQueryParams } from '../../models/pagination';
import { JsonApiError } from '../../utils/custom-error';
import { RecordsService } from './records.service';

export interface LeaderboardQueryParams extends PageQueryParams {
  /** If specified, returns only the entries whose name contains this value */
  name?: string;

  /** If specified, returns only the drivers of this nationality or the constructors of this country (alpha-2 code, e.g. `GB`) */
  countryId?: string;

  /** Comma-separated list of columns to sort by, with an optional `-` prefix for the descending order: `name`, `races`, `starts`, `wins`, `podiums`, `poles`, `fastestLaps`, `points`, `championships` and `winStreak`. The ranking (`rank`) follows the first one
   *
   * @default "-wins"
   * @example "-podiums"
   */
  sort?: string;

  /** Points of each finishing position, comma-separated, from the first (at most 20): `25,18,15,12,10,8,6,4,2,1`. If specified, `points` is calculated by applying this system to the race results of the whole career (no sprints, fastest-lap point or double points), so the careers of different eras can be compared. Also used when sorting by `points`
   *
   * @example "25,18,15,12,10,8,6,4,2,1"
   */
  scoring?: string;
}

/** Grouping of the trends: each season, or each decade (`1950`, `1960`...) */
export type TrendGroupBy = 'season' | 'decade';

@Route('/records')
@Tags('Records')
export class RecordsController extends CommonController {
  /** All-time ranking of the drivers, with the same career totals as `/drivers/{driverId}/stats` (only main races, see there the definition of every column) and their longest win streak. Sorted by wins by default */
  @Get('/leaderboards/drivers')
  @Response<JsonApiError>('4XX', 'Client error')
  async getDriversLeaderboard(
    @Queries() obj: LeaderboardQueryParams
  ): Promise<PageMetadata & { data: LeaderboardEntryDTO[] }> {
    return this.tryKyselyExecution(
      new RecordsService().getLeaderboard('driver', obj)
    );
  }

  /** All-time ranking of the constructors (the designers of the chassis), with the same career totals as `/constructors/{constructorId}/stats` and their longest win streak. Sorted by wins by default */
  @Get('/leaderboards/constructors')
  @Response<JsonApiError>('4XX', 'Client error')
  async getConstructorsLeaderboard(
    @Queries() obj: LeaderboardQueryParams
  ): Promise<PageMetadata & { data: LeaderboardEntryDTO[] }> {
    return this.tryKyselyExecution(
      new RecordsService().getLeaderboard('constructor', obj)
    );
  }

  /** The record book: the best five drivers of each record (youngest and oldest winners, longest streaks, biggest winning margin and best seasons), each with the race in which it was set (the last one for the streaks) */
  @Get('/book')
  async getRecordBook(): Promise<RecordDTO[]> {
    return this.tryKyselyExecution(new RecordsService().getRecordBook());
  }

  /** Statistics of the main races of each season or decade: distinct winners, retirement rate and average position change between the grid and the finish
   *
   * @param groupBy Period of every item
   */
  @Get('/trends')
  async getTrends(
    @Query() groupBy: TrendGroupBy = 'season'
  ): Promise<TrendPeriodDTO[]> {
    return this.tryKyselyExecution(new RecordsService().getTrends(groupBy));
  }

  /** Races won by the drivers of each nationality in each season or decade, sorted by period and, in each one, by wins. The country names are translated with the `locale` query param
   *
   * @param groupBy Period of every item
   */
  @Get('/trends/nationalities')
  async getNationalityWins(
    @Query() groupBy: TrendGroupBy = 'season'
  ): Promise<TrendNationalityWinsDTO[]> {
    return this.tryKyselyExecution(
      new RecordsService().getNationalityWins(groupBy)
    );
  }

  /** The catalogue of records (wins, poles, streaks, ages, titles...): the best entries of each one, with the race (and date) in which they were set
   *
   * @param countryId Alpha-2 code: only the drivers of this nationality compete
   * @param limit Entries of every record
   */
  @Get('/catalog')
  async getCatalog(
    @Query() countryId?: string,
    @Query() limit: number = 5
  ): Promise<RecordCatalogItemDTO[]> {
    return this.tryKyselyExecution(
      new RecordsService().getCatalog(countryId, Math.min(limit, 100))
    );
  }

  /** The records that were broken most recently, newest first, with the mark that they beat
   *
   * @param limit Number of records
   */
  @Get('/recent')
  async getRecentRecords(
    @Query() limit: number = 8
  ): Promise<RecentRecordDTO[]> {
    return this.tryKyselyExecution(
      new RecordsService().getRecentRecords(Math.min(limit, 50))
    );
  }

  /** A record of the catalogue with up to `limit` entries
   *
   * @param id Identifier of the record, as in `/records/catalog`
   * @param countryId Alpha-2 code: only the drivers of this nationality compete
   * @param limit Entries of the record
   */
  @Get('/catalog/{id}')
  @Response<JsonApiError>('4XX', 'Client error')
  async getCatalogItem(
    @Path() id: string,
    @Query() countryId?: string,
    @Query() limit: number = 5
  ): Promise<RecordCatalogItemDTO> {
    return this.tryKyselyExecution(
      new RecordsService().getCatalogItem(id, countryId, Math.min(limit, 100))
    );
  }

  /** How the record changed hands: every time the mark was beaten (`record`) or equalled (`tie`), oldest first
   *
   * @param id Identifier of the record, as in `/records/catalog`
   * @param countryId Alpha-2 code: only the drivers of this nationality compete
   */
  @Get('/catalog/{id}/history')
  @Response<JsonApiError>('4XX', 'Client error')
  async getRecordHistory(
    @Path() id: string,
    @Query() countryId?: string
  ): Promise<RecordHistoryItemDTO[]> {
    return this.tryKyselyExecution(
      new RecordsService().getRecordHistory(id, countryId)
    );
  }
}
