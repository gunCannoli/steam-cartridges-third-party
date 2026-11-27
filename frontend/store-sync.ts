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
import { setSetting, setting, storesOn } from "./settings/current";
import { MORE_STORES, MORE_STORE_IDS } from "./settings/defaults";

export const STORE_COLLECTIONS = { epic: "Epic Games", xbox: "Xbox", rockstar: "Rockstar Games", ...MORE_STORES } as const;
/** ADR-0116: the store's short name in a tagged copy's title ("Forza Horizon 4 (Xbox)"). */
export const STORE_TAGS: Record<string, string> = {
    epic: "Epic", xbox: "Xbox", rockstar: "Rockstar", gog: "GOG", ubisoft: "Ubisoft", ea: "EA", battlenet: "Battle.net",
    humble: "Humble", amazon: "Amazon", itch: "itch.io",
};
/** A tagged copy's title (pure). */
export function taggedTitle(title: string, kind: string): string {
    return `${title} (${STORE_TAGS[kind] ?? kind})`;
}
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

/** The name of the collection this plugin files a store's games in when the user already has one with the store's name. */
export function ownCollectionName(storeName: string): string {
    return `${storeName} (Third Party)`;
}

/**
 * 0.2.0: the collection this plugin made for a store, by the id it recorded (`ownCollections`). A collection the user made,
 * even one named exactly "Xbox", is never filled (8thhood 2026-11-27: auto-add filled their curated "Xbox" collection).
 * With no recorded one, the store's name is used when free, else "<store> (Third Party)"; the new collection's id is kept.
 */
async function addToCollection(appid: number, kind: Kind): Promise<boolean> {
    const store = (window as any).collectionStore;
    const name = STORE_COLLECTIONS[kind];
    if (!name || !collectionStoreReady(store)) return false;
    const overview = (window as any).appStore?.GetAppOverviewByAppID?.(appid);
    if (!overview) return false;
    const all: any[] = Array.isArray(store.userCollections) ? store.userCollections : [];
    const own = { ...(setting("ownCollections") ?? {}) } as Record<string, string>;
    let collection = own[kind] ? all.find((c) => c?.id === own[kind]) : undefined;
    let created = false;
    const userHasName = all.some((c) => c?.displayName === name && c?.id !== own[kind]);
    if (!collection) {
        const pick = userHasName ? ownCollectionName(name) : name;
        // a "<store> (Third Party)" collection is ours by its name (no user names one so); the plain name only when free
        collection = userHasName ? all.find((c) => c?.displayName === pick) : undefined;
        if (!collection && typeof store.NewUnsavedCollection === "function") {
            collection = store.NewUnsavedCollection(pick, undefined, []);
            await collection?.Save?.();
            created = true;
            if (!collection?.id) collection = (Array.isArray(store.userCollections) ? store.userCollections : []).find((c: any) => c?.displayName === pick);
        }
        if (collection?.id) {
            own[kind] = String(collection.id);
            await setSetting("ownCollections", own).catch(() => undefined);
        }
    }
    const target = collection?.AsDragDropCollection?.();
    const ok = typeof target?.AddApps === "function";
    if (ok) target.AddApps([overview]);
    logger.note(`[sync] collection store=${kind} filed=${ok} own-recorded=${Boolean(own[kind])} created=${created} user-collection-with-store-name=${userHasName}${userHasName ? " (left alone)" : ""}`);
    return ok;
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

const LOOSE_TAILS = ["standard edition", "deluxe edition", "ultimate edition", "premium edition", "gold edition", "complete edition",
    "definitive edition", "game of the year edition", "goty edition", "goty", "anniversary edition", "enhanced edition",
    "windows 10 edition", "for windows 10", "for windows", "windows edition", "pc edition", "windows 10", "windows", "pc", "edition"];
/** store_service.loose_title: the "user already has this game" key (edition and platform words, brackets and signs go). Pure. */
export function looseTitle(title: unknown): string {
    let t = ` ${String(title ?? "").toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/[^a-z0-9]+/g, " ")} `;
    for (let changed = true; changed; ) {
        changed = false;
        for (const tail of LOOSE_TAILS) {
            const m = new RegExp(`^(.*?)\\s+${tail.replace(/ /g, "\\s+")}\\s*$`).exec(t);
            if (m?.[1] && /[a-z0-9]/.test(m[1])) {
                t = `${m[1]} `;
                changed = true;
                break;
            }
        }
    }
    return t.replace(/[^a-z0-9]/g, "");
}

/** Does `title` name the same game as `other`, strictly or loosely? Pure. */
export function sameGame(title: unknown, other: unknown): boolean {
    const a = normTitle(title);
    if (a && a === normTitle(other)) return true;
    const b = looseTitle(title);
    return b !== "" && b === looseTitle(other);
}

/** A game of the player's own Steam library (not a shortcut) with this title, or undefined. */
function steamGameNamed(title: string): number | undefined {
    if (!normTitle(title)) return undefined;
    const all = ((window as any).appStore?.allApps ?? []) as { appid: number; app_type?: number; display_name?: string }[];
    return all.find((a) => a && a.app_type === 1 && a.appid > 0 && a.appid < 0x80000000 && sameGame(title, a.display_name))?.appid;
}

/** A shortcut in the live library with this title (one added since the backend last looked), or undefined. */
function liveShortcutNamed(title: string): number | undefined {
    if (!normTitle(title)) return undefined;
    const all = ((window as any).appStore?.allApps ?? []) as { appid: number; app_type?: number; display_name?: string }[];
    return all.find((a) => a?.app_type === 1073741824 && sameGame(title, a.display_name))?.appid;
}

/** A shortcut in the live library with exactly this name (case and punctuation aside), or undefined. */
function liveShortcutExactly(title: string): number | undefined {
    const want = normTitle(title);
    if (!want) return undefined;
    const all = ((window as any).appStore?.allApps ?? []) as { appid: number; app_type?: number; display_name?: string }[];
    return all.find((a) => a?.app_type === 1073741824 && normTitle(a.display_name) === want)?.appid;
}

/** Why the runs skipped games (counts only; one log line when they change). */
const skips: Record<string, number> = {};
let skipsLogged = "";
function skip(reason: string): void {
    skips[reason] = (skips[reason] ?? 0) + 1;
}

/**
 * `tagged`: the user already has their own shortcut for this game (ADR-0116). Theirs stays untouched; this one is named
 * "<title> (<store>)", so the two are told apart and the user can delete either.
 */
async function addShortcut(kind: Kind, game: InstalledStoreGame & { key?: string; launch?: { exe: string; start_dir: string; launch_options: string } }, owned = false, tagged = false): Promise<boolean> {
    const apps = steamApps();
    if (typeof apps?.AddShortcut !== "function" || !game.launch) return false;
    const name = tagged ? taggedTitle(game.title, kind) : game.title;
    // An owned game that is not installed is never added when the player has it on Steam already (0.2.0: the user's own
    // library is not doubled); an installed one follows "Skip games already on Steam".
    if (owned || setting("skipOnSteam") === true) {
        const onSteam = steamGameNamed(game.title);
        if (onSteam !== undefined) {
            logger.info(`Auto-add: ${kind} game ${game.key} is already on Steam (${onSteam}); nothing added.`);
            skip(owned ? "owned-on-steam" : "installed-on-steam");
            return false;
        }
    }
    // a tagged copy is looked for by its own exact name (the user's shortcut is expected to be there); else by the game's
    const already = tagged ? liveShortcutExactly(name) : liveShortcutNamed(game.title);
    if (already !== undefined) {
        logger.info(`Auto-add: ${kind} game ${game.key} already has a shortcut named "${name}" (${already}); nothing added.`);
        skip(tagged ? "tagged-copy-exists" : "shortcut-with-its-name");
        return false;
    }
    try {
        const appid = await apps.AddShortcut(name, game.launch.exe, game.launch.start_dir, game.launch.launch_options);
        if (typeof appid !== "number") {
            logger.warn(`[sync] add store=${kind} ok=false step=AddShortcut answer=${typeof appid}`);
            return false;
        }
        void backend.storeAutoAdded(owned ? "xboxowned" : kind, String(game.key ?? ""), appid >>> 0, name).catch(() => undefined);
        apps.SetShortcutName?.(appid, name);
        apps.SetShortcutLaunchOptions?.(appid, game.launch.launch_options);
        // Tier 2: never installed, so Steam must show Install from the start (ADR-0107)
        if (owned) await reportAdded(appid >>> 0, kind, String(game.key ?? ""));
        let filed = false;
        if (await overviewReady(appid)) {
            for (let i = 0; i < COLLECTION_TRIES && !filed; i++) {
                try {
                    filed = await addToCollection(appid, kind);
                } catch (err) {
                    logger.warn("Auto-add: collection failed:", err);
                    break;
                }
                if (!filed) await new Promise((r) => setTimeout(r, 1000));
            }
        }
        logger.info(`Auto-add: ${kind} game ${game.key} is shortcut ${appid}${owned ? " (owned, not installed)" : ""}${filed ? " (filed)" : " (not filed in a collection)"}.`);
        logger.note(`[sync] add store=${kind} appid=${appid >>> 0} ok=true owned=${owned} tagged-copy=${tagged} filed=${filed}`);
        void pushGame(appid >>> 0);
        // Steam writes shortcuts.vdf a moment after AddShortcut: the first push may find no shortcut yet, so ask once more
        setTimeout(() => void pushGame(appid >>> 0), 8000);
        added?.(appid >>> 0, kind);
        return true;
    } catch (err) {
        logger.warn(`[sync] add store=${kind} ok=false step=AddShortcut:`, err);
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
    // the backend lists only shortcuts this plugin made (auto_added_store.is_made): a user's own shortcut never gets here
    try {
        apps.RemoveShortcut(id);
        forgetReported(id);
        void backend.storeShortcutRemoved(id).catch(() => undefined);
        await (window as any).SteamCartridges?.forgetGame?.(id, { providerId: PROVIDER_ID })?.catch?.(() => undefined);
        logger.note(`[sync] removed store=${kind} appid=${id} ok=true reason=not-installed made-by-this-plugin=true`);
        return true;
    } catch (err) {
        logger.warn(`[sync] removed store=${kind} appid=${id} ok=false:`, err);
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
    const greyable = canGrey();
    const grey = !onlyInstalled && greyable;
    // 0.2.0: owned games that are not installed only where the core draws them not installed (API 1.3.0); on an older core
    // they came in as plain shortcuts that looked installed (8thhood, steam-cartridges 0.7.3, 2026-11-27)
    const owned = stores.xbox && auto && !onlyInstalled && greyable;
    if (stores.xbox && auto && !onlyInstalled && !greyable) skip("owned-xbox-core-too-old");
    const anyStore = ALL_KINDS.some((k) => stores[k]);
    const noNoise = setting("hideNoise") !== false;
    const tagCopies = setting("taggedCopies") !== false;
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
            // a shortcut matched by name only is the user's own: theirs stays, a tagged copy goes beside it (ADR-0116)
            const userOwn = typeof game.inLibrary === "number" && typeof game.inLibraryAs === "string";
            if (game.inLibrary && !(userOwn && tagCopies)) { skip(userOwn ? "user-shortcut-no-tagged-copy" : "in-library"); continue; }
            if (game.autoAdded) { skip("added-before"); continue; }
            if (!game.launch) { skip("no-launch-spec"); continue; }
            if (noNoise && game.noise === true) { skip(`noise${game.noiseWhy ? `-${game.noiseWhy}` : ""}`); continue; }
            if (requested.has(id)) continue;
            requested.add(id);
            if (await addShortcut(kind, game, false, userOwn)) {
                n++;
                if (userOwn) skip("tagged-copy-added");
            }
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
    if (owned) n += await addOwnedXbox(noNoise, tagCopies);
    if (n > 0 || removed > 0 || !ranOnce) {
        logger.note(`[sync] auto-add run: added=${n} removed=${removed} installed-only=${onlyInstalled} grey=${grey} owned-xbox=${owned} stores=${ALL_KINDS.filter((k) => stores[k]).join(",")}`);
    }
    const why = Object.keys(skips).sort().map((k) => `${k}=${skips[k]}`).join(" ");
    if (why && why !== skipsLogged) {
        skipsLogged = why;
        logger.note(`[sync] skipped so far this session: ${why}`);
    }
    ranOnce = true;
    return n;
}

/** Tier 2: a shortcut for each Xbox PC game the player owns and never installed, drawn not installed. */
async function addOwnedXbox(noNoise: boolean, tagCopies: boolean): Promise<number> {
    const res = await backend.storeOwnedXbox().catch(() => undefined);
    if (!res?.signedIn) {
        if (res?.error) logger.info(`[store:xbox] owned games not read: ${res.error}`);
        return 0;
    }
    let n = 0;
    for (const game of Array.isArray(res.games) ? res.games : []) {
        const id = `owned:xbox:${game.key}`;
        if (game.autoAdded) { skip("owned-added-before"); continue; }
        if (!game.launch) { skip("owned-no-launch-spec"); continue; }
        if (noNoise && (game as { noise?: boolean }).noise === true) { skip("owned-noise"); continue; }
        const userOwn = typeof game.inLibraryAs === "string";
        if (userOwn && !tagCopies) { skip(`owned-user-shortcut-${game.matchedBy ?? "name"}`); continue; }
        if (requested.has(id)) continue;
        requested.add(id);
        if (await addShortcut("xbox", game, true, userOwn)) {
            n++;
            if (userOwn) skip("owned-tagged-copy-added");
        }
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
