const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");

function openRecords(filename, migration) {
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const sqlite = new DatabaseSync(filename);
  sqlite.exec(
    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;",
  );
  if (
    !sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='account_records'",
      )
      .get()
  )
    sqlite.exec(fs.readFileSync(migration, "utf8"));
  fs.chmodSync(filename, 0o600);
  return {
    sqlite,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              return sqlite.prepare(sql).get(...values) ?? null;
            },
            async run() {
              return {
                meta: {
                  changes: Number(sqlite.prepare(sql).run(...values).changes),
                },
              };
            },
          };
        },
      };
    },
  };
}
module.exports = { openRecords };
