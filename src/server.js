'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { clean } = require('./clean');
const { summary, needsAttention, dailySeries, serviceTable } = require('./metrics');

const dataPath = path.join(__dirname, '..', 'data', 'service-usage.json');
const publicPath = path.join(__dirname, '..', 'public');
const sourceRecords = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const cleaned = clean(sourceRecords);
const services = [...new Set(cleaned.rows.map(row => row.service))].sort();
const serviceSet = new Set(services);

const app = express();
app.use(express.static(publicPath));

function requestedService(req, res) {
  const service = req.query.service;
  if (service == null || service === '') return undefined;
  if (typeof service !== 'string' || !serviceSet.has(service)) {
    res.status(400).json({ error: `Unknown service: ${String(service)}.` });
    return null;
  }
  return service;
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

app.get('/api/services', (req, res) => {
  res.json(services);
});

app.get('/api/summary', (req, res) => {
  const service = requestedService(req, res);
  if (service === null) return;
  res.json(summary(cleaned.rows, cleaned.expectedDates, service));
});

app.get('/api/alerts', (req, res) => {
  res.json(needsAttention(cleaned.rows, cleaned.expectedDates));
});

app.get('/api/services/table', (req, res) => {
  res.json(serviceTable(cleaned.rows, cleaned.expectedDates));
});

app.get('/api/series', (req, res) => {
  const service = requestedService(req, res);
  if (service === null) return;

  const { from, to } = req.query;
  for (const [name, value] of [['from', from], ['to', to]]) {
    if (value != null && (typeof value !== 'string' || !isValidDate(value))) {
      res.status(400).json({ error: `Invalid ${name} date; expected a real date in YYYY-MM-DD format.` });
      return;
    }
  }
  if (from && to && from > to) {
    res.status(400).json({ error: 'Invalid date range: from must be on or before to.' });
    return;
  }

  const dates = cleaned.expectedDates.filter(date => (!from || date >= from) && (!to || date <= to));
  res.json(dailySeries(cleaned.rows, dates, service));
});

app.get('/api/data-quality', (req, res) => {
  const counts = {};
  for (const issue of cleaned.issues) {
    counts[issue.type] = (counts[issue.type] || 0) + 1;
  }
  res.json({ issues: cleaned.issues, counts });
});

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`Service usage dashboard listening on port ${port}`);
  });
}

module.exports = app;
