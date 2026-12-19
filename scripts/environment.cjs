const fs = require("node:fs");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const [action, value, confirmation, ...extra] = process.argv.slice(2);
const hash = /^[a-f0-9]{64}$/;
const host = "web-app-ubuntu-24";
const options = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const prod = ["promote", "rollback"].includes(action);
const run = (cmd, args, input) =>
  execFileSync(cmd, args, {
    stdio: [input ? "pipe" : "inherit", "inherit", "inherit"],
    input,
    windowsHide: true,
  });
const remote = (...args) =>
  run(
    "ssh",
    [
      ...options,
      host,
      ...(prod ? [] : ["sudo", "-n"]),
      "python3",
      "-",
      ...args,
    ],
    fs.readFileSync("deploy/ubuntu/manage.py"),
  );
if (
  extra.length ||
  (prod && (!hash.test(value) || confirmation !== "--confirm-prod"))
)
  throw Error("Specify accepted SHA-256 and --confirm-prod");
if (prod) {
  remote(action, value, confirmation);
} else if (action === "access" && hash.test(value) && !confirmation) {
  remote(action, value);
} else if (action === "reset" && value === "--confirm-dev" && !confirmation) {
  remote(action, value);
} else if (value || confirmation) {
  throw Error("Unexpected arguments");
} else if (action === "deploy") {
  const node = (...args) => run(process.execPath, args);
  node("node_modules/eslint/bin/eslint.js", ".");
  node("node_modules/typescript/bin/tsc", "--noEmit");
  node(...require("../package.json").scripts.test.split(" ").slice(1));
  node("scripts/build-web.cjs");
  node("scripts/package-ubuntu.cjs");
  const archive = "artifacts/HabitTracker-ubuntu.tar.gz";
  const sha = crypto
    .createHash("sha256")
    .update(fs.readFileSync(archive))
    .digest("hex");
  const unit = "deploy/ubuntu/habittracker-dev.service";
  const unitHash = crypto
    .createHash("sha256")
    .update(fs.readFileSync(unit))
    .digest("hex");
  run("scp", [...options, archive, host + ":habit-dev-" + sha + ".tgz"]);
  run("scp", [...options, unit, host + ":habit-dev-" + unitHash + ".service"]);
  remote(action, sha, unitHash);
} else if (["start", "stop", "status", "seed"].includes(action)) {
  remote(action);
} else throw Error("Invalid action or missing arguments");
