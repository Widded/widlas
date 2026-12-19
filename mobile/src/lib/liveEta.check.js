import assert from 'node:assert/strict';
import {
  mergeOfficialEta,
  buildPathMetrics,
  projectPointOnPath,
  arrivalTimesForStop
} from './liveEta.js';

const line = [
  { plateNumber: '22 M 0113' },
  { plateNumber: '22 M 0160' },
  { plateNumber: '22 M 9999' }
];
const near = [
  { displayRouteCode: '3A', direction: '0', plateNumber: '22 M 0113', timeDiff: '1', stopDiff: '2' },
  { displayRouteCode: '3A', direction: '0', plateNumber: '22 M 0160', timeDiff: '6', stopDiff: '8' },
  { displayRouteCode: '3A', direction: '0', plateNumber: '22 M 9999', timeDiff: '', stopDiff: '' }
];

const merged = mergeOfficialEta(line, near, '3A', 0);
assert.equal(merged[0].officialEta, 1);
assert.equal(merged[0].officialStopsLeft, 2);
assert.equal(merged[1].officialEta, 6);
assert.equal(merged[1].officialStopsLeft, 8);
assert.equal(merged[2].officialEta, null);

const wrongDir = mergeOfficialEta(line, near, '3A', 1);
assert.equal(wrongDir[0].officialEta, null);

// 0,001 enlem ≈ 111 m; 5 noktalı düz kuzey güzergâhı (~667 m)
const path = [
  [41.670, 26.56],
  [41.671, 26.56],
  [41.672, 26.56],
  [41.673, 26.56],
  [41.676, 26.56]
];
const metrics = buildPathMetrics(path);
assert.ok(metrics.total > 640 && metrics.total < 700);
const proj = projectPointOnPath(path, metrics, 41.6715, 26.5601);
assert.ok(proj.along > 150 && proj.along < 190);
assert.ok(proj.offset > 5 && proj.offset < 15);

const stop = { lat: 41.6725, lon: 26.56 };
const arrivals = arrivalTimesForStop({
  buses: [
    { lat: 41.6705, lng: 26.56, plateNumber: 'A' }, // ~222 m kaldı
    { lat: 41.6724, lng: 26.56, plateNumber: 'B', officialEta: 1, officialStopsLeft: 1 },
    { lat: 41.6755, lng: 26.56, plateNumber: 'C' }, // durağı ~333 m geçmiş
    { lat: null, lng: null, plateNumber: 'D' }
  ],
  path,
  targetStop: stop,
  stopCount: 4
});
assert.equal(arrivals.length, 2);
assert.equal(arrivals[0].plateNumber, 'B');
assert.equal(arrivals[0].eta, 1);
assert.equal(arrivals[0].stopsLeft, 1);
assert.equal(arrivals[1].plateNumber, 'A');
assert.ok(arrivals[1].eta >= 1);
assert.ok(arrivals[1].stopsLeft >= 1);

console.log('liveEta checks passed');
