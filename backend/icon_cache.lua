--- Achievement icons this plugin fixed (cropped to Steam's square) and the ones it checked and found square, per shortcut:
--- <data folder>/third_party_icons/ach_<appid>.json, { [https url] = "ok" | "x" | "data:image/jpeg;base64,..." }. The frontend asks
--- before downloading an image, so each icon is fetched once, ever (a push every start would otherwise fetch them all again).

local json = require("json")

local M = {}

M.MAX_ENTRIES = 600
M.MAX_VALUE = 40000 -- a 128 px JPEG is about 6 KB of base64; anything bigger is not ours

M.deps = { dir = nil } -- fun() -> folder ; nil = the data folder's third_party_icons

local function dir()
  if M.deps.dir then return M.deps.dir() end
  local d = require("data_dir").path() .. "/third_party_icons"
  pcall(function() local fs = require("fs") if not fs.is_directory(d) then fs.create_directories(d) end end)
  return d
end

local function file(appid) return dir() .. "/ach_" .. math.floor(tonumber(appid) or 0) .. ".json" end

--- An entry the cache may hold (pure).
function M.valid(url, value)
  if type(url) ~= "string" or not url:match("^https://") or #url > 600 then return false end
  if value == "ok" or value == "x" then return true end -- "x" (0.3.0): could not be read, never downloaded again
  return type(value) == "string" and #value <= M.MAX_VALUE and value:match("^data:image/jpeg;base64,[%w%+/=]+$") ~= nil
end

function M.get(appid)
  local f = io.open(file(appid), "rb")
  if not f then return {} end
  local text = f:read("*a")
  f:close()
  if not text or not text:find("^%s*{") then return {} end
  local ok, t = pcall(json.decode, text)
  return ok and type(t) == "table" and t or {}
end

--- Merge entries into the file; returns how many were kept.
function M.put(appid, entries)
  local have = M.get(appid)
  local n = 0
  for _ in pairs(have) do n = n + 1 end
  local added = 0
  for url, value in pairs(type(entries) == "table" and entries or {}) do
    if M.valid(url, value) and (have[url] ~= nil or n < M.MAX_ENTRIES) then
      if have[url] == nil then n = n + 1 end
      have[url] = value
      added = added + 1
    end
  end
  if added > 0 then
    local f = io.open(file(appid), "wb")
    if not f then return 0 end
    f:write(json.encode(have))
    f:close()
  end
  return added
end

return M
