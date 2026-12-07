import { Get, Queries, Query, Response, Route, Tags } from 'tsoa';
import { CommonController } from '../../controllers/common.controller';
import {
  LeaderboardEntryDTO,
  RecordDTO,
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
}
