import assert from "node:assert/strict";
import test from "node:test";
import { MARKER, chunks, extensions, flag, hasExtension, input, list, percent, report, size, sort } from "../src/lib.mjs";

const result = (name, before, after, status = "completed") => ({
    input: name,
    status,
    input_size: before,
    output_size: after,
    saved_bytes: before - after,
    saved_percent: percent(before - after, before)
});

test("inputs are read the way GitHub passes them", () => {
    const env = { "INPUT_API-KEY": " abc ", INPUT_COMMIT: "True", INPUT_COMMENT: "false" };

    assert.equal(input("api-key", env), "abc");
    assert.equal(input("missing", env), "");
    assert.equal(flag("commit", env), true);
    assert.equal(flag("comment", env), false);
});

test("lists take lines and commas", () => {
    assert.deepEqual(list("public/\n  assets/img , docs\n\n"), ["public/", "assets/img", "docs"]);
});

test("extensions ignore case and a leading dot", () => {
    const wanted = extensions("jpg, .PNG,webp");

    assert.equal(hasExtension("a/b/photo.JPG", wanted), true);
    assert.equal(hasExtension("photo.png", wanted), true);
    assert.equal(hasExtension("photo.gif", wanted), false);
    assert.equal(hasExtension("png", wanted), false);
    assert.equal(hasExtension("dir.png/readme", wanted), false);
});

test("sizes read like the ones of cmpsr", () => {
    assert.equal(size(0), "0 B");
    assert.equal(size(999), "999 B");
    assert.equal(size(4200), "4.20 kB");
    assert.equal(size(312000), "312 kB");
    assert.equal(size(2410000), "2.41 MB");
    assert.equal(size(15500000), "15.5 MB");
});

test("results are kept only above the threshold", () => {
    const sorted = sort(
        [
            result("big.png", 1000, 400),
            result("tiny.png", 1000, 990),
            result("same.png", 1000, 1000, "unchanged"),
            result("bad.png", 0, 0, "failed"),
            result("bigger.jpg", 5000, 1000)
        ],
        2
    );

    assert.deepEqual(sorted.kept.map((entry) => entry.input), ["bigger.jpg", "big.png"]);
    assert.deepEqual(sorted.small.map((entry) => entry.input), ["tiny.png"]);
    assert.equal(sorted.unchanged.length, 1);
    assert.equal(sorted.failed.length, 1);
    assert.equal(sorted.before, 6000);
    assert.equal(sorted.after, 1400);
    assert.equal(sorted.saved, 4600);
    assert.equal(sorted.percent, 76.7);
});

test("a threshold of zero still wants a smaller file", () => {
    assert.equal(sort([result("a.png", 100, 100)], 0).kept.length, 0);
    assert.equal(sort([result("a.png", 100, 99)], 0).kept.length, 1);
});

test("the report lists the files and the total", () => {
    const sorted = sort([result("a|b.png", 1000, 400), result("c.jpg", 5000, 1000), result("same.png", 10, 10, "unchanged"), result("bad.png", 0, 0, "failed")], 2);
    const text = report(sorted, { commit: "abc1234" });

    assert.ok(text.startsWith(MARKER));
    assert.match(text, /Compressed \*\*2 images\*\*, saving \*\*4\.60 kB\*\* \(76\.7%\)/);
    assert.match(text, /The smaller files are in abc1234\./);
    assert.match(text, /\| `a\\\|b\.png` \| 1\.00 kB \| 400 B \| 60% \|/);
    assert.match(text, /\| \*\*Total\*\* \| \*\*6\.00 kB\*\* \| \*\*1\.40 kB\*\* \| \*\*76\.7%\*\* \|/);
    assert.match(text, /1 image left as it is: already optimized\./);
    assert.match(text, /1 image could not be processed: `bad\.png`\./);
    assert.ok(text.indexOf("c.jpg") < text.indexOf("a\\|b.png"), "largest saving first");
});

test("the report is short when nothing changed", () => {
    assert.match(report(sort([result("a.png", 10, 10, "unchanged")], 2)), /Every image is already as small as it gets/);
    assert.match(report(sort([result("a.png", 0, 0, "failed")], 2)), /No image could be made smaller/);
});

test("long lists are cut", () => {
    const many = Array.from({ length: 60 }, (_, index) => result(`f${index}.png`, 1000, 500));
    const text = report(sort(many, 2));

    assert.match(text, /… and 10 more files/);
    assert.equal(text.split("\n").filter((line) => line.startsWith("| `")).length, 50);
});

test("chunks", () => {
    assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    assert.deepEqual(chunks([], 2), []);
});
