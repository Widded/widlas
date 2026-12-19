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
assert.equal(merged[2].officialStopsLeft, null);

const wrongDir = mergeOfficialEta(line, near, '3A', 1);
assert.equal(wrongDir[0].officialEta, null);

// Güzergâh projeksiyonu: resmi süre varsa o, yoksa mesafeden tahmin; durağı geçen araç sayılmaz.
const path = [
  [41, 26],
  [41, 26.01]
];
const metrics = buildPathMetrics(path);
assert.ok(metrics.total > 800);
const stop = { lat: 41, lon: 26.005 };
const stopProj = projectPointOnPath(path, metrics, stop.lat, stop.lon);
assert.ok(Math.abs(stopProj.along - metrics.total / 2) < 5);

const arrivals = arrivalTimesForStop({
  buses: [
    { plateNumber: '22 M 0113', lat: 41, lng: 26.001, officialEta: 2, officialStopsLeft: 3 },
    { plateNumber: '22 M 0160', lat: 41, lng: 26.002 },
    { plateNumber: '22 M 9999', lat: 41, lng: 26.02 }
  ],
  path,
  targetStop: stop,
  stopCount: 3
});
assert.equal(arrivals.length, 2);
const official = arrivals.find((b) => b.plateNumber === '22 M 0113');
const projected = arrivals.find((b) => b.plateNumber === '22 M 0160');
assert.equal(official.eta, 2);
assert.equal(official.stopsLeft, 3);
assert.ok(projected.eta >= 1);
assert.equal(arrivals.some((b) => b.plateNumber === '22 M 9999'), false);
console.log('liveEta checks passed');
