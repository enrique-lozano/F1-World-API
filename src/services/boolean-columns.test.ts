import { default as SQLite } from 'better-sqlite3';
import { expect, test } from 'vitest';
import { dbFilePath } from '../../data/constants';
import { getBooleanKeys } from './boolean-columns.plugin';

test('The BOOLEAN columns of the schema are detected', () => {
  const database = new SQLite(dbFilePath, { readonly: true });
  const keys = getBooleanKeys(database);
  database.close();

  expect([...keys].sort()).toEqual(
    [
      'hybrid',
      'pointsCountForWCC',
      'pointsCountForWDC',
      'raceEntry',
      'sharedCar',
      'started',
      'testDriver'
    ].sort()
  );
});
