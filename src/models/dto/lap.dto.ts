import type { LapTimes, PitStops } from '../db/lap.db';
import type { PitStopAnnotation } from '../enums';
import type { EntryDTO } from './entry.dto';
import type { SessionDTO } from './session.dto';

export interface LapTimeDTO extends Omit<LapTimes, 'sessionId' | 'entryId'> {
  session: SessionDTO | null;
  entry: EntryDTO | null;
}

export interface PitStopDTO extends Omit<
  PitStops,
  'sessionId' | 'entryId' | 'annotation'
> {
  /** Why it is not a normal pit stop. `null` for a normal one, the only ones that can be compared */
  annotation: PitStopAnnotation | null;
  /** Seconds of the penalty, for a `STOP_GO` and a `TIME_PENALTY`. `null` for the rest */
  penaltySeconds: number | null;
  session: SessionDTO | null;
  entry: EntryDTO | null;
}
