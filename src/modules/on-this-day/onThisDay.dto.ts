export interface OnThisDayRace {
  /** Season of the race */
  season: number;
  /** Round of the race in its season */
  round: number;
  /** Name of the event, e.g. `Monaco Grand Prix` */
  name: string;
  /** Year in which the race was held */
  year: number;
  grandPrixId: string;
  /** Alpha-2 code of the country of the grand prix. `null` if it has none (the Europe GP) */
  countryCode: string | null;
  /** The driver that won the race. `null` if there is no result */
  winner: { id: string; name: string; countryCode: string } | null;
}

export interface OnThisDayBirth {
  id: string;
  name: string;
  /** Year of birth */
  year: number;
  /** Alpha-2 code of the nationality of the driver */
  countryCode: string;
  /** Whether the driver has died */
  deceased: boolean;
}

export interface OnThisDayDTO {
  month: number;
  day: number;
  /** Races held on this day of the year, most recent first */
  races: OnThisDayRace[];
  /** Drivers born on this day of the year, youngest first */
  births: OnThisDayBirth[];
}
