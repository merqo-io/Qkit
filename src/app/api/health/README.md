# health

## Purpose

Uptime probe for monitors and the CI smoke gate: `GET /api/health` answers 200
with `{ status: 'ok', timestamp }` and reads no database, session or
configuration.

## Parent

[api](../README.md)
