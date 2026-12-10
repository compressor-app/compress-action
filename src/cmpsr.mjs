// Fetches cmpsr, the Compressor command line the action works with: one
// binary per system, from the releases of compressor-app/compressor-cli.
// The version and the checksum of every archive are pinned in
// vendor/cmpsr.json, so a run only ever executes the binary this release of
// the action was tested with.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PINNED = JSON.parse(fs.readFileSync(new URL("../vendor/cmpsr.json", import.meta.url), "utf8"));

/** The archive of a system, e.g. cmpsr-linux-x64.tar.gz, or null when there is none. */
export function asset(platform = process.platform, arch = process.arch, pinned = PINNED) {
    const name = `cmpsr-${platform}-${arch}.${platform === "win32" ? "zip" : "tar.gz"}`;

    return name in pinned.files ? name : null;
}

async function download(url) {
    let last;

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const response = await fetch(url, { headers: { "User-Agent": "compressor-action" }, signal: AbortSignal.timeout(120_000) });

            if (!response.ok) {
                throw new Error(`${response.status} ${response.statusText}`);
            }

            return Buffer.from(await response.arrayBuffer());
        } catch (err) {
            last = err;
            await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
        }
    }

    throw new Error(`cmpsr could not be downloaded from ${url}: ${last.message}`);
}

/**
 * The path of the cmpsr binary for this runner. Downloaded once per runner and
 * version; CMPSR_BINARY names a binary to use instead (no download).
 */
export async function cmpsr({ env = process.env, pinned = PINNED, fetchArchive = download } = {}) {
    if (env.CMPSR_BINARY) {
        return env.CMPSR_BINARY;
    }

    const name = asset(process.platform, process.arch, pinned);

    if (!name) {
        throw new Error(`cmpsr has no build for ${process.platform} ${process.arch}. Point CMPSR_BINARY at a binary built from https://github.com/compressor-app/compressor-cli`);
    }

    const dir = path.join(env.RUNNER_TOOL_CACHE || env.RUNNER_TEMP || os.tmpdir(), "compressor-cmpsr", pinned.version, `${process.platform}-${process.arch}`);
    const binary = path.join(dir, process.platform === "win32" ? "cmpsr.exe" : "cmpsr");

    if (fs.existsSync(binary)) {
        return binary;
    }

    const archive = await fetchArchive(`https://github.com/compressor-app/compressor-cli/releases/download/v${pinned.version}/${name}`);
    const sum = createHash("sha256").update(archive).digest("hex");

    if (sum !== pinned.files[name]) {
        throw new Error(`The download of ${name} does not have the expected checksum (got ${sum}). Nothing was run.`);
    }

    // Unpacked next to its final place and moved in one step, so a parallel
    // job on the same runner never sees half a binary.
    fs.mkdirSync(path.dirname(dir), { recursive: true });

    const staging = fs.mkdtempSync(`${dir}-`);
    const file = path.join(staging, name);

    fs.writeFileSync(file, archive);
    // tar reads both formats on the systems that get them: tar.gz everywhere, zip on Windows (bsdtar).
    execFileSync("tar", ["-xf", name], { cwd: staging, stdio: "ignore" });
    fs.rmSync(file);

    try {
        fs.renameSync(staging, dir);
    } catch {
        // Another job got there first.
        fs.rmSync(staging, { recursive: true, force: true });
    }

    if (!fs.existsSync(binary)) {
        throw new Error(`${name} was unpacked, but holds no cmpsr binary.`);
    }

    return binary;
}

export const version = PINNED.version;
