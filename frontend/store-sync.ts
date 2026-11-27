// Auto-add (ADR-0056 decision 6, moved here from steam-cartridges by ADR-0067). With the general "Auto add games" toggle on,
// every installed game of every store with no shortcut yet gets one, in a collection named after the store, so routing rules
// can treat the store's games together (ADR-0036); the Xbox games the player owns and never installed are added too, drawn not
// installed. A shortcut whose game was uninstalled or removed is never deleted: it is drawn not installed (ADR-0107). ADR-0070: a game auto-add added once is never added again (the backend's list, so a deleted shortcut stays
// deleted; a reinstall counts as new), a shortcut carrying the game's name counts as that game, and the live library is
// checked once more just before AddShortcut. The settings panel adds a game by hand (`addGame`). The Xbox repair (ADR-0058, ADR-0065) repoints a shortcut that runs an older version's exe, or the retired
// uwp_presenter wrapper, keeping its appid. A slow tick (TICK_MS) notices games installed while Steam runs: neither
// store tells Steam. Nothing runs while both toggles are off and the Xbox store is off.
//
// Steam's calls (verified live 2026-10-02, plan § 4.8): SteamClient.Apps.AddShortcut(name, exe, startDir, launchOptions)
// resolves to the new appid but ignores the name and the launch options, so both are set right after with
// SetShortcutName and SetShortcutLaunchOptions (the appid stays). SetShortcutExe / SetShortcutStartDir keep the appid
// too (2026-10-03). Collections: Steam's collectionStore (NewUnsavedCollection, Save, AsDragDropCollection().AddApps),
// read only once its storage map exists and the user's collections loaded (guardrail 13); fail-open.
import { backend, type InstalledStoreGame } from "./backend";
import { logger } from "./logger";
import { pushGame, PROVIDER_ID } from "./push";
import { canGrey, forgetReported, reportAdded, reportStates } from "./install-state";
import { setting, storesOn } from "./settings/current";
import { MORE_STORES, MORE_STORE_IDS } from "./settings/defaults";

export const STORE_COLLECTIONS = { epic: "Epic Games", xbox: "Xbox", rockstar: "Rockstar Games", ...MORE_STORES } as const;
const ALL_KINDS = Object.keys(STORE_COLLECTIONS) as (keyof typeof STORE_COLLECTIONS)[];
type Kind = keyof typeof STORE_COLLECTIONS;

const TICK_MS = 60_000;
const COLLECTION_TRIES = 8;

/** Games requested this session: a game whose add/remove failed is not asked again until the next start. */
const requested = new Set<string>();
/** Repairs requested this session (appid -> exe). */
const repaired = new Map<number, string>();
let running: Promise<number> | undefined;
let ranOnce = false;
let added: ((appid: number, kind: Kind) => void) | undefined;

const steamApps = (): any => (window as any).SteamClient?.Apps;

function collectionStoreReady(store: any): boolean {
    const m = store?.m_mapCollectionsFromStorage;
    if (!m || typeof m.values !== "function") return false;
    try {
        return Array.isArray(store.userCollections) && store.userCollections.length > 0;
    } catch {
        return false;
    }
}

async function addToCollection(appid: number, name: string): Promise<boolean> {
    const store = (window as any).collectionStore;
    if (!name || !collectionStoreReady(store)) return false;
    const overview = (window as any).appStore?.GetAppOverviewByAppID?.(appid);
    if (!overview) return false;
    let collection = (Array.isArray(store.userCollections) ? store.userCollections : []).find((c: any) => c?.displayName === name);
    if (!collection && typeof store.NewUnsavedCollection === "function") {
        collection = store.NewUnsavedCollection(name, undefined, []);
        await collection?.Save?.();
    }
    const target = collection?.AsDragDropCollection?.();
    if (typeof target?.AddApps !== "function") return false;
    target.AddApps([overview]);
    return true;
}

async function overviewReady(appid: number, tries = 20): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
        if ((window as any).appStore?.GetAppOverviewByAppID?.(appid)) return true;
        await new Promise((r) => setTimeout(r, 250));
    }
    return false;
}

/** A title as the backend compares it (store_service.norm_title): lower case, letters and digits only. Pure. */
export function normTitle(title: unknown): string {
    return String(title ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** A game of the player's own Steam library (not a shortcut) with this title, or undefined. */
function steamGameNamed(title: string): number | undefined {
    const want = normTitle(title);
    if (!want) return undefined;
    const all = ((window as any).appStore?.allApps ?? []) as { appid: number; app_type?: number; display_name?: string }[];
    return all.find((a) => a && a.app_type === 1 && a.appid > 0 && a.appid < 0x80000000 && normTitle(a.display_name) === want)?.appid;
}

/** A shortcut in the live library with this title (one added since the backend last looked), or undefined. */
function liveShortcutNamed(title: string): number | undefined {
    const want = normTitle(title);
    if (!want) return undefined;
    const all = ((window as any).appStore?.allApps ?? []) as { appid: number; app_type?: number; display_name?: string }[];
    return all.find((a) => a?.app_type === 1073741824 && normTitle(a.display_name) === want)?.appid;
}

async function addShortcut(kind: Kind, game: InstalledStoreGame & { key?: string; launch?: { exe: string; start_dir: string; launch_options: string } }, owned = false): Promise<boolean> {
    const apps = steamApps();
    if (typeof apps?.AddShortcut !== "function" || !game.launch) return false;
    if (setting("skipOnSteam") === true) {
        const onSteam = steamGameNamed(game.title);
        if (onSteam !== undefined) {
            logger.info(`Auto-add: ${kind} game ${game.key} is already on Steam (${onSteam}); nothing added.`);
            return false;
        }
    }
    const already = liveShortcutNamed(game.title);
    if (already !== undefined) {
        logger.info(`Auto-add: ${kind} game ${game.key} already has a shortcut named "${game.title}" (${already}); nothing added.`);
        return false;
    }
    try {
        const appid = await apps.AddShortcut(game.title, game.launch.exe, game.launch.start_dir, game.launch.launch_options);
        if (typeof appid !== "number") {
            logger.warn(`Auto-add: ${kind} game ${game.key} was not added: AddShortcut answered ${JSON.stringify(appid)}`);
            return false;
        }
        void backend.storeAutoAdded(owned ? "xboxowned" : kind, String(game.key ?? ""), appid >>> 0, game.title).catch(() => undefined);
        apps.SetShortcutName?.(appid, game.title);
        apps.SetShortcutLaunchOptions?.(appid, game.launch.launch_options);
        // Tier 2: never installed, so Steam must show Install from the start (ADR-0107)
        if (owned) await reportAdded(appid >>> 0, kind, String(game.key ?? ""));
        let filed = false;
        if (await overviewReady(appid)) {
            for (let i = 0; i < COLLECTION_TRIES && !filed; i++) {
                try {
                    filed = await addToCollection(appid, STORE_COLLECTIONS[kind]);
                } catch (err) {
                    logger.warn("Auto-add: collection failed:", err);
                    break;
                }
                if (!filed) await new Promise((r) => setTimeout(r, 1000));
            }
        }
        logger.info(`Auto-add: ${kind} game ${game.key} is shortcut ${appid}${owned ? " (owned, not installed)" : ""}${filed ? ` in "${STORE_COLLECTIONS[kind]}"` : " (not filed in a collection)"}.`);
        void pushGame(appid >>> 0);
        // Steam writes shortcuts.vdf a moment after AddShortcut: the first push may find no shortcut yet, so ask once more
        setTimeout(() => void pushGame(appid >>> 0), 8000);
        added?.(appid >>> 0, kind);
        return true;
    } catch (err) {
        logger.warn(`Auto-add: ${kind} game ${game.key} was not added:`, err);
        return false;
    }
}

/** The settings panel's Add: a shortcut for this game now, whatever auto-add's list says (a deleted one comes back). */
export function addGame(kind: Kind, game: InstalledStoreGame): Promise<boolean> {
    return addShortcut(kind, game);
}

async function removeUninstalledShortcut(kind: Kind, appid: number): Promise<boolean> {
    const id = appid >>> 0;
    const apps = steamApps();
    if (!id || typeof apps?.RemoveShortcut !== "function") return false;
    try {
        apps.RemoveShortcut(id);
        forgetReported(id);
        await (window as any).SteamCartridges?.forgetGame?.(id, { providerId: PROVIDER_ID }).catch?.(() => undefined);
        logger.info(`[sync] removed uninstalled ${kind} shortcut ${id}`);
        return true;
    } catch (err) {
        logger.warn(`[sync] could not remove uninstalled ${kind} shortcut ${id}:`, err);
        return false;
    }
}

async function runOnce(): Promise<number> {
    const stores = storesOn();
    const auto = setting("autoAddInstalled") === true;
    const onlyInstalled = setting("installedOnly") === true;
    const want: Record<Kind, boolean> = {
        epic: setting("autoAddEpicGames") === true && stores.epic,
        xbox: auto && stores.xbox,
        rockstar: auto && stores.rockstar,
    } as Record<Kind, boolean>;
    for (const id of MORE_STORE_IDS) want[id] = auto && stores[id];
    const moreOn = MORE_STORE_IDS.filter((id) => stores[id]);
    // Off (default): uninstalled games stay greyed out (ADR-0107) and owned Xbox games are added greyed out.
    // On (`installedOnly`): only installed games are managed/added; owned-not-installed games are ignored and
    // uninstalled store shortcuts are dropped from the library.
    const grey = !onlyInstalled && canGrey();
    const owned = stores.xbox && auto && !onlyInstalled;
    const anyStore = ALL_KINDS.some((k) => stores[k]);
    const noNoise = setting("hideNoise") !== false;
    if (!ALL_KINDS.some((k) => want[k]) && !((grey || onlyInstalled) && anyStore) && !owned) return 0;
    const res = await backend.storeInstalledGames(stores.xbox, stores.epic, stores.rockstar, "launcher", moreOn).catch(() => undefined);
    if (!res) {
        logger.warn("[sync] the installed-games read failed; nothing added or greyed this run");
        return 0;
    }
    let n = 0;
    for (const kind of ALL_KINDS) {
        if (!want[kind]) continue;
        for (const game of Array.isArray((res as any)[kind]) ? ((res as any)[kind] as any[]) : []) {
            const id = `add:${kind}:${game.key ?? game.id}`;
            // Added once before: the user may have deleted it on purpose (ADR-0070).
            if (game.inLibrary || game.autoAdded || !game.launch || requested.has(id) || (noNoise && game.noise === true)) continue;
            requested.add(id);
            await addShortcut(kind, game);
            n++;
        }
    }
    let removed = 0;
    if (onlyInstalled) {
        for (const kind of ALL_KINDS) {
            if (!stores[kind]) continue;
            for (const u of Array.isArray((res.uninstalled as any)?.[kind]) ? (res.uninstalled as any)[kind] : []) {
                const appid = Number(u.appid) >>> 0;
                const rid = `rm:${kind}:${appid}`;
                if (!appid || requested.has(rid)) continue;
                requested.add(rid);
                if (await removeUninstalledShortcut(kind, appid)) removed++;
            }
        }
    } else if (grey) {
        const gone: { kind: Kind; key: string; appid: number }[] = [];
        const present: { kind: Kind; key: string; appid: number }[] = [];
        for (const kind of ALL_KINDS) {
            if (!stores[kind]) continue;
            for (const u of Array.isArray((res.uninstalled as any)?.[kind]) ? (res.uninstalled as any)[kind] : []) gone.push({ kind, key: String(u.key), appid: Number(u.appid) });
            for (const g of Array.isArray((res as any)[kind]) ? ((res as any)[kind] as any[]) : []) if (typeof g.inLibrary === "number") present.push({ kind, key: String(g.key), appid: g.inLibrary });
        }
        await reportStates(gone, present);
    }
    if (owned) n += await addOwnedXbox(noNoise);
    if (n > 0 || removed > 0 || !ranOnce) {
        logger.note(`[sync] auto-add run: added=${n} removed=${removed} installed-only=${onlyInstalled} grey=${grey} owned-xbox=${owned} stores=${ALL_KINDS.filter((k) => stores[k]).join(",")}`);
    }
    ranOnce = true;
    return n;
}

/** Tier 2: a shortcut for each Xbox PC game the player owns and never installed, drawn not installed. */
async function addOwnedXbox(noNoise: boolean): Promise<number> {
    const res = await backend.storeOwnedXbox().catch(() => undefined);
    if (!res?.signedIn) {
        if (res?.error) logger.info(`[store:xbox] owned games not read: ${res.error}`);
        return 0;
    }
    let n = 0;
    for (const game of Array.isArray(res.games) ? res.games : []) {
        const id = `owned:xbox:${game.key}`;
        if (game.autoAdded || !game.launch || requested.has(id) || (noNoise && (game as { noise?: boolean }).noise === true)) continue;
        requested.add(id);
        if (await addShortcut("xbox", game, true)) n++;
    }
    return n;
}

/** Add what is missing and grey what was uninstalled; one run at a time. */
export function runSync(): Promise<number> {
    if (!running) {
        running = runOnce().catch((err) => {
            logger.warn("Auto-add failed:", err);
            return 0;
        }).finally(() => (running = undefined));
    }
    return running;
}

/** The Xbox repairs (ADR-0058, ADR-0065). */
export async function runRepairs(): Promise<number> {
    if (!storesOn().xbox) return 0;
    const res = await backend.storeXboxRepairs().catch(() => undefined);
    const apps = steamApps();
    if (typeof apps?.SetShortcutExe !== "function" || typeof apps?.SetShortcutStartDir !== "function") return 0;
    let n = 0;
    for (const r of Array.isArray(res?.repairs) ? res!.repairs : []) {
        if (repaired.get(r.appid) === r.exe) continue;
        repaired.set(r.appid, r.exe);
        try {
            apps.SetShortcutExe(r.appid, r.exe);
            apps.SetShortcutStartDir(r.appid, r.start_dir);
            if (typeof r.launch_options === "string") apps.SetShortcutLaunchOptions?.(r.appid, r.launch_options);
            logger.info(`Xbox shortcut "${(r as any).title ?? r.appid}" (${r.appid}) now runs ${r.exe}.`);
            n++;
        } catch (err) {
            logger.warn(`Xbox shortcut ${r.appid} could not be repointed:`, err);
        }
    }
    return n;
}

/** Start: a first look once Steam's collections are loaded, then one every TICK_MS. `onAdded`: a new shortcut. */
export function installStoreSync(onAdded?: (appid: number, kind: Kind) => void): void {
    added = onAdded;
    const start = async () => {
        for (let i = 0; i < 60 && !collectionStoreReady((window as any).collectionStore); i++) {
            await new Promise((r) => setTimeout(r, 1000));
        }
        await runSync();
        await runRepairs();
        setInterval(() => {
            void runSync();
            void runRepairs();
        }, TICK_MS);
    };
    void start();
}
