// The settings and their defaults (no imports, so current.ts and settings.ts can both use them).

/** ADR-0111: the stores that ride on the shared readers, and their collection names. */
export const MORE_STORES = {
    gog: "GOG",
    ubisoft: "Ubisoft Connect",
    ea: "EA app",
    battlenet: "Battle.net",
    humble: "Humble",
    amazon: "Amazon Games",
    itch: "itch.io",
} as const;
export type MoreStoreId = keyof typeof MORE_STORES;
export const MORE_STORE_IDS = Object.keys(MORE_STORES) as MoreStoreId[];
export interface ThirdPartySettings {
    services: { epicEnabled: boolean; xboxEnabled: boolean; rockstarEnabled?: boolean };
    /**
     * "Auto add games" (one toggle for all stores): installed games get a shortcut in a collection named after the store.
     * ADR-0118: installed games only; a shortcut this plugin made whose game was uninstalled is removed again.
     */
    autoAddInstalled: boolean;
    /** The per-store auto-add switches below were folded into `autoAddInstalled` once (current.ts migrateAutoAdd). */
    autoAddMigrated: boolean;
    /** Legacy (migrated): Rockstar's own auto-add switch. */
    autoAddRockstarGames: boolean;
    /** ADR-0110: how Play starts a Rockstar game: "launcher" (a, Launcher.exe -launchTitleInFolder) or "exe" (b, its own exe). */
    rockstarLaunchMode: "launcher" | "exe";
    /** ADR-0111: per store { enabled (default on: local detection only) }; `autoAdd` is legacy (migrated into autoAddInstalled). */
    moreStores: Partial<Record<MoreStoreId, { enabled?: boolean; autoAdd?: boolean }>>;
    autoAddEpicGames: boolean;
    autoAddXboxGames: boolean;
    /** Retired (ADR-0118, 0.3.0): installed games only is always on and this setting is no longer read; kept so old configs load. */
    installedOnly: boolean;
    /** Leave out demos, trials, betas, soundtracks, tools and a store's own launcher. */
    hideNoise: boolean;
    /** A game already in the player's Steam library (same title) is not added by a store. */
    skipOnSteam: boolean;
    epicOverlayWorkaround: boolean;
    /** Fill what a store leaves empty (genres, trailers, more screenshots) from IGDB and ScreenScraper, for games not on Steam. */
    fillFromSources: boolean;
    /** Legacy (migrated into `muteStoreNotifications`): the Xbox-only mute. */
    muteXboxNotifications: boolean;
    /** The notification mute for every store's games (each store shows its own toast); the former `muteXboxNotifications`. */
    muteStoreNotifications: boolean;
    /** `muteXboxNotifications` was folded into `muteStoreNotifications` once (current.ts migrateAutoAdd). */
    muteMigrated: boolean;
    /** ADR-0109: Epic was switched off once for steam-epic-games; the user may turn it back on after. */
    epicHandedOver: boolean;
    /** ADR-0109: what this plugin pushed to steam-cartridges for Epic copies was forgotten once. */
    epicCopiesForgotten: boolean;
    /**
     * ADR-0117: a store game the user already has a shortcut for (by its name, or one that starts it through a launch link)
     * is not added again: the user's shortcut gets the game's achievements, Game Info and artwork, and is otherwise left as
     * it is. 0.2.1's `taggedCopies` (a second "<title> (<store>)" shortcut) is retired and no longer read.
     */
    enhanceOwnShortcuts: boolean;
    /** 0.2.0: store kind -> id of the Steam collection this plugin made for it (a user's own collection is never filled). */
    ownCollections: Record<string, string>;
}

export const DEFAULTS: ThirdPartySettings = {
    // ADR-0109: Epic is handled by the steam-epic-games plugin; this plugin's Epic code stays, off.
    services: { epicEnabled: false, xboxEnabled: true, rockstarEnabled: true },
    autoAddInstalled: false,
    autoAddMigrated: false,
    autoAddRockstarGames: false,
    rockstarLaunchMode: "launcher",
    moreStores: {},
    autoAddEpicGames: false,
    autoAddXboxGames: false,
    epicOverlayWorkaround: false,
    installedOnly: false,
    hideNoise: true,
    skipOnSteam: false,
    fillFromSources: true,
    muteXboxNotifications: false,
    muteStoreNotifications: false,
    muteMigrated: false,
    epicHandedOver: false,
    epicCopiesForgotten: false,
    ownCollections: {},
    enhanceOwnShortcuts: true,
};
