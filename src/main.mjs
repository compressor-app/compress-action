// Compressor for GitHub Actions: compresses the images of a pull request,
// commits the smaller files and comments with the savings.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cmpsr } from "./cmpsr.mjs";
import { MARKER, chunks, extensions, flag, hasExtension, input, list, report, sort } from "./lib.mjs";

const BOT = ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"];

const FATAL = {
    authentication_required: "The API key is missing. Check the api-key input.",
    invalid_api_key: "The API key was not accepted. Check the api-key input.",
    quota_exceeded: "The quota of the account is used up: https://app.compressor.app/billing/plans",
    api_access_not_included: "The plan of the account does not include API access: https://app.compressor.app/billing/plans"
};

const env = process.env;

// --- Talking to the runner

const escape = (text) => String(text).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const notice = (text) => console.log(`::notice::${escape(text)}`);
const warning = (text) => console.log(`::warning::${escape(text)}`);

function output(name, value) {
    if (env.GITHUB_OUTPUT) {
        fs.appendFileSync(env.GITHUB_OUTPUT, `${name}=${value}\n`);
    }
}

function summary(markdown) {
    if (env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown.replace(MARKER, "").trim()}\n`);
    }
}

class Failure extends Error {}

// --- Git and GitHub

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

async function github(method, route, body) {
    const response = await fetch(`${env.GITHUB_API_URL || "https://api.github.com"}${route}`, {
        method,
        headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${input("token")}`,
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "compressor-action",
            ...(body ? { "Content-Type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });

    if (!response.ok) {
        const error = new Error(`GitHub answered ${response.status} to ${method} ${route}`);

        error.status = response.status;

        throw error;
    }

    return response.status === 204 ? null : response.json();
}

async function pages(route, pick = (data) => data) {
    const items = [];

    for (let page = 1; page <= 30; page++) {
        const batch = pick(await github("GET", `${route}${route.includes("?") ? "&" : "?"}per_page=100&page=${page}`));

        items.push(...batch);

        if (batch.length < 100) {
            break;
        }
    }

    return items;
}

/** The files a pull request touches: all of them, or after a push only the ones of that push. */
async function changedFiles(repository, event) {
    const present = (files) => files.filter((file) => file.status !== "removed").map((file) => file.filename);

    if (event.action === "synchronize" && event.before && event.after) {
        try {
            return present(await pages(`/repos/${repository}/compare/${event.before}...${event.after}`, (data) => data.files || []));
        } catch {
            // A force push can leave nothing to compare with: take the whole pull request.
        }
    }

    return present(await pages(`/repos/${repository}/pulls/${event.pull_request.number}/files`));
}

async function comment(repository, number, body) {
    const existing = (await pages(`/repos/${repository}/issues/${number}/comments`)).find((entry) => entry.body?.includes(MARKER));

    if (existing) {
        await github("PATCH", `/repos/${repository}/issues/comments/${existing.id}`, { body });
    } else {
        await github("POST", `/repos/${repository}/issues/${number}/comments`, { body });
    }
}

// --- Compressing

function compress(binary, files, level) {
    const results = [];

    for (const group of chunks(files, 100)) {
        const args = ["compress", "--in-place", "--json", "--no-progress", "--no-color"];

        if (level) {
            args.push("--level", level);
        }

        const run = spawnSync(binary, [...args, "--", ...group.map((file) => `./${file}`)], {
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
            env: { ...env, COMPRESSOR_API_KEY: input("api-key"), CMPSR_NO_KEYCHAIN: "1" }
        });

        let report = null;

        try {
            report = JSON.parse(run.stdout);
        } catch {
            // Handled below: cmpsr did not get as far as its report.
        }

        if (!report) {
            const reason = (run.stderr || run.error?.message || "").trim();

            throw new Failure(run.status === 3 ? `The API key was rejected. Check the api-key input.\n${reason}` : `cmpsr stopped with exit code ${run.status}.\n${reason}`);
        }

        const plain = (file) => (typeof file === "string" ? file.replace(/^\.\//, "") : file);

        results.push(...report.results.map((result) => ({ ...result, input: plain(result.input), path: plain(result.path) })));

        // Errors that fail every file after them too.
        const fatal = report.results.find((result) => result.error && result.error.code in FATAL);

        if (fatal || run.status === 3) {
            throw new Failure(fatal ? `${FATAL[fatal.error.code]} (${fatal.error.code})` : FATAL.invalid_api_key);
        }
    }

    return results;
}

// --- The run

async function main() {
    if (!input("api-key")) {
        throw new Failure("The api-key input is empty. Add your key as a secret and pass it: api-key: ${{ secrets.COMPRESSOR_API_KEY }}");
    }

    const minSavings = Number(input("min-savings") || "0");

    if (!Number.isFinite(minSavings) || minSavings < 0 || minSavings >= 100) {
        throw new Failure("min-savings must be a number from 0 to 99.");
    }

    const level = input("level").toLowerCase();

    if (level && !["medium", "high", "ultra"].includes(level)) {
        throw new Failure("level must be medium, high or ultra.");
    }

    if (env.GITHUB_WORKSPACE) {
        process.chdir(env.GITHUB_WORKSPACE);
    }

    const repository = env.GITHUB_REPOSITORY;
    const event = env.GITHUB_EVENT_PATH && fs.existsSync(env.GITHUB_EVENT_PATH) ? JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : {};
    const pull = event.pull_request || null;
    const fork = pull !== null && pull.head.repo?.full_name !== repository;
    let commit = flag("commit");

    if (pull && fork && commit) {
        warning("This pull request comes from a fork, which the action cannot push to. The savings are reported, nothing is committed.");
        commit = false;
    }

    // Before anything is sent: a commit has to land on the branch of the pull request.
    if (pull && commit && git("rev-parse", "HEAD").trim() !== pull.head.sha && git("rev-parse", "HEAD").trim() === env.GITHUB_SHA) {
        throw new Failure("The workspace holds the merge commit of the pull request, which cannot be pushed to its branch. Check out the branch instead:\n\n  - uses: actions/checkout@v4\n    with:\n      ref: ${{ github.head_ref }}");
    }

    // Which files
    const wanted = extensions(input("extensions"));
    const tracked = git("ls-files", "-z", "--", ...list(input("paths") || "."))
        .split("\0")
        .filter((file) => file && hasExtension(file, wanted));

    let files = tracked;

    if (pull && !flag("all-files")) {
        const changed = new Set(await changedFiles(repository, event));

        files = tracked.filter((file) => changed.has(file));
    }

    files = files.filter((file) => fs.existsSync(file));

    if (files.length === 0) {
        notice(pull && !flag("all-files") ? "This pull request changes no images. Nothing to do." : "No images found. Nothing to do.");
        output("files", 0);
        output("saved-bytes", 0);
        output("saved-percent", 0);
        output("committed", false);

        return;
    }

    let binary;

    try {
        binary = await cmpsr();
    } catch (err) {
        throw new Failure(err.message);
    }

    console.log(`Compressing ${files.length} image${files.length === 1 ? "" : "s"}…`);

    // Originals, to put back the files whose result is not worth a change.
    const backup = fs.mkdtempSync(path.join(env.RUNNER_TEMP || os.tmpdir(), "compressor-"));

    files.forEach((file, index) => fs.copyFileSync(file, path.join(backup, String(index))));

    const restore = (file) => fs.copyFileSync(path.join(backup, String(files.indexOf(file))), file);

    let results;

    try {
        results = compress(binary, files, level);
    } catch (err) {
        files.forEach(restore);

        throw err;
    }

    const sorted = sort(results, minSavings);

    sorted.small.forEach((result) => restore(result.input));
    fs.rmSync(backup, { recursive: true, force: true });

    for (const result of sorted.kept) {
        console.log(`  ${result.input}: ${result.input_size} → ${result.output_size} bytes (-${result.saved_percent}%)`);
    }

    for (const result of sorted.failed) {
        warning(`${result.input} could not be processed: ${result.error?.message ?? "unknown error"}`);
    }

    // Commit
    let sha = "";
    let note = null;

    if (sorted.kept.length > 0 && commit) {
        const branch = pull ? pull.head.ref : env.GITHUB_REF_TYPE === "branch" ? env.GITHUB_REF_NAME : "";

        if (!branch) {
            throw new Failure("There is no branch to push to: this run was not started for a branch or a pull request. Set commit to false to keep the files in the workspace.");
        }

        // A project default that converts gives the result another name.
        git("add", "--", ...new Set(sorted.kept.flatMap((result) => [result.input, result.path || result.input])));
        git(...BOT, "commit", "--quiet", "-m", input("commit-message") || "Compress images");
        sha = git("rev-parse", "HEAD").trim();

        try {
            git("push", "--quiet", "origin", `HEAD:refs/heads/${branch}`);
        } catch (err) {
            throw new Failure(`The commit could not be pushed to ${branch}. The job needs the permission "contents: write", and the branch must not have moved since it was checked out.\n${err.stderr || err.message}`);
        }
    } else if (sorted.kept.length > 0) {
        note = fork ? "Not committed: the pull request comes from a fork. Run `npx @compressor-app/cli` on these files to get the same result." : "Not committed: the files are changed in the workspace of this run only.";
    }

    const markdown = report(sorted, { commit: sha ? sha.slice(0, 7) : null, note });

    summary(markdown);

    // Comment, when there is something to say
    if (pull && flag("comment") && (sorted.kept.length > 0 || sorted.failed.length > 0)) {
        try {
            await comment(repository, pull.number, markdown);
        } catch (err) {
            warning(`The comment could not be posted (${err.message}). The job needs the permission "pull-requests: write"; pull requests from forks get a read-only token.`);
        }
    }

    output("files", sorted.kept.length);
    output("saved-bytes", sorted.saved);
    output("saved-percent", sorted.percent);
    output("committed", sha !== "");
    output("commit-sha", sha);

    if (sorted.failed.length > 0 && sorted.failed.length === results.length) {
        throw new Failure("None of the images could be processed.");
    }
}

main().catch((err) => {
    console.log(`::error::${escape(err instanceof Failure ? err.message : err.stack || err.message)}`);
    process.exitCode = 1;
});
