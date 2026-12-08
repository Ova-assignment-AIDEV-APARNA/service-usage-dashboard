'use strict';

const WINDOW_DAYS = 7;

function getWindows(expectedDates) {
  if (!Array.isArray(expectedDates)) {
    throw new TypeError('expectedDates must be an array');
  }

  const current = expectedDates.slice(-WINDOW_DAYS);
  const previous = expectedDates.slice(-WINDOW_DAYS * 2, -WINDOW_DAYS);
  return { current: new Set(current), previous: new Set(previous) };
}

function ratio(current, previous) {
  if (current == null || previous == null || previous === 0) return null;
  return current / previous;
}

function aggregate(rows) {
  let requests = 0;
  let errors = 0;
  let hasRequests = false;
  let hasErrors = false;
  let p95Total = 0;
  let p95Count = 0;
  let cost = 0;
  let costCount = 0;
  const daysWithData = new Set(rows.map(row => row.date));

  for (const row of rows) {
    if (!row.excludeFromErrorRate) {
      if (typeof row.requests === 'number' && Number.isFinite(row.requests)) {
        requests += row.requests;
        hasRequests = true;
      }
      if (typeof row.errors === 'number' && Number.isFinite(row.errors)) {
        errors += row.errors;
        hasErrors = true;
      }
    }

    if (typeof row.p95_ms === 'number' && Number.isFinite(row.p95_ms)) {
      p95Total += row.p95_ms;
      p95Count += 1;
    }
    if (typeof row.cost_usd === 'number' && Number.isFinite(row.cost_usd)) {
      cost += row.cost_usd;
      costCount += 1;
    }
  }

  const errorRate = hasRequests && requests !== 0 && hasErrors ? errors / requests : null;
  return {
    errorRate,
    averageP95: p95Count ? p95Total / p95Count : null,
    cost: costCount && daysWithData.size ? cost / daysWithData.size : null,
    daysWithData: daysWithData.size
  };
}

function selectWindow(rows, dates, service) {
  return rows.filter(row => dates.has(row.date) && (service == null || row.service === service));
}

function summary(rows, expectedDates, service) {
  const windows = getWindows(expectedDates);
  const current = aggregate(selectWindow(rows, windows.current, service));
  const previous = aggregate(selectWindow(rows, windows.previous, service));

  if (service == null) {
    function sumServiceDailyCost(dates) {
      const filtered = selectWindow(rows, dates);
      const services = new Set(filtered.map(row => row.service));
      let total = 0;
      let hasCost = false;

      for (const serviceName of services) {
        const serviceMetrics = aggregate(filtered.filter(row => row.service === serviceName));
        if (serviceMetrics.cost !== null) {
          total += serviceMetrics.cost;
          hasCost = true;
        }
      }
      return hasCost ? total : null;
    }

    current.cost = sumServiceDailyCost(windows.current);
    previous.cost = sumServiceDailyCost(windows.previous);
  }

  const result = {
    current: {
      errorRate: current.errorRate,
      cost: current.cost,
      daysWithData: current.daysWithData
    },
    previous: {
      errorRate: previous.errorRate,
      cost: previous.cost,
      daysWithData: previous.daysWithData
    },
    change: {
      errorRate: ratio(current.errorRate, previous.errorRate),
      cost: ratio(current.cost, previous.cost)
    }
  };

  if (service != null) {
    result.current.averageP95 = current.averageP95;
    result.previous.averageP95 = previous.averageP95;
    result.change.averageP95 = ratio(current.averageP95, previous.averageP95);
  }
  return result;
}

function needsAttention(rows, expectedDates) {
  const windows = getWindows(expectedDates);
  const services = [...new Set(rows.map(row => row.service))].sort();
  const results = [];

  for (const service of services) {
    const previous = aggregate(selectWindow(rows, windows.previous, service));
    const current = aggregate(selectWindow(rows, windows.current, service));

    for (const [metric, previousValue, currentValue] of [
      ['errorRate', previous.errorRate, current.errorRate],
      ['averageP95', previous.averageP95, current.averageP95]
    ]) {
      const changeRatio = ratio(currentValue, previousValue);
      if (changeRatio !== null && changeRatio > 1.5) {
        results.push({
          service,
          metric,
          previous: previousValue,
          current: currentValue,
          ratio: changeRatio
        });
      }
    }
  }

  return results.sort((a, b) => b.ratio - a.ratio || a.service.localeCompare(b.service));
}

function dailySeries(rows, expectedDates, service) {
  if (!Array.isArray(expectedDates)) {
    throw new TypeError('expectedDates must be an array');
  }

  const services = service == null ? [...new Set(rows.map(row => row.service))] : [];
  return expectedDates.map(date => {
    const incomplete = service == null && services.some(name => !rows.some(row => row.date === date && row.service === name));
    const matching = rows.filter(row => row.date === date && (service === undefined || row.service === service));
    if (incomplete) {
      return { date, requests: null, errors: null, errorRate: null, p95: null, cost: null, incomplete: true };
    }
    if (matching.length === 0) {
      return { date, requests: null, errors: null, errorRate: null, p95: null, cost: null, incomplete: true };
    }

    let requests = 0;
    let errors = 0;
    let hasRequests = false;
    let hasErrors = false;
    let rateRequests = 0;
    let rateErrors = 0;
    let hasRateRequests = false;
    let hasRateErrors = false;
    let p95Total = 0;
    let p95Count = 0;
    let costTotal = 0;
    let costCount = 0;

    for (const row of matching) {
      if (typeof row.requests === 'number' && Number.isFinite(row.requests)) {
        requests += row.requests;
        hasRequests = true;
        if (!row.excludeFromErrorRate) {
          rateRequests += row.requests;
          hasRateRequests = true;
        }
      }
      if (typeof row.errors === 'number' && Number.isFinite(row.errors)) {
        errors += row.errors;
        hasErrors = true;
        if (!row.excludeFromErrorRate) {
          rateErrors += row.errors;
          hasRateErrors = true;
        }
      }
      if (typeof row.p95_ms === 'number' && Number.isFinite(row.p95_ms)) {
        p95Total += row.p95_ms;
        p95Count += 1;
      }
      if (typeof row.cost_usd === 'number' && Number.isFinite(row.cost_usd)) {
        costTotal += row.cost_usd;
        costCount += 1;
      }
    }

    return {
      date,
      requests: hasRequests ? requests : null,
      errors: hasErrors ? errors : null,
      errorRate: hasRateRequests && rateRequests !== 0 && hasRateErrors ? rateErrors / rateRequests : null,
      p95: p95Count ? p95Total / p95Count : null,
      cost: costCount ? costTotal : null,
      incomplete: false
    };
  });
}

function serviceTable(rows, expectedDates) {
  const windows = getWindows(expectedDates);
  const services = [...new Set(rows.map(row => row.service))];
  return services.map(service => {
    const current = aggregate(selectWindow(rows, windows.current, service));
    const previous = aggregate(selectWindow(rows, windows.previous, service));
    const changes = {
      errorRate: ratio(current.errorRate, previous.errorRate),
      averageP95: ratio(current.averageP95, previous.averageP95),
      cost: ratio(current.cost, previous.cost)
    };
    const ratios = Object.values(changes).filter(value => value !== null);
    const worstChange = ratios.length ? Math.max(...ratios) : null;

    return {
      service,
      errorRate: current.errorRate,
      errorRateChange: changes.errorRate,
      p95: current.averageP95,
      p95Change: changes.averageP95,
      cost: current.cost,
      costChange: changes.cost,
      daysWithData: {
        current: current.daysWithData,
        previous: previous.daysWithData
      },
      worstChange
    };
  }).sort((a, b) => {
    if (a.worstChange === null) return b.worstChange === null ? a.service.localeCompare(b.service) : 1;
    if (b.worstChange === null) return -1;
    return b.worstChange - a.worstChange || a.service.localeCompare(b.service);
  });
}

module.exports = { summary, needsAttention, dailySeries, serviceTable };
