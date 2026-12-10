import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { asset, cmpsr, version } from "../src/cmpsr.mjs";

const pinned = JSON.parse(fs.readFileSync(new URL("../vendor/cmpsr.json", import.meta.url), "utf8"));
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cmpsr-test-"));

test("every system GitHub hosts runners for has an archive", () => {
    assert.equal(asset("linux", "x64"), "cmpsr-linux-x64.tar.gz");
    assert.equal(asset("linux", "arm64"), "cmpsr-linux-arm64.tar.gz");
    assert.equal(asset("darwin", "arm64"), "cmpsr-darwin-arm64.tar.gz");
    assert.equal(asset("darwin", "x64"), "cmpsr-darwin-x64.tar.gz");
    assert.equal(asset("win32", "x64"), "cmpsr-win32-x64.zip");
    assert.equal(asset("freebsd", "x64"), null);
});

test("the pinned checksums are sha256", () => {
    assert.match(pinned.version, /^\d+\.\d+\.\d+$/);
    assert.equal(Object.keys(pinned.files).length, 5);

    for (const sum of Object.values(pinned.files)) {
        assert.match(sum, /^[0-9a-f]{64}$/);
    }
});

test("CMPSR_BINARY is used as it is, without a download", async () => {
    const binary = await cmpsr({ env: { CMPSR_BINARY: "/opt/cmpsr" }, fetchArchive: () => assert.fail("downloaded") });

    assert.equal(binary, "/opt/cmpsr");
});

test("a download with another checksum is never unpacked or run", async () => {
    const dir = temp();

    await assert.rejects(cmpsr({ env: { RUNNER_TEMP: dir }, fetchArchive: async () => Buffer.from("not the release") }), /expected checksum/);
    assert.deepEqual(fs.readdirSync(dir), []);
});

test("the pinned release is downloaded once, verified, and runs", async () => {
    const dir = temp();
    const binary = await cmpsr({ env: { RUNNER_TOOL_CACHE: dir } });

    assert.match(execFileSync(binary, ["--version"], { encoding: "utf8" }), new RegExp(version.replaceAll(".", "\\.")));

    // The second call finds it on the runner.
    assert.equal(await cmpsr({ env: { RUNNER_TOOL_CACHE: dir }, fetchArchive: () => assert.fail("downloaded again") }), binary);
});
