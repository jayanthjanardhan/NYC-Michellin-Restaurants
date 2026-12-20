# Refactor: number the database migrations

## What's wrong

`store._migrate` brings an older database up to date by inspecting it: it adds `reads.check_at` if the column is missing. That worked for one change. But every future change would add another "if this column or table is missing" probe, and there's no record of which changes a database has had.

## What should happen

- Migrations become an ordered list, `store.MIGRATIONS`: one function per change to an existing database, oldest first. Today that's just the `check_at` one.
- A database's version is SQLite's `PRAGMA user_version`: the number of migrations it has had.
  - Opening a database runs only the migrations it hasn't had, then records the new version.
  - A new database ends at the latest version.
- Databases already in use keep working:
  - one from before `check_at` is migrated, its old Reads getting their own time as `check_at`, as today;
  - one the current code already migrated (it has `check_at`, but version 0) is just numbered.
- A database whose version is newer than this app knows is refused with an error saying so, instead of being used.
- No other behaviour changes.
