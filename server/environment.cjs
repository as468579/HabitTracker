const fs = require("node:fs");
const devRoot = "/srv/habittracker-dev";
const database = devRoot + "/data/habittracker.sqlite";
const url = "https://habit-tracker-dev.jrstudio-sw.com";

function checkEnvironment(env, port, devLaunch) {
  const dev = env.APP_ENV === "dev";
  if (
    dev !== devLaunch ||
    (env.APP_ENV && !["dev", "prod"].includes(env.APP_ENV))
  )
    throw Error("Wrong service environment");
  if (!dev) {
    if (
      port === 3189 ||
      env.PUBLIC_URL === url ||
      env.DATABASE_PATH?.startsWith(devRoot + "/")
    )
      throw Error("Dev settings in production");
    return;
  }
  if (
    port !== 3189 ||
    env.PORT !== "3189" ||
    env.PUBLIC_URL !== url ||
    env.DATABASE_PATH !== database ||
    env.DATA_OWNER_ID !== "habittracker-dev" ||
    !/^[a-f0-9]{64}$/.test(env.PROD_AUDIENCE || "") ||
    (env.ACCESS_AUDIENCE &&
      (!/^[a-f0-9]{64}$/.test(env.ACCESS_AUDIENCE) ||
        env.ACCESS_AUDIENCE === env.PROD_AUDIENCE)) ||
    env.HERMES_API_URL !== "http://127.0.0.1:8642"
  )
    throw Error("Unsafe Dev configuration");
}

function checkDevStorage() {
  if (fs.realpathSync(devRoot + "/data") !== devRoot + "/data")
    throw Error("Invalid Dev storage");
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const info = fs.lstatSync(database + suffix, { throwIfNoEntry: false });
    if (info && (!info.isFile() || info.nlink !== 1))
      throw Error("Invalid Dev database file");
  }
}

function devAsset(file, text) {
  if (file.endsWith(".webmanifest")) {
    const manifest = JSON.parse(text);
    return JSON.stringify({
      ...manifest,
      id: "/dev",
      name: "HabitTracker DEV",
      short_name: "HT DEV",
    });
  }
  if (file.endsWith("sw.js"))
    return text.replaceAll("slowday-shell-", "habittracker-dev-shell-");
  return text
    .replaceAll("HabitTracker", "HabitTracker DEV")
    .replace("<html ", '<html data-environment="dev" ');
}
module.exports = { checkEnvironment, checkDevStorage, devAsset };
