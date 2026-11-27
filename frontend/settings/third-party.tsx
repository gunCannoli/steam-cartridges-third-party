// Settings: Third-party stores (ADR-0056). Three sections:
//   1. Third Party: general options ("Auto add games", mute, filtering, missing game info).
//   2. Connected Stores: optional sign-ins & Exophase for achievements and owned games.
//   3. Detected Games: one row per custom store with a clickable count pill (like steam-cartridges' Library Analytics).
import { useEffect, useState } from "react";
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
    ubisoft?: { signed_in: boolean; expired?: boolean };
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
function accountRow(label: string, acct: Account | undefined, extra: { synced: string; out: string }, onSignIn: () => void, onSignOut: () => void) {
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
    const [accounts, setAccounts] = useState<Accounts | null>(null);
    const [detected, setDetected] = useState<DetectedStoreRow[] | null>(null);

    const refresh = () => {
        backend
            .storeAccounts()
            .then((a) => {
                if (a && typeof a === "object" && a.epic && a.xbox) setAccounts(a as Accounts);
            })
            .catch(() => {});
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
                setDetected(rows);
            })
            .catch(() => {});
    };

    useEffect(() => {
        refresh();
    }, [installedOnly]);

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
                                description="Public profile username — achievements for EA, Battle.net, and any store you are not signed in to"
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
                        )}
                        {accountRow(
                            "Ubisoft",
                            accounts?.ubisoft,
                            {
                                synced: "Select to sign out",
                                out: exoOn ? "Optional — Ubisoft API (using Exophase for achievements)" : "Optional — Ubisoft API achievements",
                            },
                            openUbi,
                            () => void backend.ubisoftSignOut().then(refresh),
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
