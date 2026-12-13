import type { RaceResults, RetirementReasons } from '../db/result.db';
import type { EntryDTO } from './entry.dto';
import type { SessionDTO } from './session.dto';

export interface RaceResultDTO extends Omit<
  RaceResults,
  'sessionId' | 'entryId'
> {
  /** Why the car did not finish (or was disqualified / did not start). `null` if it finished */
  reasonRetired: string | null;
  /** Category of the `reasonRetired` (`MECHANICAL`, `ACCIDENT`, `DRIVER_HEALTH`, `DISQUALIFICATION` or `OTHER`) */
  retirementCategory: RetirementReasons['category'] | null;
  session: SessionDTO | null;
  entry: EntryDTO | null;
  /** What the result adds to the total of the drivers' championship of its season when it happens, once the rule of the best results is applied: `points`, less if it replaces a worse result, 0 if it is dropped. Not an integer in some cases. `null` if the result does not score for the championship (a Formula 2 car in a Formula 1 GP) */
  pointsGained: number | null;
  /** `true` if the car was shared with other drivers (another result of this race has the same position and car number) */
  sharedCar: boolean;
}
