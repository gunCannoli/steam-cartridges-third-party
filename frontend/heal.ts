// Self-heal (ADR-0118, 0.3.0). 0.2.x added every Xbox game an account owned as a greyed-out shortcut (a Game Pass account:
// hundreds), and their achievement sets carried full-size Xbox art that Steam Cartridges 0.7.4-0.7.5 downloaded at every
// start (8thhood, 2026-11-28: 4-5 GB in Steam's browser cache, a laggy client). Third Party now manages installed games only,
// so at start it takes out of the library again the shortcuts it made itself for Xbox games that are not installed.
//
// Only those, by every sign there is:
//   - the backend (store_service.heal_plan): recorded as made by this plugin, an Xbox kind, still starts an Xbox package, the
//     package the record names, not installed by a registry read that worked;
//   - here (`healVerdict`): a shortcut, never played, not renamed, not a favourite and in no collection of the user's own.
//     Anything the user touched stays. When the collections cannot be read, nothing is removed.
// Each removed one is written to removed_shortcuts.json first (heal_backup.lua); a backup that fails removes nothing.
import { backend, type HealCandidate } from "./backend";
import { logger } from "./logger";
import { PROVIDER_ID } from "./push";
import { forgetReported } from "./install-state";
import { setting } from "./settings/current";
import { sameGame } from "./titles";

const SHORTCUT_TYPE = 1073741824;
const PACE_MS = 100;
/** Guardrail 26: removals per start (paced); the rest are taken at the next start. */
export const MAX_REMOVALS = 1000;

export type HealVerdict = "remove" | "not-in-library" | "not-shortcut" | "played" | "renamed" | "user-collection";

interface OverviewLike {
    app_type?: number;
    display_name?: string;
    minutes_playtime_forever?: number | string;
    rt_last_time_played?: number;
}

/** What to do with one candidate (pure). `inUserCollection`: the shortcut sits in a collection the user made (or Favorites). */
export function healVerdict(c: Pick<HealCandidate, "title" | "recorded_title">, overview: OverviewLike | undefined, inUserCollection: boolean): HealVerdict {
    if (!overview) return "not-in-library";
    if (overview.app_type !== SHORTCUT_TYPE) return "not-shortcut";
    if ((Number(overview.minutes_playtime_forever) || 0) > 0 || (Number(overview.rt_last_time_played) || 0) > 0) return "played";
    const name = overview.display_name ?? c.title;
    const recorded = c.recorded_title || c.title;
    if (recorded && name && !sameGame(name, recorded)) return "renamed";
    if (inUserCollection) return "user-collection";
    return "remove";
}

/** Is this collection one this plugin made? Its recorded id, or the "<store> (Third Party)" name only this plugin uses (pure). */
export function isOwnCollection(c: { id?: string; displayName?: string }, ownIds: Set<string>): boolean {
    return (typeof c?.id === "string" && ownIds.has(c.id)) || (typeof c?.displayName === "string" && / \(Third Party\)$/.test(c.displayName));
}

/** appid -> in a user's own collection (Favorites included, dynamic ones not), or undefined when the collections cannot be read. */
function userCollectionMembers(): Set<number> | undefined {
    try {
        const store = (window as any).collectionStore;
        const all: any[] = Array.isArray(store?.userCollections) ? store.userCollections : [];
        if (all.length === 0) return undefined;
        const ownIds = new Set(Object.values((setting("ownCollections") ?? {}) as Record<string, string>).map(String));
        const out = new Set<number>();
        for (const c of all) {
            if (!c || c.bIsDynamic === true || isOwnCollection(c, ownIds)) continue;
            const apps = Array.isArray(c.allApps) ? c.allApps : undefined;
            if (!apps) return undefined; // a shape we do not know: be careful, remove nothing
            for (const a of apps) if (a && typeof a.appid === "number") out.add(a.appid >>> 0);
        }
        return out;
    } catch {
        return undefined;
    }
}

/**
 * Remove shortcuts this plugin made, with every guard (`healVerdict`) and the backup first. The one path for any removal: the
 * start-up heal and the sync's "uninstalled" removal both go through it (ADR-0118). `tag` names the log line. Never throws.
 */
export async function removeGuarded(candidates: HealCandidate[], tag: "heal" | "sync"): Promise<number> {
    try {
        if (candidates.length === 0) return 0;
        const apps = (window as any).SteamClient?.Apps;
        if (typeof apps?.RemoveShortcut !== "function") {
            logger.warn(`[${tag}] candidates=${candidates.length} removed=0 reason=no-remove-api`);
            return 0;
        }
        const members = userCollectionMembers();
        if (!members) {
            logger.warn(`[${tag}] candidates=${candidates.length} removed=0 reason=collections-unreadable (nothing is removed without them)`);
            return 0;
        }
        const kept: Record<string, number> = {};
        const go: HealCandidate[] = [];
        for (const c of candidates) {
            const id = Number(c.appid) >>> 0;
            const overview = (window as any).appStore?.GetAppOverviewByAppID?.(id);
            const v = healVerdict(c, overview, members.has(id));
            if (v === "remove") go.push(c);
            else kept[v] = (kept[v] ?? 0) + 1;
        }
        const keptText = Object.keys(kept).sort().map((k) => `${k}=${kept[k]}`).join(" ") || "none";
        if (go.length === 0) {
            logger.note(`[${tag}] candidates=${candidates.length} removed=0 kept (${keptText})`);
            return 0;
        }
        const later = go.length > MAX_REMOVALS ? go.length - MAX_REMOVALS : 0;
        if (later > 0) go.length = MAX_REMOVALS;
        const backup = await backend.storeHealBackup(go).catch(() => undefined);
        if (backup?.ok !== true) {
            logger.warn(`[${tag}] candidates=${candidates.length} removed=0 reason=backup-failed kept (${keptText})`);
            return 0;
        }
        let removed = 0;
        let failed = 0;
        const core = (window as any).SteamCartridges;
        for (const c of go) {
            const id = Number(c.appid) >>> 0;
            try {
                apps.RemoveShortcut(id);
                forgetReported(id);
                // awaited: the made list must be written before anything else happens (a restart right after lost it)
                await backend.storeShortcutRemoved(id).catch(() => undefined);
                await core?.forgetGame?.(id, { providerId: PROVIDER_ID })?.catch?.(() => undefined);
                removed++;
            } catch {
                failed++;
            }
            await new Promise((r) => setTimeout(r, PACE_MS));
        }
        logger.note(`[${tag}] candidates=${candidates.length} removed=${removed} failed=${failed} kept (${keptText})${later > 0 ? ` next-start=${later}` : ""} backup=removed_shortcuts.json`);
        return removed;
    } catch (err) {
        logger.warn(`[${tag}] removal stopped:`, err);
        return 0;
    }
}

let ran = false;

/** Once per start, after Steam's collections loaded. Never throws. */
export async function runHeal(): Promise<number> {
    if (ran) return 0;
    ran = true;
    try {
        const plan = await backend.storeHealPlan().catch(() => undefined);
        const candidates = Array.isArray(plan?.candidates) ? plan!.candidates! : [];
        if (candidates.length === 0) {
            if (plan?.reason) logger.note(`[heal] nothing to do reason=${plan.reason}`);
            return 0;
        }
        return await removeGuarded(candidates, "heal");
    } catch (err) {
        logger.warn("[heal] stopped:", err);
        return 0;
    }
}
