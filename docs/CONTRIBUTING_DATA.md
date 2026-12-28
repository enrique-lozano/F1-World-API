# Contributing data

Found a wrong lap time, a missing result or a driver with the wrong nationality? You can fix it without programming. The data is stored as plain CSV files in this repository, and every change is reviewed in a pull request.

## 1. See the data

- **In the API**: run it locally ([instructions](USING_THE_DATA.md#get-it-running)) and open <http://localhost:3200/api/docs> to try every endpoint, or paste a URL such as <http://localhost:3200/api/drivers/sutil> in your browser.
- **As a diagram**: [`database.svg`](database.svg) shows every table and how they relate. The source is [`database.dbml`](database.dbml), which you can paste in [dbdiagram.io](https://dbdiagram.io) to explore it.
- **In the database**: open `data/db/racedex.db` with [SQLite Studio](https://sqlitestudio.pl/) or any SQLite client.
- **On GitHub**: browse [`data/csv`](../data/csv) directly. The `.geojson` files in [`data/tracks`](../data/tracks) are drawn as maps.
- **What is missing**: [`data/COVERAGE.md`](../data/COVERAGE.md) shows which kinds of data exist for each season, and which circuit layouts still have no shape.

## 2. Fix or add data

1. [Fork the repo](https://docs.github.com/en/get-started/quickstart/fork-a-repo) and create a branch (`fix/<short-description>`).
2. Find the file to edit ([where is each data?](#where-is-each-data)). Open it with LibreOffice or a text editor: avoid Excel, which tends to alter encodings and date formats.
3. Rebuild the database to check that your change is valid:

   ```bash
   npm install
   npm run import-db
   ```

   The import is atomic: it is built in a temporary file and replaces the real database only if everything succeeded, so a mistake in a CSV never leaves you with a broken database. It reports errors for rows that point to something that does not exist (a driver, an entry, a layout...).

4. Run the API (`npm run dev`) and check that the change shows up as you expect.
5. Open a pull request. Say which source you used to verify the change: it helps the review a lot. Data changes use the `data` scope in the commit message (`fix(data): Correct Sutil's date of birth`).

If you edit the database directly instead (for example with SQLite Studio), write your changes back to CSV, because the database is not stored in git:

```bash
npm run export-db
```

It only rewrites the files whose content actually changed, so `git status` shows exactly what you modified.

## Where is each data?

| I want to fix...                              | File (in `data/csv/`)                                                       |
| --------------------------------------------- | --------------------------------------------------------------------------- |
| A driver (name, birth, nationality, photo)    | `drivers.csv`                                                               |
| Family relationships between drivers          | `driversFamilyRelationships.csv`                                            |
| A team, its sales and renames                 | `entrants.csv`, `entrantSuccessions.csv`, `entrantSeasons.csv`              |
| A chassis, engine or constructor              | `chassis.csv`, `engines.csv`, `engineManufacturers.csv`, `constructors.csv` |
| Who raced for which team (and with which car) | `entries.csv`                                                               |
| A race weekend (name, laps, layout)           | `events.csv`                                                                |
| A Grand Prix (the recurring event)            | `grandsPrix.csv`                                                            |
| A circuit or one of its layouts               | `circuits.csv`, `circuitLayouts.csv`                                        |
| The shape of a layout                         | `data/tracks/<circuitLayoutId>.geojson`                                     |
| Race, qualifying or practice results          | `seasons/<year>/<round> - <GP>/<session> - Results.csv`                     |
| Lap times                                     | `seasons/<year>/<round> - <GP>/R - Laps.csv`                                |
| Pit stops                                     | `seasons/<year>/<round> - <GP>/R - Pit stops.csv`                           |
| Tyre stints                                   | `seasons/<year>/<round> - <GP>/R - Stints.csv`                              |
| Weather, safety cars, red flags               | `weatherPeriods.csv`, `raceNeutralisations.csv`                             |
| Why a driver retired, and result codes        | `retirementReasons.csv`, `resultStatuses.csv`                               |

The big tables are split **per session**. The `sessionId` column is not stored in those files: it is deduced from the path (`2023-01-R`). The photos of the drivers are not in this repository but in [racedex-assets](https://github.com/enrique-lozano/racedex-assets) (see [Photos of the drivers](#photos-of-the-drivers)).

The terms used below (entrant, layout, neutralisation...) are defined in the [glossary](GLOSSARY.md).

## Rules to follow when editing

### Teams, constructors, chassis and engines

- An **entrant** (`entrants`) is who registers and runs the cars: the "team". Its identity lasts for the whole history, and a sale or rename creates a new entrant linked in `entrantSuccessions`. Per-season facts (own constructor, licence nationality) are in `entrantSeasons`.
- A **constructor** (`constructors`) designs the chassis (`chassis`). A team can race the chassis of another constructor.
- An **entry** (`entries`) is a driver in a car configuration: entrant season, registered name (`entrantName`, sponsors included), chassis, engine (`engines`, with who built it) and, if the engine is rebadged, its brand (`engineBrandId`). The results of every session refer to an entry.
- The `id` of an entry is `{season}-{ABBR}`: the season and the 3-letter abbreviation of the driver (`2023-ALO`). The car number is added when the driver used several that season or another driver of that season shares the abbreviation (`1950-CHI-47`), and a letter when the rest is still the same, for example another chassis (`1961-GRE-14-a`).

### Order of the results

The rows of a results file are in the order of the classification, so **the order of the rows is data**: do not sort the file by any column. The files have no `positionOrder` column: `npm run import-db` generates it. Each row takes the next number, unless it is tied with the row above:

- both have the same finishing position in `positionText` (a shared car, or the same time in a session), or
- both have the same `DNF`, `DSQ` or `NC` code and the same car number.

`positionText` can skip a number (Brazil 1983, second place not awarded). The import fails if:

- a finishing position is lower than one above it;
- in a race or a sprint: a position is below a code; a classified, `DNF` or `NC` car has more laps than the one of its kind above it (the laps of a shared car are added up); or the drivers that did not start are not at the end, in the order of the table below;
- in practice, warm-up, pre-qualifying and sprint qualifying: a time is faster than one above it. The times of qualifying are not checked.

### Race results of the drivers that did not start

Every driver entered for a race has a row in its `R - Results.csv`, also the ones that did not take the start. `positionText` is then one of the codes of [`resultStatuses.csv`](../data/csv/resultStatuses.csv) instead of a position:

| Code   | Meaning                                                                                     |
| ------ | ------------------------------------------------------------------------------------------- |
| `DNS`  | Did not start: was due to start and did not (for example, a failure on the way to the grid) |
| `DNQ`  | Did not qualify                                                                             |
| `DNPQ` | Did not pre-qualify                                                                         |
| `EX`   | Excluded                                                                                    |
| `DNP`  | Did not practice: was at the event but did not take part in any session                     |
| `WD`   | Withdrawn by the team or the driver before the race, also after practice or qualifying      |
| `DNA`  | Did not arrive: was entered but never reached the event                                     |

They go after the drivers that took the start, in that order, and the non-qualifiers by their qualifying time. A test driver (third, reserve or Friday driver) has `testDriver` = 1 in his entry and no race row: the API gives him `TD` in those GPs.

### Points and championships

`points` in `R - Results.csv` and `SR - Results.csv` is what the result awarded in the drivers' championship, as the sources give it (half points, a shared fastest lap). It is the only points column: what counts in each championship, the best N results and the standings are calculated by `npm run import-db`.

The rules are four CSV files:

| File                        | Content                                                                                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pointsSystems.csv`         | The scales: `points` of each position as a JSON array (`"[25,18,15,12,10,8,6,4,2,1]"`), the points of the fastest lap (`fastestLapTopTen` = 1 if only for the top 10) and the shared cars (`SPLIT` the points or `NONE`) |
| `championships.csv`         | One row per championship: `f1-{season}-drivers`, `f1-{season}-constructors` (from 1958), with its race and sprint systems, the `bestResults` that count, the cars of a team that score and who gets a position           |
| `pointsExceptions.csv`      | A race, or one result of it, that scores differently. Without `championshipId` it applies to both championships of the season                                                                                            |
| `championshipPenalties.csv` | Point deductions, disqualifications and exclusions of a driver or a team (Schumacher 1997, McLaren 2007, Racing Point 2020)                                                                                              |

`bestResults` is empty when every result counts, a number when only the best N of the season count (`11`), or blocks of rounds when the season was split in two (`5 of 1-6 + 4 of 7-11`: the best 5 of the first six rounds and the best 4 of the rest, 1967-1980). `teamScoring` is `BEST_CAR` (only the best placed car of a team scores, until 1978) or `ALL_CARS`. `positionRule` is `HAS_POINTS` (only those with points get a position, until 2001) or `HAS_FINISH` (those with a classified finish).

A row of `pointsExceptions.csv` has a `factor` and a `note`:

| Case                                            | Example                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| Half or double points                           | `1975-04-R,,,0.5,Less than 60% of the distance`                                    |
| A race that does not score for a championship   | `1958-04-R,,f1-1958-constructors,0,Indianapolis 500: ...`                          |
| A result that does not score, keeping its place | `1985-09-R,1985-HES-14,f1-1985-constructors,0,"Third Renault, not eligible..."`    |
| A race whose points do not follow the system    | `1957-05-R,,f1-1957-drivers,,Shared car of Trintignant and Collins...` (no factor) |

The Formula 2 cars that raced in some GPs of 1957-1969 have `class` = `F2` in `entries.csv`: they do not score and give their places to the cars behind.

The import checks the `points` of every race and sprint against its points system and fails if they do not match. If the points of a race really do not follow the system (Britain 1957: Collins drove too little and Trintignant got all the points of 4th), add a row with only a `note` that explains it. When a new season starts, add its two championships (and its system, if the scale changed).

#### Other series

The model is meant to take other series (IndyCar, WRC, Formula 2, WEC) as new rows, not as a redesign. Championships are rows with namespaced ids (`{series}-{season}-{type}`), the points of a result are per championship (`resultPoints`), the standings are by championship id, and no column of the results is named after a championship. Keep it that way. What those series will need, and is not built yet:

| Need                                                                      | How it fits                                                                                                   | Still to build                                                                                                                           |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Several classes in one race (WEC)                                         | `entries.class` and the position within the class                                                             | More classes, and the classes each championship scores (now: the entries without a class)                                                |
| Several championships per race and per series                             | Championship rows                                                                                             | `series.csv`, `seriesId` in the championships and in the events                                                                          |
| Points from other sessions (WRC power stage, IndyCar qualifying)          | A session of the championship with its own system                                                             | Those session types: the calculator only reads `R` and `SR`                                                                              |
| Bonus points (pole, laps led)                                             | Stored in `points` as data                                                                                    | Bonus rules in `pointsSystems`, for the check                                                                                            |
| A crew of drivers per car (WEC)                                           | One entry per driver and car, as the shared cars; a driver who drove too little is an exception of his result | `sharedCars` = `FULL` (every driver gets all the points)                                                                                 |
| Teams that are not constructor and engine (entrants, manufacturers, cars) | `teamScoring` of the championship                                                                             | A `teamKey` in `championships` (`ENTRANT`, `MANUFACTURER`, `CAR`), `teamScoring` = `BEST_N` and their columns in `championshipStandings` |
| Championship types `TEAMS`, `MANUFACTURERS`                               | `championships.type`                                                                                          | Their values in the `CHECK` of `schema.sql`                                                                                              |
| Results without lap times                                                 | Nothing depends on the laps                                                                                   | A `fastestLap` in the results of those series, if they have it                                                                           |

### Circuits and layouts

A circuit (`circuits.csv`) is the venue; each of its configurations is a layout (`circuitLayouts.csv`), and every event points to the layout that was raced (`events.circuitLayoutId`). A new layout is needed when the race lap changes, that is, its length or its sequence of corners: a new chicane, a shortened lap, an oval versus the road course. Changes of kerbs, asphalt or corner names are not new layouts. A layout that comes back after some years is the same row.

The length is a hint, not the test: a few metres of difference between sources is not a new layout, and two consecutive layouts can have the same length and corners (Zandvoort 1973-78 and 1979). The decided cases, and the ones that are not, are in [ADR 0001](adr/0001-circuit-layouts.md).

The layout `id` is `<circuitId>-<first season it was used>` (`silverstone-2010`), and `name` is only filled when the layout is known by one (`Nordschleife`). `length` is in metres. The import fails if a layout has no events, and warns if its id does not have the first season it was raced.

### Track shapes

The shape of a layout is optional and lives in `data/tracks/<circuitLayoutId>.geojson` (see [ADR 0002](adr/0002-track-geometry-as-geojson-files.md)); GitHub draws it as a map. Each file is a `FeatureCollection` of WGS84 `[longitude, latitude]` points with:

- exactly one `Feature` with `properties.kind: "track"`: a closed `LineString`, in the direction of the race when the layout has a `direction`;
- optionally, one `Feature` with `properties.kind: "pit-lane"`: a `LineString` from the pit entry to the pit exit;
- optionally, the ends of the sectors 1 and 2: one `Feature` each with `properties.kind: "sector"`, `sector: 1` or `2`, and a `Point` on the track. They are valid for every season the layout was raced; if the timing lines moved, give each point the seasons it applies to with `from` and/or `until`;
- optionally, for the layouts raced from 1994 (when the pit speed limit started), `pit-limit-start` and `pit-limit-end`: a `Point` each, on the pit lane, where the speed limit begins and ends;
- optionally, the corners: one `Feature` each with `properties.kind: "corner"`, a `number` (as in the official track map) and, if it has one, a `name`, and a `Point` on the apex of the corner.

The first point of the `track` is the start line only when its `properties` say `"startLine": true`; then the import derives the distances of the corners and of the sectors from it along the track, in the direction of the race (tables `circuitLayoutCorners` and `circuitLayoutSectors`, not CSV files), and fails if one of those points is more than 20 m from the track. Sector 3 ends at the start line, so only the ends of sectors 1 and 2 are stored.

Keep the points sparse (a point every 30-40 m is enough, a few KB per file). `npm run import-db` loads the files and fails if:

- a file does not belong to a layout, or is malformed;
- the length of its track differs more than 5% from the `length` of the layout;
- the track is more than 1 km from the `latitude`/`longitude` of its circuit;
- it has corners and they are not as many as the `turns` of the layout (numbered from 1 to `turns`).

The layouts still without a shape, and which to draw first, are in [`data/COVERAGE.md`](../data/COVERAGE.md).

### Optional per race: weather, neutralisations and stints

These tables are optional per race: a race without them keeps all its other data. Their time axis is the **leader's lap** (not the clock), so they join with `raceLaps` and `pitStops` and work for races whose only known time is the date. Lap 0 is "before the first lap".

- `weatherPeriods.csv`: the weather of a race session as ranges of laps, storing only the changes. The row with `lapStart` 1 always exists and describes the start of the race (`weather`: `CLEAR`, `PARTLY_CLOUDY`, `CLOUDY`, `SHOWERS`, `LIGHT_RAIN`, `HEAVY_RAIN`). The temperatures are optional (Celsius).
- `raceNeutralisations.csv`: every interruption of the pace of a race, ordered inside its session. `SAFETY_CAR` is a pace car that bunches the field (it covers the full-course caution of other series); `FULL_COURSE_YELLOW` is the virtual safety car and its equivalents (everybody slows down, no pace car); `RED_FLAG` stops the race. `lapEnd` is the lap on which racing resumes (for a safety car, the lap after the one in which it comes in). The virtual safety cars exist only for 2022 and 2023, and the safety cars and red flags of 2023 come from the race control messages, so some `lapEnd` are empty.
- `seasons/<year>/<round> - <GP>/R - Stints.csv`: the sets of tyres of each driver: `stint`, `lapStart` (the end is the start of the next stint minus 1), `compound` (relative to the dry compounds of the weekend: `SOFT` is the softest; with two dry compounds they are `SOFT` and `HARD`) and `tyreAge` (laps already done when it started). Only loaded when the compound is known (2022 and 2023 so far).

### Dates and times

`sessions.startDateTime` is in UTC (`2023-03-05T15:00:00Z`). When the time is not known, as in most sessions before 2005, it is only the date (`1950-05-13`), never a made-up `T00:00:00Z`. `timeOfDay` of the pit stops is different: it is the local clock time of the circuit (`circuits.timeZone`), not UTC. Every CSV ends with a line break (`npm run export-db` writes it).

### Annotations of the pit stops

A normal pit stop leaves `annotation` empty. Anything else that goes through the pit lane has exactly one of the values of [`PitStopAnnotation`](../src/models/enums/pitStop.enums.ts), which says what each one is. `STOP_GO` and `TIME_PENALTY` end with their seconds in the CSV (`STOP_GO_10`, `T_PENALTY_5`), and the import fails with any other value (see the `CHECK` in [`schema.sql`](../data/schema.sql)). The stops under a safety car or a virtual safety car are normal pit stops: do not annotate them.

### Photos of the drivers

The `photo` column of `drivers.csv` has the URL of the image of each driver, or is empty if there is none. The images are in [racedex-assets](https://github.com/enrique-lozano/racedex-assets) and served with GitHub Pages. When they change, update the column and import the CSV files again:

```bash
npm run set-driver-photos
npm run import-db
```

The script asks GitHub which images exist. Use `npm run set-driver-photos -- --dir <path to a local copy of racedex-assets>` to read them from disk instead.

## Sources

Say where a correction comes from in your pull request. The sources we already use, and their licenses, are in [`data/SOURCES.md`](../data/SOURCES.md). Do not copy data from a source with a license that does not allow it: race results and lap times are facts, but the way some sites present them is protected. If in doubt, ask in the pull request.

## Other ways to help

- **Report a problem** you cannot fix yourself in the [issues](https://github.com/enrique-lozano/RaceDex-API/issues).
- **Add data for a season that has none** (practice sessions of the 80s, lap times before 1996...). Check [`data/COVERAGE.md`](../data/COVERAGE.md) for the gaps.
- **Add a new table or column** to the database. This is a code change: see [Contributing code](CODE_CONTRIBUTING.md).
