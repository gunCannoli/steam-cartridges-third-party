--- ADR-0116: move this plugin's data out of steam-cartridges' folder into its own, once, at backend start.
---
--- Up to 0.2.0 the plugin kept everything in <Steam>/millennium/config/steam-cartridges (the core's folder) and wrote its
--- sign-ins into the core's .env. This runs before any store module reads its files:
---   1. files: auto_added.json, store_copies.json, rockstar_titles.json and third_party_icons/*.json are copied into
---      <Steam>/millennium/config/steam-cartridges-third-party; a file already there is never overwritten (it is newer);
---   2. .env: only this plugin's keys (xbox_*, gog_*, ubisoft_*, exophase_*) are copied into the plugin's own .env (keys it
---      already has win), read back, and only then removed from the core's .env, line by line: every other line of the
---      core's file (its own keys, comments, quoting) stays byte for byte;
---   3. migrated.json is written last. Without it the next start runs again (each step is safe to repeat), and web_config
---      keeps reading the core's .env for this plugin's keys, so nobody is signed out by a half-done move.
--- The old JSON copies stay where they were (steam-cartridges never reads them). third_party_icons/<appid>.png files are not
--- copied: a 2026-11-19 build wrote them and the next one the same day stopped reading them (b4503fe, db32f2d). One [migrate] log line: counts and
--- booleans only, never a key name's value or a path.

local M = {}

M.FILES = { "auto_added.json", "store_copies.json", "rockstar_titles.json" }
M.ICON_DIR = "third_party_icons"
M.MARKER = "migrated.json"
--- The .env keys that belong to this plugin (lower case; web_config lower-cases every key). steam-cartridges has none of these.
M.KEY_PREFIXES = { "xbox_", "gog_", "ubisoft_", "exophase_", "ea_" } -- ea_: the retired EA sign-in left ea_expired

M.deps = {
  read = nil,    -- fun(path) -> string|nil         ; nil = utils.read_file
  write = nil,   -- fun(path, text) -> ok, err       ; nil = utils.write_file
  exists = nil,  -- fun(path) -> bool                ; nil = fs.is_file
  is_dir = nil,  -- fun(path) -> bool                ; nil = fs.is_directory
  mkdirs = nil,  -- fun(path)                        ; nil = fs.create_directories
  list = nil,    -- fun(dir) -> { { name, is_file } } ; nil = fs.list
  rename = nil,  -- fun(from, to) -> bool            ; nil = os.rename
  remove = nil,  -- fun(path)                        ; nil = os.remove
  now = nil,     -- fun() -> unix seconds            ; nil = os.time
  log = nil,     -- fun(line)                        ; nil = logger:info
}

local function dd() return require("data_dir") end
local function read(p) return (M.deps.read or require("utils").read_file)(p) end
local function write(p, t) return (M.deps.write or require("utils").write_file)(p, t) end
local function exists(p)
  if M.deps.exists then return M.deps.exists(p) end
  local ok, r = pcall(function() return require("fs").is_file(p) end)
  return ok and r == true
end
local function is_dir(p)
  if M.deps.is_dir then return M.deps.is_dir(p) end
  local ok, r = pcall(function() return require("fs").is_directory(p) end)
  return ok and r == true
end
local function mkdirs(p)
  if M.deps.mkdirs then return M.deps.mkdirs(p) end
  pcall(function() require("fs").create_directories(p) end)
end
local function list(dir)
  if M.deps.list then return M.deps.list(dir) end
  local ok, r = pcall(function() return require("fs").list(dir) end)
  return ok and type(r) == "table" and r or {}
end
local function say(line)
  if M.deps.log then return M.deps.log(line) end
  pcall(function() require("logger"):info(line) end)
end

--- Is this .env key one of this plugin's? (pure)
function M.is_own_key(key)
  local k = tostring(key or ""):lower()
  for _, p in ipairs(M.KEY_PREFIXES) do
    if k:sub(1, #p) == p then return true end
  end
  return false
end

--- A .env line's key, as web_config reads it (lower case), or nil for a comment or a blank line (pure).
local function line_key(line)
  local k = tostring(line or ""):match("^%s*([%w_]+)%s*=")
  return k and k:lower() or nil
end

--- `text` split into { own = { [key] = value }, kept = { lines that are not this plugin's } } (pure). Values are read the
--- way web_config reads them (quotes and spaces dropped), so the copy is what the plugin already saw.
function M.split_env(text)
  local own, kept = {}, {}
  for line in (tostring(text or "") .. "\n"):gmatch("(.-)\r?\n") do
    local k = line_key(line)
    if k and M.is_own_key(k) then
      local v = line:match("^%s*[%w_]+%s*=%s*(.-)%s*$") or ""
      v = v:gsub("^[\"']", ""):gsub("[\"']$", ""):gsub("%s", "")
      if v ~= "" then own[k] = v end
    else
      kept[#kept + 1] = line
    end
  end
  -- the split adds one empty line at the end for the last newline: drop it so the file keeps its length
  if kept[#kept] == "" then kept[#kept] = nil end
  return { own = own, kept = kept }
end

--- Write `text` to `path` through a temporary file, so a failed write never leaves half a file. ok, err.
local function write_atomic(path, text)
  local tmp = path .. ".tmp"
  local ok, err = write(tmp, text)
  if not ok then return false, err end
  local ren = M.deps.rename or os.rename
  local rem = M.deps.remove or os.remove
  pcall(rem, path)
  if ren(tmp, path) then return true end
  local ok2, err2 = write(path, text)
  pcall(rem, tmp)
  return ok2 and true or false, err2
end

local function count(t) local n = 0 for _ in pairs(t) do n = n + 1 end return n end

--- Has the move run to the end on this PC? (web_config's fallback reads the core's .env until it has)
function M.done()
  return exists(dd().file(M.MARKER))
end

--- Run once. Returns { ran, ok, files, icons, env_keys, core_env_cleaned }.
function M.run()
  local out = { ran = false, ok = true, files = 0, icons = 0, env_keys = 0, core_env_cleaned = false }
  if M.done() then
    say("[migrate] own data folder: in use (moved earlier)")
    return out
  end
  out.ran = true
  local new_dir, old_dir = dd().path(), dd().legacy_path()
  mkdirs(new_dir)
  if not is_dir(old_dir) then
    -- a new install: nothing to move
    write(dd().file(M.MARKER), '{"version":1,"from":"none"}')
    say("[migrate] own data folder: nothing to move (new install) ok=true")
    return out
  end
  -- 1. files (a newer copy in the new folder wins)
  for _, name in ipairs(M.FILES) do
    local from, to = old_dir .. "/" .. name, new_dir .. "/" .. name
    if exists(from) and not exists(to) then
      local text = read(from)
      if text and write_atomic(to, text) then out.files = out.files + 1 else out.ok = false end
    end
  end
  local old_icons, new_icons = old_dir .. "/" .. M.ICON_DIR, new_dir .. "/" .. M.ICON_DIR
  if is_dir(old_icons) then
    mkdirs(new_icons)
    for _, e in ipairs(list(old_icons)) do
      local name = type(e) == "table" and e.name or nil
      if name and e.is_file ~= false and name:match("%.json$") and not exists(new_icons .. "/" .. name) then
        local text = read(old_icons .. "/" .. name)
        if text and write(new_icons .. "/" .. name, text) then out.icons = out.icons + 1 else out.ok = false end
      end
    end
  end
  -- 2. the sign-ins: copy, read back, then take them out of the core's .env
  local old_env_path, new_env_path = old_dir .. "/.env", new_dir .. "/.env"
  local old_text = exists(old_env_path) and read(old_env_path) or nil
  if old_text then
    local old = M.split_env(old_text)
    if count(old.own) > 0 then
      local mine = M.split_env(exists(new_env_path) and read(new_env_path) or "")
      local merged = {}
      for k, v in pairs(old.own) do merged[k] = v end
      for k, v in pairs(mine.own) do merged[k] = v end -- the plugin's own folder wins
      local lines = {}
      for _, l in ipairs(mine.kept) do if l ~= "" then lines[#lines + 1] = l end end
      local keys = {}
      for k in pairs(merged) do keys[#keys + 1] = k end
      table.sort(keys)
      for _, k in ipairs(keys) do lines[#lines + 1] = k .. "=" .. merged[k] end
      local ok_new = write_atomic(new_env_path, table.concat(lines, "\n") .. "\n")
      local back = ok_new and M.split_env(read(new_env_path) or "").own or {}
      local verified = ok_new
      for k, v in pairs(old.own) do
        if back[k] == nil or (mine.own[k] == nil and back[k] ~= v) then verified = false end
      end
      out.env_keys = count(old.own)
      if verified then
        local nl = old_text:find("\r\n", 1, true) and "\r\n" or "\n" -- the core's file keeps its own line ending
        local rest = table.concat(old.kept, nl)
        if rest ~= "" and old_text:sub(-1) == "\n" then rest = rest .. nl end
        out.core_env_cleaned = write_atomic(old_env_path, rest) == true
        if not out.core_env_cleaned then out.ok = false end
      else
        out.ok = false
      end
    end
  end
  -- 3. done: the marker last
  if out.ok then
    write(dd().file(M.MARKER), string.format('{"version":1,"from":"steam-cartridges","at":%d,"files":%d,"icons":%d,"env_keys":%d}',
      (M.deps.now or os.time)(), out.files, out.icons, out.env_keys))
  end
  say(string.format("[migrate] own data folder: files=%d icons=%d sign-in-keys=%d removed-from-steam-cartridges-env=%s ok=%s%s",
    out.files, out.icons, out.env_keys, tostring(out.core_env_cleaned), tostring(out.ok),
    out.ok and "" or " (runs again next start; sign-ins still read from the old place)"))
  return out
end

return M
