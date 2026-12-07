import { sql } from 'kysely';
import { DbService } from '../../services/db.service';
import { OnThisDayBirth, OnThisDayDTO, OnThisDayRace } from './onThisDay.dto';

interface RaceRow extends Omit<OnThisDayRace, 'winner'> {
  winnerId: string | null;
  winnerName: string;
  winnerCountryCode: string;
}

/** `MM-DD` of a date, zero padded to compare it with the ISO dates of the database */
function monthDay(month: number, day: number) {
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export class OnThisDayService extends DbService {
  async get(month: number, day: number): Promise<OnThisDayDTO> {
    const md = monthDay(month, day);

    // The `substr` expressions match the partial indexes of indexes.sql
    const [races, births] = await Promise.all([
      sql<RaceRow>`
        SELECT cast(substr(e.id, 1, 4) AS INT) AS season
             , cast(substr(e.id, 6, 2) AS INT) AS round
             , e.name AS name
             , cast(substr(s.startDateTime, 1, 4) AS INT) AS year
             , gp.id AS grandPrixId
             , gp.countryId AS countryCode
             , d.id AS winnerId
             , d.name AS winnerName
             , d.nationalityCountryId AS winnerCountryCode
        FROM sessions s
        JOIN events e ON e.id = s.eventId
        JOIN grandsPrix gp ON gp.id = e.grandPrixId
        LEFT JOIN entries en ON en.id = (
          SELECT rr.entryId FROM raceResults rr
          WHERE rr.sessionId = s.id AND rr.positionOrder = 1
          LIMIT 1
        )
        LEFT JOIN drivers d ON d.id = en.driverId
        WHERE s.abbreviation = 'R' AND substr(s.startDateTime, 6, 5) = ${md}
        ORDER BY s.startDateTime DESC
      `
        .execute(this.db)
        .then((res) =>
          res.rows.map((r) => ({
            season: r.season,
            round: r.round,
            name: r.name,
            year: r.year,
            grandPrixId: r.grandPrixId,
            countryCode: r.countryCode ?? null,
            winner: r.winnerId
              ? {
                  id: r.winnerId,
                  name: r.winnerName,
                  countryCode: r.winnerCountryCode
                }
              : null
          }))
        ),
      sql<OnThisDayBirth>`
        SELECT d.id AS id
             , d.name AS name
             , cast(substr(d.dateOfBirth, 1, 4) AS INT) AS year
             , d.nationalityCountryId AS countryCode
             , d.dateOfDeath IS NOT NULL AS deceased
        FROM drivers d
        WHERE substr(d.dateOfBirth, 6, 5) = ${md}
        ORDER BY d.dateOfBirth DESC
      `
        .execute(this.db)
        .then((res) =>
          res.rows.map((r) => ({ ...r, deceased: Boolean(r.deceased) }))
        )
    ]);

    return { month, day, races, births };
  }
}
