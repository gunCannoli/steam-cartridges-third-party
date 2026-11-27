// Achievement pushes, in one place: every set this plugin gives steam-cartridges goes through `reportSet`.
//
// 1. Steam first: steam-cartridges matches the game to its Steam app (by the saved match, else by the exact title when the
//    achievement names agree) and takes Steam's icons, grey locked icons, rarity and hidden flag. Its answer lists the ids that
//    kept the store's own icon (`kept`).
// 2. Those icons are fixed here: Steam draws an achievement in a square (184 px), a store's may be wider (Xbox sends many at
//    1920x1080), which Steam would stretch or squeeze. An icon that is not about square is cut to its centre square (what does not
//    fit is cut away, nothing stretched), made 128 px and sent as a data: URL. Each result is remembered on disk (backend
//    icon_cache), so an image is downloaded once, ever; the set is pushed once more with the fixed icons.
import { backend } from "./backend";
import { logger } from "./logger";

export interface CoreSetApi {
    reportAchievementSet?(appid: number, set: unknown, opts: { providerId: string }): Promise<{ ok: boolean; new: string[]; kept?: string[] }>;
}

interface Item {
    id: string;
    icon?: string;
    hidden?: boolean;
    [k: string]: unknown;
}
export interface AchSet {
    achievements: Item[];
    unlocks?: Record<string, unknown>;
    [k: string]: unknown;
}

const SIZE = 128;
/** An icon whose sides differ by no more than this share is left alone. */
const SQUARE_TOLERANCE = 0.06;
const POOL = 4;

/** The centre square of a w x h picture: { sx, sy, side } (pure). */
export function centreSquare(w: number, h: number): { sx: number; sy: number; side: number } {
    const side = Math.min(w, h);
    return { sx: Math.floor((w - side) / 2), sy: Math.floor((h - side) / 2), side };
}

/** Whether a picture is square enough for Steam (pure). */
export function isSquareEnough(w: number, h: number): boolean {
    return w > 0 && h > 0 && Math.abs(w / h - 1) <= SQUARE_TOLERANCE;
}

/** The set with every icon the cache fixed swapped in (pure; a copy). */
export function applyCache(set: AchSet, cache: Record<string, string>): AchSet {
    return {
        ...set,
        achievements: set.achievements.map((a) => (typeof a.icon === "string" && cache[a.icon]?.startsWith("data:") ? { ...a, icon: cache[a.icon] } : a)),
    };
}

/** One icon: "ok" (square enough), a cropped data: URL, or undefined (could not be read: left as it is). */
async function fix(url: string): Promise<string | undefined> {
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.crossOrigin = "anonymous";
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error("load"));
            window.setTimeout(() => reject(new Error("timeout")), 20_000);
            i.src = url;
        });
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (isSquareEnough(w, h)) return "ok";
        const { sx, sy, side } = centreSquare(w, h);
        const canvas = document.createElement("canvas");
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext("2d");
        if (!ctx) return undefined;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
        const data = canvas.toDataURL("image/jpeg", 0.85);
        return data.startsWith("data:image/jpeg;base64,") ? data : undefined;
    } catch {
        return undefined; // a tainted canvas (no CORS), a dead link: the original icon stays
    }
}

let background: Promise<unknown> = Promise.resolve();

/** The fixing runs behind the pushes, one game at a time (images are large; the pushes must not wait for them). */
async function fixIcons(core: CoreSetApi, providerId: string, appid: number, set: AchSet, kept: string[]): Promise<void> {
    const cache = (await backend.storeIconCache(appid).catch(() => undefined))?.entries ?? {};
    const todo = new Set<string>();
    let fromCache = 0;
    for (const a of set.achievements) {
        if (!kept.includes(String(a.id)) || typeof a.icon !== "string" || !a.icon.startsWith("https://")) continue;
        if (cache[a.icon] !== undefined) fromCache++;
        else todo.add(a.icon);
    }
    const urls = [...todo];
    const fresh: Record<string, string> = {};
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(POOL, urls.length) }, async () => {
            while (next < urls.length) {
                const url = urls[next++]!;
                const out = await fix(url);
                if (out) fresh[url] = out;
            }
        }),
    );
    const cropped = Object.values(fresh).filter((v) => v !== "ok").length;
    if (Object.keys(fresh).length > 0) await backend.storeIconCachePut(appid, fresh).catch(() => undefined);
    logger.note(`[icons] ${appid}: store icons kept=${kept.length} checked=${urls.length} cropped=${cropped} unreadable=${urls.length - Object.keys(fresh).length} cached=${fromCache}`);
    const all = { ...cache, ...fresh };
    if (Object.values(fresh).some((v) => v !== "ok")) await core.reportAchievementSet?.(appid, applyCache(set, all), { providerId }).catch(() => undefined);
}

/** Push a player's achievement set (see the top of this file). Resolves to the core's answer for the first push. */
export async function reportSet(core: CoreSetApi, appid: number, rawSet: unknown, providerId: string): Promise<{ ok: boolean; new: string[] } | undefined> {
    if (!core.reportAchievementSet || !rawSet || !Array.isArray((rawSet as AchSet).achievements)) return undefined;
    const set = rawSet as AchSet; // a secret achievement stays `hidden`: Steam hides its picture and text until it is unlocked
    const cache = (await backend.storeIconCache(appid).catch(() => undefined))?.entries ?? {};
    const res = await core.reportAchievementSet(appid, applyCache(set, cache), { providerId }).catch(() => undefined);
    const kept = Array.isArray(res?.kept) ? res!.kept!.map(String) : [];
    if (kept.length > 0) {
        background = background.then(() => fixIcons(core, providerId, appid, set, kept)).catch((err) => logger.warn("icon fix failed:", err));
    }
    return res;
}
