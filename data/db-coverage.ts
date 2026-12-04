import csvParser from 'csv-parser';
import fs from 'fs';
import path from 'path';
import pc from 'picocolors';
import { csvDirectory, dataDirectory, tracksDirectory } from './constants';

/**
 * Generates `data/COVERAGE.md`: how complete the data is, per decade and per
 * season, based on which CSV files exist in `data/csv/seasons`. Run it with
 * `npm run docs:coverage` after adding or updating data.
 *
 * Most columns only look at which files exist. The lap columns also read
 * `R - Laps.csv` and `R - Results.csv`: the laps expected in a race are the
 * laps completed by each driver (the `laps` column of the results), so
 * "Laps" is the share of those laps that we have: a lap with its time and its
 * position counts as a whole, and a lap with only one of them as half.
 * It does not need the database.
 */

type Metric = { key: string; label: string; has: (files: string[]) => boolean };

const metrics: Metric[] = [
  {
    key: 'results',
    label: 'Race results',
    has: (f) => f.includes('R - Results.csv')
  },
  {
    key: 'quali',
    label: 'Qualifying',
    has: (f) => f.some((n) => /^(PQ|Q\d?) - Results\.csv$/.test(n))
  },
  {
    key: 'practice',
    label: 'Practice',
    has: (f) => f.some((n) => /^FP\d - Results\.csv$/.test(n))
  },
  {
    key: 'pits',
    label: 'Pit stops',
    has: (f) => f.includes('R - Pit stops.csv')
  }
];

type Season = {
  year: number;
  races: number;
  counts: Record<string, number>;
  /** Races with at least one lap with a time: the fastest lap, always loaded when we know it */
  fastestLap: number;
  /** Sum of the laps completed by every driver of every race */
  expectedLaps: number;
  /** Points of the rows of `R - Laps.csv`: 1 for a lap with its time and its position, 0.5 for a lap with only one of them */
  lapPoints: number;
};

/** Rows of a CSV file (the files of lap data have no quoted fields) */
function readRows(file: string): Record<string, string>[] {
  if (!fs.existsSync(file)) return [];
  const [head, ...lines] = fs.readFileSync(file, 'utf8').split('\n');
  const keys = head!.split(',');
  return lines
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const values = l.split(',');
      return Object.fromEntries(keys.map((k, i) => [k, values[i] ?? '']));
    });
}

function readSeasons(): Season[] {
  const seasonsDir = path.join(csvDirectory, 'seasons');
  return fs
    .readdirSync(seasonsDir)
    .filter((y) => /^\d{4}$/.test(y))
    .sort()
    .map((y) => {
      const counts = Object.fromEntries(metrics.map((m) => [m.key, 0]));
      const races = fs
        .readdirSync(path.join(seasonsDir, y), { withFileTypes: true })
        .filter((d) => d.isDirectory());
      const season: Season = {
        year: Number(y),
        races: races.length,
        counts,
        fastestLap: 0,
        expectedLaps: 0,
        lapPoints: 0
      };
      for (const race of races) {
        const dir = path.join(seasonsDir, y, race.name);
        const files = fs.readdirSync(dir);
        for (const m of metrics) if (m.has(files)) counts[m.key]++;

        const laps = readRows(path.join(dir, 'R - Laps.csv'));
        const timed = laps.filter((l) => l['time'] !== '').length;
        if (timed > 0) season.fastestLap++;
        for (const l of laps) {
          season.lapPoints +=
            ((l['time'] !== '' ? 1 : 0) + (l['position'] !== '' ? 1 : 0)) / 2;
        }
        season.expectedLaps += readRows(
          path.join(dir, 'R - Results.csv')
        ).reduce((a, r) => a + (Number(r['laps']) || 0), 0);
      }
      return season;
    });
}

const pct = (n: number, total: number) =>
  total ? Math.round((n / total) * 100) : 0;

/** `▰▰▰▰▰▰▱▱▱▱ 60%` with a status circle in front */
function cell(n: number, total: number): string {
  const p = pct(n, total);
  const filled = Math.round(p / 10);
  const icon = p >= 95 ? '🟢' : p >= 50 ? '🟡' : p > 0 ? '🟠' : '⚪';
  return `${icon} ${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} ${p}%`;
}

type Column = { label: string; cell: (seasons: Season[]) => string };

const sum = (seasons: Season[], get: (s: Season) => number) =>
  seasons.reduce((a, s) => a + get(s), 0);

/** The file columns, with the two lap ones in front of the pit stops */
const columns: Column[] = [
  ...metrics
    .filter((m) => m.key !== 'pits')
    .map((m) => ({
      label: m.label,
      cell: (seasons: Season[]) =>
        cell(
          sum(seasons, (s) => s.counts[m.key] ?? 0),
          sum(seasons, (s) => s.races)
        )
    })),
  {
    label: 'Fastest lap',
    cell: (seasons) =>
      cell(
        sum(seasons, (s) => s.fastestLap),
        sum(seasons, (s) => s.races)
      )
  },
  {
    label: 'Laps',
    cell: (seasons) =>
      cell(
        sum(seasons, (s) => s.lapPoints),
        sum(seasons, (s) => s.expectedLaps)
      )
  },
  ...metrics
    .filter((m) => m.key === 'pits')
    .map((m) => ({
      label: m.label,
      cell: (seasons: Season[]) =>
        cell(
          sum(seasons, (s) => s.counts[m.key] ?? 0),
          sum(seasons, (s) => s.races)
        )
    }))
];

function row(label: string, seasons: Season[]): string {
  const races = sum(seasons, (s) => s.races);
  return `| ${label} | ${races} | ${columns.map((c) => c.cell(seasons)).join(' | ')} |`;
}

const header = (first: string) =>
  `| ${first} | Races | ${columns.map((c) => c.label).join(' | ')} |\n|${'---|'.repeat(columns.length + 2)}`;

type LayoutCoverage = {
  id: string;
  events: number;
  hasShape: boolean;
  hasStartLine: boolean;
  hasPitLane: boolean;
  hasSectors: boolean;
  hasCorners: boolean;
};

function readCSV(file: string) {
  return new Promise<Record<string, string>[]>((resolve, reject) => {
    const rows: Record<string, string>[] = [];

    fs.createReadStream(path.join(csvDirectory, file))
      .on('error', reject)
      .pipe(csvParser())
      .on('data', (row: Record<string, string>) => rows.push(row))
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

/** The circuit layouts, the races held on each one, and whether its shape (`tracks/<id>.geojson`) is known */
async function readLayouts(): Promise<LayoutCoverage[]> {
  const events = await readCSV('events.csv');
  const racesByLayout = new Map<string, number>();
  for (const e of events) {
    racesByLayout.set(
      e['circuitLayoutId'],
      (racesByLayout.get(e['circuitLayoutId']) ?? 0) + 1
    );
  }

  return (await readCSV('circuitLayouts.csv')).map((l) => {
    const file = path.join(tracksDirectory, `${l['id']}.geojson`);
    const kinds: { properties: { kind: string; startLine?: boolean } }[] =
      fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, 'utf8')).features
        : [];

    return {
      id: l['id'],
      events: racesByLayout.get(l['id']) ?? 0,
      hasShape: kinds.length > 0,
      hasStartLine: kinds.some((x) => x.properties.startLine === true),
      hasPitLane: kinds.some((x) => x.properties.kind == 'pit-lane'),
      hasSectors: kinds.some((x) => x.properties.kind == 'sector'),
      hasCorners: kinds.some((x) => x.properties.kind == 'corner')
    };
  });
}

/** How many layouts (and races) have a known shape, and which layouts to draw next: the ones with more races */
function layoutsSection(layouts: LayoutCoverage[]): string[] {
  const known = layouts.filter((l) => l.hasShape);
  const races = (list: LayoutCoverage[]) =>
    list.reduce((a, l) => a + l.events, 0);
  const missing = layouts
    .filter((l) => !l.hasShape)
    .sort((a, b) => b.events - a.events || a.id.localeCompare(b.id));

  const row = (
    label: string,
    total: number,
    count: (list: LayoutCoverage[]) => number
  ) =>
    `| ${label} | ${total} | ${[
      known,
      layouts.filter((l) => l.hasStartLine),
      layouts.filter((l) => l.hasPitLane),
      layouts.filter((l) => l.hasSectors),
      layouts.filter((l) => l.hasCorners)
    ]
      .map((list) => cell(count(list), total))
      .join(' | ')} |`;

  return [
    '## Circuit layouts',
    '',
    'Layouts whose shape is known (`data/tracks`) and which of them also have a start line, a pit lane, sectors and corners, with the races held on them. A layout without a shape keeps all its text data.',
    '',
    '| | Total | With shape | With start line | With pit lane | With sectors | With corners |',
    '|---|---|---|---|---|---|---|',
    row('Layouts', layouts.length, (list) => list.length),
    row('Races', races(layouts), races),
    '',
    '<details><summary><b>Next layouts to draw</b> (the ones with more races)</summary>',
    '',
    '| Layout | Races |',
    '|---|---|',
    ...missing.slice(0, 20).map((l) => `| ${l.id} | ${l.events} |`),
    '',
    '</details>',
    ''
  ];
}

function build(seasons: Season[], layouts: LayoutCoverage[]): string {
  const decades = [
    ...new Set(seasons.map((s) => Math.floor(s.year / 10) * 10))
  ];
  const out: string[] = [
    '# Data coverage',
    '',
    '> Generated with `npm run docs:coverage`. Do not edit by hand.',
    '',
    'Percentage of Grands Prix of each period that have each kind of data.',
    'A low value does not always mean missing data: some sessions did not exist',
    'in the past (e.g. there was no practice timing in the 50s) and lap times and pit stops',
    'were not recorded until much later.',
    '',
    'The lap columns work differently. **Fastest lap** is the share of races with at least one lap with a time: it is the one we load for every race, and the rest of the laps are optional.',
    '**Laps** is the share of the laps completed by all the drivers (the `laps` of the race results) that have a row in `R - Laps.csv`. The time and the position of a lap are optional, but at least one is required: a lap with both counts as a whole, and a lap with only one of them as half.',
    '',
    '🟢 complete (≥95%) · 🟡 mostly (≥50%) · 🟠 partial · ⚪ none',
    '',
    '## Overview',
    '',
    header('Period'),
    row(`**${seasons[0]!.year}–${seasons.at(-1)!.year}**`, seasons),
    '',
    '## By decade',
    '',
    header('Decade'),
    ...decades.map((d) =>
      row(
        `${d}s`,
        seasons.filter((s) => Math.floor(s.year / 10) * 10 === d)
      )
    ),
    '',
    ...layoutsSection(layouts),
    '## By season',
    ''
  ];
  for (const d of [...decades].reverse()) {
    out.push(
      `<details><summary><b>${d}s</b></summary>`,
      '',
      header('Season'),
      ...seasons
        .filter((s) => Math.floor(s.year / 10) * 10 === d)
        .reverse()
        .map((s) => row(String(s.year), [s])),
      '',
      '</details>',
      ''
    );
  }
  return out.join('\n');
}

async function main() {
  const target = path.join(dataDirectory, 'COVERAGE.md');
  fs.writeFileSync(target, build(readSeasons(), await readLayouts()));
  console.log(
    pc.green(`Coverage written to ${path.relative(process.cwd(), target)}`)
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
