"use strict";

const http = require("node:http");
const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { mkdir, readFile, rename, rm, writeFile } = require("node:fs/promises");
const { homedir } = require("node:os");
const { dirname, join } = require("node:path");
const { promisify } = require("node:util");

const deriveKey = promisify(scrypt);
const port = Number(process.env.EXTORTED_PORT || 8000);
const accountPath = process.env.EXTORTED_ACCOUNTS_FILE ||
  join(process.env.LOCALAPPDATA || homedir(), "Extorted", "accounts.json");
const sessionLifetime = 12 * 60 * 60 * 1000;
const accounts = new Map();
const sessions = new Map();
let accountWrites = Promise.resolve();
let attempts = 0;
let attemptWindow = 0;

const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
]);

const checkoutAddresses = {
  LTC: "LZPj3SGiq1aDTb87J3nZt8F5J3LqJdepcy",
  SOL: "HfRnVz5Y63KkVVhhTYVXVfgWiG3fcoubEQQCMXyDsPkY",
  USDT: "0x62F1b1E0fC62ec04054260580D8E908A04C5e0cA",
  BTC: "bc1qlplrkz2qcegkn3v3tfqmtrhpgkuzmdnp4e327r",
};

function json(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 4096) throw new Error("Request too large");
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request");
  return body;
}

function saveAccount(account) {
  const write = accountWrites.then(async () => {
    if (accounts.has(account.username)) return false;
    const next = [...accounts.values(), account];
    const temp = `${accountPath}.${randomBytes(8).toString("hex")}.tmp`;
    try {
      await mkdir(dirname(accountPath), { recursive: true });
      await writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      await rename(temp, accountPath);
    } finally {
      await rm(temp, { force: true }).catch(() => {});
    }
    accounts.set(account.username, account);
    return true;
  });
  accountWrites = write.catch(() => {});
  return write;
}

function cookieToken(request) {
  return request.headers.cookie?.match(/(?:^|;\s*)extorted_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function currentAccount(request) {
  const token = cookieToken(request);
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expires <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return accounts.get(session.username) || null;
}

function accountProfile({ username, name, joined }) {
  return { username, name, joined };
}

function sessionCookie(token, maxAge) {
  return `extorted_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

async function handleAuth(request, response, endpoint, origin) {
  if (request.method === "GET" && endpoint === "/api/session") {
    const account = currentAccount(request);
    return json(response, 200, { account: account ? accountProfile(account) : null });
  }

  if (request.method !== "POST" || request.headers.origin !== origin ||
      request.headers["content-type"]?.split(";")[0] !== "application/json") {
    return json(response, 403, { error: "Open Extorted on localhost to continue." });
  }

  if (endpoint === "/api/logout") {
    sessions.delete(cookieToken(request));
    response.setHeader("Set-Cookie", sessionCookie("", 0));
    return json(response, 200, { account: null });
  }

  const now = Date.now();
  if (now >= attemptWindow) {
    attempts = 0;
    attemptWindow = now + 60_000;
    for (const [token, session] of sessions) {
      if (session.expires <= now) sessions.delete(token);
    }
  }
  if (++attempts > 12) return json(response, 429, { error: "Too many attempts. Try again in a minute." });

  let body;
  try {
    body = await readBody(request);
  } catch {
    return json(response, 400, { error: "Invalid account request." });
  }

  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^[a-z0-9_][a-z0-9._]{2,23}$/.test(username) || password.length < 8 || password.length > 128) {
    return json(response, 400, { error: "Use a valid username and a password of 8–128 characters." });
  }

  let account = accounts.get(username);
  if (endpoint === "/api/signup") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length > 40) return json(response, 400, { error: "Display names can have up to 40 characters." });
    if (username === "alex.morgan" || account) return json(response, 409, { error: "That username is taken." });
    const salt = randomBytes(16).toString("hex");
    const hash = (await deriveKey(password, salt, 64)).toString("hex");
    account = { username, name: name || username, joined: new Date().toISOString().slice(0, 10), salt, hash };
    if (!await saveAccount(account)) return json(response, 409, { error: "That username is taken." });
  } else {
    const hash = await deriveKey(password, account?.salt || "extorted-missing-account", 64);
    if (!account || !timingSafeEqual(hash, Buffer.from(account.hash, "hex"))) {
      return json(response, 401, { error: "Incorrect username or password." });
    }
  }

  sessions.delete(cookieToken(request));
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { username, expires: Date.now() + sessionLifetime });
  response.setHeader("Set-Cookie", sessionCookie(token, sessionLifetime / 1000));
  return json(response, 200, { account: accountProfile(account) });
}

async function serve(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Frame-Options", "DENY");
  const host = request.headers.host;
  if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) {
    return json(response, 400, { error: "Use the localhost address." });
  }

  const origin = `http://${host}`;
  const { pathname } = new URL(request.url, origin);
  if (pathname === "/api/checkout") {
    if (request.method !== "GET") return json(response, 405, { error: "Method not allowed." });
    if (!currentAccount(request)) return json(response, 401, { error: "Log in to purchase a plan." });
    return json(response, 200, { addresses: checkoutAddresses });
  }
  if (["/api/session", "/api/login", "/api/signup", "/api/logout"].includes(pathname)) {
    if (pathname === "/api/session" && request.method !== "GET") {
      return json(response, 405, { error: "Method not allowed." });
    }
    return handleAuth(request, response, pathname, origin);
  }

  const asset = assets.get(pathname);
  if (!asset || !["GET", "HEAD"].includes(request.method)) return json(response, 404, { error: "Page not found." });
  const [filename, contentType] = asset;
  const content = await readFile(join(__dirname, filename));
  response.writeHead(200, { "Content-Type": contentType, "Content-Length": content.length });
  response.end(request.method === "HEAD" ? undefined : content);
}

async function start() {
  try {
    const stored = JSON.parse(await readFile(accountPath, "utf8"));
    for (const account of stored) accounts.set(account.username, account);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const server = http.createServer({ requestTimeout: 15_000 }, (request, response) => {
    serve(request, response).catch((error) => {
      console.error(error.message);
      if (!response.headersSent) json(response, 500, { error: "The local server could not complete the request." });
      else response.end();
    });
  });
  server.listen(port, "127.0.0.1", () => console.log(`Extorted running at http://localhost:${port}/`));
}

start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
