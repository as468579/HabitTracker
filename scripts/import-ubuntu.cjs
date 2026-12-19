/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { openRecords } = require("../server/sqlite-records.cjs");
async function main() {
  const input = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  if (!Array.isArray(input.rows) || input.rows.length > 2)
    throw new Error("Expected one owner's task/expense export");
  const ownerIds = new Set(input.rows.map((row) => row.user_id));
  if (ownerIds.size !== 1) throw new Error("One original owner ID is required");
  const ownerId = [...ownerIds][0];
  if (typeof ownerId !== "string" || !/^[\w:@.-]{1,200}$/.test(ownerId))
    throw new Error("Invalid owner identity");
  const root = path.resolve(__dirname, "..");
  const { readStore } = await import(
    pathToFileURL(path.join(root, "dist/server/domain.js")).href
  );
  const { readExpenseStore } = await import(
    pathToFileURL(path.join(root, "dist/server/expenses.js")).href
  );
  const kinds = new Set();
  for (const row of input.rows) {
    if (
      !["tasks", "expenses"].includes(row.kind) ||
      kinds.has(row.kind) ||
      !Number.isSafeInteger(row.revision) ||
      row.revision < 0 ||
      typeof row.data !== "string"
    )
      throw new Error("Invalid record export");
    (row.kind === "tasks" ? readStore : readExpenseStore)(row.data);
    kinds.add(row.kind);
  }
  const db = openRecords(
    process.env.DATABASE_PATH,
    path.join(root, "drizzle/0000_account_records.sql"),
  );
  try {
    if (
      db.sqlite.prepare("SELECT count(*) AS count FROM account_records").get()
        .count !== 0
    )
      throw new Error("Destination is not empty; import refused");
    db.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const insert = db.sqlite.prepare(
        "INSERT INTO account_records (user_id,kind,revision,data) VALUES (?,?,?,?)",
      );
      for (const row of input.rows)
        insert.run(row.user_id, row.kind, row.revision, row.data);
      db.sqlite.exec("COMMIT");
    } catch (error) {
      db.sqlite.exec("ROLLBACK");
      throw error;
    }
    if (process.env.OWNER_ID_FILE)
      fs.writeFileSync(process.env.OWNER_ID_FILE, ownerId, {
        mode: 0o600,
        flag: "wx",
      });
    console.log(
      `Imported ${input.rows.length} validated records; revisions preserved`,
    );
  } finally {
    db.sqlite.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
