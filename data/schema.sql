--
-- File generated with SQLiteStudio v3.4.3 on sá. feb. 11 11:43:19 2023
--
-- Text encoding used: UTF-8
--
PRAGMA foreign_keys = off;
BEGIN TRANSACTION;

-- Table: circuits
DROP TABLE IF EXISTS circuits;
CREATE TABLE IF NOT EXISTS circuits
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, fullName VARCHAR(255) NOT NULL COLLATE NOCASE
, opened INTEGER NOT NULL CHECK (opened BETWEEN 1800 AND 2100) -- year of the first events held in the circuit
, status VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (status IN ('IN_USE', 'HISTORIC')) -- IN_USE: it still holds motorsport events of any category; HISTORIC: it is closed, abandoned, demolished or built over
, type VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (type IN ('RACE', 'ROAD', 'STREET'))
, placeName VARCHAR(255) NOT NULL COLLATE NOCASE
, countryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES countries(alpha2Code)
, latitude DECIMAL(10,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90) -- WGS84, of a point of the circuit: its geometry has to be near it
, longitude DECIMAL(10,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180)
, timeZone VARCHAR(255) NOT NULL COLLATE NOCASE -- IANA time zone of the circuit, e.g. Europe/Madrid
);

-- Table: circuitNames
-- The names the circuit has been known by, with the years each one was used. The current one has no untilYear.
DROP TABLE IF EXISTS circuitNames;
CREATE TABLE IF NOT EXISTS circuitNames
( circuitId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES circuits(id)
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, fromYear INTEGER NOT NULL
, untilYear INTEGER -- the last year the name was used, NULL if it still is
, PRIMARY KEY (circuitId, fromYear)
, CHECK (untilYear IS NULL OR fromYear <= untilYear)
);

-- Table: circuitLayouts
-- One configuration of a circuit: a new layout exists whenever the race lap changes (its length or its corner sequence). A layout that comes back years later is the same row, so
-- the seasons it was used in are deduced from the events. The geometry (when known) is optional, and it is not stored here.
DROP TABLE IF EXISTS circuitLayouts;
CREATE TABLE IF NOT EXISTS circuitLayouts
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- <circuitId>-<first season it was used>, e.g. silverstone-2010
, circuitId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES circuits(id)
, name VARCHAR(255) COLLATE NOCASE -- only when the layout is known by a name (Nordschleife, Outer)
, length INTEGER NOT NULL CHECK (length > 0) -- metres, of the race lap
, turns INTEGER CHECK (turns > 0) -- official number of corners, NULL when unknown
, direction VARCHAR(255) COLLATE NOCASE CHECK (direction IN ('CLOCKWISE', 'ANTICLOCKWISE')) -- NULL when unknown
);

-- Table: circuitLayoutCorners
-- The corners of a layout, numbered as in the official track map. The distance is measured along the track of its geometry, from the start line (its first point), in the direction of the race.
-- Not a CSV table: the import fills it from the `corner` points of data/tracks/<circuitLayoutId>.geojson, where each one is on the apex of the corner. Only layouts with a geometry can have corners.
DROP TABLE IF EXISTS circuitLayoutCorners;
CREATE TABLE IF NOT EXISTS circuitLayoutCorners
( circuitLayoutId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES circuitLayouts(id)
, number INTEGER NOT NULL CHECK (number > 0)
, name VARCHAR(255) COLLATE NOCASE -- only when the corner is known by a name (Eau Rouge, Parabolica)
, distance INTEGER NOT NULL CHECK (distance >= 0) -- metres from the start line
, PRIMARY KEY (circuitLayoutId, number)
);

-- Table: circuitLayoutSectors
-- Where the timing sectors 1 and 2 end, in the seasons from fromSeason to untilSeason (both included). Sector 3 ends at the start line, so it is not stored. The lines hardly ever move, so there is normally one row per sector and layout.
-- Not a CSV table: the import fills one row per `sector` point of data/tracks/<circuitLayoutId>.geojson. Its `from` and `until` seasons, if it has them, are the range; without them it is valid for every season the layout was raced.
-- The distance is measured as in circuitLayoutCorners. Only layouts with a geometry can have sectors.
DROP TABLE IF EXISTS circuitLayoutSectors;
CREATE TABLE IF NOT EXISTS circuitLayoutSectors
( circuitLayoutId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES circuitLayouts(id)
, sector INTEGER NOT NULL CHECK (sector IN (1, 2)) -- the sector that ends at this distance
, fromSeason INTEGER NOT NULL
, untilSeason INTEGER NOT NULL
, distance INTEGER NOT NULL CHECK (distance > 0) -- metres from the start line
, PRIMARY KEY (circuitLayoutId, sector, fromSeason)
, CHECK (fromSeason <= untilSeason)
);

-- Table: circuitLayoutGeometries
-- Shape of a layout: a GeoJSON FeatureCollection (WGS84) loaded from data/tracks/<circuitLayoutId>.geojson by the import. Not every layout has one, and it is kept apart from circuitLayouts so
-- that no normal query drags the JSON. It is not exported to CSV: the files are the source of truth.
DROP TABLE IF EXISTS circuitLayoutGeometries;
CREATE TABLE IF NOT EXISTS circuitLayoutGeometries
( circuitLayoutId VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY REFERENCES circuitLayouts(id)
, geojson TEXT NOT NULL CHECK (json_valid(geojson))
);

-- Table: companies
-- One company can play several roles (Honda: engine manufacturer + constructor + entrant).
DROP TABLE IF EXISTS companies;
CREATE TABLE IF NOT EXISTS companies
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, fullName VARCHAR(255) NOT NULL COLLATE NOCASE
, countryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES countries(alpha2Code) -- country of origin, NOT the licence nationality
, founder VARCHAR(255) COLLATE NOCASE
, yearFounded INTEGER
);

-- Table: constructors
-- Designer of the FIA "Listed Parts" (the chassis). It has no lineage: lineage belongs to entrants. Includes specialist builders (Lola, Dallara).
DROP TABLE IF EXISTS constructors;
CREATE TABLE IF NOT EXISTS constructors
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, companyId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES companies(id)
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, fullName VARCHAR(255) NOT NULL COLLATE NOCASE
, countryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES countries(alpha2Code) -- country of origin of the marque; the licence nationality is per season (entrantSeasons)
, wikiUrl VARCHAR(255) COLLATE NOCASE
, photo VARCHAR(255) COLLATE NOCASE
);

-- Table: chassis
-- A chassis model. The same chassis can be raced by many entrants (customers, privateers).
DROP TABLE IF EXISTS chassis;
CREATE TABLE IF NOT EXISTS chassis
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- <constructorId>-<name slug>, e.g. tyrrell-012. <constructorId>-unknown when the name is unknown
, constructorId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES constructors(id) -- who designed it, whatever the entrant declared (Larrousse 1990 = lola)
, name VARCHAR(255) COLLATE NOCASE -- model (012, MP4/4, LH95). NULL only for the <constructorId>-unknown placeholders
);

-- Table: countries
DROP TABLE IF EXISTS countries;
CREATE TABLE IF NOT EXISTS countries
( alpha2Code VARCHAR(2) NOT NULL COLLATE NOCASE PRIMARY KEY
, alpha3Code VARCHAR(3) NOT NULL COLLATE NOCASE UNIQUE
, region VARCHAR(255) NOT NULL COLLATE NOCASE
, subregion VARCHAR(255) COLLATE NOCASE
);

-- Table: drivers
DROP TABLE IF EXISTS drivers;
CREATE TABLE IF NOT EXISTS drivers
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, firstName VARCHAR(255) NOT NULL COLLATE NOCASE
, lastName VARCHAR(255) NOT NULL COLLATE NOCASE
, fullName VARCHAR(255) NOT NULL COLLATE NOCASE
, abbreviation VARCHAR(3) NOT NULL COLLATE NOCASE
, permanentNumber VARCHAR(2) COLLATE NOCASE
, gender VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (gender IN ('MALE', 'FEMALE'))
, dateOfBirth VARCHAR(10) NOT NULL CHECK (dateOfBirth GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]') -- YYYY-MM-DD
, dateOfDeath VARCHAR(10) CHECK (dateOfDeath GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
, placeOfBirth VARCHAR(255) NOT NULL COLLATE NOCASE
, countryOfBirthCountryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES countries(alpha2Code)
, nationalityCountryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES countries(alpha2Code)
, secondNationalityCountryId VARCHAR(255) COLLATE NOCASE REFERENCES countries(alpha2Code)
, wikiUrl VARCHAR(255) COLLATE NOCASE
, photo VARCHAR(10000)
);

-- Table: driversFamilyRelationships
DROP TABLE IF EXISTS driversFamilyRelationships;
CREATE TABLE IF NOT EXISTS driversFamilyRelationships
( driverA VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES drivers(id)
, driverB VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES drivers(id)
, AisToB VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (AisToB IN ('CHILD', 'CHILD_IN_LAW', 'GRANDCHILD', 'GRANDPARENT', 'GRANDPARENTS_SIBLING', 'HALF_SIBLING', 'PARENT', 'PARENT_IN_LAW', 'PARENTS_SIBLING', 'PARENTS_SIBLINGS_CHILD', 'SIBLING', 'SIBLING_IN_LAW', 'SIBLINGS_CHILD', 'SIBLINGS_CHILD_IN_LAW', 'SIBLINGS_GRANDCHILD'))
, PRIMARY KEY (driverA, driverB, AisToB)
);

-- Table: engineManufacturers
-- Builds engines. Also used as the BRAND of a rebadged engine (Ford on a Cosworth, TAG Heuer on a Renault).
DROP TABLE IF EXISTS engineManufacturers;
CREATE TABLE IF NOT EXISTS engineManufacturers
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, companyId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES companies(id)
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, countryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES countries(alpha2Code)
);

-- Table: engines
-- An engine model, parsed from the old free-text names, e.g. "Energy F1 2014 V6 t h 1.6" = name Energy F1 2014, V6, 1.6 l, turbocharged, hybrid.
DROP TABLE IF EXISTS engines;
CREATE TABLE IF NOT EXISTS engines
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- <manufacturerId>-<name slug>, e.g. cosworth-dfy. Engines without a name use their specification
, manufacturerId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES engineManufacturers(id) -- who actually BUILT it (Cosworth for the Ford DFV)
, name VARCHAR(255) COLLATE NOCASE -- model: DFY, EF4B, 158. NULL when the source only has the specification ("L4 4.5")
, layout VARCHAR(1) COLLATE NOCASE -- V, L (inline), F (flat), W, H
, cylinders INTEGER CHECK (cylinders > 0)
, displacement DECIMAL(4,2) CHECK (displacement > 0) -- litres, as in the source names (3.0, 1.5)
, aspiration VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (aspiration IN ('NATURALLY_ASPIRATED', 'SUPERCHARGED', 'TURBOCHARGED')) -- SUPERCHARGED = "c" (compressor), TURBOCHARGED = "t"
, hybrid BOOLEAN NOT NULL DEFAULT 0 CHECK (hybrid IN (0, 1)) -- "h" in the source names
);

-- Table: tyreManufacturers
DROP TABLE IF EXISTS tyreManufacturers;
CREATE TABLE IF NOT EXISTS tyreManufacturers
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, companyId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES companies(id)
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, countryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES countries(alpha2Code)
, primaryColor VARCHAR(10) NOT NULL COLLATE NOCASE
, secondaryColor VARCHAR(10) NOT NULL COLLATE NOCASE
);

-- Table: grandsPrix
DROP TABLE IF EXISTS grandsPrix;
CREATE TABLE IF NOT EXISTS grandsPrix
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, fullName VARCHAR(255) NOT NULL COLLATE NOCASE
, shortName VARCHAR(255) NOT NULL COLLATE NOCASE
, countryId VARCHAR(255) COLLATE NOCASE REFERENCES countries(alpha2Code)
);

-- Table: entrants
-- Who registers and runs the cars (the "team", e.g. Tyrrell 1966-98); its identity holds for the whole history. The registered names, sponsors included, live in entries.entrantName.
DROP TABLE IF EXISTS entrants;
CREATE TABLE IF NOT EXISTS entrants
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- scuderia-ferrari, tyrrell-racing, rrc-walker-racing-team
, name VARCHAR(255) NOT NULL COLLATE NOCASE -- clean team name, no sponsors: the most recent or best-known one
, companyId VARCHAR(255) COLLATE NOCASE REFERENCES companies(id) -- NULL for private individuals and for the "private entry" placeholder
);

-- Table: entrantSuccessions
-- Handover of a team to another entrant. A chain: tyrrell-racing -> bar (1999) -> honda-racing (2006) -> brawn-gp (2009) -> mercedes (2010).
DROP TABLE IF EXISTS entrantSuccessions;
CREATE TABLE IF NOT EXISTS entrantSuccessions
( predecessorId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entrants(id)
, successorId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entrants(id)
, year INTEGER NOT NULL -- first season of the successor
, type VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (type IN ('MERGER', 'RENAME', 'REVIVAL', 'TAKEOVER')) -- RENAME: same organisation, new name (Racing Point -> Aston Martin); TAKEOVER: sold or bought (Tyrrell -> BAR); REVIVAL: returns after a gap
, PRIMARY KEY (predecessorId, successorId, year)
, CHECK (predecessorId <> successorId)
);

-- Table: entrantSeasons
-- Facts of an entrant that hold for a whole season. The sponsor name is NOT here, since it can change within a season (Ferrari 2021): see entries.entrantName.
DROP TABLE IF EXISTS entrantSeasons;
CREATE TABLE IF NOT EXISTS entrantSeasons
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- <season>-<entrantId>, e.g. 2021-scuderia-ferrari
, entrantId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entrants(id)
, season INTEGER NOT NULL
, ownConstructorId VARCHAR(255) COLLATE NOCASE REFERENCES constructors(id) -- constructor whose chassis the team builds itself that season. NULL = customer team (Tyrrell with Matra in 1968-69)
, licenceCountryId VARCHAR(255) COLLATE NOCASE REFERENCES countries(alpha2Code) -- nationality of the ASN that issued the licence (decides the anthem), NOT where it is based or owned: Wolf = CA, Jordan 1998 = IE. NULL when unknown
, UNIQUE (entrantId, season)
);

-- Table: entries
-- A driver in a car configuration, reused by the results of any session (it was never per session). Any change of number, name, chassis, engine or tyres is a new row.
DROP TABLE IF EXISTS entries;
CREATE TABLE IF NOT EXISTS entries
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY
, driverId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES drivers(id)
, driverNumber INTEGER NOT NULL CHECK (driverNumber >= 0)
, entrantSeasonId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entrantSeasons(id)
, entrantName VARCHAR(255) NOT NULL -- registered name, sponsors included. It can change within a season: each name is its own row (Ferrari 2021)
, chassisId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES chassis(id)
, engineId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES engines(id) -- who built the engine
, engineBrandId VARCHAR(255) COLLATE NOCASE REFERENCES engineManufacturers(id) -- brand the engine is sold under when it differs from the builder (Ford on a Cosworth). NULL = the builder
, tyreManufacturerId VARCHAR(255) COLLATE NOCASE REFERENCES tyreManufacturers(id)
, testDriver BOOLEAN NOT NULL DEFAULT 0 CHECK (testDriver IN (0, 1)) -- 1 if the driver was entered as a third, reserve or test driver: he can only take part in free practice, and the API gives him `TD` in the GPs in which he has no race result
, class VARCHAR(10) CHECK (class IN ('F2')) -- the class of the car when it is not a Formula 1 car: the Formula 2 cars of some GPs (1957-1969), which do not score and give their places to the cars behind. NULL = Formula 1
);

-- Table: raceLaps
DROP TABLE IF EXISTS raceLaps;
CREATE TABLE IF NOT EXISTS raceLaps 
( entryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entries(id)
, sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id) ON UPDATE CASCADE
, lap INTEGER CHECK (lap > 0) -- NULL: a fastest lap whose number is unknown
, time INTEGER CHECK (time > 0) -- milliseconds
, position INTEGER CHECK (position > 0) -- position of the driver in the race at the end of this lap
, PRIMARY KEY (entryId, sessionId, lap)
, CHECK (time IS NOT NULL OR position IS NOT NULL) -- both are optional, but a lap with neither says nothing
, CHECK (lap IS NOT NULL OR (time IS NOT NULL AND position IS NULL)) -- without its number, a lap is only a time
);

-- Table: pitStops
-- `time` is the time in the pit lane (from the entry to the exit), not the time the car is stopped, so it depends on the circuit. A stop without `annotation` is a normal one; the others are passes through the pit lane that are not compared (see docs/CONTRIBUTING_DATA.md).
DROP TABLE IF EXISTS pitStops;
CREATE TABLE IF NOT EXISTS pitStops 
( entryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entries(id)
, sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id) ON UPDATE CASCADE
, lap INTEGER NOT NULL CHECK (lap > 0)
, time INTEGER CHECK (time >= 0) -- milliseconds
, timeOfDay VARCHAR(8) CHECK (timeOfDay GLOB '[0-9][0-9]:[0-9][0-9]:[0-9][0-9]') -- HH:MM:SS, the local clock time of the circuit (see circuits.timeZone) at which the car crossed the pit entry, NOT UTC
, annotation VARCHAR(255) CHECK (annotation IS NULL OR annotation IN ('DRIVE_THROUGH', 'RED_FLAG', 'FORCED_PASS', 'NO_SERVICE') OR (annotation GLOB 'STOP_GO_[1-9]*' AND substr(annotation, 9) NOT GLOB '*[^0-9]*') OR (annotation GLOB 'T_PENALTY_[1-9]*' AND substr(annotation, 11) NOT GLOB '*[^0-9]*')) -- NULL for a normal pit stop. The penalties end with their seconds: STOP_GO_10, T_PENALTY_5
, PRIMARY KEY (entryId, sessionId, lap)
);

-- Table: session
DROP TABLE IF EXISTS sessions;
CREATE TABLE IF NOT EXISTS sessions 
( id VARCHAR(11) NOT NULL PRIMARY KEY
, eventId VARCHAR(10) NOT NULL REFERENCES events (id) ON UPDATE CASCADE
, abbreviation TEXT NOT NULL
, startDateTime VARCHAR(20) CHECK (startDateTime GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' OR startDateTime GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]Z') -- ISO 8601 date and time in UTC (2023-03-05T15:00:00Z), or only the date (1950-05-13) when the time is not known, as in the oldest sessions. Empty if unknown
);

-- Table: events
DROP TABLE IF EXISTS events;
CREATE TABLE IF NOT EXISTS events
( id VARCHAR(10) NOT NULL PRIMARY KEY
, grandPrixId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES grandsPrix(id)
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, qualyFormat VARCHAR(255) NOT NULL COLLATE NOCASE
, circuitLayoutId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES circuitLayouts(id)
, scheduledLaps INTEGER CHECK (scheduledLaps > 0)
, posterURL VARCHAR(255) COLLATE NOCASE
);

-- Table: fpResults
DROP TABLE IF EXISTS fpResults;
CREATE TABLE IF NOT EXISTS fpResults
( sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id)
, entryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entries(id)
, positionOrder INTEGER CHECK (positionOrder > 0) -- not a CSV column: generated from the order of the rows (see data/position-order.ts)
, positionText VARCHAR(3)
, laps INTEGER CHECK (laps >= 0)
, time INTEGER CHECK (time > 0) -- milliseconds
, PRIMARY KEY (sessionId, entryId)
);

-- Table: qualifyingResults
DROP TABLE IF EXISTS qualifyingResults;
CREATE TABLE IF NOT EXISTS qualifyingResults
( sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id)
, entryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entries(id)
, positionOrder INTEGER CHECK (positionOrder > 0) -- not a CSV column: generated from the order of the rows (see data/position-order.ts)
, positionText VARCHAR(3)
, laps INTEGER CHECK (laps >= 0)
, time INTEGER CHECK (time > 0) -- milliseconds
, PRIMARY KEY (sessionId, entryId)
);

-- Table: resultStatuses
-- Codes of the race results that are not a finishing position (`raceResults.positionText`). Their meaning is documented in the `ResultStatusCode` enum (`src/models/enums/result.enums.ts`). The
-- position of a classified driver is a number. `raceEntry`: counts as a race entry in the statistics; `started`: took the start.
DROP TABLE IF EXISTS resultStatuses;
CREATE TABLE IF NOT EXISTS resultStatuses
( code VARCHAR(4) NOT NULL PRIMARY KEY
, name VARCHAR(255) NOT NULL
, raceEntry BOOLEAN NOT NULL CHECK (raceEntry IN (0, 1))
, started BOOLEAN NOT NULL CHECK (started IN (0, 1))
);

-- Table: retirementReasons
-- Why a car did not finish, was disqualified or did not start. The `name` is the text shown to the users.
DROP TABLE IF EXISTS retirementReasons;
CREATE TABLE IF NOT EXISTS retirementReasons
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- slug of the name, e.g. gearbox, spun-off
, name VARCHAR(255) NOT NULL COLLATE NOCASE
, category VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (category IN ('ACCIDENT', 'DISQUALIFICATION', 'DRIVER_HEALTH', 'MECHANICAL', 'OTHER')) -- MECHANICAL: a failed component of the car (engine, gearbox, brakes...). ACCIDENT: collisions and spins. DRIVER_HEALTH: illness or injury. DISQUALIFICATION: infringement of the rules. OTHER: withdrawals, out of fuel...
);

-- Table: raceResults
DROP TABLE IF EXISTS raceResults;
CREATE TABLE IF NOT EXISTS raceResults
( sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id)
, entryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entries(id)
, positionOrder INTEGER NOT NULL CHECK (positionOrder > 0) -- not a CSV column: generated from the order of the rows (see data/position-order.ts)
, positionText VARCHAR(4) NOT NULL CHECK (positionText GLOB '[1-9]*' AND positionText NOT GLOB '*[^0-9]*' OR positionText IN ('DNF', 'NC', 'DSQ', 'DNS', 'DNQ', 'DNPQ', 'EX', 'DNP', 'WD', 'DNA')) -- the finishing position, or a code of resultStatuses (TD is never stored)
, time INTEGER -- milliseconds
, gridPosition INTEGER CHECK (gridPosition = 'PL' OR typeof(gridPosition) = 'integer' AND gridPosition > 0) -- PL: started from the pit lane. A text in an INTEGER column, so SQL comparisons must exclude it ('PL' > any number)
, gridPenalty VARCHAR(10)
, laps INTEGER CHECK (laps >= 0)
, points REAL CHECK (points >= 0) -- points of the result in the drivers' championship of its class, as the sources give them (not an integer: half points, shared fastest laps). The points in each championship are in resultPoints
, timePenalty INTEGER
, retirementReasonId VARCHAR(255) COLLATE NOCASE REFERENCES retirementReasons(id) -- why the car did not finish (or was disqualified / did not start). NULL if it finished
, PRIMARY KEY (sessionId, entryId, positionOrder)
);

-- Table: weatherPeriods
DROP TABLE IF EXISTS weatherPeriods;
CREATE TABLE IF NOT EXISTS weatherPeriods
( sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id) ON UPDATE CASCADE
, lapStart INTEGER NOT NULL CHECK (lapStart > 0) -- leader's lap on which the period starts. The row with lapStart 1 is the base of the session; later rows only exist when something changes
, weather VARCHAR(255) COLLATE NOCASE CHECK (weather IN ('CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'SHOWERS', 'LIGHT_RAIN', 'HEAVY_RAIN')) -- NULL when unknown
, airTemperature DECIMAL(4,1) -- Celsius
, trackTemperature DECIMAL(4,1) -- Celsius
, PRIMARY KEY (sessionId, lapStart)
);

-- Table: raceNeutralisations
DROP TABLE IF EXISTS raceNeutralisations;
CREATE TABLE IF NOT EXISTS raceNeutralisations
( sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id) ON UPDATE CASCADE
, number INTEGER NOT NULL CHECK (number > 0) -- order inside the session
, kind VARCHAR(255) NOT NULL COLLATE NOCASE CHECK (kind IN ('SAFETY_CAR', 'FULL_COURSE_YELLOW', 'RED_FLAG'))
, lapStart INTEGER NOT NULL CHECK (lapStart >= 0) -- leader's lap on which it starts. 0 = before the first lap
, lapEnd INTEGER CHECK (lapEnd >= lapStart) -- lap on which racing resumes (for a safety car, the lap after the one it comes in). NULL when unknown or when the race did not resume
, cause VARCHAR(255) COLLATE NOCASE CHECK (cause IN ('ACCIDENT', 'WEATHER', 'DEBRIS', 'STRANDED_CAR', 'TRACK_DAMAGE', 'OTHER')) -- main cause, NULL when unknown
, resumed VARCHAR(1) CHECK (resumed IN ('Y', 'N', 'R', 'S')) -- RED_FLAG only, as in the source
, excluded VARCHAR(2000) -- RED_FLAG only
, description VARCHAR(2000)
, PRIMARY KEY (sessionId, number)
);

-- Table: stints
DROP TABLE IF EXISTS stints;
CREATE TABLE IF NOT EXISTS stints
( entryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entries(id)
, sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id) ON UPDATE CASCADE
, stint INTEGER NOT NULL CHECK (stint > 0)
, lapStart INTEGER NOT NULL CHECK (lapStart > 0) -- first lap on this set; the end is the start of the next stint minus 1
, compound VARCHAR(255) COLLATE NOCASE CHECK (compound IN ('SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET')) -- NULL when unknown
, tyreAge INTEGER CHECK (tyreAge >= 0) -- laps already done on the set when the stint started (0 = new)
, PRIMARY KEY (entryId, sessionId, stint)
);

-- Table: pointsSystems
-- A scale of points and its rules. The points of the results are data (`raceResults.points`): the systems check them and give the points of the championships that do not use the drivers' system.
DROP TABLE IF EXISTS pointsSystems;
CREATE TABLE IF NOT EXISTS pointsSystems
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- {series}-{first season}: f1-1961, f1-sprint-2021, f1-constructors-1958
, name VARCHAR(255) NOT NULL
, points JSON NOT NULL CHECK (json_valid(points) AND json_type(points) = 'array') -- points of each position, from the winner: [25,18,15,12,10,8,6,4,2,1]
, fastestLapPoints REAL NOT NULL DEFAULT 0 CHECK (fastestLapPoints >= 0) -- 0 when the fastest lap does not score. Split if several drivers set it
, fastestLapTopTen BOOLEAN NOT NULL DEFAULT 0 CHECK (fastestLapTopTen IN (0, 1)) -- 1 if the fastest lap only scores when its driver finishes in the top 10
, sharedCars VARCHAR(255) NOT NULL CHECK (sharedCars IN ('SPLIT', 'NONE')) -- points of a car driven by several drivers: split between them, or none
);

-- Table: championships
-- One competition of one season: f1-1967-drivers, f1-1967-constructors (from 1958). Every race (R) and sprint (SR) of the season scores for it with its race or sprint system, unless pointsExceptions says otherwise.
DROP TABLE IF EXISTS championships;
CREATE TABLE IF NOT EXISTS championships
( id VARCHAR(255) NOT NULL COLLATE NOCASE PRIMARY KEY -- {series}-{season}-{type}: f1-1967-drivers
, season INTEGER NOT NULL
, type VARCHAR(255) NOT NULL CHECK (type IN ('DRIVERS', 'CONSTRUCTORS'))
, name VARCHAR(255) NOT NULL -- official name: the constructors' one was the International Cup for F1 Manufacturers until 1980
, raceSystemId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES pointsSystems(id)
, sprintSystemId VARCHAR(255) COLLATE NOCASE REFERENCES pointsSystems(id) -- NULL when the season has no sprints
, bestResults VARCHAR(255) CHECK (bestResults GLOB '[1-9]*') -- only the best results count: `11` (the best 11 of the season) or `5 of 1-6 + 4 of 7-11` (the best 5 of the rounds 1 to 6 and the best 4 of the rounds 7 to 11). NULL = all of them
, teamScoring VARCHAR(255) CHECK (teamScoring IN ('BEST_CAR', 'ALL_CARS')) -- the cars of a team that score in a race: only the best placed one (until 1978) or all of them. NULL in the drivers' championships
, positionRule VARCHAR(255) NOT NULL CHECK (positionRule IN ('HAS_POINTS', 'HAS_FINISH')) -- who gets a position in the standings: those with points (until 2001) or with a classified finish (from 2002), as formula1.com. The others have a NULL position
, UNIQUE (season, type)
);

-- Table: pointsExceptions
-- A race, or one result of it, that scores differently from its points system. Without championshipId it applies to every championship of the season.
DROP TABLE IF EXISTS pointsExceptions;
CREATE TABLE IF NOT EXISTS pointsExceptions
( sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id)
, entryId VARCHAR(255) COLLATE NOCASE REFERENCES entries(id) -- NULL = every result of the session
, championshipId VARCHAR(255) COLLATE NOCASE REFERENCES championships(id) -- NULL = every championship of the season
, factor REAL CHECK (factor >= 0) -- the points are multiplied by it: 0 does not score (keeping its place), 0.5 half points, 2 double points. NULL = the points do not follow the system, as the note explains (the import does not check them)
, note VARCHAR(2000) NOT NULL
, UNIQUE (sessionId, entryId, championshipId)
);

-- Table: championshipPenalties
-- A driver (driverId) or a team (constructorId and engineManufacturerId) penalised in a championship.
DROP TABLE IF EXISTS championshipPenalties;
CREATE TABLE IF NOT EXISTS championshipPenalties
( championshipId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES championships(id)
, driverId VARCHAR(255) COLLATE NOCASE REFERENCES drivers(id)
, constructorId VARCHAR(255) COLLATE NOCASE REFERENCES constructors(id)
, engineManufacturerId VARCHAR(255) COLLATE NOCASE REFERENCES engineManufacturers(id)
, type VARCHAR(255) NOT NULL CHECK (type IN ('DEDUCTION', 'DISQUALIFIED', 'EXCLUDED')) -- DEDUCTION: `points` are subtracted. DISQUALIFIED: keeps its points but has no position (Schumacher 1997). EXCLUDED: loses its points and its position (McLaren 2007), or only the points of the sessions from fromSessionId to toSessionId
, points REAL CHECK (points > 0) -- DEDUCTION only
, fromSessionId VARCHAR(11) REFERENCES sessions(id) -- EXCLUDED only. NULL = from the first session
, toSessionId VARCHAR(11) REFERENCES sessions(id) -- EXCLUDED only. NULL = until the last session
, note VARCHAR(2000) NOT NULL
, CHECK ((driverId IS NULL) <> (constructorId IS NULL AND engineManufacturerId IS NULL))
, CHECK ((type = 'DEDUCTION') = (points IS NOT NULL))
);

-- Table: resultPoints
-- Calculated by the import (not a CSV): the points of each race and sprint result in each championship it scores for. The cars of another class have no rows.
DROP TABLE IF EXISTS resultPoints;
CREATE TABLE IF NOT EXISTS resultPoints
( championshipId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES championships(id)
, sessionId VARCHAR(11) NOT NULL REFERENCES sessions(id)
, entryId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES entries(id)
, points REAL NOT NULL -- drivers: the `points` of the result. Teams: what the car adds to its team (0 for the cars behind the best placed one when only that one scores)
, pointsGained REAL NOT NULL -- what the result adds to the total of the championship when it happens, once the best results rule is applied: `points`, less if it replaces a worse result, 0 if it is dropped
, counted BOOLEAN NOT NULL CHECK (counted IN (0, 1)) -- 1 if the event of the result is among the ones that count at the end of the season
, PRIMARY KEY (championshipId, sessionId, entryId)
);

-- Table: championshipStandings
-- Calculated by the import (not a CSV): the standings of each championship after each event of its season. Every driver or team with a result has a row.
DROP TABLE IF EXISTS championshipStandings;
CREATE TABLE IF NOT EXISTS championshipStandings
( championshipId VARCHAR(255) NOT NULL COLLATE NOCASE REFERENCES championships(id)
, eventId VARCHAR(10) NOT NULL REFERENCES events(id)
, driverId VARCHAR(255) COLLATE NOCASE REFERENCES drivers(id) -- drivers' championships
, constructorId VARCHAR(255) COLLATE NOCASE REFERENCES constructors(id) -- team championships
, engineManufacturerId VARCHAR(255) COLLATE NOCASE REFERENCES engineManufacturers(id) -- team championships
, positionOrder INTEGER NOT NULL CHECK (positionOrder > 0) -- order of every row, also the ones without position
, position INTEGER CHECK (position > 0) -- NULL if it does not meet the `classified` rule of the championship, or if it is disqualified or excluded from it
, points REAL NOT NULL -- with the best results rule and the adjustments
, totalPoints REAL NOT NULL -- without dropping any result
, wins INTEGER NOT NULL CHECK (wins >= 0) -- races (R) won
, penalty VARCHAR(255) CHECK (penalty IN ('DEDUCTION', 'DISQUALIFIED', 'EXCLUDED', 'PARTLY_EXCLUDED')) -- the championshipPenalties of the row. PARTLY_EXCLUDED: excluded for some sessions only
, PRIMARY KEY (championshipId, eventId, positionOrder)
);

COMMIT TRANSACTION;
PRAGMA foreign_keys = on;
