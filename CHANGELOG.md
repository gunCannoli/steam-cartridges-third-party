# Changelog

All notable changes to **Steam Cartridges: Third Party**. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.1-beta] - 2026-11-30

Works with the same Steam Cartridges versions as 0.3.0-beta (0.7.6-beta or newer recommended).

### Fixed

- **The Third-party settings panel no longer breaks once Exophase is connected.** An Exophase profile with no linked
  services crashed the whole panel ("This panel hit an error"), so the other settings and Disconnect were out of reach.
  The row now shows the username alone when the profile has no linked services.

## [0.3.0-beta] - 2026-11-28

Works with Steam Cartridges 0.7.3-beta and newer; **0.7.6-beta or newer is recommended** (0.7.4-beta and 0.7.5-beta download
the full-size Xbox achievement art at every start).

### Changed

- **Installed games only.** The plugin adds and manages only games installed on this PC. It no longer reads the games
  your Xbox account owns, and adds nothing greyed out. A shortcut it made for a game you uninstall leaves the library
  (only one it made; yours are never touched).
- **The library heals itself, once.** At the first start after updating, the plugin removes the greyed-out Xbox shortcuts that earlier versions added
  for games you own but never installed (with Game Pass, often hundreds), and its own Xbox shortcuts whose game is no
  longer installed. Only shortcuts it made itself and that you never touched: a game you played, renamed, made a favourite
  or put in a collection of your own stays. Nothing needs deleting by hand. Each removed shortcut is written to
  `removed_shortcuts.json` in the plugin's data folder first, so it can be put back. When it has finished, it does not run
  again (if something stopped it, such as the Xbox app list not being readable, it tries again at the next start).
- **PC games only.** A game is added only when a PC can start it: an Xbox package made only for the console, phones or
  HoloLens, and an Android, iPhone, Mac, web or console build in any store are left out (the log counts them).
- **Lighter in the background:** the look for newly installed games slows down while nothing changes (from every minute
  to every 10 minutes; a change or a settings edit brings it back to every minute), icon downloads have a per-start budget,
  and the library clean-up removes at most 1,000 shortcuts per start (the rest at the next one). Opening the settings
  while the plugin is already scanning the stores now waits for that scan instead of starting another one.
- **Achievement icons are made small once:** every store icon is turned into a 128 px picture, square ones too (a
  square Xbox picture is still megabytes), and kept. An icon that cannot be read is remembered and never downloaded again.

- **Your own shortcut gets the store's data instead of a second one.** If you already have a shortcut for a store game,
  matched by its name or by what it starts (such as an Xbox `ms-xbl-` link), the plugin adds that game's achievements,
  Game Info and artwork to your shortcut. Its name, target, collection and install state stay as they are, and no
  "Game (Xbox)" copy is made. A game you have no shortcut for is added as before. The option is called "Add store data
  to my own shortcuts" (on). Copies that 0.2.1-beta already made stay until you delete them.

### Removed

- The "Installed games only" toggle (it is always on now), and adding owned Xbox games greyed out.

## [0.2.1-beta] - 2026-11-27

Fixes from the first testers' reports. Still requires Steam Cartridges 0.7.4-beta or newer. (0.2.0-beta was withdrawn; its
changes are listed here.)

### Added

- **A store copy next to your own shortcuts.** When you already have a shortcut for a store game (one you made, or one
  another tool made), the plugin adds its own second shortcut, named like "Forza Horizon 4 (Xbox)", which gets the
  store's achievements, Game Info and artwork. Your shortcut is never changed; delete whichever one you don't want, and a
  deleted copy is not added again. Turn it off with "Add a store copy next to my own shortcuts".
- **More in the log file**, so the next report shows where things stop:
  - every sign-in step (Xbox, GOG, Ubisoft, Exophase) with its status and reason code;
  - what each sign-in dialog showed;
  - how long opening the settings took, and what it found;
  - each shortcut added or removed, by appid;
  - why games were skipped (counts);
  - which collection was used;
  - the Steam Cartridges version and whether it is supported;
  - where each game's achievements came from.

  Still no passwords, tokens, account ids, names or folder paths.

### Changed

- **The plugin keeps its own data folder:** `<Steam>/millennium/config/steam-cartridges-third-party`, beside its log. On
  the first start after updating, it moves its files and sign-ins there from Steam Cartridges' folder, so you stay
  signed in. Steam Cartridges' own settings and keys are not touched. If the move cannot finish, nothing is lost: the
  plugin keeps reading the old place and tries again on the next start.
- **Games you already have are left alone.** "Installed games only" removes, and greying out marks, only shortcuts this
  plugin made. A shortcut you made yourself, or through another tool (Playnite, a script, a different launcher link), is
  never removed or greyed out; it still gets its achievements when it is recognised.
- **Your own collections are left alone.** New shortcuts go into a collection this plugin made. If you already have a
  collection named after the store (for example "Xbox"), the plugin uses "Xbox (Third Party)" instead.
- **Owned Xbox games you never installed** are only added when Steam Cartridges can show them greyed out (0.7.4-beta or
  newer), and never when the game is already in your Steam library or you already have a shortcut for it. A shortcut
  counts as the game even when its name has no edition or platform words ("Forza Horizon 4" covers "Forza Horizon 4:
  Standard Edition"), or when it starts the game through its own `ms-xbl-` link.
- **Settings panel:** account buttons show "Checking..." while they are read, instead of "Sign in" for a moment, and
  remember the last answer between openings. Each Detected Games row says where its games come from. Exophase is
  described as achievements only: it never adds games.

### Fixed

- **Steam Cartridges' settings page crashed** ("An error occurred while rendering this content", `e.render is not a
  function`) on Steam Cartridges 0.7.3 and older. That page now shows a pointer to this plugin's settings, plus a note
  to update Steam Cartridges.
- **Ubisoft sign-in failed with "HTTP 200"** on accounts with 2-step verification. The dialog now asks for the code.
  If Ubisoft Connect is not installed on the PC, the dialog and the account row now say so (achievements need a game
  installed through it).
- **Xbox Insider Hub** and other Xbox apps were added as games with "Hide demos and software" on.
- The Xbox sign-in's normal "waiting for you" answers are no longer logged as failed network calls.

## [0.1.0-beta] - 2026-11-27

The first public build. Requires Steam Cartridges 0.7.4-beta or newer. Windows only for now.

### Added

- **Installed games from other launchers:** Xbox / Microsoft Store, GOG, Ubisoft Connect, EA app, Rockstar Games Launcher,
  Battle.net, Humble App, Amazon Games and itch are found and added to your library, one collection per store
  ("Auto add games", on). Play goes through the store's own launcher.
- **Uninstalled games stay greyed out**, and Install opens the store's page (Xbox, GOG, Ubisoft, Rockstar, Battle.net,
  Amazon, itch).
- **Xbox:** sign in to add the PC games you own but never installed (greyed out; Game Pass games you have not played in 120
  days are left out), and to get achievements with icons and rarity.
- **Achievements in Steam's own page:** GOG (sign in for names, icons and rarity, or GOG Galaxy's own database without
  signing in), Ubisoft Connect (sign in), and EA app and Battle.net through a public Exophase profile name, which is also
  the fallback for Xbox, GOG and Ubisoft when you are not signed in. Steam's icons and rarity are used when the game is
  also on Steam.
- **Game Info, screenshots and artwork** from the store, and "Fill in missing game info" (on) from IGDB and
  ScreenScraper when you set them up in Steam Cartridges.
- **Options:** "Installed games only", "Hide demos and software", "Skip games already on Steam", "Mute Steam
  notifications while playing".
- **A log file to send when something breaks:**
  `<Steam>/millennium/config/steam-cartridges-third-party/steam-cartridges-third-party.log`. Each Steam start opens with a
  `new Steam session` line, the plugin, Millennium and Steam client versions, the OS build, whether Steam Cartridges was
  found, what every store found, which accounts are signed in and your settings as yes/no. Failed network calls, errors in
  the plugin's own code and settings-panel crashes are written there too. No passwords, tokens, account ids, user names or
  folder paths.

[Unreleased]: https://github.com/gunCannoli/steam-cartridges-third-party/compare/v0.3.1-beta...HEAD
[0.3.1-beta]: https://github.com/gunCannoli/steam-cartridges-third-party/releases/tag/v0.3.1-beta
[0.3.0-beta]: https://github.com/gunCannoli/steam-cartridges-third-party/releases/tag/v0.3.0-beta
[0.2.1-beta]: https://github.com/gunCannoli/steam-cartridges-third-party/releases/tag/v0.2.1-beta
[0.1.0-beta]: https://github.com/gunCannoli/steam-cartridges-third-party/releases/tag/v0.1.0-beta
