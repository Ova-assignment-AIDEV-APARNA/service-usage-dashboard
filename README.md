# Service usage dashboard

## Run it

```sh
npm install && npm start
```

Open [http://localhost:3000](http://localhost:3000) once the server starts. You’ll need Node 18 or newer. To run the tests, use `npm test`.

## What the page shows and why

- **Needs attention** calls out services whose error rate or p95 latency rose more than 1.5 times compared with the previous seven days. It’s a quick way to spot possible regressions.
- **Error rate** shows the weighted rate for the latest seven days and how it changed from the previous week. Use it to check whether reliability is getting better or worse.
- **Cost per day** compares average daily cost across the same two periods. This makes the comparison fair when a service is missing a day.
- **Trend chart** shows daily error rate and, when you select one service, its p95 latency. It can help pinpoint when a change started.
- **Ranked table** puts services with the biggest metric changes first, so you can decide what to investigate next.

## Data issues found and handling

- There are two identical `payments-api` rows for October 12. I kept one and recorded the duplicate.
- On October 19, a conflicting `Payments-API` row has 588k requests and a 46 ms p95, which match `web-gateway`. Since `web-gateway` is missing that day, I excluded and flagged the row as a possible match instead of guessing where it belongs.
- A missing service day appears as a gap in the chart, not as zero usage.
- The two missing p95 values stay null, so they don’t affect latency calculations.
- The negative `search` cost on October 9 is excluded from cost totals.

## Metric decisions

Error rate is calculated as total errors divided by total requests, rather than averaging the services’ individual rates. Cost changes use average cost per day with data; otherwise, the missing `web-gateway` day would make its cost change look like 23% instead of 5%. I don’t combine p95 values across services because their latency ranges are very different. For the all-services trend, totals are null whenever any service is missing that day.

## Project structure

- `src/clean.js` — cleans the input rows and records data quality issues.
- `src/metrics.js` — calculates the summaries, alerts, chart data, and rankings.
- `src/server.js` — serves the dashboard and its API.
- `public/index.html` — contains the dashboard page and chart.
- `data/service-usage.json` — the sample usage data.
- `test/clean.test.js` — tests the cleaner with small sample rows.
- `test/metrics.test.js` — tests the metrics with small sample rows.
- `package.json` — lists the project scripts and dependencies.

## How I checked it

I started by profiling the input and comparing row counts for each service. I checked that each API endpoint responded, then ran all 11 unit tests. I also removed a handling rule temporarily and confirmed its test caught the change.

## What I'd change with more time

I’d add a repeatable import and profiling step, so new data can be checked without doing it by hand.
