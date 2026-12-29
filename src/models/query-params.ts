import { IncludeQueryParam } from './include-filter';
import { LocaleQueryParam } from './locale';
import { PageQueryParams } from './pagination';
import { SorterQueryParams } from './sorter';
import { TimedSessionResults } from './/db';

export type { LocaleQueryParam } from './locale';

/** A interface that define the query parameters needed for pagination, sorting and including resources.
 *
 * Internally, this interface extends this 4 interfaces:
 * - `PageQueryParams`
 * - `SorterQueryParams`
 * - `IncludeQueryParams`
 * - `LocaleQueryParam`
 *
 * If you don't want to extend any of this interfaces you can always extend this interfaces individually
 */
export interface CommonQueryParams
  // `locale` is inherited by `PageQueryParams` and `IncludeQueryParam` too, so it is omitted from them
  // to declare it just once (otherwise the swagger gets a duplicated `locale` parameter)
  extends
    Omit<PageQueryParams, 'locale'>,
    SorterQueryParams,
    Omit<IncludeQueryParam, 'locale'>,
    LocaleQueryParam {}

export interface SessionQueryParams extends CommonQueryParams {
  season?: number;

  round?: number;

  session?: string;
}

export interface SessionEntryQueryParams extends SessionQueryParams {
  /** Return only the items regarding this driver */
  driverId?: string;

  /** Return only the items of the cars with a chassis designed by this constructor */
  constructorId?: string;

  /** Return only the items of the entries run by this entrant (team), e.g. `mclaren` */
  entrantId?: string;

  //TODO: Add filters by engines...
}

export interface ResultsFiltersQueryParams extends SessionEntryQueryParams {
  /** Look for the results where the driver achieved a position worse than or equal to this number.
   * Results without a finishing position (`DNF`, `DSQ`...) never match.
   *
   * @minimum 1 The minimum value of `minPos` should be 1
   * @isInt The `minPos` param should be an integer
   */
  minPos?: number;

  /** Look for the results where the driver achieved a position better than or equal to this number.
   * Results without a finishing position (`DNF`, `DSQ`...) never match.
   *
   * @minimum 1 The minimum value of `maxPos` should be 1
   * @isInt The `maxPos` param should be an integer
   */
  maxPos?: number;

  /** Filter by a specific postion text, that can be `1`, `2`, `3`... or `DNF`, `DNS`... */
  positionText?: string;
}

export interface TimedSessionResultQueryParams extends ResultsFiltersQueryParams {
  /** @default "sessionId" */
  orderBy?: keyof TimedSessionResults;
}
