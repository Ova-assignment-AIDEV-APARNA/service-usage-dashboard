'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clean } = require('../src/clean');

const row = (service, date, overrides = {}) => ({
  service,
  date,
  requests: 100,
  errors: 2,
  p95_ms: 120,
  cost_usd: 1,
  ...overrides
});

test('drops and records identical duplicates', () => {
  const result = clean([row('alpha', '2026-01-01'), row('alpha', '2026-01-01')]);

  assert.equal(result.rows.length, 1);
  assert.equal(result.issues.filter(issue => issue.type === 'duplicate_identical').length, 1);
});

test('keeps the canonical-name row for conflicting duplicates', () => {
  const result = clean([
    row(' Alpha ', '2026-01-01', { requests: 80 }),
    row('alpha', '2026-01-01', { requests: 100 })
  ]);

  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].requests, 100);
  assert.equal(result.issues.find(issue => issue.type === 'duplicate_conflicting').keptIndex, 1);
});

test('trims and lowercases service names', () => {
  const result = clean([row(' Web-Gateway ', '2026-01-01')]);

  assert.equal(result.rows[0].service, 'web-gateway');
  assert.ok(result.issues.some(issue => issue.type === 'service_normalized'));
});

test('nulls and records negative cost', () => {
  const result = clean([row('alpha', '2026-01-01', { cost_usd: -2 })]);

  assert.equal(result.rows[0].cost_usd, null);
  assert.ok(result.issues.some(issue => issue.type === 'negative_cost'));
});

test('keeps missing p95 null and records it', () => {
  const result = clean([row('alpha', '2026-01-01', { p95_ms: null })]);

  assert.equal(result.rows[0].p95_ms, null);
  assert.ok(result.issues.some(issue => issue.type === 'missing_p95'));
});

test('detects a missing day', () => {
  const result = clean([
    row('alpha', '2026-01-01'),
    row('alpha', '2026-01-03')
  ]);

  assert.ok(result.issues.some(issue => issue.type === 'missing_day' && issue.service === 'alpha' && issue.date === '2026-01-02'));
});

test('does not mutate the input array or records', () => {
  const input = [row(' Alpha ', '2026-01-01', { requests: '100' })];
  const before = structuredClone(input);

  clean(input);

  assert.deepEqual(input, before);
});
