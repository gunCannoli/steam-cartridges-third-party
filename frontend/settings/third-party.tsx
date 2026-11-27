// Settings: Third-party stores (ADR-0056). Three sections:
//   1. Third Party: general options ("Auto add games", mute, filtering, missing game info).
//   2. Connected Stores: optional sign-ins & Exophase for achievements and owned games.
//   3. Detected Games: one row per custom store with a clickable count pill (like steam-cartridges' Library Analytics).
import { useEffect, useState } from "react";
import { logger } from "../logger";
import { PanelSection } from "@steambrew/client";
import { gogSignIn } from "../store-login";
import { exophaseConnected, storeSignedIn } from "../live-unlocks";
import { storesChanged } from "../push";
import {
    openDetectedGamesDialog,
    openExophaseDialog,
    openGogDialog,
    openUbisoftDialog,
    openXboxDialog,
    type DetectedGameEntry,
} from "./dialogs";
import { DEFAULTS, useSetting } from "./settings";
import { backend, type InstalledStoreGame } from "../backend";
import { MORE_STORES, MORE_STORE_IDS } from "./defaults";
import { Blocks, ButtonRow, StatRow, ToggleRow } from "./components";

interface Accounts {
    epic: { found: boolean; private: boolean };
    xbox: { signed_in: boolean; expired?: boolean; gamertag?: string };
    gog?: { signed_in: boolean; expired?: boolean };
    ubisoft?: { signed_in: boolean; expired?: boolean; launcher?: boolean };
    exophase?: { configured: boolean; username?: string; services?: string[] };
}

interface Account {
    signed_in: boolean;
    expired?: boolean;
}

const EXO_SERVICE_LABELS: Record<string, string> = {
    xbox: "Xbox",
    epic: "Epic",
    gog: "GOG",
    uplay: "Ubisoft",
    ubisoft: "Ubisoft",
    origin: "EA",
    blizzard: "Battle.net",
};

function exophaseSummary(exo: Accounts["exophase"]): string {
    const user = exo?.username || "Connected";
    const names = Array.from(new Set((exo?.services ?? []).map((s) => EXO_SERVICE_LABELS[s]).filter(Boolean)));
    return names.length > 0 ? `${user} (${names.join(", ")}). Select to disconnect` : `${user}. Select to disconnect`;
}

/**
 * An account's button: blue "Synced" while the sign-in works (select it to sign out), red "Expired" when the store refused the
 * stored sign-in (select it to sign in again, the same flow), else "Sign in".
 */
/** 0.2.0: the last answer, kept across openings of the panel, so a signed-in store never shows "Sign in" while it is read. */
let lastAccounts: Accounts | null = null;
let lastDetected: DetectedStoreRow[] | null = null;
let opens = 0;

/** Where each store's games come from: every store is read from this PC; Exophase only adds achievements to them. */
const STORE_SOURCES: Record<string, string> = {
    xbox: "Installed Xbox app games on this PC; owned ones too once signed in to Xbox",
    rockstar: "Games installed through the Rockstar Games Launcher on this PC",
    gog: "Games installed through GOG Galaxy on this PC",
    ubisoft: "Games installed through Ubisoft Connect on this PC",
    ea: "EA app games on this PC (detection still being built)",
    battlenet: "Games installed through the Battle.net app on this PC",
    humble: "Games installed through the Humble app on this PC",
    amazon: "Games installed through Amazon Games on this PC",
    itch: "Reads the itch.io desktop app's library on this PC (install the itch app)",
};

function accountRow(label: string, acct: Account | undefined, extra: { synced: string; out: string }, onSignIn: () => void, onSignOut: () => void, checking = false) {
    if (checking && !acct) {
        return <ButtonRow label={label} description="Checking..." buttonLabel="..." disabled={true} onClick={() => undefined} />;
    }
    if (acct?.expired) {
        return <ButtonRow label={label} description="Sign in again to sync" buttonLabel="Expired" tone="bad" onClick={onSignIn} />;
    }
    if (acct?.signed_in) {
        return <ButtonRow label={label} description={extra.synced} buttonLabel="Synced" tone="good" onClick={onSignOut} />;
    }
    return <ButtonRow label={label} description={extra.out} buttonLabel="Sign in" onClick={onSignIn} />;
}

interface UninstalledEntry {
    key: string;
    appid: number;
    title: string;
}

interface DetectedStoreRow {
    id: string;
    label: string;
    games: DetectedGameEntry[];
}

const STORE_ROWS: ReadonlyArray<{ id: string; label: string }> = [
    { id: "xbox", label: "Xbox" },
    { id: "rockstar", label: "Rockstar Games Launcher" },
    ...MORE_STORE_IDS.map((id) => ({ id, label: MORE_STORES[id] })),
];

function asArray<T>(val: unknown): T[] {
    return Array.isArray(val) ? (val as T[]) : [];
}

function buildDetectedEntries(installed: InstalledStoreGame[], uninstalled: UninstalledEntry[], onlyInstalled: boolean): DetectedGameEntry[] {
    const out: DetectedGameEntry[] = [];
    const seenKeys = new Set<string>();
    for (const g of installed) {
        if (!g?.title) continue;
        seenKeys.add(g.key);
        out.push({ title: g.title, state: g.inLibrary ? "In library" : "Installed" });
    }
    if (!onlyInstalled) {
        for (const u of uninstalled) {
            if (!u?.title || seenKeys.has(u.key)) continue;
            out.push({ title: u.title, state: "Not installed" });
        }
    }
    return out;
}

export function ThirdPartySection() {
    const [services] = useSetting("services");
    const activeServices = services || DEFAULTS.services;
    const [autoAdd, setAutoAdd] = useSetting("autoAddInstalled");
    const [muteStores, setMuteStores] = useSetting("muteStoreNotifications");
    const [installedOnly, setInstalledOnly] = useSetting("installedOnly");
    const [hideNoise, setHideNoise] = useSetting("hideNoise");
    const [skipOnSteam, setSkipOnSteam] = useSetting("skipOnSteam");
    const [fillFrom, setFillFrom] = useSetting("fillFromSources");
    const [tagged, setTagged] = useSetting("taggedCopies");
    const [accounts, setAccounts] = useState<Accounts | null>(lastAccounts);
    const [detected, setDetected] = useState<DetectedStoreRow[] | null>(lastDetected);

    // Opening the panel reads the accounts (from disk: no store is asked) and scans the PC's stores again; the log says how long
    const refresh = () => {
        const t0 = Date.now();
        backend
            .storeAccounts()
            .then((a) => {
                if (a && typeof a === "object" && a.epic && a.xbox) {
                    lastAccounts = a as Accounts;
                    setAccounts(a as Accounts);
                    logger.note(`[settings] accounts read ms=${Date.now() - t0} xbox=${a.xbox?.signed_in === true}${a.xbox?.expired ? "(expired)" : ""} gog=${a.gog?.signed_in === true}${a.gog?.expired ? "(expired)" : ""} ubisoft=${a.ubisoft?.signed_in === true}${a.ubisoft?.expired ? "(expired)" : ""} ubisoft-launcher=${a.ubisoft?.launcher === true} exophase=${a.exophase?.configured === true}`);
                } else {
                    logger.warn(`[settings] accounts read ok=false ms=${Date.now() - t0} answer=${a ? "incomplete" : "none"}`);
                }
            })
            .catch((err) => logger.warn(`[settings] accounts read ok=false ms=${Date.now() - t0}:`, err));
        backend
            .storeInstalledGames(true, activeServices.epicEnabled === true, true, "launcher", [...MORE_STORE_IDS])
            .then((r) => {
                const rows: DetectedStoreRow[] = STORE_ROWS.map(({ id, label }) => ({
                    id,
                    label,
                    games: buildDetectedEntries(
                        asArray<InstalledStoreGame>((r as any)?.[id]),
                        asArray<UninstalledEntry>((r as any)?.uninstalled?.[id]),
                        installedOnly === true,
                    ),
                }));
                lastDetected = rows;
                setDetected(rows);
                logger.note(`[settings] stores scanned ms=${Date.now() - t0} ${rows.map((row) => `${row.id}=${row.games.length}`).join(" ")}`);
            })
            .catch((err) => logger.warn(`[settings] stores scan ok=false ms=${Date.now() - t0}:`, err));
    };

    useEffect(() => {
        opens++;
        if (opens <= 3 || opens % 10 === 0) logger.note(`[settings] panel opened n=${opens} cached-accounts=${lastAccounts !== null}`);
        refresh();
    }, [installedOnly]);

    const checking = accounts === null;
    const startSignIn = () => openXboxDialog(refresh);

    const signOut = async () => {
        await backend.xboxSignOut().catch(() => {});
        refresh();
    };

    const [gogMsg, setGogMsg] = useState("");
    const startGog = async () => {
        setGogMsg("A GOG sign-in window is open...");
        const r = await gogSignIn();
        if (r.fallback) {
            setGogMsg("");
            openGogDialog(() => {
                storeSignedIn("gog");
                refresh();
            });
            return;
        }
        logger.note(`[signin] gog route=window ok=${r.ok === true}${r.ok ? "" : ` error=${String(r.error ?? "none").slice(0, 60)}`}`);
        setGogMsg(r.ok ? "Signed in to GOG." : r.error ?? "Not signed in.");
        if (r.ok) storeSignedIn("gog");
        refresh();
    };

    const openUbi = () =>
        openUbisoftDialog(() => {
            storeSignedIn("ubisoft");
            refresh();
        });

    const openExophase = () =>
        openExophaseDialog(() => {
            exophaseConnected();
            storesChanged();
            refresh();
        });

    const exoOn = accounts?.exophase?.configured === true;

    return (
        <>
            <PanelSection title="Third Party">
                <Blocks>
                    <>
                        <ToggleRow
                            label="Auto add games"
                            description="Installed games join a collection per store; owned ones show greyed out"
                            value={autoAdd === true}
                            onChange={setAutoAdd}
                        />
                        <ToggleRow
                            label="Mute Steam notifications while playing"
                            description="Games show the store's toast, not Steam's"
                            value={muteStores === true}
                            onChange={setMuteStores}
                        />
                        <ToggleRow
                            label="Installed games only"
                            description="Only manage installed games; hides greyed-out owned games and removes uninstalled ones"
                            value={installedOnly === true}
                            onChange={setInstalledOnly}
                        />
                        <ToggleRow
                            label="Hide demos and software"
                            description="Skips demos, trials, betas, soundtracks, tools and store launchers"
                            value={hideNoise !== false}
                            onChange={setHideNoise}
                        />
                        <ToggleRow
                            label="Add a store copy next to my own shortcuts"
                            description='A game you already have a shortcut for gets a second one, "Game (Xbox)", with its achievements. Yours is never changed; delete the one you do not want'
                            value={tagged !== false}
                            onChange={setTagged}
                        />
                        <ToggleRow
                            label="Skip games already on Steam"
                            description="Stores do not add a game you already have in your Steam library"
                            value={skipOnSteam === true}
                            onChange={setSkipOnSteam}
                        />
                        <ToggleRow
                            label="Fill in missing game info"
                            description="Adds info, tags, trailers and screenshots from IGDB and ScreenScraper to games not on Steam"
                            value={fillFrom !== false}
                            onChange={setFillFrom}
                        />
                    </>
                </Blocks>
            </PanelSection>
            <PanelSection title="Connected Stores">
                <Blocks>
                    <>
                        {exoOn ? (
                            <ButtonRow
                                label="Exophase"
                                description={exophaseSummary(accounts?.exophase)}
                                buttonLabel="Synced"
                                tone="good"
                                onClick={() => void backend.exophaseClearUser().then(refresh)}
                            />
                        ) : (
                            <ButtonRow
                                label="Exophase"
                                description="Achievements only, from your public profile, for games already found on this PC (EA, Battle.net, and stores you are not signed in to). It never adds games"
                                buttonLabel="Connect"
                                onClick={openExophase}
                            />
                        )}
                        {accountRow(
                            "Xbox",
                            accounts?.xbox,
                            {
                                synced: `${accounts?.xbox?.gamertag || "Signed in"}. Select to sign out`,
                                out: exoOn ? "Optional — owned games & live sync (using Exophase for achievements)" : "Optional — owned games & achievements",
                            },
                            startSignIn,
                            signOut,
                            checking,
                        )}
                        {accountRow(
                            "GOG",
                            accounts?.gog,
                            {
                                synced: "Select to sign out",
                                out: gogMsg || (exoOn ? "Optional — GOG API (using Exophase for achievements)" : "Optional — GOG API achievements"),
                            },
                            () => void startGog(),
                            () => void backend.gogSignOut().then(refresh),
                            checking,
                        )}
                        {accountRow(
                            "Ubisoft",
                            accounts?.ubisoft,
                            {
                                synced: "Select to sign out",
                                out: exoOn ? "Optional — Ubisoft API (using Exophase for achievements)" : "Optional — Ubisoft API achievements",
                                ...(accounts?.ubisoft && accounts.ubisoft.launcher === false
                                    ? { synced: "Ubisoft Connect is not installed on this PC: achievements need a game installed through it. Select to sign out" }
                                    : {}),
                            },
                            openUbi,
                            () => void backend.ubisoftSignOut().then(refresh),
                            checking,
                        )}
                    </>
                </Blocks>
            </PanelSection>
            <PanelSection title="Detected Games">
                <Blocks>
                    <>
                        {(detected ?? STORE_ROWS.map((r) => ({ ...r, games: null as DetectedGameEntry[] | null }))).map((row) => (
                            <StatRow
                                key={row.id}
                                label={row.label}
                                description={STORE_SOURCES[row.id]}
                                value={row.games ? row.games.length : "..."}
                                onClick={row.games ? () => openDetectedGamesDialog(row.label, row.games!) : undefined}
                            />
                        ))}
                    </>
                </Blocks>
            </PanelSection>
        </>
    );
}
