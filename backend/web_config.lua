local fs = require("fs")
local utils = require("utils")
local logger = require("logger")
local data_dir = require("data_dir")

local config = {}

local cached_key = nil

--- Read key from file if it exists
local function read_key_file(path)
  if not fs.is_file(path) then return nil end
  local content = utils.read_file(path)
  if not content then return nil end
  local key = content:gsub("%s", "")
  if #key > 0 then return key end
  return nil
end

local cached_env = nil

--- Parse .env file for all key=value pairs
local function parse_env_all(path)
  if not fs.is_file(path) then return nil end
  local content = utils.read_file(path)
  if not content then return nil end
  local map = {}
  for line in content:gmatch("[^\r\n]+") do
    local k, v = line:match("^%s*([%w_]+)%s*=%s*(.-)%s*$")
    if k and v then
      local val = v:gsub("^[\"']", ""):gsub("[\"']$", ""):gsub("%s", "")
      map[k:lower()] = val
    end
  end
  return map
end

-- LEGACY, removed in P4 (ADR-0011): the cwd-relative search the old artwork
-- plugin used. Still read after the data folder so nothing breaks before
-- migrate.run() has copied the credentials across.
config.legacy_env_candidates = {
  ".env",
  "../.env",
  "../../.env",
  "../../../.env",
}

--- First legacy .env that parses to a non-empty map (used by migrate too).
---@return table|nil
function config.find_legacy_env()
  for _, path in ipairs(config.legacy_env_candidates) do
    local m = parse_env_all(path)
    if m and next(m) then return m end
  end
  return nil
end

--- Read the legacy cwd-relative sgdb_key.txt (used by migrate).
---@return string|nil
function config.find_legacy_key()
  return read_key_file("sgdb_key.txt")
end

local function get_env_map()
  if cached_env then return cached_env end
  local legacy = config.find_legacy_env() or {}
  local stored = parse_env_all(data_dir.file(".env")) or {}
  local merged = {}
  for k, v in pairs(legacy) do merged[k] = v end
  -- ADR-0116: until the move to the plugin's own folder has finished, this plugin's sign-ins are still read from
  -- steam-cartridges' .env (its own keys only), so a move that failed half-way signs nobody out
  local ok_m, migrate = pcall(require, "migrate_data")
  if ok_m and not migrate.done() then
    for k, v in pairs(parse_env_all(data_dir.legacy_file(".env")) or {}) do
      if migrate.is_own_key(k) then merged[k] = v end
    end
  end
  for k, v in pairs(stored) do merged[k] = v end
  if next(merged) then
    cached_env = merged
    return merged
  end
  return {}
end

--- Test hook: drop cached credentials.
function config._reset()
  cached_key = nil
  cached_env = nil
end

--- Resolve SteamGridDB API key from sgdb_key.txt or .env
---@return string|nil key
function config.get_api_key()
  if cached_key then return cached_key end

  local key = read_key_file(data_dir.file("sgdb_key.txt"))
  if not key then key = read_key_file("sgdb_key.txt") end -- LEGACY, removed in P4
  if key then
    cached_key = key
    return key
  end

  local env_map = get_env_map()
  local k = env_map["steamgriddb_api"]
  if k and #k > 0 then
    cached_key = k
    return k
  end

  return nil
end

--- Resolve Twitch Client ID & Secret for IGDB API
---@return table|nil { client_id = string, client_secret = string }
function config.get_twitch_credentials()
  local env_map = get_env_map()
  local id = env_map["twitch_client_id"]
  local sec = env_map["twitch_client_secret"]
  if id and #id > 0 and sec and #sec > 0 then
    return { client_id = id, client_secret = sec }
  end
  return nil
end

--- Resolve RetroAchievements credentials from .env if provided
---@return table|nil { token = string, api_key = string, username = string|nil }
function config.get_retroachievements_credentials()
  local env_map = get_env_map()
  local api = env_map["retroachievements_api"] or env_map["ra_api_key"] or env_map["ra_key"]
  local user = env_map["retroachievements_user"] or env_map["ra_username"] or env_map["ra_user"]
  if not user or #user == 0 then
    user = env_map["xbox_gamertag"]
  end
  if api and #api > 0 then
    return { token = api, api_key = api, username = (user and #user > 0) and user or nil }
  end
  return nil
end


--- Resolve ScreenScraper credentials from .env if provided
---@return table|nil { user = string, pass = string, dev_user = string, dev_pw = string }
function config.get_screenscraper_credentials()
  local env_map = get_env_map()
  local u = env_map["screenscraper_user"] or env_map["screenscraper_dev_user"]
  local p = env_map["screenscraper_pass"] or env_map["screenscraper_dev_pw"]
  if (u and #u > 0) or (p and #p > 0) then
    return {
      user = u or "",
      pass = p or "",
      dev_user = env_map["screenscraper_dev_user"] or "",
      dev_pw = env_map["screenscraper_dev_pw"] or "",
    }
  end
  return nil
end

--- The Xbox account (ADR-0056): the Microsoft refresh token and whose it is, or nil when signed out. Written by
--- xbox_live.lua through save_credentials (keys xbox_refresh_token, xbox_xuid, xbox_gamertag); never logged.
---@return table|nil { refresh_token = string, xuid = string, gamertag = string }
function config.get_xbox_account()
  local env_map = get_env_map()
  local token = env_map["xbox_refresh_token"]
  if token and #token > 0 then
    return { refresh_token = token, xuid = env_map["xbox_xuid"] or "", gamertag = env_map["xbox_gamertag"] or "" }
  end
  return nil
end

--- One stored value of the data folder's .env (the GOG and Ubisoft sessions: refresh / remember-me tickets), or nil.
--- Never logged.
function config.get_value(key)
  local v = get_env_map()[tostring(key):lower()]
  if v and #v > 0 then return v end
  return nil
end

--- Save key-value pairs into the plugin's own .env (data_dir, ADR-0116: no longer steam-cartridges' file)
function config.save_credentials(map)
  if type(map) ~= "table" then return false end
  local env_path = data_dir.file(".env")
  local current = parse_env_all(env_path) or {}
  for k, v in pairs(map) do
    local key = tostring(k):lower():gsub("%s", "")
    local val = tostring(v or ""):gsub("^%s+", ""):gsub("%s+$", "")
    if #val > 0 then
      current[key] = val
    else
      current[key] = nil
    end
  end
  local lines = {}
  for k, v in pairs(current) do
    table.insert(lines, k .. "=" .. v)
  end
  table.sort(lines)
  local ok = utils.write_file(env_path, table.concat(lines, "\n") .. "\n")
  -- Drop the cache instead of setting it to `current`: `current` is the data folder's .env alone, and the next read
  -- must merge the legacy .env again (it may hold the only ScreenScraper account, so GetStatus said none after a save).
  cached_env = nil
  cached_key = nil -- the SteamGridDB key may have changed (re-read on next use)
  return ok ~= false
end

--- Set or update the API key locally
---@param new_key string
---@return boolean success
function config.set_api_key(new_key)
  local k = tostring(new_key or ""):gsub("%s", "")
  if k == "" then
    cached_key = nil
    local key_path = data_dir.file("sgdb_key.txt")
    if fs.is_file(key_path) then
      fs.remove(key_path)
    end
    logger:info("SteamGridDB API key cleared.")
    return true
  end

  local ok, err = utils.write_file(data_dir.file("sgdb_key.txt"), k)
  if ok then
    cached_key = k
    logger:info("SteamGridDB API key saved to the data folder.")
    return true
  else
    logger:warn("Could not save sgdb_key.txt: " .. tostring(err))
    return false
  end
end

return config

