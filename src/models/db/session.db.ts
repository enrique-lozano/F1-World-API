import type { SessionAbbreviation } from '../enums/session.enums';

export interface Sessions {
  id: string;
  eventId: string;
  abbreviation: SessionAbbreviation;
  /** ISO 8601 date and time in UTC (`2023-03-05T15:00:00Z`). The sessions whose time is not known (the oldest seasons) only have the date (`1950-05-13`). `null` if unknown */
  startDateTime: string | null;
}

export interface TimedSessionResults {
  entryId: string;
  sessionId: string;
  positionOrder: number | null;
  /** The finishing position (`"1"`, `"2"`...) or a `ResultStatusCode` */
  positionText: string | null;
  laps: number | null;
  time: number | null;
}
