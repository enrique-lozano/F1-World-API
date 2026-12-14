import type { ResultStatusCode } from '../enums/result.enums';

export interface RaceResults {
  /** The entry (driver + car) of the result. Shared cars have one result per driver */
  entryId: string;
  /** The race session this result belongs to (`{season}-{round}-R`) */
  sessionId: string;
  /** Final classification order (1, 2, 3...), also for the non-classified results (`DNF`, `DSQ`...), which come after the classified ones. Unlike `positionText` it is always a number */
  positionOrder: number;
  /** The finishing position (`"1"`, `"2"`...) or a `ResultStatusCode` (never `TD`). Every driver entered for the race has a result, also the ones that did not take the start */
  positionText: string;
  /** Race time in milliseconds. `null` if the driver did not finish the race distance (retired, lapped...) or the time is unknown */
  time: number | null;
  /** Position on the starting grid (1 = pole), or `PL` if the car started from the pit lane, behind the grid. `null` if there is no grid position (e.g. did not start or did not qualify) */
  gridPosition: number | 'PL' | null;
  /** Penalty applied to the starting grid: the number of places lost (`"3"`, `"5"`, `"10"`...) or `SFB` (start from the back of the grid). `null` if there was none */
  gridPenalty: string | null;
  /** Laps completed by the driver */
  laps: number | null;
  /** Points of the result in the drivers' championship of its class, as the sources give them. Not an integer in some cases: shortened races award half points, and a shared fastest lap is split. The points in each championship are in `resultPoints` */
  points: number | null;
  /** Time penalty in milliseconds added to the race time after the race (e.g. `60000` = 1 minute). `null` if there was none */
  timePenalty: number | null;
  /** Id of the `RetirementReasons` of why the car did not finish (or was disqualified / did not start). `null` if it finished */
  retirementReasonId: string | null;
}

export interface ResultStatuses {
  /** The code, as stored in `positionText` */
  code: ResultStatusCode;
  /** Human readable name of the code (`Did not finish`, `Disqualified`...) */
  name: string;
  /** `true` if a result with this code counts as a race entry in the statistics (`races`) */
  raceEntry: boolean;
  /** `true` if the driver took the start of the race (`starts`) */
  started: boolean;
}

export interface RetirementReasons {
  /** Slug of the name (`gearbox`, `spun-off`...) */
  id: string;
  /** Text of the reason, as shown to the users */
  name: string;
  /** `MECHANICAL`: a failed component of the car. `ACCIDENT`: collisions and spins. `DRIVER_HEALTH`: illness or injury. `DISQUALIFICATION`: infringement of the rules. `OTHER`: withdrawals, out of fuel... */
  category:
    'ACCIDENT' | 'DISQUALIFICATION' | 'DRIVER_HEALTH' | 'MECHANICAL' | 'OTHER';
}
