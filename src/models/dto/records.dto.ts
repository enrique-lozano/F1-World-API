import type { CountryDTO } from './country.dto';

/** A driver or constructor in an all-time ranking */
export interface RecordsEntityDTO {
  id: string;

  /** Name to display (`name` of the driver or constructor) */
  name: string;

  /** Country of the nationality of the driver, or of origin of the constructor */
  country: CountryDTO;
}

/** Career totals of a driver or a constructor, as in `/drivers/{driverId}/stats` and `/constructors/{constructorId}/stats` (see `CareerStats`), plus the best win streak */
export interface LeaderboardEntryDTO {
  /** Position in the ranking of the sorted column, among all the drivers/constructors (not only the ones that match the `name` filter). Ties share the position */
  rank: number;

  /** The driver or the constructor */
  entity: RecordsEntityDTO;

  races: number;
  starts: number;
  wins: number;
  podiums: number;
  poles: number;
  fastestLaps: number;
  points: number;
  championships: number;

  /** Most consecutive races won (by a driver, or by any car of a constructor) */
  winStreak: number;
}

/** The race of a record (or the last one of a streak) */
export interface RecordRaceDTO {
  season: number;

  /** Round of the race. `null` in the records of a whole season */
  round: number | null;

  /** Name of the event (e.g. `Hungarian Grand Prix`). `null` in the records of a whole season */
  eventName: string | null;

  /** `YYYY-MM-DD`, if known. `null` in the records of a whole season */
  date?: string | null;

  /** In the streaks, the first race of the streak */
  from?: { season: number; round: number };
}

export interface RecordEntryDTO {
  /** The driver that holds this place of the record */
  driver: RecordsEntityDTO;

  /** The value of the record, in the `unit` of the record */
  value: number;

  race: RecordRaceDTO;
}

/** The record book keys, each of them with its `unit` */
export type RecordKey =
  | 'youngestWinner'
  | 'oldestWinner'
  | 'longestWinStreak'
  | 'longestPodiumStreak'
  | 'longestPointsStreak'
  | 'biggestWinningMargin'
  | 'mostWinsInSeason'
  | 'mostPolesInSeason';

export type RecordUnit = 'days' | 'races' | 'milliseconds' | 'wins' | 'poles';

export interface RecordDTO {
  key: RecordKey;
  unit: RecordUnit;

  /** The best entries of the record, the first one is the record holder. A driver appears at most once */
  entries: RecordEntryDTO[];
}

/** Statistics of the main races of a season or a decade */
export interface TrendPeriodDTO {
  /** The season (`2021`) or the first year of the decade (`2020`) */
  period: number;

  races: number;

  /** Distinct drivers that won at least one race */
  distinctWinners: number;

  /** Distinct constructors that won at least one race */
  distinctWinningConstructors: number;

  /** Cars that took the start */
  starts: number;

  /** Cars that took the start and retired (`DNF`) or were not classified (`NC`) */
  retirements: number;

  /** `retirements` / `starts`, between 0 and 1 */
  retirementRate: number;

  /** Average of the positions between the grid and the finish (absolute value) of the classified cars that started from the grid */
  avgPositionChange: number;
}

export interface TrendNationalityWinsDTO {
  /** The season or the first year of the decade */
  period: number;

  /** Country (alpha-2 code) of the nationality of the driver */
  countryId: string;

  /** Translated name of the country */
  countryName: string;

  wins: number;
}

export type RecordCategoryDTO =
  | 'wins'
  | 'poles'
  | 'podiums'
  | 'fastestLaps'
  | 'championships'
  | 'age'
  | 'career'
  | 'races';

/** `count`, `races` (streaks), `days` (ages), `milliseconds` and `percent` (0 to 100) */
export type RecordCatalogUnit =
  'count' | 'races' | 'days' | 'milliseconds' | 'percent';

/** A record of the catalogue, with its best entries */
export interface RecordCatalogItemDTO {
  /** Identifier of the record (`wins`, `winStreak`, `youngestWinner`...) */
  id: string;
  category: RecordCategoryDTO;
  unit: RecordCatalogUnit;

  /** The best value is the smallest one (the youngest...) */
  lowerIsBetter: boolean;

  /** The best entries, the first one is the record holder. A driver appears at most once */
  entries: RecordEntryDTO[];
}

/** One step in the history of a record */
export interface RecordHistoryItemDTO {
  /** `record`: the previous mark was beaten. `tie`: the mark was equalled */
  kind: 'record' | 'tie';
  driver: RecordsEntityDTO;
  value: number;

  /** Race in which it happened (the last one of a streak) */
  race: RecordRaceDTO;
}

/** A record broken recently, with the mark that it beat */
export interface RecentRecordDTO {
  id: string;
  category: RecordCategoryDTO;
  unit: RecordCatalogUnit;
  driver: RecordsEntityDTO;
  value: number;
  race: RecordRaceDTO;

  /** The mark that was beaten. Missing if it is the first one */
  previous?: { driver: RecordsEntityDTO; value: number };
}
