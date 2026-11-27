# Changelog

All notable changes to **Steam Cartridges: Third Party**. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/gunCannoli/steam-cartridges-third-party/compare/v0.1.0-beta...HEAD
[0.1.0-beta]: https://github.com/gunCannoli/steam-cartridges-third-party/releases/tag/v0.1.0-beta
