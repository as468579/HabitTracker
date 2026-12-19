/* global __dirname */
const http = require("node:http");
const { Buffer } = require("node:buffer");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createAccessVerifier } = require("./access-auth.cjs");
const { openRecords } = require("./sqlite-records.cjs");
const hermes = require("./hermes.cjs");
const {
  checkEnvironment,
  checkDevStorage,
  devAsset,
} = require("./environment.cjs");

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".css": "text/css",
};
function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, private",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}
async function start({
  env = process.env,
  port = Number(env.PORT || 3187),
  accessOptions,
  apiHandler,
  hermesOptions,
  devLaunch = false,
} = {}) {
  checkEnvironment(env, port, devLaunch);
  if (devLaunch) checkDevStorage();
  const origin = new URL(
    env.PUBLIC_URL || "https://habit-tracker.jrstudio-sw.com",
  );
  if (
    origin.protocol !== "https:" ||
    origin.pathname !== "/" ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash
  )
    throw new Error("Invalid PUBLIC_URL");
  const root = path.resolve(__dirname, "..", "dist/client");
  const db = openRecords(
    env.DATABASE_PATH || path.resolve(__dirname, "../data/habittracker.sqlite"),
    path.resolve(__dirname, "../drizzle/0000_account_records.sql"),
  );
  const auth = createAccessVerifier(env, accessOptions);
  const recordsApi =
    apiHandler ??
    (
      await import(
        pathToFileURL(path.resolve(__dirname, "../dist/server/records-api.js"))
          .href
      )
    ).recordsApi;
  const inFlight = new Set();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin);
      if (url.pathname === "/health" && req.method === "GET")
        return json(res, 200, {
          status: "ok",
          authenticationConfigured: auth.ready,
        });
      if (req.headers.host !== origin.host || url.origin !== origin.origin)
        return json(res, 403, { error: "Forbidden host" });
      const identity = await auth.authenticate(
        req.headers["cf-access-jwt-assertion"],
      );
      if (!identity)
        return json(res, 401, { error: "請先透過 Cloudflare Access 登入" });
      if (url.pathname.startsWith("/api/records/")) {
        const chunks = [];
        let length = 0;
        for await (const chunk of req) {
          length += chunk.length;
          if (length > 1_000_000) return json(res, 413, { error: "資料過大" });
          chunks.push(chunk);
        }
        const headers = new Headers();
        for (const key of ["origin", "content-type"])
          if (req.headers[key]) headers.set(key, req.headers[key]);
        // Never trust an identity supplied by a browser or reverse proxy header.
        headers.set("oai-authenticated-user-id", identity.userId);
        const response = await recordsApi(
          new Request(url, {
            method: req.method,
            headers,
            ...(!["GET", "HEAD"].includes(req.method)
              ? { body: Buffer.concat(chunks) }
              : {}),
          }),
          db,
        );
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(await response.text());
        return;
      }
      if (url.pathname === "/api/expenses/status" && req.method === "GET")
        return json(res, 200, {
          configured: await hermes.status({ env, ...hermesOptions }),
          provider: "hermes",
        });
      if (url.pathname === "/api/expenses/chat") {
        if (req.method !== "POST")
          return json(res, 405, { error: "Method not allowed" });
        if (req.headers.origin !== origin.origin)
          return json(res, 403, { error: "Forbidden origin" });
        if (
          !req.headers["content-type"]
            ?.toLowerCase()
            .startsWith("application/json")
        )
          return json(res, 415, { error: "Expected JSON" });
        if (inFlight.size >= (devLaunch ? 1 : 2))
          return json(res, 429, { error: "正在處理其他訊息，請稍後重試。" });
        let lock,
          acquired = false;
        try {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 32000) return json(res, 413, { error: "訊息太長。" });
            chunks.push(chunk);
          }
          let body;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            return json(res, 400, { error: "Invalid JSON" });
          }
          if (
            typeof body?.requestId !== "string" ||
            !/^[a-zA-Z0-9-]{8,100}$/.test(body.requestId)
          )
            return json(res, 400, { error: "訊息識別碼不正確。" });
          lock = `${identity.userId}:${body.requestId}`;
          if (inFlight.has(lock))
            return json(res, 409, { error: "此訊息正在處理中。" });
          if (inFlight.size >= (devLaunch ? 1 : 2))
            return json(res, 429, { error: "正在處理其他訊息，請稍後重試。" });
          inFlight.add(lock);
          acquired = true;
          const record = db.sqlite
            .prepare(
              "SELECT data FROM account_records WHERE user_id=? AND kind='expenses'",
            )
            .get(identity.userId);
          const stored = record ? JSON.parse(record.data) : null;
          const index =
            stored?.messages?.findIndex(
              (m) => m.role === "user" && m.requestId === body.requestId,
            ) ?? -1;
          if (index < 0 || stored.messages[index].text !== body.message)
            return json(res, 400, { error: "請先儲存對應的聊天訊息。" });
          body.today = stored.messages[index].localDate ?? body.today;
          body.history = stored.messages
            .slice(0, index)
            .filter((m) => m.state !== "waiting" && m.state !== "failed")
            .slice(-12)
            .map((m) => ({ role: m.role, text: m.text }));
          return json(
            res,
            200,
            await hermes.interpretExpense(body, {
              env,
              ...hermesOptions,
              userId: identity.userId,
            }),
          );
        } catch (error) {
          return json(res, error.status || 502, {
            error: error.status
              ? error.message
              : "Hermes 暫時無法處理，尚未記帳。",
          });
        } finally {
          if (acquired) inFlight.delete(lock);
        }
      }
      if (url.pathname.startsWith("/api/"))
        return json(res, 503, { error: "Hermes 尚未連線" });
      if (!["GET", "HEAD"].includes(req.method))
        return json(res, 405, { error: "Method not allowed" });
      let file = path.resolve(root, "." + decodeURIComponent(url.pathname));
      if (file !== root && !file.startsWith(root + path.sep))
        return json(res, 403, { error: "Forbidden path" });
      if (fs.existsSync(file) && fs.statSync(file).isDirectory())
        file = path.join(file, "index.html");
      if (!fs.existsSync(file) || !fs.statSync(file).isFile())
        return json(res, 404, { error: "Not found" });
      res.writeHead(200, {
        "Content-Type": types[path.extname(file)] || "application/octet-stream",
        "Cache-Control":
          file.endsWith(".html") || file.endsWith("sw.js")
            ? "no-cache, private"
            : "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      });
      if (req.method === "HEAD") res.end();
      else if (devLaunch && /(?:\.html|\.webmanifest|\/sw\.js)$/.test(file))
        res.end(devAsset(file, fs.readFileSync(file, "utf8")));
      else fs.createReadStream(file).pipe(res);
    } catch {
      if (!res.headersSent) json(res, 500, { error: "伺服器暫時無法處理請求" });
      else res.end();
    }
  });
  server.requestTimeout = 90_000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    server,
    db,
    close: () =>
      new Promise((resolve) =>
        server.close(() => {
          db.sqlite.close();
          resolve();
        }),
      ),
  };
}
if (require.main === module) {
  start({ devLaunch: process.argv.includes("--dev") })
    .then(({ close }) => {
      console.log("HabitTracker Ubuntu backend listening on loopback");
      for (const signal of ["SIGINT", "SIGTERM"])
        process.on(signal, () => {
          void close().then(() => process.exit(0));
        });
    })
    .catch(() => {
      console.error(
        "HabitTracker failed to start; check deployment configuration",
      );
      process.exitCode = 1;
    });
}
module.exports = { start };
