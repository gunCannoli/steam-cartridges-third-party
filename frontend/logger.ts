// One prefix for every line this plugin writes to Steam's JS console (SharedJSContext). Warnings and errors also go to the
// plugin's log file through the backend (`[ui]` lines): testers send that file, not Steam's console. Never throws.
import { backend } from "./backend";

const PREFIX = "[steam-cartridges-third-party]";
/** The same message is sent once (a poll that fails every tick must not fill the file). Events and problems have their own
 *  budgets, so a busy session of notes never hides a later error; the file says once when a budget runs out. */
const sent = new Set<string>();
const LIMIT = { info: 150, warn: 300, error: 300 } as const;
const used = { info: 0, warn: 0, error: 0 };
const told = { info: false, warn: false, error: false };

function text(args: unknown[]): string {
    return args
        .map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === "string" ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })()))
        .join(" ")
        .slice(0, 300);
}

function toFile(level: "info" | "warn" | "error", args: unknown[]): void {
    try {
        const line = text(args);
        if (!line || sent.has(line)) return;
        if (used[level] >= LIMIT[level]) {
            if (!told[level]) {
                told[level] = true;
                void backend.storeLogLine("warn", `[log] ${LIMIT[level]} ${level} lines this session: later ones only in Steam's console`).catch(() => undefined);
            }
            return;
        }
        sent.add(line);
        used[level]++;
        void backend.storeLogLine(level, line).catch(() => undefined);
    } catch {
        // logging never breaks the caller
    }
}

export const logger = {
    /** An event for the log file as well as the console. Counts, booleans and ids only: never a title, a path or a name. */
    note: (...args: unknown[]) => {
        console.log(PREFIX, ...args);
        toFile("info", args);
    },
    info: (...args: unknown[]) => console.log(PREFIX, ...args),
    warn: (...args: unknown[]) => {
        console.warn(PREFIX, ...args);
        toFile("warn", args);
    },
    error: (...args: unknown[]) => {
        console.error(PREFIX, ...args);
        toFile("error", args);
    },
};
