--- steam-cartridges-third-party backend entry point.
--- Manages Epic Games Store and Xbox / Microsoft Store integrations.

if jit and jit.off then
  jit.off()
end

local logger     = require("logger")
-- Every backend line also goes to <Steam>/millennium/config/steam-cartridges-third-party/steam-cartridges-third-party.log (the file testers send)
pcall(function() require("tp_log").tee(logger) end)
-- ADR-0116: this plugin's data moves out of steam-cartridges' folder into its own, once, before any store module reads it
pcall(function()
  local ok, err = pcall(function() require("migrate_data").run() end)
  if not ok then logger:warn("[migrate] own data folder: failed (" .. require("tp_log").scrub(tostring(err)):sub(1, 120) .. "); runs again next start") end
end)
local millennium = require("millennium")
-- A module that fails to load kills the backend before any feature logs: say so in the plugin's own file, then fail as before.
local ok_rpc, STORE_RPC = pcall(require, "store_rpc")
if not ok_rpc then
  pcall(function() require("tp_log").write("ERROR", "[startup] backend failed to load: " .. require("tp_log").scrub(tostring(STORE_RPC))) end)
  error(STORE_RPC, 0)
end

-- Export RPC endpoints
StoreInstalledGames      = STORE_RPC.StoreInstalledGames
StoreAccounts            = STORE_RPC.StoreAccounts
StoreAutoAdded           = STORE_RPC.StoreAutoAdded
StoreShortcutRemoved     = STORE_RPC.StoreShortcutRemoved
StoreHealPlan            = STORE_RPC.StoreHealPlan
StoreHealBackup          = STORE_RPC.StoreHealBackup
StoreHealState           = STORE_RPC.StoreHealState
StoreHealDone            = STORE_RPC.StoreHealDone
StoreLinkShortcut        = STORE_RPC.StoreLinkShortcut
StoreAddedShortcuts      = STORE_RPC.StoreAddedShortcuts
StoreInstallAction       = STORE_RPC.StoreInstallAction
StoreRockstarLaunchCheck = STORE_RPC.StoreRockstarLaunchCheck
StoreGogAchievements     = STORE_RPC.StoreGogAchievements
StoreGogShortcuts        = STORE_RPC.StoreGogShortcuts
GogSignInUrl             = STORE_RPC.GogSignInUrl
GogSignInFinish          = STORE_RPC.GogSignInFinish
GogSignOut               = STORE_RPC.GogSignOut
UbisoftSignIn            = STORE_RPC.UbisoftSignIn
UbisoftSignIn2fa         = STORE_RPC.UbisoftSignIn2fa
UbisoftSignOut           = STORE_RPC.UbisoftSignOut
StoreUbisoftAchievements = STORE_RPC.StoreUbisoftAchievements
ExophaseSetUser          = STORE_RPC.ExophaseSetUser
ExophaseClearUser        = STORE_RPC.ExophaseClearUser
StoreEaAchievements      = STORE_RPC.StoreEaAchievements
StoreBattlenetAchievements = STORE_RPC.StoreBattlenetAchievements
StoreMoreShortcuts       = STORE_RPC.StoreMoreShortcuts
StoreLogReport           = STORE_RPC.StoreLogReport
StoreLogLine             = STORE_RPC.StoreLogLine
StoreIconCache           = STORE_RPC.StoreIconCache
StoreIconCachePut        = STORE_RPC.StoreIconCachePut
XboxSignInStart          = STORE_RPC.XboxSignInStart
XboxSignInPoll           = STORE_RPC.XboxSignInPoll
XboxSignOut              = STORE_RPC.XboxSignOut
StoreEpicLaunchShortcuts = STORE_RPC.StoreEpicLaunchShortcuts
StoreXboxRepairs         = STORE_RPC.StoreXboxRepairs
StoreXboxRunning         = STORE_RPC.StoreXboxRunning
StoreRunning             = STORE_RPC.StoreRunning
StoreLibraryCopies       = STORE_RPC.StoreLibraryCopies
StoreGameData            = STORE_RPC.StoreGameData
StoreEpicPrelaunch       = STORE_RPC.StoreEpicPrelaunch
StoreEpicReap            = STORE_RPC.StoreEpicReap

-- Millennium's lifecycle (docs/plugins.md § 2): the table is required; ready() belongs in on_load.
local function on_load()
  local ok, err = pcall(millennium.ready)
  if not ok then logger:error("[startup] millennium.ready failed: " .. require("tp_log").scrub(tostring(err))) end
  logger:info("[startup] backend ready")
end

return {
  on_load = on_load,
  on_frontend_loaded = function() end,
  on_unload = function() logger:info("steam-cartridges-third-party backend unloading.") end,
}
