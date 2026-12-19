/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const artifacts = path.join(root, "artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const stage = fs.mkdtempSync(path.join(artifacts, "ubuntu-release-"));
for (const name of ["dist/client", "dist/server", "drizzle", "deploy/ubuntu"])
  fs.cpSync(path.join(root, name), path.join(stage, name), { recursive: true });
for (const name of [
  "server/ubuntu.cjs",
  "server/environment.cjs",
  "server/hermes.cjs",
  "server/access-auth.cjs",
  "server/sqlite-records.cjs",
  "scripts/import-ubuntu.cjs",
]) {
  fs.mkdirSync(path.dirname(path.join(stage, name)), { recursive: true });
  fs.copyFileSync(path.join(root, name), path.join(stage, name));
}
fs.writeFileSync(
  path.join(stage, "package.json"),
  JSON.stringify({
    name: "habittracker-ubuntu",
    private: true,
    version: "1.0.0",
  }),
);
const archive = path.join(artifacts, "HabitTracker-ubuntu.tar.gz");
const result = spawnSync("tar", ["-czf", archive, "-C", stage, "."], {
  stdio: "inherit",
});
if (result.status !== 0) throw new Error("Ubuntu packaging failed");
console.log(archive);
