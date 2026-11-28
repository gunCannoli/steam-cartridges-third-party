# Steam Cartridges: Third Party

An expansion for [Steam Cartridges](https://github.com/gunCannoli/steam-cartridges) that brings your games from other
launchers into Steam: installed games, their Game Info and artwork, and achievements, on Steam's own app page.

> **Beta.** This is the first public build. Things will break, and the log file is how they get fixed: see
> [Reporting a problem](#reporting-a-problem).

## What it does

- **Finds your installed games** from Xbox / Microsoft Store, GOG, Ubisoft Connect, EA app, Rockstar Games Launcher,
  Battle.net, Humble App, Amazon Games and itch, and adds them to your Steam library (**Auto add games**, on by default).
- **Plays them through their own launcher**, so cloud saves, DRM and the store's overlay keep working.
- **Game Info and artwork** from the store itself, through Steam Cartridges' page.
- **Achievements** in Steam's own achievements page:
  - **Xbox:** sign in to Xbox in the settings.
  - **GOG:** sign in to GOG, or without signing in from GOG Galaxy's own database (unlock state only).
  - **Ubisoft Connect:** sign in to Ubisoft (experimental).
  - **EA app and Battle.net**, and a fallback for the others: a public [Exophase](https://www.exophase.com) profile name.
    No password, nothing expires.
- **Installed games only:** a game you uninstall leaves the library again; nothing is added for games an account owns.
  Since 0.3.0 the plugin also takes back, once, the greyed-out Xbox shortcuts older versions added, when you never touched them
  (each is listed in `removed_shortcuts.json` in its data folder first).
- **Your own shortcuts and collections are left alone:** only shortcuts this plugin added are removed, and
  new games go into a collection it made ("Xbox (Third Party)" when you already have an "Xbox" collection).
- **Your own shortcut gets the store's data:** if you already made a shortcut for a store game, the plugin adds that
  game's achievements, Game Info and artwork to it rather than making a second one. Your shortcut is not otherwise changed.

Epic Games is off use plugin [steam-epic-games](https://github.com/k0d13/steam-epic-games)

## Install

Requires [Millennium](https://steambrew.app) and [Steam Cartridges](https://github.com/gunCannoli/steam-cartridges)
(0.7.3-beta or newer; 0.7.6-beta or newer recommended). This plugin does nothing on its own.

1. Download `steam-cartridges-third-party-<version>.zip` from the [latest release](../../releases).
2. Extract it into `<Steam>/millennium/plugins/`, so the plugin is in
   `<Steam>/millennium/plugins/steam-cartridges-third-party`.
3. Restart Steam and enable **Steam Cartridges: Third Party** in the Millennium settings.

Settings are in Millennium's plugin list under **Steam Cartridges: Third Party**: **Connected Stores** (the optional
sign-ins), **Detected Games** (what each store found; click a count to see the games) and the general toggles.

**Windows only for now.** Every supported store is a Windows program. On Linux and Steam Deck the plugin loads, finds
nothing and says so in its log.

## Reporting a problem

Send the log file:

```
<your Steam folder>/millennium/config/steam-cartridges-third-party/steam-cartridges-third-party.log
```

On Windows that is usually `C:\Program Files (x86)\Steam\millennium\config\steam-cartridges-third-party\`.
Send that file, `steam-cartridges-third-party.log`. Millennium keeps a second file, `steam-cartridges-third-party_log.log`,
in its own logs folder; that one holds less.
Send the **whole file**, not only the end: each Steam start opens with a `new Steam session` line followed by your
plugin, Millennium and Steam versions and what each store found, and that part matters most.

Say what you expected and what happened, which store and game it was, and roughly when (the log's times are UTC).

The log holds counts, yes/no answers, store product ids and error codes. It never holds a password, token, account id,
user name or folder path: those are removed before anything is written. Please send Steam Cartridges' own log too
(`millennium/config/steam-cartridges/steam-cartridges.log`) if the problem is on the game's page.

## Support

If this plugin is useful to you, you can support its development on [Ko-fi](https://ko-fi.com/cannoligun).

## License

MIT
