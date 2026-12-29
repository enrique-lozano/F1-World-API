export interface RaceLaps {
  entryId: string;
  sessionId: string;
  /** `null` if it is the fastest lap of the driver and its number is unknown */
  lap: number | null;
  time: number | null;
  /** Position of the driver in the race at the end of this lap */
  position: number | null;
}

export interface PitStops {
  entryId: string;
  sessionId: string;
  lap: number;
  time: number | null;
  timeOfDay: string | null;
  /** A `PitStopAnnotation`, with the seconds of the penalty as suffix for `STOP_GO` and `TIME_PENALTY` (`STOP_GO_10`, `T_PENALTY_5`). `null` for a normal pit stop. The API exposes the seconds as `penaltySeconds` */
  annotation: string | null;
}
