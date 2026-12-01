import test from 'node:test';
import assert from 'node:assert/strict';
import {
  floodScoreClass,
  floodScoreColor
} from './flood-score.mjs';

test('Flood score category boundaries', () => {
  const cases = [
    [0, 'Very low'],
    [0.199, 'Very low'],
    [0.2, 'Low'],
    [0.4, 'Medium'],
    [0.6, 'High'],
    [0.8, 'Very high'],
    [1, 'Very high'],
  ];

  for (const [score, label] of cases) {
    assert.equal(floodScoreClass(score).label, label);
  }
});

test('Missing and invalid scores are unavailable', () => {
  for (const score of [null, undefined, NaN, -1, 2]) {
    assert.equal(
      floodScoreClass(score).label,
      'Unavailable'
    );
  }
});

test('Valid scores produce continuous colors', () => {
  assert.match(floodScoreColor(0.5), /^rgb\(/);
  assert.notEqual(
    floodScoreColor(0.41),
    floodScoreColor(0.42)
  );
});
