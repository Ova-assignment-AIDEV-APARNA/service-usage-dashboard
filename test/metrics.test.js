'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { summary, needsAttention, dailySeries } = require('../src/metrics');

const dates = Array.from({ length: 14 }, (_, index) => `2026-01-${String(index + 1).padStart(2, '0')}`);
const row = (service, date, overrides = {}) => ({
  service,
  date,
  requests: 100,
  errors: 2,
  p95_ms: 100,
  cost_usd: 10,
  ...overrides
});

test('calculates error rate as total errors divided by total requests', () => {
  const rows = [
    row('alpha', dates[12], { requests: 100, errors: 10 }),
    row('alpha', dates[13], { requests: 300, errors: 30 })
  ];

  const result = summary(rows, dates, 'alpha');

  assert.equal(result.current.errorRate, 0.1);
});

test('a missing day does not inflate the per-day cost change', () => {
  const rows = [];
  for (const date of dates.slice(0, 7)) rows.push(row('alpha', date));
  for (const date of dates.slice(7, 13)) rows.push(row('alpha', date));

  const result = summary(rows, dates, 'alpha');

  assert.equal(result.current.cost, 10);
  assert.equal(result.previous.cost, 10);
  assert.equal(result.change.cost, 1);
});

test('flags doubled error rate and leaves a flat service unflagged', () => {
  const rows = [];
  for (const date of dates.slice(0, 7)) {
    rows.push(row('doubled', date, { errors: 1 }));
    rows.push(row('flat', date, { errors: 1 }));
  }
  for (const date of dates.slice(7)) {
    rows.push(row('doubled', date, { errors: 2 }));
    rows.push(row('flat', date, { errors: 1 }));
  }

  const alerts = needsAttention(rows, dates);

  assert.ok(alerts.some(alert => alert.service === 'doubled' && alert.metric === 'errorRate' && alert.ratio === 2));
  assert.ok(!alerts.some(alert => alert.service === 'flat'));
});

test('returns null totals rather than zero for a missing day', () => {
  const series = dailySeries([row('alpha', dates[0])], [dates[0], dates[1]], 'alpha');

  assert.equal(series[1].requests, null);
  assert.equal(series[1].errors, null);
  assert.equal(series[1].errorRate, null);
  assert.equal(series[1].p95, null);
  assert.equal(series[1].cost, null);
});
