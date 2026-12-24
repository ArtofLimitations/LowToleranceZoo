import assert from 'node:assert/strict';
import {
    KEY_TYPES,
    addKeyToStats,
    consumeKeyFromStats,
    normalizeKeyType
} from './player-stats.js';

assert.deepEqual(KEY_TYPES, ['small', 'large', 'big', 'gold', 'silver', 'master']);
assert.equal(normalizeKeyType('GOLD'), 'gold');
assert.equal(normalizeKeyType('unknown'), 'small');

const stats = { keys: 0, keysByType: {} };
assert.deepEqual(addKeyToStats(stats, 'gold'), { keyType: 'gold', typeCount: 1, total: 1 });
assert.deepEqual(addKeyToStats(stats, 'small', 2), { keyType: 'small', typeCount: 2, total: 3 });
assert.equal(consumeKeyFromStats(stats, 'silver'), false);
assert.equal(stats.keys, 3);
assert.equal(consumeKeyFromStats(stats, 'gold'), true);
assert.equal(stats.keysByType.gold, 0);
assert.equal(stats.keys, 2);
assert.equal(consumeKeyFromStats(stats, 'small'), true);
assert.equal(stats.keysByType.small, 1);
assert.equal(stats.keys, 1);

const legacyStats = { keys: 2 };
assert.equal(consumeKeyFromStats(legacyStats, 'gold'), false);
assert.equal(consumeKeyFromStats(legacyStats, 'small'), true);
assert.equal(legacyStats.keys, 1);

const depletedStats = { keys: 0, keysByType: { gold: 1 } };
assert.equal(consumeKeyFromStats(depletedStats, 'gold'), false);
assert.equal(depletedStats.keysByType.gold, 1);

console.log('Key inventory tests passed.');
