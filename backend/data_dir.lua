--- The plugin's own data folder: <Steam>/millennium/config/steam-cartridges-third-party (ADR-0116), next to its log.
---
--- Holds .env (this plugin's sign-ins only: xbox_*, gog_*, ubisoft_*, exophase_*), auto_added.json, store_copies.json,
--- rockstar_titles.json, third_party_icons/ and the migration marker. Up to 0.2.0 all of it lived in steam-cartridges'
--- folder (<Steam>/millennium/config/steam-cartridges, `legacy_path`); migrate_data.lua moves it once. The folder name is
--- hardcoded on purpose: it must not change if the plugin folder is renamed or deployed as `-dev`.
---
--- Paths are built with forward slashes only (Windows accepts them, and a stray
--- backslash in a Lua string literal is a syntax error that crashes Steam).

local fs         = require("fs")
local millennium = require("millennium")

local data_dir = {}

local FOLDER = "steam-cartridges-third-party"
local LEGACY_FOLDER = "steam-cartridges" -- the core's folder: read by the migration only

local cached = nil
data_dir._base = nil -- test override: the folder that holds both (…/millennium/config)

local function normalize(p)
  return (tostring(p):gsub("\\", "/"))
end

--- <Steam>/millennium/config (no trailing slash).
local function config_base()
  if data_dir._base then return data_dir._base end
  local ok, sp = pcall(millennium.steam_path)
  local base = (ok and sp and #sp > 0) and normalize(sp) or "."
  return (base:gsub("/+$", "")) .. "/millennium/config"
end

--- Absolute path of the data folder, created on first use.
---@return string
function data_dir.path()
  if cached then return cached end
  local dir = config_base() .. "/" .. FOLDER
  pcall(function()
    if not fs.is_directory(dir) then fs.create_directories(dir) end
  end)
  cached = dir
  return dir
end

--- Join a file name onto the data folder.
---@param name string
---@return string
function data_dir.file(name)
  return data_dir.path() .. "/" .. name
end

--- steam-cartridges' folder, where 0.2.0 and older kept this plugin's data (never created here).
function data_dir.legacy_path()
  return config_base() .. "/" .. LEGACY_FOLDER
end

function data_dir.legacy_file(name)
  return data_dir.legacy_path() .. "/" .. name
end

--- Test hook: forget the cached path.
function data_dir._reset()
  cached = nil
end

return data_dir
