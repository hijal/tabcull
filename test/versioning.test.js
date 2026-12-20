import test from 'node:test';
import assert from 'node:assert/strict';

import { getNextBuildVersion } from '../scripts/versioning.js';

test('getNextBuildVersion uses manifest version when no chrome-v* folder exists', () => {
  const result = getNextBuildVersion({
    manifestVersion: '1.1.0',
    existingDirs: ['src', 'public', 'node_modules']
  });

  assert.deepEqual(result, {
    version: '1.1.0',
    folder: 'chrome-v1.1.0',
    bumped: false
  });
});

test('getNextBuildVersion auto-increments highest existing patch version numerically', () => {
  const result = getNextBuildVersion({
    manifestVersion: '1.1.0',
    existingDirs: ['chrome-v1.1.0', 'chrome-v1.1.2', 'chrome-v1.1.9', 'chrome-v1.1.10']
  });

  assert.deepEqual(result, {
    version: '1.1.11',
    folder: 'chrome-v1.1.11',
    bumped: true
  });
});

test('getNextBuildVersion honors manual minor/major bump in manifest.json', () => {
  const result = getNextBuildVersion({
    manifestVersion: '1.2.0',
    existingDirs: ['chrome-v1.1.0', 'chrome-v1.1.1']
  });

  assert.deepEqual(result, {
    version: '1.2.0',
    folder: 'chrome-v1.2.0',
    bumped: false
  });
});
