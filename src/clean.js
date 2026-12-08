'use strict';

const { isDeepStrictEqual } = require('node:util');

/**
 * Normalize and validate service usage records without changing the input.
 * Numeric strings are converted to numbers and reported. Invalid numeric
 * values are reported and replaced with null. Malformed dates and service
 * names are reported and dropped. Expected dates cover the observed range.
 */
function clean(records) {
  if (!Array.isArray(records)) {
    throw new TypeError('clean(records) expects an array');
  }

  const issues = [];
  const candidates = [];
  const numericFields = ['requests', 'errors', 'p95_ms', 'cost_usd'];

  function addIssue(type, details = {}) {
    issues.push({ type, ...details });
  }

  records.forEach((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      addIssue('invalid_record', { index, message: 'Record must be an object.' });
      return;
    }

    const originalService = record.service;
    if (typeof originalService !== 'string' || originalService.trim() === '') {
      addIssue('invalid_record', {
        index,
        date: record.date,
        message: 'Service must be a non-empty string.'
      });
      return;
    }

    const service = originalService.trim().toLowerCase();
    if (service !== originalService) {
      addIssue('service_normalized', {
        index,
        date: record.date,
        original: originalService,
        service,
        message: `Service name normalized to "${service}".`
      });
    }

    if (typeof record.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.date)) {
      addIssue('date_format', {
        index,
        date: record.date,
        service,
        message: 'Date is not in YYYY-MM-DD format.'
      });
      return;
    }

    candidates.push({
      index,
      originalService,
      canonicalService: originalService === service,
      row: { ...record, service }
    });
  });

  const selected = new Map();
  for (const candidate of candidates) {
    const { row, index, canonicalService } = candidate;
    const key = `${row.date}\u0000${row.service}`;
    const previous = selected.get(key);
    if (!previous) {
      selected.set(key, candidate);
      continue;
    }

    const identical = isDeepStrictEqual(row, previous.row);
    if (identical) {
      addIssue('duplicate_identical', {
        date: row.date,
        service: row.service,
        keptIndex: previous.index,
        droppedIndex: index,
        kept: { ...previous.row, originalService: previous.originalService },
        dropped: { ...row, originalService: candidate.originalService },
        message: 'Identical duplicate; kept the first row.'
      });
      continue;
    }

    const candidateWins = canonicalService && !previous.canonicalService;
    const kept = candidateWins ? candidate : previous;
    const dropped = candidateWins ? previous : candidate;
    selected.set(key, kept);
    addIssue('duplicate_conflicting', {
      date: row.date,
      service: row.service,
      keptIndex: kept.index,
      droppedIndex: dropped.index,
      kept: { ...kept.row, originalService: kept.originalService },
      dropped: { ...dropped.row, originalService: dropped.originalService },
      message: 'Conflicting duplicate; applied canonical service-name preference and kept the first on a tie.'
    });
  }

  const rows = [];
  for (const { index, row } of selected.values()) {
    for (const field of numericFields) {
      const value = row[field];
      if (field === 'p95_ms' && value == null) {
        row[field] = null;
        addIssue('missing_p95', {
          index,
          date: row.date,
          service: row.service,
          message: 'p95 latency is missing; it will be omitted from latency averages and charts.'
        });
        continue;
      }

      if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) {
          row[field] = parsed;
          addIssue('numeric_string', {
            index,
            date: row.date,
            service: row.service,
            field,
            original: value,
            message: `${field} was converted from a string to a number.`
          });
          continue;
        }
      }

      if (typeof value !== 'number' || !Number.isFinite(value)) {
        row[field] = null;
        addIssue('invalid_number', {
          index,
          date: row.date,
          service: row.service,
          field,
          original: value,
          message: `${field} must be a finite number.`
        });
      }
    }

    if (typeof row.requests === 'number' && row.requests === 0) {
      addIssue('zero_requests', {
        index,
        date: row.date,
        service: row.service,
        message: 'Requests are zero; error rate must be treated as unavailable.'
      });
    }

    if (typeof row.requests === 'number' && typeof row.errors === 'number' && row.errors > row.requests) {
      row.excludeFromErrorRate = true;
      addIssue('errors_exceed_requests', {
        index,
        date: row.date,
        service: row.service,
        requests: row.requests,
        errors: row.errors,
        message: 'Errors exceed requests.'
      });
    }

    if (typeof row.cost_usd === 'number' && row.cost_usd < 0) {
      addIssue('negative_cost', {
        index,
        date: row.date,
        service: row.service,
        cost_usd: row.cost_usd,
        message: 'Negative cost excluded from cost totals.'
      });
      row.cost_usd = null;
    }

    rows.push(row);
  }

  const observedDates = candidates.map(({ row }) => row.date).sort();
  const expectedDates = [];
  if (observedDates.length > 0) {
    const date = new Date(`${observedDates[0]}T00:00:00.000Z`);
    const lastDate = new Date(`${observedDates[observedDates.length - 1]}T00:00:00.000Z`);
    for (; date <= lastDate; date.setUTCDate(date.getUTCDate() + 1)) {
      expectedDates.push(date.toISOString().slice(0, 10));
    }
  }

  const presentDays = new Set(rows.map(row => `${row.service}\u0000${row.date}`));
  const services = [...new Set(rows.map(row => row.service))];
  const missingDaysByDate = new Map();
  for (const service of services) {
    for (const date of expectedDates) {
      if (!presentDays.has(`${service}\u0000${date}`)) {
        if (!missingDaysByDate.has(date)) missingDaysByDate.set(date, []);
        missingDaysByDate.get(date).push(service);
        addIssue('missing_day', {
          service,
          date,
          message: `No usage record for ${service} on ${date}.`
        });
      }
    }
  }

  for (const issue of issues) {
    if (issue.type !== 'duplicate_conflicting') continue;
    const missingServices = missingDaysByDate.get(issue.date) || [];
    issue.note = "Dropped row's values don't match this service; check whether it belongs to a service with a missing day on the same date.";
    if (missingServices.length > 0) {
      issue.note += ` It may possibly belong to ${missingServices.join(', ')}.`;
    }
  }

  return { rows, issues, expectedDates };
}

module.exports = { clean };
