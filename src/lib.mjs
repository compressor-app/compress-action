// The parts of the action that need neither GitHub nor the API.

export const MARKER = "<!-- compressor-action -->";

/** Reads an input the way GitHub passes it: INPUT_<NAME>, upper case, spaces as underscores. */
export function input(name, env = process.env) {
    return (env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`] ?? "").trim();
}

export function flag(name, env = process.env) {
    return /^(true|yes|on|1)$/i.test(input(name, env));
}

/** Splits an input into its entries: one per line, or separated by commas. */
export function list(value) {
    return value
        .split(/[\n,]/)
        .map((entry) => entry.trim())
        .filter(Boolean);
}

export function extensions(value) {
    return new Set(list(value).map((entry) => entry.replace(/^\./, "").toLowerCase()));
}

export function hasExtension(file, wanted) {
    const match = /\.([^./\\]+)$/.exec(file);

    return match !== null && wanted.has(match[1].toLowerCase());
}

/** 1536000 -> "1.54 MB", the way cmpsr prints sizes. */
export function size(bytes) {
    const units = ["B", "kB", "MB", "GB"];
    let value = Math.abs(bytes);
    let unit = 0;

    while (value >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit += 1;
    }

    const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;

    return `${value.toFixed(digits)} ${units[unit]}`;
}

export function percent(saved, before) {
    return before > 0 ? Math.round((saved / before) * 1000) / 10 : 0;
}

/**
 * Sorts the results of cmpsr into what is kept and what is not.
 * A result is kept when it saves at least `minSavings` percent.
 */
export function sort(results, minSavings) {
    const kept = [];
    const small = [];
    const unchanged = [];
    const failed = [];

    for (const result of results) {
        if (result.status === "failed") {
            failed.push(result);
        } else if (result.status !== "completed") {
            unchanged.push(result);
        } else if (result.saved_bytes > 0 && result.saved_percent >= minSavings) {
            kept.push(result);
        } else {
            small.push(result);
        }
    }

    kept.sort((a, b) => b.saved_bytes - a.saved_bytes);

    const before = kept.reduce((sum, result) => sum + result.input_size, 0);
    const after = kept.reduce((sum, result) => sum + result.output_size, 0);

    return { kept, small, unchanged, failed, before, after, saved: before - after, percent: percent(before - after, before) };
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const cell = (text) => String(text).replace(/\|/g, "\\|").replace(/`/g, "'");

/** The Markdown of the comment and of the job summary. */
export function report(sorted, { commit = null, note = null, limit = 50 } = {}) {
    const { kept, small, unchanged, failed } = sorted;
    const lines = [MARKER, "### Compressor", ""];

    if (kept.length === 0) {
        lines.push(failed.length > 0 ? "No image could be made smaller." : "Every image is already as small as it gets. Nothing was changed.");
    } else {
        lines.push(`Compressed **${plural(kept.length, "image")}**, saving **${size(sorted.saved)}** (${sorted.percent}%).`);

        if (commit) {
            lines.push("", `The smaller files are in ${commit}.`);
        } else if (note) {
            lines.push("", note);
        }

        lines.push("", "| File | Before | After | Saved |", "|---|--:|--:|--:|");

        for (const result of kept.slice(0, limit)) {
            lines.push(`| \`${cell(result.input)}\` | ${size(result.input_size)} | ${size(result.output_size)} | ${result.saved_percent}% |`);
        }

        if (kept.length > limit) {
            lines.push(`| … and ${plural(kept.length - limit, "more file")} | | | |`);
        }

        if (kept.length > 1) {
            lines.push(`| **Total** | **${size(sorted.before)}** | **${size(sorted.after)}** | **${sorted.percent}%** |`);
        }
    }

    const rest = [];

    if (small.length + unchanged.length > 0) {
        rest.push(`${plural(small.length + unchanged.length, "image")} left as ${small.length + unchanged.length === 1 ? "it is" : "they are"}: already optimized.`);
    }

    if (failed.length > 0) {
        rest.push(`${plural(failed.length, "image")} could not be processed: ${failed.slice(0, 5).map((result) => `\`${cell(result.input)}\``).join(", ")}${failed.length > 5 ? " and others" : ""}.`);
    }

    if (rest.length > 0) {
        lines.push("", `<sub>${rest.join(" ")}</sub>`);
    }

    return lines.join("\n");
}

/** Splits a list into groups of at most `length`. */
export function chunks(items, length) {
    const groups = [];

    for (let index = 0; index < items.length; index += length) {
        groups.push(items.slice(index, index + length));
    }

    return groups;
}
