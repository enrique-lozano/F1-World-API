/**
 * What makes a pit lane time different from the one of a normal pit stop. A pit stop without annotation is a normal one:
 * a stop for tyres or repairs, that can be compared with the stops of the same race
 */
export enum PitStopAnnotation {
  /** Penalty served by going through the pit lane without stopping */
  DRIVE_THROUGH = 'DRIVE_THROUGH',
  /** Penalty served by stopping in the pit box, without working on the car, for `penaltySeconds` */
  STOP_GO = 'STOP_GO',
  /** Time penalty served in a normal pit stop: the car waits `penaltySeconds` before the crew can work on it */
  TIME_PENALTY = 'TIME_PENALTY',
  /** The cars wait in the pit lane while the race is stopped, so the time is the one of the stoppage */
  RED_FLAG = 'RED_FLAG',
  /** The cars are made to go through the pit lane without being able to stop, as when the safety car leads them through it */
  FORCED_PASS = 'FORCED_PASS',
  /** The car goes through the pit lane without stopping, with no penalty (a mechanical problem, for example) */
  NO_SERVICE = 'NO_SERVICE'
}
