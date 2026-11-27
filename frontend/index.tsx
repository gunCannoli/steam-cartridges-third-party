// steam-cartridges-third-party: Epic Games Store and Xbox games for Steam Cartridges (ADR-0056, ADR-0067).
// Everything about the two stores lives here: finding the copies behind shortcuts and pushing their Game Info,
// screenshots and achievements to steam-cartridges (push.ts), auto-add / remove / Xbox repairs (store-sync.ts), the
// Epic Steam Overlay Workaround (epic-launcher.ts), the store notification mute (store-mute.ts) and the settings panel.
import { useEffect, useState } from 'react';
import { definePlugin, IconsModule } from '@steambrew/client';
import { backend } from './backend';
import { ThirdPartySection } from './settings/third-party';
import { installStoreMute } from './store-mute';
import { installLifecycle, onLaunched } from './lifecycle';
import { handOverEpic, migrateAutoAdd, migrateMute, onSettingChange, startSettings, storesOn } from './settings/current';
import { installPush, storesChanged } from './push';
import { logReport, logSettingsChanged, noteLoggedSettings } from './diagnostics';
import { installStoreSync, runSync } from './store-sync';
import { installEpicLauncher, refreshEpicList } from './epic-launcher';
import { logger } from './logger';
import { installErrorCapture, LoggedBoundary } from './errors';
import { coreTooOld } from './install-state';

const libraryProvider = {
    id: "steam-cartridges-third-party",
    name: "Third Party (Xbox, GOG, Ubisoft, EA, Rockstar and more)",
    async getInstalledGames() {
        try {
            const res = await backend.storeInstalledGames(storesOn().xbox, storesOn().epic);
            const out: { store: "epic" | "xbox"; id: string; title: string; installPath: string; executable: string; launchUri?: string }[] = [];
            for (const store of ["epic", "xbox"] as const) {
                for (const g of Array.isArray(res?.[store]) ? res[store] : []) {
                    out.push({ store, id: g.key, title: g.title, installPath: "", executable: g.launch?.exe ?? "", launchUri: g.launch?.launch_options });
                }
            }
            return out;
        } catch {
            return [];
        }
    },
};

// ADR-0108: this plugin's settings live in its own panel in Millennium's plugin list. The registration below only lets
// steam-cartridges show a one-line pointer to it. steam-cartridges 0.7.4+ (API 1.3.0) ignores `render`; 0.7.3 and older
// (API 1.2.0) call it for every panel, and without one their whole settings page failed ("e.render is not a function",
// 8thhood 2026-11-27). So `render` is always there and draws the pointer, plus the update note on an old core.
function SettingsPointer() {
    const old = coreTooOld((window as any).SteamCartridges?.version);
    return (
        <div style={{ padding: '4px 0', opacity: 0.85, lineHeight: 1.4 }}>
            <div>Third Party has its own settings: Millennium's plugin list › Steam Cartridges: Third Party.</div>
            {old && (
                <div style={{ color: '#ffc82c', marginTop: 4 }}>
                    This Steam Cartridges is too old for Third Party (needs 0.7.4-beta or newer): owned games are not added and
                    nothing is greyed out until it is updated.
                </div>
            )}
        </div>
    );
}
const settingsExtension = {
    id: "third-party",
    title: "Steam Cartridges: Third Party",
    order: 30,
    render: () => {
        try {
            return <SettingsPointer />;
        } catch {
            return null;
        }
    },
};

/** The plugin's own panel: waits for the first settings read so every toggle shows its stored value. */
function ThirdPartyPanel() {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        let alive = true;
        void startSettings().finally(() => {
            if (!alive) return;
            setReady(true);
            logger.info('[settings] own panel ready');
        });
        return () => {
            alive = false;
        };
    }, []);
    if (!ready) return <div style={{ padding: '12px 16px', opacity: 0.7 }}>Loading settings...</div>;
    return <LoggedBoundary name="settings panel"><ThirdPartySection /></LoggedBoundary>;
}

let registered = false;
/** The core extension API version for the log ("api 1.3.0" or "api unknown"). */
function coreVersion(api: any): string {
    const v = api?.version;
    return typeof v === 'string' || typeof v === 'number' ? `api ${String(v).slice(0, 24)}` : "api unknown";
}
let compatSaid = false;
/** Once per session, into the log file: which core API this plugin found and whether it is supported. */
function noteCoreCompat(api: any): void {
    if (compatSaid) return;
    compatSaid = true;
    const v = api?.version;
    if (coreTooOld(v)) {
        logger.warn(`[core] api=${String(v).slice(0, 12)} supported=false need=1.3.0 (steam-cartridges 0.7.4-beta+): owned Xbox games are not added, nothing is greyed out, the settings pointer shows an update note`);
    } else {
        logger.note(`[core] api=${String(v ?? 'unknown').slice(0, 12)} supported=true install-state=${typeof api?.reportInstallState === 'function'} forget=${typeof api?.forgetGame === 'function'}`);
    }
}

function withCore(fn: (api: any) => void): void {
    const api = (window as any).SteamCartridges;
    if (api && typeof api.registerSettingsPanel === 'function') {
        fn(api);
        return;
    }
    window.addEventListener('steam-cartridges:ready', ((e: CustomEvent) => fn(e.detail)) as EventListener, { once: true });
}

function register(): void {
    if (registered) return;
    registered = true;
    const api = (window as any).SteamCartridges;
    if (!api || typeof api.registerSettingsPanel !== 'function') {
        // Loaded before steam-cartridges: its start-up flushes this queue.
        logger.note('[core] Steam Cartridges not there yet; registration queued');
        // The queue is flushed by the core's start-up: say when it came, or that it never did (not installed, or disabled).
        let came = false;
        window.addEventListener('steam-cartridges:ready', ((e: CustomEvent) => {
            came = true;
            logger.note(`[core] registered through the queue: Steam Cartridges ${coreVersion(e.detail)}`);
        }) as EventListener, { once: true });
        setTimeout(() => {
            if (came) return;
            const late = (window as any).SteamCartridges;
            if (late && typeof late.registerSettingsPanel === 'function') logger.note(`[core] Steam Cartridges ${coreVersion(late)} present (no ready event seen)`);
            else logger.warn('[core] Steam Cartridges not found 60 s after start: is it installed and enabled? This plugin does nothing without it.');
        }, 60_000);
        (window as any).__STEAM_CARTRIDGES_QUEUE__ = (window as any).__STEAM_CARTRIDGES_QUEUE__ || [];
        (window as any).__STEAM_CARTRIDGES_QUEUE__.push({ type: 'library', provider: libraryProvider });
        (window as any).__STEAM_CARTRIDGES_QUEUE__.push({ type: 'settings', panel: settingsExtension });
        return;
    }
    api.registerLibraryProvider(libraryProvider);
    api.registerSettingsPanel(settingsExtension);
    logger.note(`[core] registered with Steam Cartridges ${coreVersion(api)}`);
}

async function start(): Promise<void> {
    await startSettings();
    await handOverEpic().catch((err) => logger.warn('[epic] hand-over failed:', err));
    await migrateAutoAdd().catch((err) => logger.warn('[settings] auto-add migration failed:', err));
    await migrateMute().catch((err) => logger.warn('[settings] mute migration failed:', err));
    logReport();
    noteLoggedSettings();
    installLifecycle();
    installStoreMute();
    installEpicLauncher();
    installStoreSync((_appid, kind) => {
        if (kind === 'epic') void refreshEpicList();
    });
    // ADR-0110 sensor: 20 s after any shortcut's Play, the backend says whether it was a Rockstar game and what runs
    // ("[rockstar] launch <titleId> spec=<a|b> launcher-seen= game-seen= under-steam= after="); the first testers' logs
    // decide which launch spec is the default.
    onLaunched((appid) => {
        if (!storesOn().rockstar || appid < 0x80000000) return;
        setTimeout(() => {
            const running = ((window as any).SteamUIStore?.RunningApps ?? []) as { appid: number }[];
            const underSteam = running.some((a) => (Number(a?.appid) >>> 0) === appid);
            void backend.storeRockstarLaunchCheck(appid, underSteam, 20).catch(() => undefined);
        }, 20_000);
    });
    onSettingChange((key) => {
        logSettingsChanged();
        if (key === 'autoAddEpicGames' || key === 'autoAddInstalled' || key === 'installedOnly' || key === 'taggedCopies') void runSync();
        if (key === 'services' || key === 'installedOnly' || key === 'hideNoise' || key === 'skipOnSteam' || key === 'fillFromSources') storesChanged();
    });
    withCore((api) => {
        noteCoreCompat(api);
        installPush(api);
    });
}

export default definePlugin(() => {
    installErrorCapture();
    register();
    void start().catch((err) => logger.error('start-up failed:', err));
    return {
        title: 'Steam Cartridges: Third Party',
        icon: <IconsModule.Settings />,
        content: <ThirdPartyPanel />,
    };
});
