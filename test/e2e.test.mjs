// Runs the action as the runner would: a git repository with a remote, a
// stand-in for the GitHub API, and the bundled cmpsr against a stand-in for
// the Compressor API (or a real one: set COMPRESSOR_API_URL and COMPRESSOR_TEST_KEY).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

const MAIN = fileURLToPath(new URL("../src/main.mjs", import.meta.url));
const external = Boolean(process.env.COMPRESSOR_API_URL && process.env.COMPRESSOR_TEST_KEY);
// A real one-pixel PNG, padded to the size asked for: a real API looks at the content.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const image = (bytes) => Buffer.concat([PNG, Buffer.alloc(bytes - PNG.length, 7)]);

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

const read = (req) =>
    new Promise((resolve) => {
        const parts = [];

        req.on("data", (part) => parts.push(part));
        req.on("end", () => resolve(Buffer.concat(parts)));
    });

// A Compressor API that halves every file. small* loses one byte, fail* fails, and the key "bad" is refused.
function compressorStub() {
    const files = new Map();
    let self = "";

    const server = http.createServer(async (req, res) => {
        const json = (status, body) => {
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(body));
        };

        if (req.url.startsWith("/d/")) {
            return res.end(files.get(req.url));
        }

        const body = await read(req);

        if (req.headers.authorization !== "Bearer key") {
            return json(401, { success: false, status: 401, code: "invalid_api_key", message: "Invalid API key" });
        }

        const name = /filename="([^"]+)"/.exec(body.toString("latin1"))[1];
        const start = body.indexOf("\r\n\r\n", body.indexOf(`filename="${name}"`)) + 4;
        const content = body.subarray(start, body.indexOf("\r\n--", start));

        if (name.startsWith("fail")) {
            return json(422, { success: false, status: 422, code: "processing_failed", message: "The file could not be processed." });
        }

        const result = content.subarray(0, name.startsWith("small") ? content.length - 1 : Math.floor(content.length / 2));
        const id = `job${files.size + 1}`;

        files.set(`/d/${id}/${name}`, result);
        server.requests.push(name);

        // A requested format renames the result, as the API does.
        const format = /"format":"(\w+)"/.exec(body.toString("latin1"))?.[1] ?? "png";
        const renamed = name.replace(/\.\w+$/, `.${format}`);
        const describe = (file, kind, size) => ({ name: file, type: "image", format: kind, mime: `image/${kind}`, size, sha1: "0".repeat(40) });

        files.set(`/d/${id}/${renamed}`, result);

        json(200, { id, url: `${self}/d/${id}/${renamed}`, input: describe(name, "png", content.length), output: describe(renamed, format, result.length) });
    });

    server.requests = [];
    server.setSelf = (url) => {
        self = url;
    };

    return server;
}

// The three corners of the GitHub API the action uses.
function githubStub(state) {
    return http.createServer(async (req, res) => {
        const body = await read(req);
        const url = new URL(req.url, "http://x");
        const json = (status, data) => {
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(data));
        };

        state.calls.push(`${req.method} ${url.pathname}`);

        if (state.readOnly && req.method !== "GET") {
            return json(403, { message: "Resource not accessible by integration" });
        }

        if (url.pathname === "/repos/acme/site/pulls/7/files") {
            return json(200, url.searchParams.get("page") === "1" ? state.pullFiles : []);
        }

        if (url.pathname.startsWith("/repos/acme/site/compare/")) {
            return state.compareFiles ? json(200, { files: url.searchParams.get("page") === "1" ? state.compareFiles : [] }) : json(404, {});
        }

        if (url.pathname === "/repos/acme/site/issues/7/comments") {
            if (req.method === "GET") {
                return json(200, url.searchParams.get("page") === "1" ? state.comments : []);
            }

            state.comments.push({ id: state.comments.length + 1, body: JSON.parse(body).body });

            return json(201, {});
        }

        const edit = /^\/repos\/acme\/site\/issues\/comments\/(\d+)$/.exec(url.pathname);

        if (edit && req.method === "PATCH") {
            state.comments[Number(edit[1]) - 1].body = JSON.parse(body).body;

            return json(200, {});
        }

        json(404, {});
    });
}

let api;
let apiUrl;
let apiKey;
let root;

before(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "compressor-action-"));

    if (external) {
        apiUrl = process.env.COMPRESSOR_API_URL;
        apiKey = process.env.COMPRESSOR_TEST_KEY;
    } else {
        api = compressorStub();
        apiUrl = await listen(api);
        api.setSelf(apiUrl);
        apiKey = "key";
    }
});

after(() => {
    api?.close();
    fs.rmSync(root, { recursive: true, force: true });
});

let counter = 0;

/** A repository with a pull request branch that adds `files`, and a remote to push to. */
async function scenario({ files, base = {}, inputs = {}, event = {}, state = {}, checkout = "branch", head = "acme/site", key }) {
    const dir = path.join(root, `case${++counter}`);
    const remote = path.join(dir, "remote.git");
    const work = path.join(dir, "work");
    const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    const write = (entries) =>
        Object.entries(entries).forEach(([name, content]) => {
            fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
            fs.writeFileSync(path.join(work, name), content);
        });

    fs.mkdirSync(work, { recursive: true });
    execFileSync("git", ["init", "--quiet", "--bare", "-b", "main", remote]);
    git("init", "--quiet", "-b", "main");
    git("remote", "add", "origin", remote);
    write({ "README.md": "site", ...base });
    git("add", "-A");
    git("commit", "--quiet", "-m", "Start");
    git("push", "--quiet", "origin", "main");
    git("checkout", "--quiet", "-b", "feature");
    write(files);
    git("add", "-A");
    git("commit", "--quiet", "-m", "Add images");
    git("push", "--quiet", "origin", "feature");

    const headSha = git("rev-parse", "HEAD");
    let sha = headSha;

    if (checkout === "merge") {
        // What actions/checkout leaves by default: a merge commit, detached.
        git("checkout", "--quiet", "--detach", "main");
        git("merge", "--quiet", "--no-ff", "-m", "Merge", "feature");
        sha = git("rev-parse", "HEAD");
    }

    const github = { calls: [], comments: [], pullFiles: Object.keys(files).map((filename) => ({ filename, status: "added" })), compareFiles: null, readOnly: false, ...state };
    const server = githubStub(github);
    const githubUrl = await listen(server);
    const eventPath = path.join(dir, "event.json");
    const outputPath = path.join(dir, "output");
    const summaryPath = path.join(dir, "summary");

    const pull = { number: 7, head: { ref: "feature", sha: headSha, repo: { full_name: head } }, base: { repo: { full_name: "acme/site" } } };

    fs.writeFileSync(eventPath, JSON.stringify(event === null ? {} : { action: "opened", pull_request: pull, ...event }));
    fs.writeFileSync(outputPath, "");
    fs.writeFileSync(summaryPath, "");

    const env = {
        PATH: process.env.PATH,
        HOME: dir,
        GITHUB_WORKSPACE: work,
        GITHUB_REPOSITORY: "acme/site",
        GITHUB_API_URL: githubUrl,
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
        GITHUB_SHA: sha,
        GITHUB_REF_TYPE: "branch",
        GITHUB_REF_NAME: event === null ? "feature" : "7/merge",
        RUNNER_TEMP: dir,
        COMPRESSOR_API_URL: apiUrl,
        "INPUT_API-KEY": key ?? apiKey,
        INPUT_TOKEN: "ghs_test",
        INPUT_PATHS: ".",
        INPUT_EXTENSIONS: "jpg,jpeg,png,webp,avif",
        "INPUT_MIN-SAVINGS": "2",
        INPUT_COMMIT: "true",
        "INPUT_COMMIT-MESSAGE": "Compress images",
        INPUT_COMMENT: "true",
        "INPUT_ALL-FILES": "false"
    };

    for (const [name, value] of Object.entries(inputs)) {
        env[`INPUT_${name.toUpperCase()}`] = value;
    }

    // Asynchronously: the stand-in servers live in this process.
    const run = await new Promise((resolve) => {
        const child = spawn(process.execPath, [MAIN], { env, cwd: dir });
        let stdout = "";

        child.stdout.on("data", (part) => (stdout += part));
        child.stderr.on("data", (part) => (stdout += part));
        child.on("close", (status) => resolve({ status, stdout }));
    });

    server.close();

    const outputs = Object.fromEntries(
        fs
            .readFileSync(outputPath, "utf8")
            .split("\n")
            .filter(Boolean)
            .map((line) => line.split("="))
    );

    return {
        status: run.status,
        log: run.stdout,
        outputs,
        github,
        summary: fs.readFileSync(summaryPath, "utf8"),
        size: (name) => fs.statSync(path.join(work, name)).size,
        git,
        remote: (...args) => execFileSync("git", ["--git-dir", remote, ...args], { encoding: "utf8" }).trim()
    };
}

test("compresses the images of a pull request, commits and comments", async () => {
    const run = await scenario({
        files: { "img/a.png": image(1000), "img/b.jpg": image(4000), "notes.txt": "hello", "img/anim.gif": image(500) },
        base: { "old.png": image(900) }
    });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.files, "2");
    assert.equal(run.outputs.committed, "true");
    assert.ok(Number(run.outputs["saved-bytes"]) > 0);

    // The commit is on the branch of the pull request, by the bot, with only the two images.
    assert.equal(run.remote("rev-parse", "feature"), run.outputs["commit-sha"]);
    assert.equal(run.remote("log", "-1", "--format=%an|%s", "feature"), "github-actions[bot]|Compress images");
    assert.deepEqual(run.remote("show", "--name-only", "--format=", "feature").split("\n").sort(), ["img/a.png", "img/b.jpg"]);
    assert.ok(run.size("img/a.png") < 1000);
    assert.equal(run.size("old.png"), 900, "a file the pull request did not touch is left alone");
    assert.equal(run.size("img/anim.gif"), 500, "an extension that was not asked for is left alone");
    assert.equal(run.git("status", "--porcelain"), "");

    assert.equal(run.github.comments.length, 1);
    assert.match(run.github.comments[0].body, /Compressed \*\*2 images\*\*/);
    assert.match(run.github.comments[0].body, new RegExp(`The smaller files are in ${run.outputs["commit-sha"].slice(0, 7)}`));
    assert.match(run.summary, /\| `img\/b\.jpg` \|/);
    assert.doesNotMatch(run.summary, /<!--/);
});

test("an existing comment is updated, not repeated", async () => {
    const run = await scenario({
        files: { "a.png": image(1000) },
        state: { comments: [{ id: 1, body: "Looks good" }, { id: 2, body: "<!-- compressor-action -->\nold" }] }
    });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.github.comments.length, 2);
    assert.equal(run.github.comments[0].body, "Looks good");
    assert.match(run.github.comments[1].body, /Compressed \*\*1 image\*\*/);
});

test("after a push only the files of that push are sent", async () => {
    const run = await scenario({
        files: { "a.png": image(1000), "b.png": image(1000) },
        event: { action: "synchronize", before: "1".repeat(40), after: "2".repeat(40) },
        state: { compareFiles: [{ filename: "b.png", status: "modified" }] }
    });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.files, "1");
    assert.equal(run.size("a.png"), 1000);
    assert.ok(run.size("b.png") < 1000);
    assert.ok(!run.github.calls.includes("GET /repos/acme/site/pulls/7/files"));
});

test("a push that cannot be compared falls back to the whole pull request", async () => {
    const run = await scenario({
        files: { "a.png": image(1000) },
        event: { action: "synchronize", before: "1".repeat(40), after: "2".repeat(40) }
    });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.files, "1");
});

test("paths and extensions narrow the files", async () => {
    const run = await scenario({
        files: { "public/a.png": image(1000), "public/b.gif": image(1000), "docs/c.png": image(1000) },
        inputs: { paths: "public\nmissing-folder", extensions: "png, gif" }
    });

    assert.equal(run.status, 0, run.log);
    assert.deepEqual(run.remote("show", "--name-only", "--format=", "feature").split("\n").sort(), ["public/a.png", "public/b.gif"]);
    assert.equal(run.size("docs/c.png"), 1000);
});

test("all-files takes files the pull request did not change", async () => {
    const run = await scenario({ files: { "a.png": image(1000) }, base: { "old.png": image(900) }, inputs: { "all-files": "true" } });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.files, "2");
    assert.ok(run.size("old.png") < 900);
});

test("removed files and pull requests without images are fine", async () => {
    const run = await scenario({
        files: { "notes.txt": "hello" },
        state: { pullFiles: [{ filename: "gone.png", status: "removed" }, { filename: "notes.txt", status: "added" }] }
    });

    assert.equal(run.status, 0, run.log);
    assert.match(run.log, /changes no images/);
    assert.equal(run.outputs.files, "0");
    assert.equal(run.outputs.committed, "false");
    assert.equal(run.github.comments.length, 0);
});

test("commit: false leaves the files in the workspace", async () => {
    const run = await scenario({ files: { "a.png": image(1000) }, inputs: { commit: "false" } });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.committed, "false");
    assert.match(run.git("status", "--porcelain"), /M a\.png/);
    assert.equal(run.remote("log", "-1", "--format=%s", "feature"), "Add images");
    assert.match(run.github.comments[0].body, /Not committed: the files are changed in the workspace/);
});

test("comment: false does not comment", async () => {
    const run = await scenario({ files: { "a.png": image(1000) }, inputs: { comment: "false" } });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.committed, "true");
    assert.equal(run.github.comments.length, 0);
    assert.match(run.summary, /Compressed \*\*1 image\*\*/);
});

test("a pull request from a fork is reported but not committed", async () => {
    const run = await scenario({ files: { "a.png": image(1000) }, head: "someone/site", checkout: "merge", state: { readOnly: true } });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.committed, "false");
    assert.equal(run.outputs.files, "1");
    assert.match(run.log, /::warning::This pull request comes from a fork/);
    assert.match(run.log, /::warning::The comment could not be posted/);
    assert.equal(run.remote("log", "-1", "--format=%s", "feature"), "Add images");
});

test("the merge commit of the default checkout is refused before anything is sent", async () => {
    const sent = api?.requests.length;
    const run = await scenario({ files: { "a.png": image(1000) }, checkout: "merge" });

    assert.equal(run.status, 1);
    assert.match(run.log, /::error::The workspace holds the merge commit/);
    assert.match(run.log, /ref: \$\{\{ github\.head_ref \}\}/);

    if (api) {
        assert.equal(api.requests.length, sent);
    }
});

test("outside a pull request every matching file is taken and pushed to the branch", async () => {
    const run = await scenario({ files: { "a.png": image(1000) }, base: { "old.png": image(900) }, event: null });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.files, "2");
    assert.equal(run.remote("rev-parse", "feature"), run.outputs["commit-sha"]);
    assert.deepEqual(run.github.calls, []);
});

// The stand-in API fails a file by its name; a real one has no reason to.
test("a file that fails is reported and the others are still committed", { skip: external }, async () => {
    const run = await scenario({ files: { "a.png": image(1000), "fail.png": image(1000) } });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.files, "1");
    assert.match(run.log, /::warning::fail\.png could not be processed/);
    assert.equal(run.size("fail.png"), 1000);
    assert.match(run.github.comments[0].body, /1 image could not be processed: `fail\.png`/);
});

// The stand-in API fails a file by its name; a real one has no reason to.
test("the run fails when no file could be processed", { skip: external }, async () => {
    const run = await scenario({ files: { "fail.png": image(1000) } });

    assert.equal(run.status, 1);
    assert.match(run.log, /::error::None of the images could be processed/);
    assert.equal(run.outputs.committed, "false");
});

test("a missing or wrong input stops the run", async () => {
    const empty = await scenario({ files: { "a.png": image(1000) }, key: "" });

    assert.equal(empty.status, 1);
    assert.match(empty.log, /::error::The api-key input is empty/);

    const level = await scenario({ files: { "a.png": image(1000) }, inputs: { level: "max" } });

    assert.equal(level.status, 1);
    assert.match(level.log, /level must be medium, high or ultra/);
    assert.equal(level.size("a.png"), 1000);
});

test("a rejected key fails the run and changes nothing", async () => {
    const run = await scenario({ files: { "a.png": image(1000), "b.png": image(1000) }, key: "bad" });

    assert.equal(run.status, 1, run.log);
    assert.match(run.log, /::error::/);
    assert.equal(run.size("a.png"), 1000);
    assert.equal(run.git("status", "--porcelain"), "");
    assert.equal(run.github.comments.length, 0);
});

test("a saving under the threshold is not worth a commit", { skip: external }, async () => {
    const run = await scenario({ files: { "small.png": image(1000), "a.png": image(1000) } });

    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs.files, "1");
    assert.equal(run.size("small.png"), 1000, "the original is put back");
    assert.deepEqual(run.remote("show", "--name-only", "--format=", "feature").split("\n"), ["a.png"]);
    assert.match(run.github.comments[0].body, /1 image left as it is: already optimized/);

    const lower = await scenario({ files: { "small.png": image(1000) }, inputs: { "min-savings": "0" } });

    assert.equal(lower.outputs.files, "1");
    assert.equal(lower.size("small.png"), 999);

    const none = await scenario({ files: { "small.png": image(1000) } });

    assert.equal(none.status, 0, none.log);
    assert.equal(none.outputs.committed, "false");
    assert.equal(none.github.comments.length, 0);
});

test("the defaults of a .cmpsrrc.json apply, and a renamed result is committed", { skip: external }, async () => {
    const run = await scenario({
        files: { "a.png": image(1000) },
        base: { ".cmpsrrc.json": JSON.stringify({ defaults: { format: ["webp"] } }) }
    });

    assert.equal(run.status, 0, run.log);
    assert.deepEqual(run.remote("show", "--name-status", "--format=", "feature").split("\n").map((line) => line.replace(/\s+/g, " ")).sort(), ["A a.webp", "D a.png"]);
    assert.equal(run.git("status", "--porcelain"), "");
});
