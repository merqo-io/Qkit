# statement

## Purpose

The CSV behind the History "Download statement" button.

## Contents

- `route.ts`: `GET` returns a per-order CSV (`text/csv`, not cached) for the
  History filters in the query string. It parses them with
  `parseHistoryFilters` and reads through `loadStatement`, so it sees the
  orders the list shows, under the vendor's RLS session and plan floor, except
  the abandoned checkouts the Cancelled list also shows. Without a session or
  finished onboarding it answers 401 (no redirect), so the client never saves a
  login page as a CSV. The last two columns are Booth and Discount (SGD).

## Connectivity

Called by `DownloadButton` in `../history-controls.tsx`.

## Parent

[completed](../README.md)
