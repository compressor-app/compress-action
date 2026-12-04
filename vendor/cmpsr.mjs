#!/usr/bin/env node

// src/args.ts
var UsageError = class extends Error {
  hint;
  constructor(message, hint) {
    super(message);
    this.name = "UsageError";
    this.hint = hint;
  }
};
function parse(argv, spec) {
  const byName = /* @__PURE__ */ new Map();
  const byShort = /* @__PURE__ */ new Map();
  for (const flag2 of spec) {
    byName.set(flag2.name, flag2);
    for (const alias of flag2.aliases ?? []) {
      byName.set(alias, flag2);
    }
    if (flag2.short) {
      byShort.set(flag2.short, flag2);
    }
  }
  const flags = {};
  const positionals = [];
  const assign = (flag2, raw, shown) => {
    if (flag2.type === "boolean") {
      flags[flag2.name] = raw === true || raw === "true" || raw === "1" || raw === "yes";
      if (typeof raw === "string" && !["true", "false", "1", "0", "yes", "no"].includes(raw)) {
        throw new UsageError(`${shown} does not take a value`);
      }
      return;
    }
    if (typeof raw !== "string") {
      throw new UsageError(`${shown} needs a value${flag2.value ? `: ${shown} ${flag2.value}` : ""}`);
    }
    if (flag2.choices && flag2.type !== "list" && !flag2.choices.includes(raw)) {
      throw new UsageError(`${shown} must be one of: ${flag2.choices.join(", ")}`, suggestion(raw, flag2.choices));
    }
    if (flag2.type === "number") {
      const value = Number(raw);
      if (raw.trim() === "" || !Number.isFinite(value)) {
        throw new UsageError(`${shown} must be a number, got "${raw}"`);
      }
      flags[flag2.name] = value;
    } else if (flag2.type === "list") {
      const list2 = flags[flag2.name] ?? [];
      list2.push(raw);
      flags[flag2.name] = list2;
    } else {
      flags[flag2.name] = raw;
    }
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--") {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (arg === "-" || !arg.startsWith("-")) {
      positionals.push(arg);
      continue;
    }
    if (arg.startsWith("--")) {
      const equals = arg.indexOf("=");
      const name = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
      const inline = equals === -1 ? void 0 : arg.slice(equals + 1);
      let flag2 = byName.get(name);
      if (!flag2 && name.startsWith("no-")) {
        const positive = byName.get(name.slice(3));
        if (positive?.type === "boolean") {
          flags[positive.name] = false;
          continue;
        }
      }
      if (!flag2) {
        flag2 = byName.get(name.toLowerCase().replace(/_/g, "-"));
      }
      if (!flag2) {
        throw new UsageError(`Unknown option --${name}`, suggestion(name, [...byName.keys()], "--"));
      }
      if (flag2.type === "boolean") {
        assign(flag2, inline ?? true, `--${name}`);
        continue;
      }
      if (inline !== void 0) {
        assign(flag2, inline, `--${name}`);
        continue;
      }
      const next = argv[index + 1];
      if (next === void 0 || next.startsWith("-") && next !== "-" && !/^-\d/.test(next)) {
        assign(flag2, true, `--${name}`);
      } else {
        assign(flag2, next, `--${name}`);
        index++;
      }
      continue;
    }
    const letters = arg.slice(1);
    for (let position = 0; position < letters.length; position++) {
      const letter = letters[position];
      const flag2 = byShort.get(letter);
      if (!flag2) {
        throw new UsageError(`Unknown option -${letter}`);
      }
      if (flag2.type === "boolean") {
        flags[flag2.name] = true;
        continue;
      }
      const rest = letters.slice(position + 1);
      if (rest !== "") {
        assign(flag2, rest.startsWith("=") ? rest.slice(1) : rest, `-${letter}`);
      } else {
        const next = argv[index + 1];
        if (next === void 0) {
          assign(flag2, true, `-${letter}`);
        } else {
          assign(flag2, next, `-${letter}`);
          index++;
        }
      }
      break;
    }
  }
  return { flags, positionals };
}
function suggestion(word, candidates, prefix = "") {
  let best;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = levenshtein(word.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  if (best !== void 0 && bestDistance <= Math.max(2, Math.floor(word.length / 3))) {
    return `Did you mean ${prefix}${best}?`;
  }
  return void 0;
}
function levenshtein(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}
function pairs(values, flag2) {
  if (!values || values.length === 0) {
    return void 0;
  }
  const result = {};
  for (const value of values) {
    const separator = value.search(/[=:]/);
    if (separator < 1) {
      throw new UsageError(`${flag2} takes key=value, got "${value}"`);
    }
    result[value.slice(0, separator).trim()] = value.slice(separator + 1).trim();
  }
  return result;
}

// src/config.ts
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { homedir } from "os";
import { dirname, join, parse as parsePath, resolve } from "path";
var DEFAULT_API_URL = "https://api.compressor.app";
var DEFAULT_APP_URL = "https://app.compressor.app";
var DOCS_URL = "https://compressor.app/docs/api/cli";
function configDir(env = process.env) {
  if (env.CMPSR_CONFIG_DIR) {
    return resolve(env.CMPSR_CONFIG_DIR);
  }
  if (process.platform === "win32" && env.APPDATA) {
    return join(env.APPDATA, "cmpsr");
  }
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "cmpsr");
}
var configPath = () => join(configDir(), "config.json");
var credentialsPath = () => join(configDir(), "credentials.json");
function readJson(path) {
  let text2;
  try {
    text2 = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  try {
    return JSON.parse(text2);
  } catch (err) {
    throw new UsageError(`${path} is not valid JSON: ${err.message}`);
  }
}
function writeJson(path, data, mode = 420) {
  mkdirSync(dirname(path), { recursive: true, mode: 448 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(data, null, 2)}
`, { mode });
  renameSync(temporary, path);
  if (process.platform !== "win32") {
    chmodSync(path, mode);
  }
}
function loadConfig() {
  return readJson(configPath()) ?? {};
}
function saveConfig(config2) {
  writeJson(configPath(), config2);
}
function activeProfile(config2, flag2, env = process.env) {
  return flag2 || env.CMPSR_PROFILE || config2.profile || "default";
}
var SETTINGS = {
  concurrency: { type: "number", desc: "Files processed at the same time (default 4)" },
  suffix: { type: "string", desc: 'Added before the extension of a result (default ".min")' },
  level: { type: "string", desc: "Default compression level", choices: ["medium", "high", "ultra"] },
  "out-dir": { type: "string", desc: "Default directory for results" },
  color: { type: "boolean", desc: "Use colour in the output" },
  progress: { type: "boolean", desc: "Show spinners and progress bars" },
  "api-url": { type: "string", desc: "Address of the API" },
  "app-url": { type: "string", desc: "Address of the dashboard" }
};
function parseSetting(key, raw) {
  const setting = SETTINGS[key];
  if (!setting) {
    throw new UsageError(`Unknown setting "${key}"`, `Settings: ${Object.keys(SETTINGS).join(", ")}`);
  }
  if (setting.type === "number") {
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      throw new UsageError(`${key} must be a number`);
    }
    return value;
  }
  if (setting.type === "boolean") {
    if (["true", "on", "yes", "1"].includes(raw)) {
      return true;
    }
    if (["false", "off", "no", "0"].includes(raw)) {
      return false;
    }
    throw new UsageError(`${key} must be true or false`);
  }
  if (setting.choices && !setting.choices.includes(raw)) {
    throw new UsageError(`${key} must be one of: ${setting.choices.join(", ")}`);
  }
  return raw;
}
var PROJECT_FILES = [".cmpsrrc.json", ".cmpsrrc", "cmpsr.json"];
function findProjectFile(from = process.cwd()) {
  let directory = resolve(from);
  const { root } = parsePath(directory);
  for (; ; ) {
    for (const name of PROJECT_FILES) {
      const path = join(directory, name);
      if (existsSync(path)) {
        const data = readJson(path);
        if (data && typeof data === "object") {
          return { ...data, path };
        }
      }
    }
    if (directory === root) {
      return null;
    }
    directory = dirname(directory);
  }
}
function bundleToArgv(bundle, where) {
  const argv = [];
  for (const [key, value] of Object.entries(bundle)) {
    const name = key.replace(/^--/, "").replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    if (typeof value === "boolean") {
      argv.push(value ? `--${name}` : `--no-${name}`);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        argv.push(`--${name}=${item}`);
      }
    } else if (typeof value === "string" || typeof value === "number") {
      argv.push(`--${name}=${value}`);
    } else {
      throw new UsageError(`${where}: "${key}" must be a string, a number, true/false or a list`);
    }
  }
  return argv;
}

// src/api.ts
import { randomUUID } from "crypto";
import { createReadStream, createWriteStream } from "fs";
import { rename, rm } from "fs/promises";
import http from "http";
import https from "https";
import { hostname } from "os";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";

// src/version.ts
var VERSION = "0.1.0";

// src/api.ts
var USER_AGENT = `cmpsr/${VERSION} node/${process.versions.node} ${process.platform}-${process.arch}`;
var RETRYABLE = /* @__PURE__ */ new Set([408, 409, 429, 500, 502, 503]);
var MAX_RETRY_AFTER = 60;
var ApiError = class extends Error {
  status;
  code;
  requestId;
  errors;
  retryAfter;
  constructor(status2, body, headers) {
    const fields2 = typeof body === "object" && body !== null ? body : {};
    super(typeof fields2.message === "string" && fields2.message ? fields2.message : `HTTP ${status2}`);
    this.name = "ApiError";
    this.status = status2;
    this.code = typeof fields2.code === "string" ? fields2.code : null;
    this.requestId = typeof fields2.id === "string" ? fields2.id : header(headers, "x-request-id");
    this.errors = Array.isArray(fields2.errors) ? fields2.errors.filter((entry) => typeof entry === "object" && entry !== null).map((entry) => ({ field: String(entry.field ?? ""), message: String(entry.message ?? "") })) : [];
    const retryAfter = Number(header(headers, "retry-after"));
    this.retryAfter = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null;
  }
};
var NetworkError = class extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "NetworkError";
  }
};
var JobFailedError = class extends Error {
  job;
  constructor(job) {
    super(job.error?.message || "Processing failed");
    this.name = "JobFailedError";
    this.job = job;
  }
};
function header(headers, name) {
  if (!headers) {
    return null;
  }
  if (typeof headers.get === "function") {
    return headers.get(name);
  }
  const value = headers[name];
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}
function parseBody(text2) {
  try {
    return JSON.parse(text2);
  } catch {
    return text2;
  }
}
function reason(err) {
  if (!(err instanceof Error)) {
    return String(err);
  }
  const cause = err.cause;
  const code = err.code ?? cause?.code;
  switch (code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "the server could not be found. Check your internet connection.";
    case "ECONNREFUSED":
      return "the connection was refused.";
    case "ECONNRESET":
    case "EPIPE":
    case "UND_ERR_SOCKET":
      return "the connection was closed unexpectedly.";
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
      return "the connection timed out.";
    case "CERT_HAS_EXPIRED":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
      return "the server's certificate could not be verified.";
    default:
      return cause?.message || err.message;
  }
}
function sleep(ms, signal) {
  return new Promise((resolve6, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve6();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
var backoff = (attempt) => Math.min(8e3, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
async function withRetries(send, retries, signal, onRetry) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await send();
    } catch (err) {
      if (signal?.aborted || !(err instanceof NetworkError) || attempt >= retries) {
        throw err;
      }
      onRetry?.(attempt + 1, err.message);
      await sleep(backoff(attempt), signal);
      continue;
    }
    if (response.status >= 200 && response.status < 300) {
      return response.body;
    }
    const error2 = new ApiError(response.status, response.body, response.headers);
    if (attempt >= retries || !RETRYABLE.has(response.status)) {
      throw error2;
    }
    let delay = backoff(attempt);
    if ((response.status === 409 || response.status === 429) && error2.retryAfter !== null) {
      if (error2.retryAfter > MAX_RETRY_AFTER) {
        throw error2;
      }
      delay = error2.retryAfter * 1e3;
    }
    onRetry?.(attempt + 1, error2.message);
    await sleep(delay, signal);
  }
}
var Client = class {
  apiUrl;
  #apiKey;
  #retries;
  #timeout;
  #signal;
  constructor(options) {
    this.apiUrl = options.apiUrl.replace(/\/+$/, "");
    this.#apiKey = options.apiKey;
    this.#retries = options.retries ?? 2;
    this.#timeout = (options.timeout ?? 630) * 1e3;
    this.#signal = options.signal;
  }
  account() {
    return this.#json("GET", "/v1/account");
  }
  async job(id) {
    return normalize(await this.#json("GET", `/v1/jobs/${encodeURIComponent(id)}`));
  }
  /** Polls until the job is completed or failed. */
  async wait(id, onPoll, timeout = 9e5) {
    const started = Date.now();
    let delay = 1e3;
    for (; ; ) {
      const job = await this.job(id);
      if (job.status === "completed") {
        return job;
      }
      if (job.status === "failed") {
        throw new JobFailedError(job);
      }
      onPoll?.(job);
      if (Date.now() - started > timeout) {
        throw new NetworkError(`Job ${id} did not finish within ${Math.round(timeout / 1e3)} seconds.`);
      }
      await sleep(delay, this.#signal);
      delay = Math.min(5e3, delay * 1.5);
    }
  }
  /** POST /v1/fetch: the API downloads the file from a URL. */
  fetchUrl(url, options, hooks = {}) {
    const body = JSON.stringify({ ...options, url });
    const key = hooks.idempotencyKey ?? randomUUID();
    hooks.onProcessing?.();
    return this.#finish(
      () => withRetries(
        () => this.#send("POST", "/v1/fetch", body, {
          "Content-Type": "application/json",
          "Idempotency-Key": key
        }, this.#timeout),
        this.#retries,
        this.#signal,
        hooks.onRetry
      ),
      options,
      hooks
    );
  }
  /** POST /v1/upload: sends a file from disk, or bytes already in memory. */
  upload(file, filename, options, hooks = {}) {
    const boundary = `----cmpsr-${randomUUID()}`;
    const key = hooks.idempotencyKey ?? randomUUID();
    const size = "path" in file ? file.size : file.data.length;
    const head = Buffer.from(
      (Object.keys(options).length > 0 ? `--${boundary}\r
Content-Disposition: form-data; name="data"\r
Content-Type: application/json\r
\r
${JSON.stringify(options)}\r
` : "") + `--${boundary}\r
Content-Disposition: form-data; name="file"; filename="${escapeQuoted(filename)}"\r
Content-Type: application/octet-stream\r
\r
`
    );
    const tail = Buffer.from(`\r
--${boundary}--\r
`);
    const total = head.length + size + tail.length;
    const send = () => new Promise((resolve6, reject) => {
      const url = new URL(`${this.apiUrl}/v1/upload`);
      const transport = url.protocol === "https:" ? https : http;
      const request2 = transport.request(
        url,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${this.#apiKey}`,
            "User-Agent": USER_AGENT,
            "Content-Type": `multipart/form-data; boundary=${boundary}`,
            "Content-Length": total,
            "Idempotency-Key": key
          },
          signal: this.#signal
        },
        (response) => {
          const chunks = [];
          response.on("data", (chunk) => chunks.push(chunk));
          response.on("error", (err) => reject(new NetworkError(reason(err), { cause: err })));
          response.on("end", () => {
            clearTimeout(timer);
            resolve6({
              status: response.statusCode ?? 0,
              headers: response.headers,
              body: parseBody(Buffer.concat(chunks).toString("utf8"))
            });
          });
        }
      );
      const timer = setTimeout(() => {
        request2.destroy(
          new NetworkError(`no answer within ${Math.round(this.#timeout / 1e3)} seconds.`)
        );
      }, this.#timeout);
      request2.on("error", (err) => {
        clearTimeout(timer);
        if (this.#signal?.aborted) {
          reject(this.#signal.reason ?? err);
        } else {
          reject(err instanceof NetworkError ? err : new NetworkError(reason(err), { cause: err }));
        }
      });
      let sent = 0;
      const count2 = new Transform({
        transform(chunk, _encoding, callback) {
          sent += chunk.length;
          hooks.onUpload?.(Math.min(sent, size), size);
          callback(null, chunk);
        }
      });
      const source = "path" in file ? createReadStream(file.path) : Readable.from([file.data]);
      request2.write(head);
      hooks.onUpload?.(0, size);
      pipeline(source, count2, async function* (stream) {
        yield* stream;
        yield tail;
      }, request2).then(() => hooks.onProcessing?.()).catch((err) => {
        clearTimeout(timer);
        request2.destroy();
        reject(
          this.#signal?.aborted ? this.#signal.reason ?? err : err instanceof NetworkError ? err : new NetworkError(reason(err), { cause: err })
        );
      });
    });
    return this.#finish(() => withRetries(send, this.#retries, this.#signal, hooks.onRetry), options, hooks);
  }
  /** Turns the answer to a submit into a finished job, polling if needed. */
  async #finish(submit, options, hooks) {
    const detached = options.async === true || options.webhook !== void 0;
    let data;
    try {
      data = await submit();
    } catch (err) {
      if (!detached && err instanceof ApiError && err.status === 504 && err.code === "job_timeout" && err.requestId) {
        const pending = normalize({ id: err.requestId, status: "processing" });
        hooks.onPolling?.(pending);
        return this.wait(pending.id);
      }
      throw err;
    }
    const job = normalize(data);
    if (detached || job.status === "completed") {
      return job;
    }
    if (job.status === "failed") {
      throw new JobFailedError(job);
    }
    hooks.onPolling?.(job);
    return this.wait(job.id);
  }
  #json(method, path) {
    return withRetries(() => this.#send(method, path, void 0, {}, 3e4), this.#retries, this.#signal);
  }
  async #send(method, path, body, headers, timeout) {
    return request(`${this.apiUrl}${path}`, {
      method,
      body,
      timeout,
      signal: this.#signal,
      headers: { Authorization: `Bearer ${this.#apiKey}`, ...headers },
      long: timeout > 6e4
    });
  }
};
function normalize(data) {
  const job = typeof data === "object" && data !== null ? data : {};
  return {
    id: String(job.id ?? ""),
    // A synchronous result has no status: it is a finished job.
    status: job.status ?? "completed",
    url: job.url ?? null,
    input: job.input ?? null,
    output: job.output ?? null,
    error: job.error ?? null
  };
}
function escapeQuoted(value) {
  return value.replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/"/g, "%22");
}
var longDispatcher;
function dispatcherForLongRequests() {
  if (longDispatcher !== void 0) {
    return longDispatcher;
  }
  longDispatcher = null;
  try {
    const current = globalThis[/* @__PURE__ */ Symbol.for("undici.globalDispatcher.1")];
    const Agent = current?.constructor;
    if (typeof Agent === "function" && Agent.name === "Agent") {
      longDispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
    }
  } catch {
    longDispatcher = null;
  }
  return longDispatcher;
}
async function request(url, init2 = {}) {
  const timeout = init2.timeout ?? 3e4;
  const controller = new AbortController();
  const onAbort = () => controller.abort(init2.signal?.reason);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  init2.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const options = {
      method: init2.method ?? "GET",
      body: init2.body,
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...init2.headers }
    };
    const dispatcher = init2.long ? dispatcherForLongRequests() : null;
    if (dispatcher) {
      options.dispatcher = dispatcher;
    }
    const response = await fetch(url, options);
    const text2 = await response.text();
    return { status: response.status, headers: response.headers, body: parseBody(text2) };
  } catch (err) {
    if (init2.signal?.aborted) {
      throw init2.signal.reason ?? err;
    }
    if (timedOut) {
      throw new NetworkError(`no answer within ${Math.round(timeout / 1e3)} seconds.`, { cause: err });
    }
    throw new NetworkError(reason(err), { cause: err });
  } finally {
    clearTimeout(timer);
    init2.signal?.removeEventListener("abort", onAbort);
  }
}
async function requestJson(url, init2 = {}) {
  const response = await request(url, init2);
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError(response.status, response.body, response.headers);
  }
  return typeof response.body === "object" && response.body !== null ? response.body : {};
}
async function download(url, path, onProgress, signal) {
  const temporary = `${path}.${process.pid}.${Date.now()}.part`;
  try {
    const received = await pipeBody(url, createWriteStream(temporary), onProgress, signal);
    await rename(temporary, path);
    return received;
  } catch (err) {
    await rm(temporary, { force: true });
    throw err;
  }
}
async function pipeBody(url, target, onProgress, signal) {
  let response;
  try {
    response = await fetch(url, { signal, headers: { "User-Agent": USER_AGENT } });
  } catch (err) {
    if (signal?.aborted) {
      throw signal.reason ?? err;
    }
    throw new NetworkError(`the download failed: ${reason(err)}`, { cause: err });
  }
  if (!response.ok) {
    throw new ApiError(response.status, parseBody(await response.text().catch(() => "")), response.headers);
  }
  const length = Number(response.headers.get("content-length"));
  const total = Number.isFinite(length) && length > 0 ? length : null;
  let received = 0;
  const count2 = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      onProgress?.(received, total);
      callback(null, chunk);
    }
  });
  try {
    if (response.body) {
      await pipeline(Readable.fromWeb(response.body), count2, target, {
        end: target !== process.stdout
      });
    }
  } catch (err) {
    if (signal?.aborted) {
      throw signal.reason ?? err;
    }
    throw new NetworkError(`the download failed: ${reason(err)}`, { cause: err });
  }
  return received;
}
function deviceName() {
  return hostname().replace(/\.(local|lan|home)$/i, "").slice(0, 64) || "unknown";
}
async function startDeviceLogin(appUrl) {
  const data = await requestJson(`${appUrl}/cli/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: deviceName(), client: `cmpsr/${VERSION}` })
  });
  return data;
}
async function pollDeviceLogin(appUrl, deviceCode) {
  const response = await request(`${appUrl}/cli/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ device_code: deviceCode })
  });
  if (response.status >= 200 && response.status < 300) {
    return response.body;
  }
  const error2 = new ApiError(response.status, response.body, response.headers);
  if (error2.code === "authorization_pending" || error2.code === "slow_down") {
    return null;
  }
  throw error2;
}
async function revokeKey(appUrl, apiKey) {
  await requestJson(`${appUrl}/cli/token`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${apiKey}` }
  });
}

// src/credentials.ts
import { spawnSync } from "child_process";
import { existsSync as existsSync2, rmSync } from "fs";
var SERVICE = "cmpsr";
function run(command, args, input) {
  const result = spawnSync(command, args, {
    input,
    encoding: "utf8",
    timeout: 15e3,
    stdio: ["pipe", "pipe", "ignore"]
  });
  return { ok: result.status === 0 && !result.error, stdout: result.stdout ?? "" };
}
function keychainKind(env = process.env) {
  if (env.CMPSR_NO_KEYCHAIN) {
    return null;
  }
  if (process.platform === "darwin") {
    return existsSync2("/usr/bin/security") ? "macos" : null;
  }
  if (process.platform === "linux" && (env.DBUS_SESSION_BUS_ADDRESS || env.XDG_RUNTIME_DIR)) {
    return run("secret-tool", ["--version"]).ok ? "secret-tool" : null;
  }
  return null;
}
var quote = (value) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
function storeKey(profile, key) {
  const kind = keychainKind();
  if (kind === "macos") {
    const command = `add-generic-password -U -s ${quote(SERVICE)} -a ${quote(profile)} -l ${quote(
      `cmpsr (${profile})`
    )} -w ${quote(key)}
`;
    if (run("/usr/bin/security", ["-i"], command).ok && readKey(profile, "keychain") === key) {
      removeFromFile(profile);
      return "keychain";
    }
  }
  if (kind === "secret-tool") {
    const stored = run(
      "secret-tool",
      ["store", `--label=cmpsr (${profile})`, "service", SERVICE, "account", profile],
      key
    );
    if (stored.ok && readKey(profile, "keychain") === key) {
      removeFromFile(profile);
      return "keychain";
    }
  }
  const file = readJson(credentialsPath()) ?? {};
  file[profile] = key;
  writeJson(credentialsPath(), file, 384);
  return "file";
}
function readKey(profile, storage) {
  if (storage !== "file") {
    const kind = keychainKind();
    if (kind === "macos") {
      const found = run("/usr/bin/security", ["find-generic-password", "-s", SERVICE, "-a", profile, "-w"]);
      if (found.ok && found.stdout.trim()) {
        return found.stdout.trim();
      }
    }
    if (kind === "secret-tool") {
      const found = run("secret-tool", ["lookup", "service", SERVICE, "account", profile]);
      if (found.ok && found.stdout.trim()) {
        return found.stdout.trim();
      }
    }
  }
  if (storage !== "keychain") {
    return readJson(credentialsPath())?.[profile] ?? null;
  }
  return null;
}
function deleteKey(profile, storage) {
  if (storage !== "file") {
    const kind = keychainKind();
    if (kind === "macos") {
      run("/usr/bin/security", ["delete-generic-password", "-s", SERVICE, "-a", profile]);
    }
    if (kind === "secret-tool") {
      run("secret-tool", ["clear", "service", SERVICE, "account", profile]);
    }
  }
  removeFromFile(profile);
}
function removeFromFile(profile) {
  const file = readJson(credentialsPath());
  if (!file || !(profile in file)) {
    return;
  }
  delete file[profile];
  if (Object.keys(file).length === 0) {
    rmSync(credentialsPath(), { force: true });
  } else {
    writeJson(credentialsPath(), file, 384);
  }
}
function storageLabel(storage) {
  if (storage === "file") {
    return credentialsPath();
  }
  return process.platform === "darwin" ? "the macOS Keychain" : "the system keyring";
}

// src/context.ts
var AuthError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "AuthError";
  }
};
var trimUrl = (url) => url.replace(/\/+$/, "");
function createContext(flags, signal, env = process.env) {
  const config2 = loadConfig();
  const profileName = activeProfile(config2, flags.profile, env);
  const profile = config2.profiles?.[profileName] ?? {};
  if (flags.profile && !/^[\w.-]{1,40}$/.test(profileName)) {
    throw new UsageError("A profile name may contain letters, digits, dots, dashes and underscores.");
  }
  const setting = (key2) => config2.settings?.[key2];
  const apiUrl = trimUrl(
    flags["api-url"] || env.COMPRESSOR_API_URL || profile.apiUrl || setting("api-url") || DEFAULT_API_URL
  );
  const appUrl = trimUrl(
    flags["app-url"] || env.COMPRESSOR_APP_URL || profile.appUrl || setting("app-url") || DEFAULT_APP_URL
  );
  let cached;
  const key = () => {
    if (cached !== void 0) {
      return cached;
    }
    if (typeof flags["api-key"] === "string" && flags["api-key"]) {
      cached = { value: flags["api-key"], source: "flag" };
    } else if (env.COMPRESSOR_API_KEY) {
      cached = { value: env.COMPRESSOR_API_KEY, source: "env" };
    } else {
      const stored = profile.storage ? readKey(profileName, profile.storage) : null;
      cached = stored ? { value: stored, source: "profile" } : null;
    }
    return cached;
  };
  return {
    config: config2,
    profileName,
    profile,
    apiUrl,
    appUrl,
    signal,
    setting,
    key,
    client(options = {}) {
      const found = key();
      if (!found) {
        throw new AuthError(
          profileName === "default" ? "You are not logged in." : `You are not logged in to the profile "${profileName}".`
        );
      }
      return new Client({ apiKey: found.value, apiUrl, signal, ...options });
    }
  };
}

// src/ui.ts
var term = {
  color: false,
  live: false,
  quiet: false,
  verbose: false,
  json: false,
  unicode: true
};
function setupTerminal(flags, env = process.env) {
  const tty = Boolean(process.stderr.isTTY);
  const dumb = env.TERM === "dumb";
  const ci = Boolean(env.CI);
  let color = tty && !dumb;
  if (env.NO_COLOR !== void 0 && env.NO_COLOR !== "") {
    color = false;
  } else if (env.FORCE_COLOR !== void 0 && env.FORCE_COLOR !== "0" && env.FORCE_COLOR !== "") {
    color = true;
  }
  if (flags.color !== void 0) {
    color = flags.color;
  }
  term.json = Boolean(flags.json);
  term.quiet = Boolean(flags.quiet);
  term.verbose = Boolean(flags.verbose) && !term.quiet;
  term.color = color;
  term.live = tty && !dumb && !ci && !term.quiet && flags.progress !== false;
  term.unicode = process.platform !== "win32" || Boolean(env.WT_SESSION) || env.TERM_PROGRAM === "vscode";
}
var paint = (open2, close) => (text2) => term.color ? `\x1B[${open2}m${text2}\x1B[${close}m` : String(text2);
var c = {
  bold: paint(1, 22),
  dim: paint(2, 22),
  red: paint(31, 39),
  green: paint(32, 39),
  yellow: paint(33, 39),
  cyan: paint(36, 39),
  orange: (text2) => term.color ? `\x1B[38;5;208m${text2}\x1B[39m` : String(text2),
  underline: paint(4, 24)
};
var ANSI = /\u001b\[[0-9;]*m/g;
var stripAnsi = (text2) => text2.replace(ANSI, "");
var width = (text2) => [...stripAnsi(text2)].length;
function pad(text2, size, align = "left") {
  const gap = " ".repeat(Math.max(0, size - width(text2)));
  return align === "left" ? text2 + gap : gap + text2;
}
function truncate(text2, size) {
  const chars = [...text2];
  if (chars.length <= size) {
    return text2;
  }
  if (size < 6) {
    return chars.slice(0, size).join("");
  }
  const tail = Math.min(12, Math.floor(size / 3));
  const head = size - tail - 1;
  return `${chars.slice(0, head).join("")}\u2026${chars.slice(-tail).join("")}`;
}
var sym = {
  get ok() {
    return c.green(term.unicode ? "\u2714" : "ok");
  },
  get fail() {
    return c.red(term.unicode ? "\u2716" : "x");
  },
  get warn() {
    return c.yellow(term.unicode ? "\u25B2" : "!");
  },
  get info() {
    return c.cyan(term.unicode ? "\u25CF" : "*");
  },
  get skip() {
    return c.dim(term.unicode ? "\u2013" : "-");
  },
  get arrow() {
    return c.dim(term.unicode ? "\u2192" : "->");
  },
  get dot() {
    return c.dim(term.unicode ? "\xB7" : "|");
  }
};
function out(line = "") {
  live.above(line, process.stdout);
}
function note(line = "") {
  if (!term.quiet && !term.json) {
    live.above(line, process.stderr);
  }
}
function debug(line) {
  if (term.verbose) {
    live.above(c.dim(line), process.stderr);
  }
}
function warn(line) {
  if (!term.quiet) {
    live.above(`${sym.warn} ${line}`, process.stderr);
  }
}
function error(line) {
  live.above(`${sym.fail} ${line}`, process.stderr);
}
function bytes(value) {
  if (!Number.isFinite(value)) {
    return "?";
  }
  const units = ["B", "kB", "MB", "GB", "TB"];
  let size = Math.abs(value);
  let unit = 0;
  while (size >= 1e3 && unit < units.length - 1) {
    size /= 1e3;
    unit++;
  }
  const digits = unit === 0 || size >= 100 ? 0 : size >= 10 ? 1 : 2;
  return `${value < 0 ? "-" : ""}${size.toFixed(digits)} ${units[unit]}`;
}
function duration(ms) {
  if (ms < 1e3) {
    return `${Math.round(ms)}ms`;
  }
  const seconds = ms / 1e3;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds - minutes * 60)}s`;
}
function percent(input, output) {
  if (input <= 0) {
    return "0%";
  }
  const change = (output - input) / input * 100;
  const text2 = `${change > 0 ? "+" : change < 0 ? "-" : ""}${Math.abs(change).toFixed(1)}%`;
  return change < 0 ? c.green(text2) : change > 0 ? c.yellow(text2) : c.dim(text2);
}
function bar(fraction, size = 16) {
  const clamped = Math.max(0, Math.min(1, fraction));
  const filled = Math.round(clamped * size);
  if (!term.unicode) {
    return `[${"#".repeat(filled)}${"-".repeat(size - filled)}]`;
  }
  return c.orange("\u2501".repeat(filled)) + c.dim("\u2501".repeat(size - filled));
}
function fields(pairs2) {
  const size = Math.max(...pairs2.map(([key]) => key.length));
  return pairs2.map(([key, value]) => `${c.dim(pad(key, size))}  ${value}`);
}
var FRAMES = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
var ASCII_FRAMES = ["-", "\\", "|", "/"];
var LiveRegion = class {
  #rows = /* @__PURE__ */ new Map();
  #footer = null;
  #drawn = 0;
  #timer = null;
  #frame = 0;
  #cursorHidden = false;
  get frame() {
    const frames = term.unicode ? FRAMES : ASCII_FRAMES;
    return c.orange(frames[this.#frame % frames.length] ?? "");
  }
  add(row) {
    const id = /* @__PURE__ */ Symbol("row");
    this.#rows.set(id, row);
    this.#start();
    return id;
  }
  remove(id) {
    this.#rows.delete(id);
    if (this.#rows.size === 0 && !this.#footer) {
      this.stop();
    } else {
      this.#draw();
    }
  }
  footer(row) {
    this.#footer = row;
    if (row) {
      this.#start();
    } else if (this.#rows.size === 0) {
      this.stop();
    }
  }
  /** Prints a permanent line above the region. */
  above(line, stream) {
    if (!this.#timer) {
      stream.write(`${line}
`);
      return;
    }
    this.#clear();
    stream.write(`${line}
`);
    this.#draw();
  }
  stop() {
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
    this.#clear();
    this.#rows.clear();
    this.#footer = null;
    if (this.#cursorHidden) {
      process.stderr.write("\x1B[?25h");
      this.#cursorHidden = false;
    }
  }
  #start() {
    if (!term.live || this.#timer) {
      return;
    }
    process.stderr.write("\x1B[?25l");
    this.#cursorHidden = true;
    this.#timer = setInterval(() => {
      this.#frame++;
      this.#draw();
    }, 80);
    this.#timer.unref();
    this.#draw();
  }
  #clear() {
    if (this.#drawn > 0) {
      process.stderr.write(`\x1B[${this.#drawn}A\x1B[0J`);
      this.#drawn = 0;
    } else if (this.#timer) {
      process.stderr.write("\r\x1B[0J");
    }
  }
  #draw() {
    if (!this.#timer) {
      return;
    }
    const columns = process.stderr.columns || 80;
    const rows = process.stderr.rows || 24;
    const lines = [];
    const room = Math.max(1, rows - 4);
    const all = [...this.#rows.values()];
    for (const row of all.slice(0, room)) {
      lines.push(row());
    }
    if (all.length > room) {
      lines.push(c.dim(`  \u2026 and ${all.length - room} more`));
    }
    if (this.#footer) {
      lines.push(this.#footer());
    }
    this.#clear();
    if (lines.length === 0) {
      return;
    }
    const text2 = lines.map((line) => cut(line, columns - 1)).join("\n");
    process.stderr.write(`${text2}
`);
    this.#drawn = lines.length;
  }
};
function cut(line, size) {
  if (width(line) <= size) {
    return line;
  }
  let visible = 0;
  let result = "";
  for (const part of line.split(/(\u001b\[[0-9;]*m)/)) {
    if (part.startsWith("\x1B[")) {
      result += part;
      continue;
    }
    for (const char of part) {
      if (visible >= size - 1) {
        return `${result}\u2026\x1B[0m`;
      }
      result += char;
      visible++;
    }
  }
  return result;
}
var live = new LiveRegion();
function restoreTerminal() {
  live.stop();
}
function spinner(text2) {
  let current = text2;
  let id = null;
  if (term.live && !term.json) {
    id = live.add(() => `${live.frame} ${current}`);
  } else {
    debug(text2);
  }
  const end = (line) => {
    if (id) {
      live.remove(id);
      id = null;
    }
    if (line !== null && !term.json && !term.quiet) {
      process.stderr.write(`${line}
`);
    }
  };
  return {
    update(next) {
      current = next;
    },
    succeed(next) {
      end(`${sym.ok} ${next ?? current}`);
    },
    fail(next) {
      end(next === void 0 ? null : `${sym.fail} ${next}`);
    },
    stop() {
      end(null);
    }
  };
}
function waitForEnter() {
  if (!process.stdin.isTTY) {
    return Promise.resolve();
  }
  return new Promise((resolve6) => {
    const done = () => {
      process.stdin.off("data", done);
      process.stdin.pause();
      resolve6();
    };
    process.stdin.resume();
    process.stdin.once("data", done);
  });
}

// src/errors.ts
function explain(err, ctx) {
  const result = {
    message: err instanceof Error ? err.message : String(err),
    code: null,
    requestId: null,
    requestKind: "request",
    hint: null,
    details: [],
    fatal: false,
    exitCode: 1
  };
  const app = ctx?.appUrl ?? "https://app.compressor.app";
  if (err instanceof UsageError) {
    result.hint = err.hint ?? null;
    result.exitCode = 2;
  } else if (err instanceof AuthError) {
    result.hint = "Run `cmpsr login`, or set COMPRESSOR_API_KEY.";
    result.fatal = true;
    result.exitCode = 3;
  } else if (err instanceof JobFailedError) {
    result.code = err.job.error?.code ?? "processing_failed";
    result.requestId = err.job.id;
    result.requestKind = "job";
  } else if (err instanceof ApiError) {
    result.code = err.code;
    result.requestId = err.requestId;
    result.details = err.errors.map((entry) => entry.field ? `${entry.field}: ${entry.message}` : entry.message);
    if (err.status === 401) {
      result.message = "The API key was not accepted.";
      result.hint = "Run `cmpsr login` to connect again, or check COMPRESSOR_API_KEY.";
      result.fatal = true;
      result.exitCode = 3;
    } else if (err.status === 402) {
      result.hint = `See your usage with \`cmpsr account\`, or change plans at ${app}/billing/plans`;
      result.fatal = true;
    } else if (err.status === 403) {
      result.hint = `API access depends on your plan: ${app}/billing/plans`;
      result.fatal = true;
    } else if (err.status === 429) {
      result.hint = err.retryAfter ? `Try again in ${err.retryAfter} seconds, or lower --concurrency.` : "Try again shortly, or lower --concurrency.";
    } else if (err.status >= 500 && err.code !== "job_timeout") {
      result.hint = "This is on our side. Try again; if it keeps happening, send us the request ID.";
    }
  } else if (err instanceof NetworkError) {
    result.message = `Could not reach Compressor: ${err.message}`;
    result.code = "network_error";
  } else if (err instanceof Error && "code" in err && typeof err.code === "string") {
    const path = "path" in err && typeof err.path === "string" ? err.path : "";
    result.code = err.code;
    if (err.code === "ENOENT") {
      result.message = `${path || "The file"} does not exist.`;
    } else if (err.code === "EACCES" || err.code === "EPERM") {
      result.message = `No permission to access ${path || "the file"}.`;
    } else if (err.code === "ENOSPC") {
      result.message = "The disk is full.";
      result.fatal = true;
    }
  }
  return result;
}
function reference(explained) {
  const parts = [explained.code, explained.requestId ? `${explained.requestKind} ${explained.requestId}` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(" \xB7 ") : null;
}
function report(err, ctx) {
  const explained = explain(err, ctx);
  error(explained.message);
  for (const detail of explained.details) {
    process.stderr.write(`  ${c.dim("-")} ${detail}
`);
  }
  const ref = reference(explained);
  if (ref && !(err instanceof UsageError)) {
    process.stderr.write(`  ${c.dim(ref)}
`);
  }
  if (explained.hint) {
    process.stderr.write(`  ${explained.hint}
`);
  }
  if (!(err instanceof Error) || process.env.CMPSR_DEBUG && err.stack) {
    note(c.dim(String(err instanceof Error ? err.stack : err)));
  }
  return explained.exitCode;
}

// src/commands/auth.ts
import { spawn, spawnSync as spawnSync2 } from "child_process";
function openBrowser(url) {
  if (!/^https?:\/\//i.test(url)) {
    return false;
  }
  const [command, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url.replace(/&/g, "^&")]] : ["xdg-open", [url]];
  try {
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.on("error", () => void 0);
    child.unref();
    return true;
  } catch {
    return false;
  }
}
function copyToClipboard(text2) {
  const tools = process.platform === "darwin" ? [["pbcopy", []]] : process.platform === "win32" ? [["clip", []]] : [["wl-copy", []], ["xclip", ["-selection", "clipboard"]], ["xsel", ["--clipboard", "--input"]]];
  for (const [command, args] of tools) {
    const result = spawnSync2(command, args, { input: text2, stdio: ["pipe", "ignore", "ignore"], timeout: 3e3 });
    if (!result.error && result.status === 0) {
      return true;
    }
  }
  return false;
}
function saveProfile(ctx, profile) {
  ctx.config.profiles = { ...ctx.config.profiles, [ctx.profileName]: profile };
  saveConfig(ctx.config);
}
function customUrls(ctx) {
  return {
    ...ctx.apiUrl !== "https://api.compressor.app" ? { apiUrl: ctx.apiUrl } : {},
    ...ctx.appUrl !== "https://app.compressor.app" ? { appUrl: ctx.appUrl } : {}
  };
}
async function readStdinLine() {
  let text2 = "";
  for await (const chunk of process.stdin) {
    text2 += String(chunk);
  }
  return text2.trim();
}
async function login(_positionals, flags, ctx) {
  if (flags["with-key"] === true || typeof flags["api-key"] === "string") {
    const key = flags["with-key"] === true ? await readStdinLine() : flags["api-key"];
    if (!key) {
      throw new UsageError("No API key on standard input", "Usage: echo $KEY | cmpsr login --with-key");
    }
    const wait2 = spinner("Checking the API key");
    let account2;
    try {
      account2 = await new Client({ apiKey: key, apiUrl: ctx.apiUrl, signal: ctx.signal }).account();
    } catch (err) {
      wait2.stop();
      throw err;
    }
    const storage2 = storeKey(ctx.profileName, key);
    saveProfile(ctx, {
      storage: storage2,
      keyName: account2.key.name,
      keyPrefix: account2.key.prefix,
      accountId: account2.account.id,
      managed: false,
      loggedInAt: (/* @__PURE__ */ new Date()).toISOString(),
      ...customUrls(ctx)
    });
    wait2.succeed(`Logged in with the key ${c.bold(account2.key.name)} ${c.dim(`(${account2.key.prefix}\u2026)`)}`);
    note(c.dim(`  Saved to ${storageLabel(storage2)}.`));
    return 0;
  }
  if (ctx.profile.storage && ctx.key()?.source === "profile" && flags.force !== true) {
    note(`${sym.info} Already logged in${ctx.profile.email ? ` as ${c.bold(ctx.profile.email)}` : ""}. Use ${c.bold("cmpsr login --force")} to connect again.`);
    return 0;
  }
  const start = spinner("Contacting Compressor");
  let request2;
  try {
    request2 = await startDeviceLogin(ctx.appUrl);
  } catch (err) {
    start.stop();
    throw err;
  }
  start.stop();
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY) && !term.json;
  const copied = flags.copy !== false && copyToClipboard(request2.user_code);
  const url = request2.verification_uri;
  note("");
  note(`  Your one-time code: ${c.bold(c.orange(request2.user_code))}${copied ? c.dim("  (copied to your clipboard)") : ""}`);
  note("");
  let opened = false;
  if (flags.browser !== false && interactive) {
    process.stderr.write(`  Press ${c.bold("Enter")} to open ${c.underline(url)} in your browser `);
    await waitForEnter();
    opened = openBrowser(url);
  }
  if (!opened) {
    note(`  Open ${c.underline(url)} and enter the code.`);
  }
  note("");
  const wait = spinner("Waiting for you to confirm in the browser");
  const deadline = Date.now() + request2.expires_in * 1e3;
  const interval = Math.max(1, request2.interval || 2) * 1e3;
  let token = null;
  try {
    while (!token) {
      await sleep(interval, ctx.signal);
      if (Date.now() > deadline) {
        throw new UsageError("The code expired before it was confirmed.", "Run `cmpsr login` again.");
      }
      try {
        token = await pollDeviceLogin(ctx.appUrl, request2.device_code);
      } catch (err) {
        if (err instanceof ApiError && err.code === "access_denied") {
          throw new UsageError("The request was cancelled in the browser.");
        }
        if (err instanceof ApiError && err.code === "expired_token") {
          throw new UsageError("The code expired before it was confirmed.", "Run `cmpsr login` again.");
        }
        if (err instanceof ApiError) {
          throw err;
        }
      }
    }
  } catch (err) {
    wait.stop();
    throw err;
  }
  const previous = ctx.profile.managed ? ctx.key() : null;
  const storage = storeKey(ctx.profileName, token.api_key);
  saveProfile(ctx, {
    storage,
    keyName: token.key.name,
    keyPrefix: token.key.prefix,
    email: token.user.email,
    accountId: token.account.id,
    managed: true,
    loggedInAt: (/* @__PURE__ */ new Date()).toISOString(),
    ...customUrls(ctx)
  });
  if (previous?.source === "profile" && previous.value !== token.api_key) {
    await revokeKey(ctx.appUrl, previous.value).catch(() => void 0);
  }
  wait.succeed(`Logged in as ${c.bold(token.user.email)}`);
  note(c.dim(`  API key "${token.key.name}" saved to ${storageLabel(storage)}.`));
  note(c.dim("  Try it: cmpsr photo.jpg"));
  return 0;
}
async function logout(_positionals, flags, ctx) {
  const { profile, profileName } = ctx;
  if (!profile.storage) {
    note(`${sym.info} Not logged in${profileName === "default" ? "" : ` to the profile "${profileName}"`}.`);
    if (process.env.COMPRESSOR_API_KEY) {
      note(c.dim("  COMPRESSOR_API_KEY is set in your environment and is still used."));
    }
    return 0;
  }
  let revoked = false;
  if (profile.managed && flags["keep-key"] !== true) {
    const stored = ctx.key();
    if (stored?.source === "profile") {
      try {
        await revokeKey(ctx.appUrl, stored.value);
        revoked = true;
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 401)) {
          warn(`The API key could not be deleted from your account. Delete "${profile.keyName}" at ${ctx.appUrl}/api/keys`);
        }
      }
    }
  }
  deleteKey(profileName, profile.storage);
  const profiles = { ...ctx.config.profiles };
  delete profiles[profileName];
  ctx.config.profiles = profiles;
  saveConfig(ctx.config);
  note(`${sym.ok} Logged out${revoked ? ` and deleted the API key "${profile.keyName}"` : ""}.`);
  return 0;
}
async function account(_positionals, _flags, ctx) {
  const key = ctx.key();
  const wait = spinner("Loading your account");
  let data;
  try {
    data = await ctx.client().account();
  } finally {
    wait.stop();
  }
  if (term.json) {
    process.stdout.write(
      `${JSON.stringify({ profile: ctx.profileName, email: ctx.profile.email ?? null, key_source: key?.source, api_url: ctx.apiUrl, ...data, id: void 0 }, null, 2)}
`
    );
    return 0;
  }
  const source = key?.source === "env" ? "COMPRESSOR_API_KEY" : key?.source === "flag" ? "--api-key" : `${ctx.profile.storage ? storageLabel(ctx.profile.storage) : "profile"}${ctx.profileName === "default" ? "" : `, profile "${ctx.profileName}"`}`;
  const rows = [];
  if (ctx.profile.email && key?.source === "profile") {
    rows.push(["Logged in as", c.bold(ctx.profile.email)]);
  }
  rows.push(["Account", data.account.id]);
  rows.push(["API key", `${data.key.name} ${c.dim(`(${data.key.prefix}\u2026) from ${source}`)}`]);
  if (data.account.max_file_size) {
    rows.push(["Largest file", bytes(data.account.max_file_size)]);
  }
  if (data.quota) {
    const used = data.quota.limit > 0 ? data.quota.used / data.quota.limit : 0;
    rows.push(["Quota", `${bar(used, 20)}  ${bytes(data.quota.used)} of ${bytes(data.quota.limit)} ${c.dim(`(${(used * 100).toFixed(1)}%)`)}`]);
    rows.push(["Remaining", bytes(data.quota.remaining)]);
    if (data.quota.resets_at) {
      const date = new Date(data.quota.resets_at * 1e3);
      const days = Math.max(0, Math.ceil((date.getTime() - Date.now()) / 864e5));
      rows.push(["Resets", `${date.toISOString().slice(0, 10)} ${c.dim(`(in ${days} ${days === 1 ? "day" : "days"})`)}`]);
    }
  } else {
    rows.push(["Quota", c.dim("billed by usage")]);
  }
  if (ctx.apiUrl !== "https://api.compressor.app") {
    rows.push(["API", ctx.apiUrl]);
  }
  for (const line of fields(rows)) {
    out(line);
  }
  return 0;
}

// src/commands/compress.ts
import { existsSync as existsSync3, statSync as statSync2 } from "fs";
import { copyFile, mkdir, rm as rm2 } from "fs/promises";
import { dirname as dirname3, resolve as resolve3 } from "path";

// src/files.ts
import { readdirSync, statSync } from "fs";
import { basename, dirname as dirname2, extname as extname2, join as join2, relative, resolve as resolve2, sep } from "path";

// src/options.ts
import { readFileSync as readFileSync2 } from "fs";
import { extname } from "path";
var EXTENSIONS = {
  image: ["jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "heif", "tif", "tiff", "bmp", "svg", "ico", "jxl", "psd"],
  video: ["mp4", "mov", "webm", "mkv", "avi", "m4v", "wmv", "flv", "mpg", "mpeg", "3gp", "ogv", "ts", "mts"],
  audio: ["mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "wma", "aiff", "aif"],
  document: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "pages", "numbers", "key"]
};
var KIND_BY_EXTENSION = new Map(
  Object.entries(EXTENSIONS).flatMap(
    ([kind, list2]) => list2.map((extension) => [extension, kind])
  )
);
function kindOf(name) {
  return KIND_BY_EXTENSION.get(extname(name).slice(1).toLowerCase()) ?? null;
}
var FORMATS = {
  jpeg: { kind: "image", format: "jpeg" },
  jpg: { kind: "image", format: "jpeg" },
  png: { kind: "image", format: "png" },
  webp: { kind: "image", format: "webp" },
  avif: { kind: "image", format: "avif" },
  mp4: { kind: "video", format: "mp4" },
  webm: { kind: "video", format: "webm" },
  mp3: { kind: "audio", format: "mp3" },
  opus: { kind: "audio", format: "opus" },
  pdf: { kind: "document", format: "pdf" }
};
function extensionOf(format) {
  return format === "jpeg" ? "jpg" : format;
}
var LEVELS = ["medium", "high", "ultra"];
var MODES = ["auto", "cover", "contain", "exact"];
var GRAVITIES = ["center", "top-left", "top", "top-right", "right", "bottom-right", "bottom", "bottom-left", "left"];
var CODECS = ["h264", "av1", "vp8", "vp9"];
var STORAGE_CLASSES = [
  "standard",
  "reduced-redundancy",
  "standard-ia",
  "onezone-ia",
  "intelligent-tiering",
  "glacier",
  "deep-archive"
];
var PROCESSING_FLAGS = [
  { name: "level", short: "l", type: "string", value: "<level>", group: "Compression", choices: LEVELS, aliases: ["compression"], desc: "How hard to compress: medium, high (default) or ultra" },
  { name: "format", short: "f", type: "list", value: "<format>", group: "Compression", desc: "Convert to jpeg, png, webp, avif, mp4, webm, mp3, opus or pdf. Repeat for mixed folders" },
  { name: "codec", type: "string", value: "<codec>", group: "Compression", choices: CODECS, desc: "Video codec: h264 or av1 (mp4), vp8 or vp9 (webm)" },
  { name: "resize", type: "string", value: "<WxH>", group: "Resizing", desc: "Resize images and video: 1600x900, 1600x (width only) or x900" },
  { name: "width", short: "w", type: "number", value: "<px>", group: "Resizing", desc: "Target width in pixels" },
  { name: "height", short: "H", type: "number", value: "<px>", group: "Resizing", desc: "Target height in pixels" },
  { name: "mode", type: "string", value: "<mode>", group: "Resizing", choices: MODES, desc: "auto fits inside (default), cover crops, contain pads, exact stretches (video)" },
  { name: "gravity", type: "string", value: "<side>", group: "Resizing", choices: GRAVITIES, desc: "Part of the image kept by --mode cover, such as top or bottom-right" },
  { name: "background", type: "string", value: "<color>", group: "Resizing", desc: "Padding for --mode contain: a hex colour, auto or blur" },
  { name: "upscale", type: "boolean", group: "Resizing", desc: "Allow video to be enlarged beyond its source size" },
  { name: "store", type: "string", value: "<id>", group: "Your own storage", aliases: ["store-id"], desc: "Write the result through this storage connector" },
  { name: "store-bucket", type: "string", value: "<name>", group: "Your own storage", aliases: ["bucket"], desc: "Target bucket, or container on Azure" },
  { name: "store-path", type: "string", value: "<path>", group: "Your own storage", desc: "Object path. Ends with / to keep each file's own name" },
  { name: "store-region", type: "string", value: "<region>", group: "Your own storage", desc: "Region of the bucket" },
  { name: "store-acl", type: "string", value: "<acl>", group: "Your own storage", desc: "Access permissions of the object" },
  { name: "store-class", type: "string", value: "<class>", group: "Your own storage", choices: STORAGE_CLASSES, desc: "Storage class (Amazon S3)" },
  { name: "store-header", type: "list", value: "<k=v>", group: "Your own storage", desc: "HTTP header stored with the object, such as Cache-Control=max-age=31536000" },
  { name: "store-metadata", type: "list", value: "<k=v>", group: "Your own storage", desc: "Custom metadata stored with the object" },
  { name: "store-tag", type: "list", value: "<k=v>", group: "Your own storage", desc: "Object tag (Amazon S3)" },
  { name: "async", type: "boolean", group: "Delivery", desc: "Queue the job and return its ID at once" },
  { name: "webhook", type: "string", value: "<url>", group: "Delivery", desc: "Send the result to this URL when the job is done" },
  { name: "header", type: "list", value: "<k=v>", group: "Delivery", desc: "HTTP header the API sends when it fetches a URL input" },
  { name: "set", type: "list", value: "<path=value>", group: "Advanced", desc: "Set any API option by path, such as image.resize.mode=cover" },
  { name: "options", type: "string", value: "<json|@file>", group: "Advanced", desc: "API options as JSON, or @file.json to read them from a file" }
];
function optionsBuilder(flags) {
  const shared = read(flags);
  return {
    detached: shared.async || shared.webhook !== void 0 || shared.overrides.async === true || shared.overrides.webhook !== void 0,
    stored: shared.store !== void 0 || shared.overrides.store !== void 0,
    transforms: Object.keys(shared.formats).length > 0 || Object.keys(shared.resize).length > 0 || shared.codec !== void 0 || ["image", "video", "audio", "document"].some((kind) => {
      const value = shared.overrides[kind];
      return value !== void 0 && (value.resize !== void 0 || value.output !== void 0);
    }),
    build: (name, isUrl2) => build(shared, name, isUrl2)
  };
}
function read(flags) {
  const formats = {};
  for (const raw of flags.format ?? []) {
    for (const value of raw.split(",")) {
      const known = FORMATS[value.trim().toLowerCase().replace(/^\./, "")];
      if (!known) {
        throw new UsageError(
          `--format does not know "${value}"`,
          "Formats: jpeg, png, webp, avif (images), mp4, webm (video), mp3, opus (audio), pdf (documents)"
        );
      }
      if (formats[known.kind] && formats[known.kind] !== known.format) {
        throw new UsageError(
          `--format was given two ${known.kind} formats: ${formats[known.kind]} and ${known.format}`
        );
      }
      formats[known.kind] = known.format;
    }
  }
  const resize = {};
  if (typeof flags.resize === "string") {
    const match = /^(\d+)?\s*[x×]\s*(\d+)?$/i.exec(flags.resize.trim()) ?? /^(\d+)$/.exec(flags.resize.trim());
    if (!match || !match[1] && !match[2]) {
      throw new UsageError(`--resize takes WIDTHxHEIGHT, such as 1600x900, 1600x or x900. Got "${flags.resize}"`);
    }
    if (match[1]) {
      resize.width = Number(match[1]);
    }
    if (match[2]) {
      resize.height = Number(match[2]);
    }
  }
  if (flags.width !== void 0) {
    resize.width = flags.width;
  }
  if (flags.height !== void 0) {
    resize.height = flags.height;
  }
  for (const side of ["width", "height"]) {
    const value = resize[side];
    if (value !== void 0 && (!Number.isInteger(value) || value < 1)) {
      throw new UsageError(`--${side} must be a whole number of pixels, 1 or more`);
    }
  }
  if (typeof flags.mode === "string") {
    resize.mode = flags.mode;
  }
  if (typeof flags.gravity === "string") {
    resize.gravity = flags.gravity;
  }
  if (typeof flags.background === "string") {
    resize.background = flags.background;
  }
  if (flags.upscale !== void 0) {
    resize.upscale = flags.upscale;
  }
  const hasSize = resize.width !== void 0 || resize.height !== void 0;
  if (!hasSize && Object.keys(resize).length > 0) {
    throw new UsageError("--mode, --gravity, --background and --upscale need a size: add --resize, --width or --height");
  }
  let store;
  const storeFlags = Object.keys(flags).filter((name) => name.startsWith("store-"));
  if (typeof flags.store === "string") {
    if (typeof flags["store-bucket"] !== "string") {
      throw new UsageError("--store needs --store-bucket <name>");
    }
    store = clean({
      id: flags.store,
      bucket: flags["store-bucket"],
      path: flags["store-path"],
      region: flags["store-region"],
      acl: flags["store-acl"],
      class: flags["store-class"],
      headers: pairs(flags["store-header"], "--store-header"),
      metadata: pairs(flags["store-metadata"], "--store-metadata"),
      tags: pairs(flags["store-tag"], "--store-tag")
    });
  } else if (storeFlags.length > 0) {
    throw new UsageError(`--${storeFlags[0]} needs --store <connector id>`);
  }
  let overrides = {};
  if (typeof flags.options === "string") {
    const source = flags.options.startsWith("@") ? readOptionsFile(flags.options.slice(1)) : flags.options;
    try {
      overrides = JSON.parse(source);
    } catch (err) {
      throw new UsageError(`--options is not valid JSON: ${err.message}`);
    }
    if (typeof overrides !== "object" || overrides === null || Array.isArray(overrides)) {
      throw new UsageError("--options must be a JSON object");
    }
  }
  for (const entry of flags.set ?? []) {
    const separator = entry.indexOf("=");
    if (separator < 1) {
      throw new UsageError(`--set takes path=value, such as image.resize.mode=cover. Got "${entry}"`);
    }
    setPath(overrides, entry.slice(0, separator).trim(), parseValue(entry.slice(separator + 1)));
  }
  return {
    level: flags.level,
    formats,
    codec: flags.codec,
    resize,
    store,
    storePathIsDirectory: typeof flags["store-path"] === "string" && flags["store-path"].endsWith("/"),
    webhook: flags.webhook,
    async: flags.async === true,
    headers: pairs(flags.header, "--header"),
    overrides
  };
}
function build(shared, name, isUrl2) {
  const guessed = kindOf(name);
  const options = {};
  const kinds = ["image", "video", "audio", "document"].filter((kind) => !guessed || kind === guessed);
  for (const kind of kinds) {
    const section = {};
    if (shared.level) {
      section.compression = shared.level;
    }
    const output = {};
    if (shared.formats[kind]) {
      output.format = shared.formats[kind];
    }
    if (kind === "video" && shared.codec) {
      output.codec = shared.codec;
    }
    if (Object.keys(output).length > 0) {
      section.output = output;
    }
    const { width: width2, height, mode, gravity, background, upscale } = shared.resize;
    if ((kind === "image" || kind === "video") && (width2 !== void 0 || height !== void 0)) {
      const resize = clean({ width: width2, height, mode, background });
      if (kind === "image") {
        if (mode === "exact") {
          delete resize.mode;
        }
        if (gravity !== void 0) {
          resize.gravity = gravity;
        }
      } else {
        if (background !== void 0 && !/^#?[0-9a-f]{3,8}$/i.test(background)) {
          delete resize.background;
        }
        if (upscale !== void 0) {
          resize.upscale = upscale;
        }
      }
      section.resize = resize;
    }
    if (Object.keys(section).length > 0) {
      options[kind] = section;
    }
  }
  if (shared.store) {
    const store = { ...shared.store };
    if (shared.storePathIsDirectory) {
      store.path = `${String(store.path).replace(/^\/+/, "")}${name}`;
    }
    options.store = store;
  }
  if (shared.webhook) {
    options.webhook = { url: shared.webhook };
  }
  if (shared.async) {
    options.async = true;
  }
  if (isUrl2 && shared.headers) {
    options.headers = shared.headers;
  }
  return merge(options, shared.overrides);
}
function readOptionsFile(path) {
  try {
    return readFileSync2(path, "utf8");
  } catch {
    throw new UsageError(`--options: cannot read ${path}`);
  }
}
function clean(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== void 0));
}
function parseValue(raw) {
  const text2 = raw.trim();
  if (/^(true|false|null|-?\d+(\.\d+)?|\[.*\]|\{.*\}|".*")$/s.test(text2)) {
    try {
      return JSON.parse(text2);
    } catch {
      return text2;
    }
  }
  return text2;
}
function setPath(target, path, value) {
  const keys = path.split(".").filter(Boolean);
  if (keys.length === 0 || keys.some((key) => key === "__proto__" || key === "constructor" || key === "prototype")) {
    throw new UsageError(`--set: "${path}" is not a valid option path`);
  }
  let node = target;
  for (const key of keys.slice(0, -1)) {
    if (typeof node[key] !== "object" || node[key] === null || Array.isArray(node[key])) {
      node[key] = {};
    }
    node = node[key];
  }
  node[keys[keys.length - 1]] = value;
}
function merge(base, extra) {
  const result = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const current = result[key];
    if (typeof value === "object" && value !== null && !Array.isArray(value) && typeof current === "object" && current !== null && !Array.isArray(current)) {
      result[key] = merge(current, value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

// src/files.ts
var SKIPPED_DIRECTORIES = /* @__PURE__ */ new Set(["node_modules", ".git", ".svn", ".hg", ".DS_Store", "__MACOSX"]);
var isUrl = (value) => /^https?:\/\//i.test(value);
function globToRegExp(glob) {
  let pattern = "";
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index];
    if (char === "*") {
      if (glob[index + 1] === "*") {
        if (glob[index + 2] === "/") {
          pattern += "(?:.*/)?";
          index += 2;
        } else {
          pattern += ".*";
          index++;
        }
      } else {
        pattern += "[^/]*";
      }
    } else if (char === "?") {
      pattern += "[^/]";
    } else if (char === "{") {
      const end = glob.indexOf("}", index);
      if (end === -1) {
        pattern += "\\{";
      } else {
        const choices = glob.slice(index + 1, end).split(",").map(escape);
        pattern += `(?:${choices.join("|")})`;
        index = end;
      }
    } else {
      pattern += escape(char);
    }
  }
  return new RegExp(`^${pattern}$`, "i");
}
function escape(text2) {
  return text2.replace(/[.+^$()|[\]\\{}*?]/g, "\\$&");
}
function matcher(globs) {
  const tests = globs.map((glob) => {
    const expression = globToRegExp(glob.replace(/^\.\//, ""));
    return glob.includes("/") ? (path) => expression.test(path) : (path) => expression.test(basename(path));
  });
  return (path) => tests.some((test) => test(path));
}
var posix = (path) => sep === "/" ? path : path.split(sep).join("/");
function collectInputs(args, options) {
  const inputs = [];
  const seen = /* @__PURE__ */ new Set();
  const included = options.include.length > 0 ? matcher(options.include) : null;
  const excluded = options.exclude.length > 0 ? matcher(options.exclude) : null;
  let ignored = 0;
  const wanted = (path, name) => {
    const kind = kindOf(name);
    if (options.kinds.length > 0 && (!kind || !options.kinds.includes(kind))) {
      return false;
    }
    if (included && !included(path)) {
      return false;
    }
    if (excluded?.(path)) {
      return false;
    }
    return true;
  };
  const addFile = (path, relativePath, explicit, size) => {
    const key = resolve2(path);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    inputs.push({
      type: "file",
      source: path,
      label: path,
      name: basename(path),
      relative: relativePath,
      size,
      explicit
    });
  };
  const walk = (directory, root, depth) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (err) {
      throw new UsageError(`Cannot read ${directory}: ${err.code ?? err}`);
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const path = join2(directory, entry.name);
      if (!options.hidden && entry.name.startsWith(".")) {
        continue;
      }
      if (entry.isDirectory()) {
        if ((options.recursive || depth < 0) && !SKIPPED_DIRECTORIES.has(entry.name)) {
          walk(path, root, depth + 1);
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const relativePath = posix(relative(root, path));
      if (!options.all && !kindOf(entry.name) || options.suffix && basename(entry.name, extname2(entry.name)).endsWith(options.suffix) || !wanted(relativePath, entry.name)) {
        ignored++;
        continue;
      }
      addFile(path, relativePath, false, statSync(path).size);
    }
  };
  for (const arg of args) {
    if (arg === "-") {
      if (inputs.some((input) => input.type === "stdin")) {
        throw new UsageError("Standard input (-) can only be given once");
      }
      inputs.push({ type: "stdin", source: "-", label: "stdin", name: "file", relative: "file", size: null, explicit: true });
      continue;
    }
    if (isUrl(arg)) {
      if (!seen.has(arg)) {
        seen.add(arg);
        inputs.push({ type: "url", source: arg, label: urlLabel(arg), name: urlName(arg), relative: urlName(arg), size: null, explicit: true });
      }
      continue;
    }
    let stats;
    try {
      stats = statSync(arg);
    } catch {
      if (/[*?{]/.test(arg)) {
        const before = inputs.length;
        expandGlob(arg, options, wanted, addFile);
        if (inputs.length === before) {
          throw new UsageError(`No files match ${arg}`);
        }
        continue;
      }
      throw new UsageError(
        `${arg}: no such file or directory`,
        /^[\w-]+\.[a-z]{2,}(\/|$)/i.test(arg) ? `For a URL, include the scheme: https://${arg}` : void 0
      );
    }
    if (stats.isDirectory()) {
      walk(arg, arg, 0);
    } else if (stats.isFile()) {
      if (wanted(posix(arg), basename(arg))) {
        addFile(arg, basename(arg), true, stats.size);
      } else {
        ignored++;
      }
    } else {
      throw new UsageError(`${arg} is not a regular file`);
    }
  }
  return { inputs, ignored };
}
function expandGlob(pattern, options, wanted, addFile) {
  const normalized = posix(pattern);
  const parts = normalized.split("/");
  const firstWild = parts.findIndex((part) => /[*?{]/.test(part));
  const root = parts.slice(0, firstWild).join("/") || (normalized.startsWith("/") ? "/" : ".");
  const expression = globToRegExp(parts.slice(firstWild).join("/"));
  const deep = parts.slice(firstWild).length > 1;
  const visit = (directory) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const path = join2(directory, entry.name);
      const relativePath = posix(relative(root, path));
      if (entry.isDirectory()) {
        if (deep && !SKIPPED_DIRECTORIES.has(entry.name) && (options.hidden || !entry.name.startsWith("."))) {
          visit(path);
        }
      } else if (entry.isFile() && expression.test(relativePath) && wanted(relativePath, entry.name)) {
        addFile(path, relativePath, true, statSync(path).size);
      }
    }
  };
  visit(root);
}
function urlName(url) {
  try {
    const parsed = new URL(url);
    const last = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() ?? "");
    const safe = last.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
    return safe && safe !== "." && safe !== ".." ? safe : "download";
  } catch {
    return "download";
  }
}
function urlLabel(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}
function withFormat(name, inputFormat, outputFormat) {
  if (!outputFormat || outputFormat === inputFormat) {
    return name;
  }
  const extension = extname2(name);
  const wantedExtension = extensionOf(outputFormat);
  if (extensionOf(extension.slice(1).toLowerCase()) === wantedExtension) {
    return name;
  }
  return `${extension ? name.slice(0, -extension.length) : name}.${wantedExtension}`;
}
function outputPath(input, plan, inputFormat, outputFormat) {
  if (plan.file) {
    return plan.file;
  }
  if (plan.directory) {
    return join2(plan.directory, withFormat(input.relative, inputFormat, outputFormat));
  }
  const converted = withFormat(input.name, inputFormat, outputFormat);
  if (input.type !== "file") {
    return converted;
  }
  const directory = dirname2(input.source);
  if (plan.inPlace) {
    return join2(directory, converted);
  }
  if (converted !== input.name) {
    return join2(directory, converted);
  }
  return join2(directory, addSuffix(converted, plan.suffix || ".min"));
}
function addSuffix(name, suffix) {
  const extension = extname2(name);
  return `${extension ? name.slice(0, -extension.length) : name}${suffix}${extension}`;
}

// src/commands/compress.ts
var KINDS = ["image", "video", "audio", "document"];
var COMPRESS_FLAGS = [
  { name: "output", short: "o", type: "string", value: "<path>", group: "Output", desc: "Write the result here. A folder when there are several inputs" },
  { name: "out-dir", short: "d", type: "string", value: "<dir>", group: "Output", desc: "Write results to this folder, keeping the folder structure" },
  { name: "in-place", short: "i", type: "boolean", group: "Output", aliases: ["overwrite"], desc: "Replace the original files" },
  { name: "backup", type: "boolean", group: "Output", desc: "With --in-place, keep each original as <name>.orig" },
  { name: "suffix", type: "string", value: "<text>", group: "Output", desc: 'Added before the extension of a result (default ".min")' },
  { name: "stdout", type: "boolean", group: "Output", desc: "Write the result of a single input to standard output" },
  { name: "no-download", type: "boolean", group: "Output", aliases: ["url-only"], desc: "Do not save results; print their download URLs" },
  { name: "skip-existing", short: "n", type: "boolean", group: "Output", desc: "Skip inputs whose result already exists" },
  { name: "keep-larger", type: "boolean", group: "Output", desc: "Save a result even when it is not smaller than the original" },
  { name: "filename", type: "string", value: "<name>", group: "Output", desc: "File name to send for standard input, such as photo.jpg" },
  ...PROCESSING_FLAGS,
  { name: "recursive", short: "r", type: "boolean", group: "Choosing files", desc: "Go into subfolders" },
  { name: "include", type: "list", value: "<glob>", group: "Choosing files", desc: 'Only files that match, such as "*.png" or "hero/**"' },
  { name: "exclude", type: "list", value: "<glob>", group: "Choosing files", desc: "Leave out files that match" },
  { name: "type", short: "t", type: "list", value: "<kind>", group: "Choosing files", desc: "Only these kinds: image, video, audio, document" },
  { name: "all", short: "a", type: "boolean", group: "Choosing files", desc: "Take every file in a folder, also kinds the CLI does not recognize" },
  { name: "hidden", type: "boolean", group: "Choosing files", desc: "Include files and folders whose names start with a dot" },
  { name: "concurrency", short: "c", type: "number", value: "<n>", group: "Running", desc: "Files processed at the same time (default 4)" },
  { name: "dry-run", type: "boolean", group: "Running", desc: "Show what would be done without sending anything" },
  { name: "fail-fast", type: "boolean", group: "Running", desc: "Stop at the first file that fails" },
  { name: "preset", short: "p", type: "list", value: "<name>", group: "Running", desc: "Use a named bundle of options from .cmpsrrc.json" },
  { name: "idempotency-key", type: "string", value: "<key>", group: "Running", desc: "Idempotency key for a single input (one is generated by default)" },
  { name: "timeout", type: "number", value: "<seconds>", group: "Running", desc: "Give up on a request after this long (default 630)" },
  { name: "retries", type: "number", value: "<n>", group: "Running", desc: "Retries after a network or server error (default 2)" }
];
function readPlan(flags, ctx, inputCount) {
  const plan = {
    inPlace: flags["in-place"] === true,
    suffix: flags.suffix ?? ctx.setting("suffix") ?? ".min",
    stdout: flags.stdout === true
  };
  const output = flags.output;
  const outDir = flags["out-dir"] ?? (output || plan.inPlace || plan.stdout ? void 0 : ctx.setting("out-dir"));
  if (output === "-") {
    plan.stdout = true;
  } else if (output !== void 0) {
    const isDirectory = /[\\/]$/.test(output) || existsSync3(output) && statSync2(output).isDirectory();
    if (isDirectory || inputCount > 1) {
      plan.directory = output;
    } else {
      plan.file = output;
    }
  }
  if (outDir !== void 0) {
    if (plan.file || plan.directory) {
      throw new UsageError("Use either --output or --out-dir, not both");
    }
    plan.directory = outDir;
  }
  const targets = [plan.file ?? plan.directory, plan.inPlace, plan.stdout].filter(Boolean).length;
  if (targets > 1) {
    throw new UsageError("--output/--out-dir, --in-place and --stdout cannot be combined");
  }
  if (plan.stdout && inputCount > 1) {
    throw new UsageError("--stdout takes a single input");
  }
  if (flags.backup === true && !plan.inPlace) {
    throw new UsageError("--backup only makes sense with --in-place");
  }
  if (plan.suffix && /[\\/]/.test(plan.suffix)) {
    throw new UsageError("--suffix cannot contain a slash");
  }
  return plan;
}
function createRunner(flags, ctx, inputCount, client) {
  const plan = readPlan(flags, ctx, inputCount);
  const builder = optionsBuilder(flags);
  const noDownload = flags["no-download"] === true || builder.detached || builder.stored;
  const formats = formatFlags(flags);
  if (builder.detached && (plan.file || plan.directory || plan.inPlace || plan.stdout)) {
    throw new UsageError("--async and --webhook return before there is a result, so there is nothing to save. Remove the output option.");
  }
  if (typeof flags["idempotency-key"] === "string" && inputCount > 1) {
    throw new UsageError("--idempotency-key takes a single input: every job needs a key of its own");
  }
  const say = (line) => {
    if (term.json) {
      return;
    }
    if (plan.stdout) {
      note(line);
    } else if (!term.quiet) {
      out(line);
    }
  };
  let fatal = false;
  const run2 = async (input, labelWidth) => {
    const started = Date.now();
    const label = pad(truncate(input.label, labelWidth), labelWidth);
    const progress = { phase: "waiting", done: 0, total: input.size, started };
    const result = { input, status: "failed", job: null, path: null, reason: null, error: null, ms: 0 };
    const predicted = formats[kindOf(input.name)] ?? null;
    if (flags["skip-existing"] === true && !noDownload && !plan.stdout && !plan.inPlace) {
      const target = outputPath(input, plan, null, predicted);
      if (existsSync3(target)) {
        result.status = "skipped";
        result.path = target;
        result.reason = "result exists";
        say(`${sym.skip} ${label}  ${c.dim(`skipped, ${target} exists`)}`);
        return result;
      }
    }
    if (flags["dry-run"] === true) {
      result.status = "planned";
      result.path = noDownload || plan.stdout ? null : outputPath(input, plan, null, predicted);
      const size = input.size === null ? "" : `  ${c.dim(bytes(input.size))}`;
      const target = plan.stdout ? "stdout" : result.path ?? (builder.detached ? "queued" : "URL only");
      say(`${sym.info} ${label}${size}  ${sym.arrow} ${target}`);
      return result;
    }
    const row = live.add(() => renderRow(label, progress));
    const done = (line) => {
      live.remove(row);
      say(line);
    };
    try {
      if (!client) {
        throw new Error("No API client");
      }
      const options = builder.build(input.name, input.type === "url");
      const hooks = {
        idempotencyKey: flags["idempotency-key"],
        onUpload(sent, total) {
          progress.phase = "uploading";
          progress.done = sent;
          progress.total = total;
        },
        onProcessing() {
          progress.phase = "processing";
        },
        onPolling() {
          progress.phase = "processing";
        },
        onRetry(attempt, why) {
          progress.phase = "waiting";
          if (term.verbose) {
            note(c.dim(`  ${input.label}: retry ${attempt} (${why})`));
          }
        }
      };
      let job;
      if (input.type === "url") {
        job = await client.fetchUrl(input.source, options, hooks);
      } else if (input.type === "stdin") {
        progress.phase = "reading";
        const data = await readStdin();
        if (data.length === 0) {
          throw new UsageError("Standard input is empty");
        }
        job = await client.upload({ data }, input.name, options, hooks);
      } else {
        job = await client.upload({ path: input.source, size: input.size ?? 0 }, input.name, options, hooks);
      }
      result.job = job;
      if (builder.detached) {
        result.status = "enqueued";
        done(`${sym.info} ${label}  ${c.dim("queued")}  ${job.id}`);
        return result;
      }
      const inputSize = job.input?.size ?? input.size ?? 0;
      const outputSize = job.output?.size ?? 0;
      const sizes = `${bytes(inputSize)} ${sym.arrow} ${c.bold(bytes(outputSize))}  ${percent(inputSize, outputSize)}`;
      if (noDownload || !job.url) {
        result.status = "completed";
        done(`${sym.ok} ${label}  ${sizes}${job.url ? `  ${c.dim(job.url)}` : ""}`);
        return result;
      }
      const onDownload = (received, total) => {
        progress.phase = "downloading";
        progress.done = received;
        progress.total = total ?? outputSize;
      };
      if (plan.stdout) {
        await pipeBody(job.url, process.stdout, onDownload, ctx.signal);
        result.status = "completed";
        done(`${sym.ok} ${label}  ${sizes}`);
        return result;
      }
      const smaller = outputSize < inputSize;
      const wanted = smaller || builder.transforms || flags["keep-larger"] === true || input.type !== "file";
      const target = outputPath(input, plan, job.input?.format ?? null, job.output?.format ?? null);
      const samePath = input.type === "file" && resolve3(target) === resolve3(input.source);
      if (!wanted) {
        result.status = "unchanged";
        result.reason = "already optimized";
        if ((plan.file || plan.directory) && !samePath) {
          await mkdir(dirname3(target), { recursive: true });
          await copyFile(input.source, target);
          result.path = target;
        }
        done(`${sym.skip} ${label}  ${bytes(inputSize)}  ${c.dim(result.path ? `already optimized, copied to ${result.path}` : "already optimized")}`);
        return result;
      }
      await mkdir(dirname3(target), { recursive: true });
      if (plan.inPlace && flags.backup === true && input.type === "file" && !existsSync3(`${input.source}.orig`)) {
        await copyFile(input.source, `${input.source}.orig`);
      }
      await download(job.url, target, onDownload, ctx.signal);
      if (plan.inPlace && input.type === "file" && !samePath) {
        await rm2(input.source, { force: true });
      }
      result.status = "completed";
      result.path = target;
      done(`${sym.ok} ${label}  ${sizes}  ${sym.arrow} ${target}`);
      return result;
    } catch (err) {
      if (ctx.signal.aborted) {
        result.reason = "cancelled";
        return result;
      }
      const explained = explain(err, ctx);
      live.remove(row);
      result.error = explained;
      fatal ||= explained.fatal;
      if (!term.json) {
        const ref = reference(explained);
        const lines = [`${sym.fail} ${label}  ${c.red(explained.message)}`];
        for (const detail of explained.details) {
          lines.push(`  ${c.dim("-")} ${detail}`);
        }
        if (ref) {
          lines.push(`  ${c.dim(ref)}`);
        }
        live.above(lines.join("\n"), process.stderr);
      }
      return result;
    } finally {
      live.remove(row);
      result.ms = Date.now() - started;
    }
  };
  return {
    plan,
    run: run2,
    get fatal() {
      return fatal;
    }
  };
}
function formatFlags(flags) {
  const kinds = { jpeg: "image", jpg: "image", png: "image", webp: "image", avif: "image", mp4: "video", webm: "video", mp3: "audio", opus: "audio", pdf: "document" };
  const result = {};
  for (const raw of flags.format ?? []) {
    for (const value of raw.split(",")) {
      const format = value.trim().toLowerCase();
      const kind = kinds[format];
      if (kind) {
        result[kind] = format === "jpg" ? "jpeg" : format;
      }
    }
  }
  return result;
}
function renderRow(label, progress) {
  const elapsed = c.dim(duration(Date.now() - progress.started));
  if ((progress.phase === "uploading" || progress.phase === "downloading") && progress.total) {
    const fraction = progress.done / progress.total;
    return `${live.frame} ${label}  ${c.dim(pad(progress.phase, 11))} ${bar(fraction)} ${pad(`${Math.round(fraction * 100)}%`, 4, "right")}`;
  }
  return `${live.frame} ${label}  ${c.dim(pad(progress.phase === "processing" ? "compressing" : progress.phase, 11))} ${elapsed}`;
}
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}
async function pool(items, limit, work, stop) {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop()) {
      await work(items[next++]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}
function toJson(result) {
  const { job } = result;
  const inputSize = job?.input?.size ?? result.input.size;
  const outputSize = job?.output?.size ?? null;
  const done = result.status === "completed" || result.status === "unchanged";
  return {
    input: result.input.source,
    type: result.input.type,
    status: result.status,
    job_id: job?.id ?? null,
    path: result.path,
    url: job?.url ?? null,
    input_size: inputSize,
    output_size: done ? outputSize : null,
    saved_bytes: done && inputSize !== null && outputSize !== null ? inputSize - outputSize : null,
    saved_percent: done && inputSize && outputSize !== null ? Math.round((inputSize - outputSize) / inputSize * 1e3) / 10 : null,
    input_format: job?.input?.format ?? null,
    output_format: job?.output?.format ?? null,
    reason: result.reason,
    error: result.error ? { code: result.error.code, message: result.error.message, request_id: result.error.requestId, details: result.error.details, hint: result.error.hint } : null,
    duration_ms: result.ms
  };
}
function totals(results, total, ms) {
  const done = results.filter((result) => result.status === "completed" || result.status === "unchanged");
  const inputBytes = done.reduce((sum, result) => sum + (result.job?.input?.size ?? 0), 0);
  const outputBytes = done.reduce((sum, result) => sum + (result.job?.output?.size ?? 0), 0);
  const count2 = (status2) => results.filter((result) => result.status === status2).length;
  return {
    total,
    completed: count2("completed"),
    unchanged: count2("unchanged"),
    enqueued: count2("enqueued"),
    skipped: count2("skipped") + (total - results.length),
    failed: count2("failed"),
    input_bytes: inputBytes,
    output_bytes: outputBytes,
    saved_bytes: inputBytes - outputBytes,
    duration_ms: ms
  };
}
function readWalkOptions(flags, ctx) {
  const kinds = (flags.type ?? []).flatMap((value) => value.split(",")).map((value) => value.trim().toLowerCase().replace(/s$/, ""));
  for (const kind of kinds) {
    if (!KINDS.includes(kind)) {
      throw new UsageError(`--type does not know "${kind}"`, `Kinds: ${KINDS.join(", ")}`);
    }
  }
  return {
    recursive: flags.recursive === true,
    all: flags.all === true,
    hidden: flags.hidden === true,
    include: flags.include ?? [],
    exclude: flags.exclude ?? [],
    kinds,
    suffix: flags["in-place"] === true ? "" : flags.suffix ?? ctx.setting("suffix") ?? ".min"
  };
}
function readConcurrency(flags, ctx) {
  const value = flags.concurrency ?? ctx.setting("concurrency") ?? 4;
  if (!Number.isInteger(value) || value < 1 || value > 32) {
    throw new UsageError("--concurrency must be a whole number from 1 to 32");
  }
  return value;
}
async function compress(positionals, flags, ctx) {
  if (positionals.length === 0) {
    if (!process.stdin.isTTY) {
      positionals = ["-"];
    } else {
      throw new UsageError("Nothing to compress", "Give files, folders or URLs: cmpsr photo.jpg");
    }
  }
  const { inputs, ignored } = collectInputs(positionals, readWalkOptions(flags, ctx));
  if (inputs.length === 0) {
    throw new UsageError(
      "No files to compress",
      ignored > 0 ? `${ignored} ${ignored === 1 ? "file was" : "files were"} left out. Use --all to take every file, or check --include, --exclude and --type.` : void 0
    );
  }
  const stdin = inputs.find((input) => input.type === "stdin");
  if (stdin) {
    if (typeof flags.filename === "string") {
      stdin.name = stdin.relative = flags.filename;
    }
    if (!flags.output && !flags["out-dir"] && !flags["no-download"] && !flags.async && !flags.webhook && !flags.store && !process.stdout.isTTY) {
      flags.stdout = true;
    } else if (!flags.output && !flags["out-dir"] && !flags.stdout && !flags["no-download"] && !flags.async && !flags.webhook && !flags.store) {
      throw new UsageError("Where should the result go?", "Add -o <file>, or redirect the output: cmpsr - < in.jpg > out.jpg");
    }
  }
  const dryRun = flags["dry-run"] === true;
  const concurrency = readConcurrency(flags, ctx);
  const client = dryRun ? null : ctx.client({ retries: flags.retries, timeout: flags.timeout });
  const runner = createRunner(flags, ctx, inputs.length, client);
  const labelWidth = Math.min(Math.max(...inputs.map((input) => [...input.label].length)), 44);
  const results = [];
  const started = Date.now();
  const many = inputs.length > 1;
  if (dryRun) {
    note(c.dim(`Dry run: nothing is sent. ${inputs.length} ${inputs.length === 1 ? "file" : "files"} would be processed.`));
  }
  if (many && !dryRun) {
    let finished = 0;
    live.footer(() => c.dim(`  ${finished}/${inputs.length} done`));
    await pool(
      inputs,
      concurrency,
      async (input) => {
        results.push(await runner.run(input, labelWidth));
        finished++;
      },
      () => ctx.signal.aborted || runner.fatal || flags["fail-fast"] === true && results.some((result) => result.status === "failed")
    );
    live.footer(null);
  } else {
    for (const input of inputs) {
      results.push(await runner.run(input, labelWidth));
    }
  }
  live.stop();
  const failed = results.filter((result) => result.status === "failed");
  const notRun = inputs.length - results.length;
  if (term.json) {
    process.stdout.write(`${JSON.stringify({ results: results.map(toJson), summary: totals(results, inputs.length, Date.now() - started) }, null, 2)}
`);
  } else if (many && !dryRun) {
    summary(results, notRun, Date.now() - started);
  }
  const fatal = failed.find((result) => result.error?.fatal);
  if (fatal?.error?.hint && !term.json) {
    note(`
${fatal.error.hint}`);
  } else if (failed.length === 1 && !many && failed[0]?.error?.hint && !term.json) {
    note(`  ${failed[0].error.hint}`);
  }
  if (ctx.signal.aborted) {
    return 130;
  }
  if (failed.some((result) => result.error?.exitCode === 3)) {
    return 3;
  }
  if (failed.some((result) => result.error?.exitCode === 2)) {
    return 2;
  }
  return failed.length > 0 || notRun > 0 ? 1 : 0;
}
function summary(results, notRun, ms) {
  const done = results.filter((result) => result.status === "completed" || result.status === "unchanged");
  const inputBytes = done.reduce((sum, result) => sum + (result.job?.input?.size ?? 0), 0);
  const outputBytes = done.reduce((sum, result) => sum + (result.status === "unchanged" ? result.job?.input?.size ?? 0 : result.job?.output?.size ?? 0), 0);
  const count2 = (status2) => results.filter((result) => result.status === status2).length;
  const parts = [];
  if (done.length > 0) {
    const saved = inputBytes - outputBytes;
    parts.push(
      `${c.bold(String(done.length))} ${done.length === 1 ? "file" : "files"}`,
      `${bytes(inputBytes)} ${sym.arrow} ${c.bold(bytes(outputBytes))}`,
      saved > 0 ? c.green(`saved ${bytes(saved)} (${(saved / inputBytes * 100).toFixed(1)}%)`) : c.dim("nothing saved")
    );
  }
  if (count2("enqueued") > 0) {
    parts.push(`${count2("enqueued")} queued`);
  }
  if (count2("skipped") > 0) {
    parts.push(c.dim(`${count2("skipped")} skipped`));
  }
  if (count2("failed") > 0) {
    parts.push(c.red(`${count2("failed")} failed`));
  }
  if (notRun > 0) {
    parts.push(c.yellow(`${notRun} not started`));
  }
  parts.push(c.dim(duration(ms)));
  note("");
  note(parts.join(`  ${sym.dot}  `));
  if (count2("enqueued") > 0) {
    note(c.dim("Check a queued job with: cmpsr jobs get <id>"));
  }
  if (count2("unchanged") === done.length && done.length > 0) {
    warn("Every file was already as small as it gets at this level. Try --level ultra.");
  }
}

// src/commands/completion.ts
async function table() {
  const { COMMANDS: COMMANDS2, GLOBAL_FLAGS: GLOBAL_FLAGS2 } = await import("./cli.js");
  return { commands: COMMANDS2, globals: GLOBAL_FLAGS2.filter((flag2) => !flag2.hidden) };
}
var names = (flags) => flags.filter((flag2) => !flag2.hidden).map((flag2) => `--${flag2.name}`).join(" ");
function bash(commands, globals) {
  const cases = commands.map((command) => `        ${command.name}) options="${names(command.flags)}" ;;`).join("\n");
  return `# cmpsr completion for bash
_cmpsr() {
    local current="\${COMP_WORDS[COMP_CWORD]}"
    local command="\${COMP_WORDS[1]}"
    local commands="${commands.map((command) => command.name).join(" ")}"
    local globals="${names(globals)}"
    local options=""

    case "$command" in
${cases}
        *) options="${names(commands[0]?.flags ?? [])}" ;;
    esac

    if [[ "$current" == -* ]]; then
        COMPREPLY=($(compgen -W "$options $globals" -- "$current"))
    elif [[ $COMP_CWORD -eq 1 ]]; then
        COMPREPLY=($(compgen -W "$commands" -- "$current") $(compgen -f -- "$current"))
    else
        COMPREPLY=($(compgen -f -- "$current"))
    fi
}

complete -o filenames -F _cmpsr cmpsr
`;
}
var zshEscape = (text2) => text2.replace(/'/g, "'\\''").replace(/[[\]:]/g, "\\$&");
function zsh(commands, globals) {
  const option = (flag2) => `'--${flag2.name}[${zshEscape(flag2.desc)}]${flag2.type === "boolean" ? "" : flag2.choices ? `:value:(${flag2.choices.join(" ")})` : ":value:_files"}'`;
  const cases = commands.map((command) => `        ${command.name})
            _arguments -s ${[...command.flags, ...globals].filter((flag2) => !flag2.hidden).map(option).join(" \\\n                ")} '*:file:_files'
            ;;`).join("\n");
  return `#compdef cmpsr
# cmpsr completion for zsh

_cmpsr() {
    local -a commands
    commands=(
${commands.map((command) => `        '${command.name}:${zshEscape(command.summary)}'`).join("\n")}
    )

    if (( CURRENT == 2 )) && [[ "\${words[2]}" != -* ]]; then
        _describe -t commands 'command' commands
        _files
        return
    fi

    case "\${words[2]}" in
${cases}
        *)
            _arguments -s ${[...commands[0]?.flags ?? [], ...globals].filter((flag2) => !flag2.hidden).map(option).join(" \\\n                ")} '*:file:_files'
            ;;
    esac
}

if [[ "\${zsh_eval_context[-1]}" == "loadautofunc" ]]; then
    _cmpsr "$@"
else
    compdef _cmpsr cmpsr
fi
`;
}
function fish(commands, globals) {
  const quote2 = (text2) => `'${text2.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  const list2 = commands.map((command) => command.name).join(" ");
  const lines = ["# cmpsr completion for fish"];
  for (const command of commands) {
    lines.push(`complete -c cmpsr -n "not __fish_seen_subcommand_from ${list2}" -a ${command.name} -d ${quote2(command.summary)}`);
  }
  const flagLine = (flag2, condition) => `complete -c cmpsr ${condition} -l ${flag2.name}${flag2.short ? ` -s ${flag2.short}` : ""}${flag2.type === "boolean" ? "" : " -r"}${flag2.choices ? ` -a ${quote2(flag2.choices.join(" "))}` : ""} -d ${quote2(flag2.desc)}`;
  for (const flag2 of globals) {
    lines.push(flagLine(flag2, ""));
  }
  for (const command of commands) {
    for (const flag2 of command.flags.filter((entry) => !entry.hidden)) {
      lines.push(flagLine(flag2, `-n "__fish_seen_subcommand_from ${command.name}"`));
    }
  }
  for (const flag2 of (commands[0]?.flags ?? []).filter((entry) => !entry.hidden)) {
    lines.push(flagLine(flag2, `-n "not __fish_seen_subcommand_from ${list2}"`));
  }
  return `${lines.join("\n")}
`;
}
async function completion(positionals) {
  const shell = positionals[0] ?? (process.env.SHELL ?? "").split("/").pop();
  const { commands, globals } = await table();
  switch (shell) {
    case "bash":
      process.stdout.write(bash(commands, globals));
      return 0;
    case "zsh":
      process.stdout.write(zsh(commands, globals));
      return 0;
    case "fish":
      process.stdout.write(fish(commands, globals));
      return 0;
    default:
      throw new UsageError("Usage: cmpsr completion <bash|zsh|fish>");
  }
}

// src/commands/jobs.ts
import { mkdir as mkdir2 } from "fs/promises";
import { dirname as dirname4, join as join3 } from "path";
import { existsSync as existsSync4, statSync as statSync3 } from "fs";
function show(job) {
  if (term.json) {
    process.stdout.write(`${JSON.stringify(job, null, 2)}
`);
    return;
  }
  const status2 = job.status === "completed" ? c.green(job.status) : job.status === "failed" ? c.red(job.status) : c.yellow(job.status);
  const rows = [
    ["Job", job.id],
    ["Status", status2]
  ];
  if (job.input) {
    rows.push(["Input", `${job.input.name} ${c.dim(`${job.input.format}, ${bytes(job.input.size)}`)}`]);
  }
  if (job.output) {
    rows.push(["Output", `${job.output.name} ${c.dim(`${job.output.format}, ${bytes(job.output.size)}`)}`]);
  }
  if (job.input && job.output) {
    rows.push(["Change", percent(job.input.size, job.output.size)]);
  }
  if (job.error) {
    rows.push(["Error", `${c.red(job.error.message)} ${c.dim(job.error.code)}`]);
  }
  if (job.url) {
    rows.push(["URL", job.url]);
  }
  for (const line of fields(rows)) {
    out(line);
  }
}
async function save(job, flags, ctx) {
  if (!job.url) {
    throw new UsageError(`Job ${job.id} has no file to download.`, "Results that went to your own storage are not kept by Compressor.");
  }
  const output = flags.output;
  if (output === "-" || flags.stdout === true) {
    await pipeBody(job.url, process.stdout, void 0, ctx.signal);
    return;
  }
  const name = withFormat(job.output?.name || job.input?.name || job.id, job.input?.format ?? null, job.output?.format ?? null);
  const isDirectory = output !== void 0 && (/[\\/]$/.test(output) || existsSync4(output) && statSync3(output).isDirectory());
  const target = output === void 0 ? name : isDirectory ? join3(output, name) : output;
  const wait = spinner(`Downloading ${name}`);
  try {
    await mkdir2(dirname4(target), { recursive: true });
    await download(job.url, target, void 0, ctx.signal);
  } catch (err) {
    wait.stop();
    throw err;
  }
  wait.succeed(`Saved ${c.bold(target)}${job.output ? c.dim(` (${bytes(job.output.size)})`) : ""}`);
}
async function jobs(positionals, flags, ctx) {
  const [action, id] = positionals;
  if (!action || !["get", "wait", "download"].includes(action)) {
    throw new UsageError("Usage: cmpsr jobs <get|wait|download> <job id>");
  }
  if (!id) {
    throw new UsageError(`Usage: cmpsr jobs ${action} <job id>`);
  }
  const client = ctx.client();
  if (action === "get") {
    const job2 = await client.job(id);
    show(job2);
    return job2.status === "failed" ? 1 : 0;
  }
  let job = await client.job(id);
  if (job.status === "enqueued" || job.status === "processing") {
    const wait = spinner(`Job ${id} is ${job.status}`);
    try {
      job = await client.wait(id, (current) => wait.update(`Job ${id} is ${current.status}`), (flags.timeout ?? 900) * 1e3);
    } catch (err) {
      wait.stop();
      if (err instanceof JobFailedError) {
        show(err.job);
        return 1;
      }
      throw err;
    }
    wait.stop();
  }
  if (job.status === "failed") {
    show(job);
    return 1;
  }
  if (action === "download" || flags.output !== void 0 || flags.stdout === true) {
    await save(job, flags, ctx);
    if (term.json && flags.stdout !== true && flags.output !== "-") {
      process.stdout.write(`${JSON.stringify(job, null, 2)}
`);
    }
  } else {
    show(job);
  }
  return 0;
}

// src/mcp/server.ts
import { createInterface } from "readline";
var PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
var ToolInputError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ToolInputError";
  }
};
var PARSE_ERROR = -32700;
var INVALID_REQUEST = -32600;
var METHOD_NOT_FOUND = -32601;
var INVALID_PARAMS = -32602;
function serve(options) {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const log = options.log ?? ((line) => process.stderr.write(`${line}
`));
  const running = /* @__PURE__ */ new Map();
  const tools = new Map(options.tools.map((tool) => [tool.name, tool]));
  let closed = false;
  const send = (message) => {
    if (!closed) {
      output.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}
`);
    }
  };
  const reply = (id, result) => send({ id, result });
  const refuse = (id, code, message) => send({ id, error: { code, message } });
  const call = async (id, params) => {
    const tool = tools.get(String(params.name));
    if (!tool) {
      return refuse(id, INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
    }
    const args = params.arguments ?? {};
    if (typeof args !== "object" || args === null || Array.isArray(args)) {
      return refuse(id, INVALID_PARAMS, "The arguments of a tool are an object");
    }
    const controller = new AbortController();
    const token = params._meta?.progressToken;
    running.set(id, controller);
    const toolCall = {
      signal: controller.signal,
      progress(done, total, message) {
        if (token !== void 0 && !controller.signal.aborted) {
          send({ method: "notifications/progress", params: { progressToken: token, progress: done, ...total === null ? {} : { total }, message } });
        }
      }
    };
    let result;
    try {
      result = await tool.run(args, toolCall);
    } catch (err) {
      if (!(err instanceof ToolInputError)) {
        log(`${tool.name} failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
      }
      result = { text: err instanceof Error ? err.message : String(err), isError: true };
    } finally {
      running.delete(id);
    }
    if (controller.signal.aborted) {
      return;
    }
    reply(id, {
      content: [{ type: "text", text: result.text }],
      ...result.structured ? { structuredContent: result.structured } : {},
      ...result.isError ? { isError: true } : {}
    });
  };
  const handle = (message) => {
    const { id, method } = message;
    const params = message.params ?? {};
    if (message.jsonrpc !== "2.0" || method !== void 0 && typeof method !== "string") {
      return refuse(id ?? null, INVALID_REQUEST, "Not a JSON-RPC 2.0 message");
    }
    if (method === void 0) {
      return;
    }
    if (id === void 0 || id === null) {
      if (method === "notifications/cancelled") {
        running.get(params.requestId)?.abort(new Error("Cancelled"));
      }
      return;
    }
    switch (method) {
      case "initialize": {
        const asked = String(params.protocolVersion ?? "");
        return reply(id, {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: options.name, title: options.title, version: options.version },
          instructions: options.instructions
        });
      }
      case "ping":
        return reply(id, {});
      case "tools/list":
        return reply(id, {
          tools: options.tools.map(({ name, title, description, inputSchema, annotations }) => ({
            name,
            title,
            description,
            inputSchema,
            annotations: { title, ...annotations }
          }))
        });
      case "tools/call":
        void call(id, params);
        return;
      default:
        return refuse(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  };
  return new Promise((resolve6) => {
    const lines = createInterface({ input, crlfDelay: Infinity });
    lines.on("line", (line) => {
      if (!line.trim()) {
        return;
      }
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return refuse(null, PARSE_ERROR, "Not valid JSON");
      }
      for (const item of Array.isArray(message) ? message : [message]) {
        if (typeof item !== "object" || item === null) {
          refuse(null, INVALID_REQUEST, "Not a JSON-RPC 2.0 message");
        } else {
          handle(item);
        }
      }
    });
    lines.on("close", () => {
      closed = true;
      for (const controller of running.values()) {
        controller.abort(new Error("Disconnected"));
      }
      resolve6();
    });
    output.on("error", () => {
      closed = true;
      lines.close();
    });
  });
}

// src/mcp/tools.ts
import { existsSync as existsSync5, statSync as statSync4 } from "fs";
import { mkdir as mkdir3 } from "fs/promises";
import { homedir as homedir2 } from "os";
import { dirname as dirname5, isAbsolute, join as join4, resolve as resolve4 } from "path";
var INSTRUCTIONS = "Compressor makes files smaller and converts them: images, video, audio and documents. Use `compress` for local files, folders and URLs. Give absolute paths. Originals are never changed unless you set in_place; by default each result is written next to its source as <name>.min.<ext>. Every file counts against the monthly quota of the account by its original size; `get_account` shows what is left. Large videos can take minutes: set async to true and follow the job with `get_job`. If a tool says the user is not logged in, ask them to run `cmpsr login` in a terminal; you cannot do it for them.";
var NOT_LOGGED_IN = "Compressor is not connected to an account on this computer. Ask the user to run `cmpsr login` in a terminal (it opens the browser to confirm), or to set COMPRESSOR_API_KEY in the configuration of this MCP server. Then try again.";
var text = (value, name) => {
  if (value === void 0 || value === null || value === "") {
    return void 0;
  }
  if (typeof value !== "string") {
    throw new ToolInputError(`${name} must be a string`);
  }
  return value;
};
var flag = (value, name) => {
  if (value === void 0 || value === null) {
    return void 0;
  }
  if (typeof value !== "boolean") {
    throw new ToolInputError(`${name} must be true or false`);
  }
  return value;
};
var count = (value, name) => {
  if (value === void 0 || value === null) {
    return void 0;
  }
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number) || number < 1) {
    throw new ToolInputError(`${name} must be a whole number above zero`);
  }
  return number;
};
var list = (value, name) => {
  if (value === void 0 || value === null) {
    return void 0;
  }
  const items = Array.isArray(value) ? value : [value];
  if (items.some((item) => typeof item !== "string" || item === "")) {
    throw new ToolInputError(`${name} must be a list of strings`);
  }
  return items.length > 0 ? items : void 0;
};
function localPath(value) {
  if (value === "~" || value.startsWith("~/")) {
    return join4(homedir2(), value.slice(1));
  }
  return isAbsolute(value) ? value : resolve4(value);
}
function context(args, signal) {
  const profile = text(args.profile, "profile");
  try {
    return createContext(profile ? { profile } : {}, signal);
  } catch (err) {
    throw err instanceof UsageError ? new ToolInputError(err.message) : err;
  }
}
function failure(err, ctx) {
  if (err instanceof AuthError) {
    return new ToolInputError(NOT_LOGGED_IN);
  }
  if (err instanceof ToolInputError) {
    return err;
  }
  const explained = explain(err, ctx);
  const parts = [explained.message, ...explained.details, explained.hint].filter(Boolean);
  if (err instanceof ApiError && err.status === 401) {
    return new ToolInputError(`The API key was not accepted. ${NOT_LOGGED_IN}`);
  }
  if (explained.requestId) {
    parts.push(`(${explained.requestKind} ${explained.requestId})`);
  }
  return new ToolInputError(parts.join(" "));
}
var answer = (structured, isError = false) => ({
  text: JSON.stringify(structured, null, 2),
  structured,
  isError
});
var FORMATS2 = ["jpeg", "png", "webp", "avif", "mp4", "webm", "mp3", "opus", "pdf"];
var compressSchema = {
  type: "object",
  properties: {
    inputs: {
      type: "array",
      items: { type: "string" },
      minItems: 1,
      description: "Absolute paths of files or folders, and/or http(s) URLs. A folder contributes its images, video, audio and documents."
    },
    level: { type: "string", enum: ["medium", "high", "ultra"], description: "How hard to compress. high is the default and visually lossless for most files; ultra is smaller with some visible loss." },
    format: {
      type: "array",
      items: { type: "string", enum: FORMATS2 },
      description: 'Convert to this format. Usually one value. For a folder of mixed files give one per kind, such as ["webp", "mp4"]: each applies only to files of its kind.'
    },
    width: { type: "integer", minimum: 1, description: "Resize images and video to this width in pixels. The height follows unless given." },
    height: { type: "integer", minimum: 1, description: "Resize images and video to this height in pixels. The width follows unless given." },
    mode: { type: "string", enum: ["auto", "cover", "contain", "exact"], description: "With width and height: auto fits inside the frame (default), cover fills it and crops, contain pads, exact stretches (video only)." },
    gravity: { type: "string", enum: ["center", "top-left", "top", "top-right", "right", "bottom-right", "bottom", "bottom-left", "left"], description: "Which part mode cover keeps." },
    background: { type: "string", description: "What mode contain pads with: a hex colour such as #ffffff, auto or blur." },
    codec: { type: "string", enum: ["h264", "av1", "vp8", "vp9"], description: "Video codec: h264 or av1 for mp4, vp8 or vp9 for webm." },
    output: { type: "string", description: "Where to write the result: a file path for one input, or a folder. Without output, out_dir or in_place, each result goes next to its source as <name>.min.<ext>." },
    out_dir: { type: "string", description: "Write results to this folder, keeping the folder structure of the inputs." },
    in_place: { type: "boolean", description: "Replace the original files. Only when the user asked to overwrite them." },
    backup: { type: "boolean", description: "With in_place, keep each original as <name>.orig." },
    suffix: { type: "string", description: "Added before the extension of a result. The default is .min" },
    keep_larger: { type: "boolean", description: "Save a result even when it is not smaller than the original. By default such a file is left alone." },
    skip_existing: { type: "boolean", description: "Skip inputs whose result file already exists." },
    download: { type: "boolean", description: "false returns a download URL for each result instead of saving it. The URL works for a limited time." },
    recursive: { type: "boolean", description: "Go into subfolders of the folders given." },
    include: { type: "array", items: { type: "string" }, description: "Only files that match these globs, such as *.png or hero/**." },
    exclude: { type: "array", items: { type: "string" }, description: "Leave out files that match these globs." },
    kinds: { type: "array", items: { type: "string", enum: ["image", "video", "audio", "document"] }, description: "Only these kinds of files from a folder." },
    async: { type: "boolean", description: "Queue the jobs and return their IDs at once, without waiting or saving. Use for large videos, then call get_job." },
    options: { type: "object", description: 'Advanced: options of the Compressor API as they appear in its documentation, such as {"image": {"resize": {"mode": "cover"}}}. Use only names from the documentation at https://compressor.app/llms.txt. They win over the fields above.', additionalProperties: true },
    dry_run: { type: "boolean", description: "List what would be processed and where results would go, without sending anything or using quota." },
    profile: { type: "string", description: "A saved login other than the default one, when the user names it." }
  },
  required: ["inputs"],
  additionalProperties: false
};
function compressFlags(args) {
  const known = new Set(Object.keys(compressSchema.properties));
  const unknown = Object.keys(args).filter((name) => !known.has(name));
  if (unknown.length > 0) {
    throw new ToolInputError(`Unknown argument: ${unknown.join(", ")}. The arguments are: ${[...known].join(", ")}.`);
  }
  const bundle = {
    level: text(args.level, "level"),
    format: list(args.format, "format"),
    width: count(args.width, "width"),
    height: count(args.height, "height"),
    mode: text(args.mode, "mode"),
    gravity: text(args.gravity, "gravity"),
    background: text(args.background, "background"),
    codec: text(args.codec, "codec"),
    suffix: text(args.suffix, "suffix"),
    "in-place": flag(args.in_place, "in_place"),
    backup: flag(args.backup, "backup"),
    "keep-larger": flag(args.keep_larger, "keep_larger"),
    "skip-existing": flag(args.skip_existing, "skip_existing"),
    recursive: flag(args.recursive, "recursive"),
    include: list(args.include, "include"),
    exclude: list(args.exclude, "exclude"),
    type: list(args.kinds, "kinds"),
    async: flag(args.async, "async"),
    "dry-run": flag(args.dry_run, "dry_run")
  };
  const output = text(args.output, "output");
  const outDir = text(args.out_dir, "out_dir");
  if (output !== void 0) {
    bundle.output = localPath(output) + (/[\\/]$/.test(output) && !/[\\/]$/.test(localPath(output)) ? "/" : "");
  }
  if (outDir !== void 0) {
    bundle["out-dir"] = localPath(outDir);
  }
  if (flag(args.download, "download") === false) {
    bundle["no-download"] = true;
  }
  if (args.options !== void 0 && args.options !== null) {
    if (typeof args.options !== "object" || Array.isArray(args.options)) {
      throw new ToolInputError("options must be an object");
    }
    bundle.options = JSON.stringify(args.options);
  }
  const given = Object.fromEntries(Object.entries(bundle).filter(([, value]) => value !== void 0 && value !== false));
  try {
    return parse(bundleToArgv(given, "compress"), COMPRESS_FLAGS).flags;
  } catch (err) {
    throw err instanceof UsageError ? new ToolInputError(readable(err)) : err;
  }
}
function readable(err) {
  const message = [err.message, err.hint].filter(Boolean).join(" ").replace(/--(?:no-)?([a-z][a-z-]*)/g, (_, name) => {
    const argument = { type: "kinds", "no-download": "download" }[name] ?? name.replace(/-/g, "_");
    return argument;
  });
  return message;
}
async function compress2(args, call) {
  const inputs = list(args.inputs, "inputs");
  if (!inputs) {
    throw new ToolInputError("inputs is required: a list of file paths, folder paths or URLs");
  }
  const flags = compressFlags(args);
  const ctx = context(args, call.signal);
  const started = Date.now();
  try {
    const { inputs: found, ignored } = collectInputs(
      inputs.map((input) => isUrl(input) ? input : localPath(input)),
      readWalkOptions(flags, ctx)
    );
    if (found.length === 0) {
      throw new ToolInputError(
        ignored > 0 ? `Nothing to compress: ${ignored} ${ignored === 1 ? "file was" : "files were"} left out by include, exclude or kinds, or are not a kind Compressor handles.` : "Nothing to compress: the folders given hold no images, video, audio or documents. Set recursive to look in subfolders."
      );
    }
    const dryRun = flags["dry-run"] === true;
    const client = dryRun ? null : ctx.client();
    const runner = createRunner(flags, ctx, found.length, client);
    const results = [];
    await pool(
      found,
      readConcurrency(flags, ctx),
      async (input) => {
        const result = await runner.run(input, 40);
        results.push(result);
        call.progress(results.length, found.length, `${input.label}: ${result.status}`);
      },
      () => call.signal.aborted || runner.fatal
    );
    const summary2 = totals(results, found.length, Date.now() - started);
    const fatal = results.find((result) => result.error?.fatal);
    const notes = [];
    if (fatal?.error) {
      notes.push(fatal.error.exitCode === 3 ? NOT_LOGGED_IN : [fatal.error.message, fatal.error.hint].filter(Boolean).join(" "));
    }
    if (ignored > 0) {
      notes.push(`${ignored} ${ignored === 1 ? "file in the folders was" : "files in the folders were"} left out (not a kind Compressor handles, or excluded).`);
    }
    if (summary2.enqueued) {
      notes.push("Queued jobs are not finished. Call get_job with a job_id (and wait: true) to follow one and save its result.");
    }
    if (dryRun) {
      notes.push("Dry run: nothing was sent.");
    }
    const nothingWorked = summary2.failed > 0 && summary2.failed + summary2.skipped === summary2.total;
    return answer(
      {
        results: results.map((result) => toJson(result)),
        summary: { ...summary2, saved: bytes(summary2.saved_bytes) },
        ...notes.length > 0 ? { notes } : {}
      },
      nothingWorked
    );
  } catch (err) {
    throw err instanceof UsageError ? new ToolInputError(readable(err)) : failure(err, ctx);
  }
}
var jobSchema = {
  type: "object",
  properties: {
    job_id: { type: "string", description: "The ID of the job, as returned by compress." },
    wait: { type: "boolean", description: "Wait until the job is completed or failed, up to timeout_seconds." },
    timeout_seconds: { type: "integer", minimum: 1, maximum: 900, description: "How long to wait. The default is 60. If the job is still running after that, call again." },
    output: { type: "string", description: "Save the result of a completed job here: a file path or a folder. Without it, only the status and the download URL are returned." },
    profile: { type: "string", description: "A saved login other than the default one, when the user names it." }
  },
  required: ["job_id"],
  additionalProperties: false
};
function describeJob(job, path) {
  const inputSize = job.input?.size ?? null;
  const outputSize = job.output?.size ?? null;
  const done = job.status === "completed" && inputSize !== null && outputSize !== null;
  return {
    job_id: job.id,
    status: job.status,
    url: job.url,
    path,
    input: job.input,
    output: job.output,
    saved_bytes: done ? inputSize - outputSize : null,
    saved_percent: done && inputSize ? Math.round((inputSize - outputSize) / inputSize * 1e3) / 10 : null,
    error: job.error
  };
}
async function getJob(args, call) {
  const id = text(args.job_id, "job_id");
  if (!id) {
    throw new ToolInputError("job_id is required");
  }
  const output = text(args.output, "output");
  const timeout = Math.min(count(args.timeout_seconds, "timeout_seconds") ?? 60, 900);
  const ctx = context(args, call.signal);
  try {
    const client = ctx.client();
    let job = await client.job(id);
    let note2 = null;
    if (flag(args.wait, "wait") === true && (job.status === "enqueued" || job.status === "processing")) {
      const started = Date.now();
      try {
        job = await client.wait(id, (current) => call.progress(Math.round((Date.now() - started) / 1e3), timeout, `Job is ${current.status}`), timeout * 1e3);
      } catch (err) {
        if (err instanceof JobFailedError) {
          job = err.job;
        } else if (err instanceof NetworkError && /did not finish/.test(err.message)) {
          job = await client.job(id);
          note2 = `Still ${job.status} after ${timeout} seconds. Call get_job again to keep waiting.`;
        } else {
          throw err;
        }
      }
    }
    let path = null;
    if (output !== void 0 && job.status === "completed") {
      if (!job.url) {
        note2 = "The job has no file to download: its result went to the user's own storage.";
      } else {
        const name = withFormat(job.output?.name || job.input?.name || job.id, job.input?.format ?? null, job.output?.format ?? null);
        const target = localPath(output);
        const isDirectory = /[\\/]$/.test(output) || existsSync5(target) && statSync4(target).isDirectory();
        path = isDirectory ? join4(target, name) : target;
        await mkdir3(dirname5(path), { recursive: true });
        await download(job.url, path, void 0, call.signal);
      }
    } else if (output !== void 0 && job.status !== "failed") {
      note2 ??= `Nothing was saved: the job is ${job.status}. Call again with wait: true.`;
    }
    return answer({ ...describeJob(job, path), ...note2 ? { note: note2 } : {} }, job.status === "failed");
  } catch (err) {
    throw failure(err, ctx);
  }
}
var accountSchema = {
  type: "object",
  properties: {
    profile: { type: "string", description: "A saved login other than the default one, when the user names it." }
  },
  additionalProperties: false
};
async function getAccount(args, call) {
  const ctx = context(args, call.signal);
  try {
    const account2 = await ctx.client().account();
    const { quota } = account2;
    return answer({
      logged_in: true,
      email: ctx.key()?.source === "profile" ? ctx.profile.email ?? null : null,
      account_id: account2.account.id,
      api_key: { name: account2.key.name, prefix: account2.key.prefix },
      max_file_size: account2.account.max_file_size,
      max_file_size_readable: account2.account.max_file_size ? bytes(account2.account.max_file_size) : null,
      quota: quota ? {
        ...quota,
        resets_at: quota.resets_at ? new Date(quota.resets_at * 1e3).toISOString() : null,
        readable: `${bytes(quota.used)} of ${bytes(quota.limit)} used, ${bytes(quota.remaining)} left`
      } : null,
      billing: quota ? "monthly quota" : "pay as you go"
    });
  } catch (err) {
    throw failure(err, ctx);
  }
}
var TOOLS = [
  {
    name: "compress",
    title: "Compress, convert or resize files",
    description: "Makes files smaller with Compressor, and optionally converts or resizes them. Takes local files, folders and URLs: images (JPEG, PNG, WebP, AVIF, GIF, HEIC, SVG, TIFF), video (MP4, MOV, WebM, MKV, AVI), audio (MP3, WAV, FLAC, AAC, OGG, Opus) and documents (PDF, Office files). Use it to optimise images for the web, shrink a video or PDF under a size limit, or convert between formats (to webp, avif, jpeg, png, mp4, webm, mp3, opus or pdf). Local files are uploaded to Compressor for processing. Results are saved next to the originals as <name>.min.<ext> unless output, out_dir or in_place says otherwise; originals are kept. Returns, for each file, its status, the sizes before and after, and where the result is. A file that cannot be made smaller is reported as unchanged and left alone.",
    inputSchema: compressSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: compress2
  },
  {
    name: "get_job",
    title: "Check or fetch a Compressor job",
    description: "Looks up a job that compress queued with async: true. Reports whether it is enqueued, processing, completed or failed. With wait: true it waits for the job to finish; with output it saves the result of a completed job to disk.",
    inputSchema: jobSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: getJob
  },
  {
    name: "get_account",
    title: "Show the Compressor account and quota",
    description: "Shows which Compressor account this computer is connected to, how much of the monthly quota is used and left, and the largest file the plan accepts. Use it to check that Compressor is set up, or before a large batch.",
    inputSchema: accountSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: getAccount
  }
];

// src/commands/mcp.ts
var COMMAND = "npx";
var ARGS = ["-y", "cmpsr", "mcp"];
var json = (value) => JSON.stringify(value, null, 2);
var mcpServers = () => json({ mcpServers: { compressor: { command: COMMAND, args: ARGS } } });
var CLIENTS = [
  {
    name: "claude-code",
    title: "Claude Code",
    steps: () => ["Run:", `$ claude mcp add compressor -- ${COMMAND} ${ARGS.join(" ")}`]
  },
  {
    name: "claude-desktop",
    title: "Claude Desktop",
    steps: () => ["Open Settings, then Developer, then Edit Config, and add:", mcpServers(), "Restart Claude Desktop."]
  },
  {
    name: "cursor",
    title: "Cursor",
    steps: () => ["Add to ~/.cursor/mcp.json (or .cursor/mcp.json in a project):", mcpServers()]
  },
  {
    name: "vscode",
    title: "VS Code",
    steps: () => ["Add to .vscode/mcp.json:", json({ servers: { compressor: { command: COMMAND, args: ARGS } } })]
  },
  {
    name: "windsurf",
    title: "Windsurf",
    steps: () => ["Add to ~/.codeium/windsurf/mcp_config.json:", mcpServers()]
  },
  {
    name: "codex",
    title: "Codex",
    steps: () => ["Add to ~/.codex/config.toml:", `[mcp_servers.compressor]
command = "${COMMAND}"
args = ${JSON.stringify(ARGS)}`]
  }
];
function setup(name, ctx) {
  const chosen = name ? CLIENTS.filter((client) => client.name === name.toLowerCase()) : CLIENTS;
  if (chosen.length === 0) {
    throw new UsageError(`"${name}" is not an assistant cmpsr knows`, suggestion(name ?? "", CLIENTS.map((client) => client.name)) ?? `Known: ${CLIENTS.map((client) => client.name).join(", ")}`);
  }
  if (term.json) {
    process.stdout.write(`${json({ command: COMMAND, args: ARGS, logged_in: ctx.key() !== null })}
`);
    return 0;
  }
  if (!name) {
    out(`Any assistant that speaks MCP can use Compressor. It starts this command: ${c.bold(`${COMMAND} ${ARGS.join(" ")}`)}`);
  }
  for (const client of chosen) {
    out("");
    out(c.bold(client.title));
    for (const step of client.steps()) {
      for (const line of step.split("\n")) {
        out(line.startsWith("$ ") ? `  ${c.cyan(line.slice(2))}` : step.includes("\n") || /^[{[]/.test(step) ? `  ${line}` : c.dim(line));
      }
    }
  }
  out("");
  if (ctx.key()) {
    out(c.dim("The assistant uses the account this computer is logged in to. Check it with: cmpsr account"));
  } else {
    out(`${c.yellow("You are not logged in yet.")} Run ${c.bold("cmpsr login")} first; the assistant uses that login.`);
  }
  out(c.dim('Where a login is not possible, add "env": { "COMPRESSOR_API_KEY": "\u2026" } next to "args".'));
  return 0;
}
async function mcp(positionals, flags, ctx) {
  const [action, target] = positionals;
  if (action === "setup" || action === "install") {
    return setup(target, ctx);
  }
  if (action === "tools") {
    if (term.json) {
      process.stdout.write(`${json(TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema })))}
`);
    } else {
      for (const tool of TOOLS) {
        out(`${c.bold(tool.name)}  ${c.dim(tool.title)}`);
      }
    }
    return 0;
  }
  if (action !== void 0 && action !== "serve") {
    throw new UsageError(`Unknown: cmpsr mcp ${action}`, "Use `cmpsr mcp` to serve, or `cmpsr mcp setup` to see how to add it to an assistant.");
  }
  if (process.stdin.isTTY && action !== "serve") {
    out("This command is started by an AI assistant, not typed by hand.");
    out(`Run ${c.bold("cmpsr mcp setup")} to see how to add Compressor to Claude, Cursor and others.`);
    return 0;
  }
  term.json = true;
  term.quiet = true;
  term.live = false;
  if (flags.verbose === true) {
    note(`cmpsr ${VERSION} MCP server ready (${ctx.key() ? `key from ${ctx.key()?.source}` : "not logged in"})`);
  }
  await serve({
    name: "compressor",
    title: "Compressor",
    version: VERSION,
    instructions: INSTRUCTIONS,
    tools: TOOLS,
    log: (line) => note(line)
  });
  return 0;
}

// src/commands/misc.ts
import { createHmac, timingSafeEqual } from "crypto";
import { existsSync as existsSync6, readFileSync as readFileSync3, writeFileSync as writeFileSync2 } from "fs";
async function ping(url, signal) {
  const started = Date.now();
  try {
    const response = await request(url, { timeout: 1e4, signal });
    const ms = Date.now() - started;
    return { ok: response.status < 500, ms, detail: response.status < 500 ? duration(ms) : `HTTP ${response.status}` };
  } catch (err) {
    return { ok: false, ms: Date.now() - started, detail: err instanceof NetworkError ? err.message : String(err) };
  }
}
async function status(_positionals, _flags, ctx) {
  const wait = spinner("Checking Compressor");
  const api = await ping(`${ctx.apiUrl}/v1/status`, ctx.signal);
  wait.stop();
  if (term.json) {
    process.stdout.write(`${JSON.stringify({ api: { url: ctx.apiUrl, ok: api.ok, latency_ms: api.ms } }, null, 2)}
`);
  } else if (api.ok) {
    out(`${sym.ok} The API is up ${c.dim(`(${ctx.apiUrl}, ${api.detail})`)}`);
  } else {
    out(`${sym.fail} The API cannot be reached ${c.dim(`(${ctx.apiUrl}: ${api.detail})`)}`);
  }
  return api.ok ? 0 : 1;
}
async function open(positionals, flags, ctx) {
  const pages = {
    dashboard: ctx.appUrl,
    keys: `${ctx.appUrl}/api/keys`,
    webhooks: `${ctx.appUrl}/api/webhooks`,
    storage: `${ctx.appUrl}/api/storage`,
    billing: `${ctx.appUrl}/billing/plans`,
    docs: DOCS_URL,
    sdks: "https://compressor.app/docs/api/sdks"
  };
  const page = positionals[0] ?? "dashboard";
  const url = pages[page];
  if (!url) {
    throw new UsageError(`Unknown page "${page}"`, suggestion(page, Object.keys(pages)) ?? `Pages: ${Object.keys(pages).join(", ")}`);
  }
  if (flags.print === true || term.json || !openBrowser(url)) {
    out(url);
  } else {
    note(`${sym.ok} Opened ${c.underline(url)}`);
  }
  return 0;
}
async function config(positionals, _flags, ctx) {
  const [action = "list", key, ...rest] = positionals;
  const settings = { ...ctx.config.settings };
  switch (action) {
    case "path":
      out(configPath());
      return 0;
    case "list": {
      if (term.json) {
        process.stdout.write(`${JSON.stringify(settings, null, 2)}
`);
        return 0;
      }
      for (const line of fields(
        Object.entries(SETTINGS).map(([name, setting]) => [
          name,
          `${settings[name] === void 0 ? c.dim("not set") : c.bold(String(settings[name]))}  ${c.dim(setting.desc)}`
        ])
      )) {
        out(line);
      }
      note(c.dim(`
${configPath()}`));
      return 0;
    }
    case "get": {
      if (!key) {
        throw new UsageError("Usage: cmpsr config get <setting>");
      }
      if (!SETTINGS[key]) {
        throw new UsageError(`Unknown setting "${key}"`, suggestion(key, Object.keys(SETTINGS)));
      }
      if (settings[key] !== void 0) {
        out(String(settings[key]));
      }
      return settings[key] === void 0 ? 1 : 0;
    }
    case "set": {
      if (!key || rest.length === 0) {
        throw new UsageError("Usage: cmpsr config set <setting> <value>", `Settings: ${Object.keys(SETTINGS).join(", ")}`);
      }
      if (!SETTINGS[key]) {
        throw new UsageError(`Unknown setting "${key}"`, suggestion(key, Object.keys(SETTINGS)));
      }
      settings[key] = parseSetting(key, rest.join(" "));
      ctx.config.settings = settings;
      saveConfig(ctx.config);
      note(`${sym.ok} ${key} = ${c.bold(String(settings[key]))}`);
      return 0;
    }
    case "unset": {
      if (!key) {
        throw new UsageError("Usage: cmpsr config unset <setting>");
      }
      delete settings[key];
      ctx.config.settings = settings;
      saveConfig(ctx.config);
      note(`${sym.ok} ${key} is back to its default`);
      return 0;
    }
    default:
      throw new UsageError(`Unknown action "${action}"`, "Usage: cmpsr config <list|get|set|unset|path>");
  }
}
var PROJECT_TEMPLATE = {
  defaults: {
    level: "high"
  },
  presets: {
    web: {
      format: ["webp", "mp4"],
      width: 1920
    },
    thumbnail: {
      format: ["webp"],
      resize: "400x400",
      mode: "cover"
    },
    archive: {
      level: "ultra",
      "in-place": true,
      backup: true
    }
  }
};
async function init(_positionals, flags) {
  const path = ".cmpsrrc.json";
  if (existsSync6(path) && flags.force !== true) {
    throw new UsageError(`${path} already exists`, "Use --force to replace it.");
  }
  writeFileSync2(path, `${JSON.stringify(PROJECT_TEMPLATE, null, 2)}
`);
  note(`${sym.ok} Created ${c.bold(path)}`);
  note(c.dim("  defaults apply to every run in this folder; presets are used with --preset <name>:"));
  note(c.dim("  cmpsr images/ -r --preset web"));
  return 0;
}
async function doctor(_positionals, _flags, ctx) {
  const checks = [];
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({ ok: major >= 20, label: "Node.js", detail: `${process.versions.node}${major >= 20 ? "" : " (20 or newer is needed)"}` });
  checks.push({ ok: true, label: "cmpsr", detail: `${VERSION} on ${process.platform}-${process.arch}` });
  const wait = spinner("Running checks");
  const api = await ping(`${ctx.apiUrl}/v1/status`, ctx.signal);
  checks.push({ ok: api.ok, label: "API", detail: `${ctx.apiUrl} ${api.ok ? `answered in ${api.detail}` : `- ${api.detail}`}` });
  const key = ctx.key();
  if (!key) {
    checks.push({ ok: false, label: "API key", detail: "none found. Run `cmpsr login`." });
  } else {
    const where = key.source === "env" ? "COMPRESSOR_API_KEY" : key.source === "flag" ? "--api-key" : storageLabel(ctx.profile.storage ?? "file");
    try {
      const data = await ctx.client({ retries: 0 }).account();
      checks.push({ ok: true, label: "API key", detail: `"${data.key.name}" from ${where} is valid` });
      if (data.quota) {
        const left = data.quota.limit > 0 ? data.quota.remaining / data.quota.limit : 0;
        checks.push({ ok: left > 0.05 ? true : left > 0 ? null : false, label: "Quota", detail: `${(left * 100).toFixed(1)}% left this period` });
      }
    } catch (err) {
      const explained = explain(err, ctx);
      checks.push({ ok: false, label: "API key", detail: `from ${where}: ${explained.message}` });
    }
  }
  const project = findProjectFile();
  checks.push({ ok: true, label: "Project file", detail: project ? project.path : "none (create one with `cmpsr init`)" });
  checks.push({ ok: true, label: "Settings", detail: configPath() });
  wait.stop();
  if (term.json) {
    process.stdout.write(`${JSON.stringify(checks, null, 2)}
`);
  } else {
    const size = Math.max(...checks.map((check) => check.label.length));
    for (const check of checks) {
      out(`${check.ok === true ? sym.ok : check.ok === null ? sym.warn : sym.fail} ${check.label.padEnd(size)}  ${c.dim(check.detail)}`);
    }
  }
  return checks.some((check) => check.ok === false) ? 1 : 0;
}
async function webhooks(positionals, flags) {
  if (positionals[0] !== "verify") {
    throw new UsageError("Usage: cmpsr webhooks verify --secret <whsec_\u2026> --signature <header> [file]");
  }
  const secret = flags.secret ?? process.env.COMPRESSOR_WEBHOOK_SECRET;
  const signature = flags.signature;
  if (!secret || !signature) {
    throw new UsageError(
      "--secret and --signature are needed",
      "The signature is the value of the Compressor-Signature header. The secret can also come from COMPRESSOR_WEBHOOK_SECRET."
    );
  }
  const file = positionals[1];
  let body;
  if (file && file !== "-") {
    body = readFileSync3(file);
  } else {
    const chunks = [];
    for await (const chunk of process.stdin) {
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks);
  }
  const parts = /* @__PURE__ */ new Map();
  for (const item of signature.split(",")) {
    const separator = item.indexOf("=");
    if (separator > 0) {
      const name = item.slice(0, separator).trim();
      parts.set(name, [...parts.get(name) ?? [], item.slice(separator + 1).trim()]);
    }
  }
  const timestamp = Number(parts.get("t")?.[0]);
  const signatures = parts.get("v1") ?? [];
  if (!Number.isFinite(timestamp) || signatures.length === 0) {
    throw new UsageError("The signature is malformed", "Expected t=<unix seconds>,v1=<hex signature>");
  }
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest();
  const matches = signatures.some((value) => {
    const given = Buffer.from(value, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  const tolerance = flags.tolerance ?? 300;
  const age = Math.round(Date.now() / 1e3 - timestamp);
  const fresh = tolerance === 0 || Math.abs(age) <= tolerance;
  if (term.json) {
    process.stdout.write(`${JSON.stringify({ valid: matches && fresh, signature_matches: matches, age_seconds: age }, null, 2)}
`);
  } else if (!matches) {
    out(`${sym.fail} The signature does not match this payload and secret.`);
  } else if (!fresh) {
    out(`${sym.fail} The signature matches, but it is ${age} seconds old ${c.dim(`(tolerance ${tolerance}s; --tolerance 0 turns the check off)`)}`);
  } else {
    out(`${sym.ok} The signature is valid ${c.dim(`(signed ${age} seconds ago)`)}`);
  }
  return matches && fresh ? 0 : 1;
}

// src/commands/watch.ts
import { statSync as statSync5, watch as watchDirectory } from "fs";
import { basename as basename2, extname as extname3, join as join5, relative as relative2, resolve as resolve5, sep as sep2 } from "path";
async function watch(positionals, flags, ctx) {
  const roots = positionals.length > 0 ? positionals : ["."];
  for (const root of roots) {
    let stats;
    try {
      stats = statSync5(root);
    } catch {
      throw new UsageError(`${root}: no such directory`);
    }
    if (!stats.isDirectory()) {
      throw new UsageError(`${root} is not a directory`, "cmpsr watch takes folders. For single files use cmpsr compress.");
    }
  }
  if (flags.stdout === true || flags["dry-run"] === true) {
    throw new UsageError("--stdout and --dry-run do not work with watch");
  }
  const walk = readWalkOptions(flags, ctx);
  const concurrency = readConcurrency(flags, ctx);
  const runner = createRunner(flags, ctx, 2, ctx.client());
  const outputRoot = runner.plan.directory ? resolve5(runner.plan.directory) : null;
  const posix2 = (path) => sep2 === "/" ? path : path.split(sep2).join("/");
  const includes = walk.include.map((glob) => ({ glob, expression: globToRegExp(glob) }));
  const excludes = walk.exclude.map((glob) => ({ glob, expression: globToRegExp(glob) }));
  const matches = (list2, path) => list2.some(({ glob, expression }) => expression.test(glob.includes("/") ? path : basename2(path)));
  const written = /* @__PURE__ */ new Map();
  const timers = /* @__PURE__ */ new Map();
  const queue = [];
  const queued = /* @__PURE__ */ new Set();
  let active = 0;
  let processed = 0;
  const eligible = (path, relativePath) => {
    const name = basename2(path);
    if (!walk.hidden && relativePath.split("/").some((part) => part.startsWith("."))) {
      return false;
    }
    if (/\.(part|tmp|crdownload|download|orig)$/i.test(name) || relativePath.split("/").includes("node_modules")) {
      return false;
    }
    if (outputRoot && (resolve5(path) === outputRoot || resolve5(path).startsWith(outputRoot + sep2))) {
      return false;
    }
    const kind = kindOf(name);
    if (!walk.all && !kind || walk.kinds.length > 0 && (!kind || !walk.kinds.includes(kind))) {
      return false;
    }
    if (walk.suffix && basename2(name, extname3(name)).endsWith(walk.suffix)) {
      return false;
    }
    if (includes.length > 0 && !matches(includes, relativePath)) {
      return false;
    }
    return !matches(excludes, relativePath);
  };
  const pump = () => {
    while (active < concurrency && queue.length > 0) {
      const input = queue.shift();
      active++;
      void runner.run(input, Math.min(44, [...input.label].length)).then((result) => {
        processed++;
        if (result.path) {
          try {
            written.set(resolve5(result.path), statSync5(result.path).mtimeMs);
          } catch {
          }
        }
      }).finally(() => {
        active--;
        queued.delete(resolve5(input.source));
        pump();
      });
    }
  };
  const settle = (path, root, lastSize = -1) => {
    const key = resolve5(path);
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        let stats;
        try {
          stats = statSync5(path);
        } catch {
          return;
        }
        if (!stats.isFile() || stats.size === 0) {
          return;
        }
        if (stats.size !== lastSize) {
          settle(path, root, stats.size);
          return;
        }
        if (written.get(key) === stats.mtimeMs || queued.has(key)) {
          return;
        }
        queued.add(key);
        queue.push({
          type: "file",
          source: path,
          label: path,
          name: basename2(path),
          relative: posix2(relative2(root, path)),
          size: stats.size,
          explicit: false
        });
        pump();
      }, 400)
    );
  };
  const watchers = roots.map((root) => {
    try {
      return watchDirectory(root, { recursive: walk.recursive }, (_event, filename) => {
        if (!filename) {
          return;
        }
        const path = join5(root, String(filename));
        if (eligible(path, posix2(String(filename)))) {
          settle(path, root);
        }
      });
    } catch (err) {
      throw new UsageError(`Cannot watch ${root}: ${err.message}`);
    }
  });
  note(`${sym.info} Watching ${roots.map((root) => c.bold(root)).join(", ")}${walk.recursive ? " and subfolders" : ""} for new files. ${c.dim("Ctrl+C to stop.")}`);
  await new Promise((done) => {
    ctx.signal.addEventListener("abort", () => done(), { once: true });
  });
  for (const watcher of watchers) {
    watcher.close();
  }
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  note(`
${sym.ok} Stopped. ${processed} ${processed === 1 ? "file" : "files"} processed.`);
  return 0;
}

// src/cli.ts
var GLOBAL_FLAGS = [
  { name: "api-key", type: "string", value: "<key>", group: "Global", desc: "API key for this run (default: your login, or COMPRESSOR_API_KEY)" },
  { name: "profile", type: "string", value: "<name>", group: "Global", desc: "Use another saved login, such as work or staging" },
  { name: "json", type: "boolean", group: "Global", desc: "Print machine-readable JSON" },
  { name: "quiet", short: "q", type: "boolean", group: "Global", desc: "Print errors only" },
  { name: "verbose", short: "v", type: "boolean", group: "Global", desc: "Print more detail, such as retries" },
  { name: "color", type: "boolean", group: "Global", desc: "Force colour on, or off with --no-color" },
  { name: "progress", type: "boolean", group: "Global", desc: "Spinners and progress bars; turn off with --no-progress" },
  { name: "help", short: "h", type: "boolean", group: "Global", desc: "Show help" },
  { name: "version", short: "V", type: "boolean", group: "Global", desc: "Show the version", hidden: true },
  { name: "api-url", type: "string", group: "Global", desc: "Address of the API", hidden: true },
  { name: "app-url", type: "string", group: "Global", desc: "Address of the dashboard", hidden: true }
];
var WATCH_FLAGS = COMPRESS_FLAGS.filter((flag2) => !["stdout", "dry-run", "output", "filename", "idempotency-key", "fail-fast", "skip-existing"].includes(flag2.name));
var COMMANDS = [
  {
    name: "compress",
    aliases: ["c", "optimize"],
    group: "Files",
    summary: "Compress, convert and resize files, folders and URLs",
    usage: ["cmpsr <files, folders or URLs\u2026> [options]", "cmpsr compress <files, folders or URLs\u2026> [options]"],
    about: "Results are written next to their sources as <name>.min.<ext>; originals are never\ntouched unless you pass --in-place. A result that is not smaller is not saved.",
    flags: COMPRESS_FLAGS,
    project: true,
    examples: [
      ["cmpsr photo.jpg", "writes photo.min.jpg"],
      ["cmpsr images/ -r --in-place", "a whole folder, replacing the originals"],
      ["cmpsr *.png --format webp --width 1600", "convert and resize"],
      ["cmpsr clip.mov -f mp4 --codec av1 -l ultra", "re-encode a video"],
      ["cmpsr https://example.com/hero.png -o hero.png", "from a URL"],
      ["cmpsr assets/ -r -d dist/assets --json", "into another folder, for scripts"],
      ["cat in.pdf | cmpsr --filename in.pdf > out.pdf", "in a pipe"]
    ],
    run: compress
  },
  {
    name: "watch",
    group: "Files",
    summary: "Compress files as they appear in a folder",
    usage: ["cmpsr watch [folders\u2026] [options]"],
    about: "Takes the same options as compress. Stops with Ctrl+C.",
    flags: WATCH_FLAGS,
    project: true,
    examples: [
      ["cmpsr watch uploads/ -d optimized/", "everything dropped into uploads/"],
      ["cmpsr watch . -r --in-place --type image", "images anywhere below this folder"]
    ],
    run: watch
  },
  {
    name: "jobs",
    aliases: ["job"],
    group: "Files",
    summary: "Look up, wait for or download a job",
    usage: ["cmpsr jobs get <id>", "cmpsr jobs wait <id> [-o <path>]", "cmpsr jobs download <id> [-o <path>]"],
    flags: [
      { name: "output", short: "o", type: "string", value: "<path>", desc: "Where to save the result (a file, a folder, or - for stdout)" },
      { name: "stdout", type: "boolean", desc: "Write the result to standard output" },
      { name: "timeout", type: "number", value: "<seconds>", desc: "How long to wait for the job (default 900)" }
    ],
    examples: [["cmpsr video.mov --async", "prints a job ID"], ["cmpsr jobs wait <id> -o small.mp4", "waits and saves the result"]],
    run: jobs
  },
  {
    name: "login",
    group: "Account",
    summary: "Connect this computer to your account",
    usage: ["cmpsr login", "cmpsr login --api-key <key>", "echo $KEY | cmpsr login --with-key"],
    about: "Opens your browser to confirm a one-time code. An API key named after this computer is\ncreated and kept in your system keychain; `cmpsr logout` deletes it again.",
    flags: [
      { name: "with-key", type: "boolean", desc: "Read an existing API key from standard input" },
      { name: "browser", type: "boolean", desc: "Open the browser; --no-browser only prints the address" },
      { name: "copy", type: "boolean", desc: "Copy the code to the clipboard; turn off with --no-copy" },
      { name: "force", type: "boolean", desc: "Log in again even when already logged in" }
    ],
    run: login
  },
  {
    name: "logout",
    group: "Account",
    summary: "Remove the saved login and delete its API key",
    usage: ["cmpsr logout"],
    flags: [{ name: "keep-key", type: "boolean", desc: "Leave the API key in your account" }],
    run: logout
  },
  {
    name: "account",
    aliases: ["whoami", "usage"],
    group: "Account",
    summary: "Show who you are logged in as and your quota",
    usage: ["cmpsr account"],
    flags: [],
    run: account
  },
  {
    name: "status",
    group: "Tools",
    summary: "Check that the API can be reached",
    usage: ["cmpsr status"],
    flags: [],
    run: status
  },
  {
    name: "doctor",
    group: "Tools",
    summary: "Check your setup: login, connection, quota",
    usage: ["cmpsr doctor"],
    flags: [],
    run: doctor
  },
  {
    name: "config",
    group: "Tools",
    summary: "Read and change settings",
    usage: ["cmpsr config [list]", "cmpsr config set <setting> <value>", "cmpsr config get|unset <setting>", "cmpsr config path"],
    flags: [],
    examples: [["cmpsr config set concurrency 8", ""], ["cmpsr config set suffix .small", ""]],
    run: config
  },
  {
    name: "init",
    group: "Tools",
    summary: "Create a .cmpsrrc.json with defaults and presets for this project",
    usage: ["cmpsr init"],
    flags: [{ name: "force", type: "boolean", desc: "Replace an existing file" }],
    run: init
  },
  {
    name: "webhooks",
    aliases: ["webhook"],
    group: "Tools",
    summary: "Verify the signature of a webhook",
    usage: ["cmpsr webhooks verify --secret <whsec_\u2026> --signature <header> [payload file]"],
    flags: [
      { name: "secret", type: "string", value: "<secret>", desc: "Your webhook signing secret (or COMPRESSOR_WEBHOOK_SECRET)" },
      { name: "signature", type: "string", value: "<header>", desc: "The value of the Compressor-Signature header" },
      { name: "tolerance", type: "number", value: "<seconds>", desc: "Oldest accepted signature (default 300, 0 for any age)" }
    ],
    run: webhooks
  },
  {
    name: "mcp",
    group: "Tools",
    summary: "Let AI assistants use Compressor (Model Context Protocol)",
    usage: ["cmpsr mcp", "cmpsr mcp setup [claude-code|claude-desktop|cursor|vscode|windsurf|codex]", "cmpsr mcp tools"],
    about: "`cmpsr mcp` is the server an assistant starts; it talks over standard input and output.\n`cmpsr mcp setup` shows how to add it. The assistant uses the account you are logged in to.",
    flags: [],
    examples: [["cmpsr mcp setup claude-code", "how to add Compressor to Claude Code"], ["cmpsr mcp tools", "what an assistant can do"]],
    run: mcp
  },
  {
    name: "open",
    group: "Tools",
    summary: "Open the dashboard or the docs in your browser",
    usage: ["cmpsr open [dashboard|keys|webhooks|storage|billing|docs|sdks]"],
    flags: [{ name: "print", type: "boolean", desc: "Print the address instead of opening it" }],
    run: open
  },
  {
    name: "completion",
    group: "Tools",
    summary: "Print a shell completion script",
    usage: ["cmpsr completion <bash|zsh|fish>"],
    about: 'Add to your shell profile, for example:  eval "$(cmpsr completion zsh)"',
    flags: [],
    run: completion
  }
];
function findCommand(name) {
  return COMMANDS.find((command) => command.name === name || command.aliases?.includes(name));
}
function flagLabel(flag2) {
  const long = `--${flag2.name}${flag2.value ? ` ${flag2.value}` : ""}`;
  return flag2.short ? `-${flag2.short}, ${long}` : `    ${long}`;
}
function flagLines(flags) {
  const visible = flags.filter((flag2) => !flag2.hidden);
  const size = Math.min(34, Math.max(...visible.map((flag2) => flagLabel(flag2).length)));
  const lines = [];
  let group;
  for (const flag2 of visible) {
    if (flag2.group !== group) {
      group = flag2.group;
      lines.push("", c.bold(group ?? "Options"));
    }
    const label = flagLabel(flag2);
    if (label.length > size) {
      lines.push(`  ${label}`, `  ${" ".repeat(size)}  ${c.dim(flag2.desc)}`);
    } else {
      lines.push(`  ${pad(label, size)}  ${c.dim(flag2.desc)}`);
    }
  }
  return lines;
}
function examples(list2) {
  const size = Math.max(...list2.map(([command]) => command.length));
  return ["", c.bold("Examples"), ...list2.map(([command, what]) => `  ${pad(command, size)}  ${what ? c.dim(`# ${what}`) : ""}`.trimEnd())];
}
function mainHelp() {
  const lines = [
    `${c.bold(c.orange("cmpsr"))} ${c.dim(VERSION)}  Compress images, video, audio and documents with Compressor.`,
    "",
    c.bold("Usage"),
    "  cmpsr <files, folders or URLs\u2026> [options]",
    "  cmpsr <command> [options]"
  ];
  const size = Math.max(...COMMANDS.map((command) => command.name.length));
  for (const group of ["Files", "Account", "Tools"]) {
    lines.push("", c.bold(group));
    for (const command of COMMANDS.filter((entry) => entry.group === group)) {
      lines.push(`  ${pad(command.name, size)}  ${c.dim(command.summary)}`);
    }
  }
  lines.push(
    ...examples([
      ["cmpsr login", "connect this computer, once"],
      ["cmpsr photo.jpg", "writes photo.min.jpg"],
      ["cmpsr images/ -r --format webp", "a folder, converted to WebP"],
      ["cmpsr clip.mov -f mp4 -o clip.mp4", "re-encode a video"]
    ]),
    "",
    c.dim("Run cmpsr <command> --help for the options of a command."),
    c.dim("Docs: https://compressor.app/docs/api/cli")
  );
  return lines.join("\n");
}
function commandHelp(command) {
  const lines = [c.dim(command.summary), "", c.bold("Usage"), ...command.usage.map((line) => `  ${line}`)];
  if (command.about) {
    lines.push("", ...command.about.split("\n"));
  }
  const own = command.flags.map((flag2) => ({ ...flag2, group: flag2.group ?? "Options" }));
  lines.push(...flagLines([...own, ...GLOBAL_FLAGS]));
  if (command.examples) {
    lines.push(...examples(command.examples));
  }
  if (command.aliases?.length) {
    lines.push("", c.dim(`Also: ${command.aliases.map((alias) => `cmpsr ${alias}`).join(", ")}`));
  }
  return lines.join("\n");
}
function projectFlags(command, spec, typed) {
  const project = findProjectFile();
  const presets = typed.preset ?? [];
  let flags = {};
  if (project?.defaults) {
    flags = parse(bundleToArgv(project.defaults, `${project.path}: defaults`), spec).flags;
  }
  for (const name of presets.flatMap((value) => value.split(","))) {
    const preset = project?.presets?.[name];
    if (!preset) {
      const known = Object.keys(project?.presets ?? {});
      throw new UsageError(
        `There is no preset "${name}"`,
        project ? suggestion(name, known) ?? (known.length > 0 ? `Presets in ${project.path}: ${known.join(", ")}` : `${project.path} has no presets.`) : "Presets live in .cmpsrrc.json. Create one with `cmpsr init`."
      );
    }
    flags = { ...flags, ...parse(bundleToArgv(preset, `${project?.path}: preset "${name}"`), spec).flags };
  }
  if (command.name === "watch") {
    for (const name of Object.keys(flags)) {
      if (!command.flags.some((flag2) => flag2.name === name)) {
        delete flags[name];
      }
    }
  }
  return flags;
}
async function main(argv) {
  const controller = new AbortController();
  let interrupted = false;
  const onSignal = () => {
    if (interrupted) {
      restoreTerminal();
      process.exit(130);
    }
    interrupted = true;
    controller.abort(new Error("Interrupted"));
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  process.stdout.on("error", (err) => {
    if (err.code === "EPIPE") {
      process.exit(0);
    }
  });
  setupTerminal({
    color: argv.includes("--no-color") ? false : argv.includes("--color") ? true : void 0,
    json: argv.includes("--json")
  });
  let ctx;
  try {
    const first = argv[0];
    if (first === "help") {
      const target = argv[1] ? findCommand(argv[1]) : void 0;
      if (argv[1] && !target) {
        throw new UsageError(`Unknown command "${argv[1]}"`, suggestion(argv[1], COMMANDS.map((command2) => command2.name)));
      }
      out(target ? commandHelp(target) : mainHelp());
      return 0;
    }
    if (first === "version" || first === "--version" || first === "-V") {
      out(`cmpsr ${VERSION}`);
      return 0;
    }
    let command = first && !first.startsWith("-") ? findCommand(first) : void 0;
    let rest = command ? argv.slice(1) : argv;
    if (!command) {
      if (argv.length === 0 && process.stdin.isTTY) {
        out(mainHelp());
        return 0;
      }
      if (argv.length === 1 && (first === "--help" || first === "-h")) {
        out(mainHelp());
        return 0;
      }
      command = findCommand("compress");
      rest = argv;
    }
    const spec = [...command.flags, ...GLOBAL_FLAGS];
    let parsed;
    try {
      parsed = parse(rest, spec);
    } catch (err) {
      if (err instanceof UsageError && !findCommand(first ?? "")) {
        err.hint ??= `See the options with: cmpsr ${command.name} --help`;
      }
      throw err;
    }
    let { flags } = parsed;
    const { positionals } = parsed;
    if (flags.help === true) {
      out(commandHelp(command));
      return 0;
    }
    if (command.project) {
      flags = { ...projectFlags(command, spec, flags), ...flags };
    }
    ctx = createContext(flags, controller.signal);
    setupTerminal({
      color: flags.color ?? ctx.setting("color"),
      progress: flags.progress ?? ctx.setting("progress"),
      quiet: flags.quiet === true,
      verbose: flags.verbose === true,
      json: flags.json === true
    });
    if (command.project && flags.level === void 0 && ctx.setting("level")) {
      flags.level = ctx.setting("level");
    }
    if (command.name === "compress" && rest === argv && positionals.length === 1 && first && /^[a-z]+$/.test(first)) {
      const { existsSync: existsSync7 } = await import("fs");
      if (!existsSync7(first)) {
        throw new UsageError(
          `"${first}" is not a command or a file`,
          suggestion(first, COMMANDS.flatMap((entry) => [entry.name, ...entry.aliases ?? []])) ?? "Run cmpsr --help to see the commands."
        );
      }
    }
    return await command.run(positionals, flags, ctx);
  } catch (err) {
    restoreTerminal();
    if (controller.signal.aborted) {
      note("");
      note(c.dim("Cancelled."));
      return 130;
    }
    return report(err, ctx);
  } finally {
    restoreTerminal();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}
if (!process.env.VITEST) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
      if (process.stdin.isTTY) {
        process.stdin.pause();
      }
    },
    (err) => {
      restoreTerminal();
      console.error(err);
      process.exit(1);
    }
  );
}
export {
  COMMANDS,
  GLOBAL_FLAGS,
  commandHelp,
  findCommand,
  main,
  mainHelp
};
