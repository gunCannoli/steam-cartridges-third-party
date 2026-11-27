--- The methods the frontend can call.
---
--- Millennium's RPC channel passes strings, so every method takes a JSON
--- payload and returns JSON.
---
--- Deliberately small. The app detail page used to be built here - GetActivity
--- assembled screenshots, recordings and a session-scoped summary, and
--- GetAsset/GetAssets shipped images across as base64 because
--- steamloopback.host would not serve our paths.
---
--- None of that is needed any more: Steam already indexes a non-Steam game's
--- captures and serves them over that origin itself, so the frontend reads
--- them from Steam's own APIs (ADR-0022). What remains is the library grid,
--- which needs capture timestamps Steam genuinely does not hold.

local json   = require("json")
local logger = require("logger")

local RPC = {}

--- Robust payload decoder handling raw JSON, tables, and nested Millennium { payload = "..." }
local function decode_payload(payload_json)
  if type(payload_json) == "table" then
    if type(payload_json.payload) == "string" then
      local ok, inner = pcall(json.decode, payload_json.payload)
      if ok and type(inner) == "table" then return inner end
    end
    return payload_json
  end
  local ok, req = pcall(json.decode, payload_json or "{}")
  if not ok or type(req) ~= "table" then return {} end
  if type(req.payload) == "string" then
    local ok_inner, inner = pcall(json.decode, req.payload)
    if ok_inner and type(inner) == "table" then return inner end
  end
  return req
end

local signed_seen, error_seen, error_count = {}, {}, 0

--- CEF and some Millennium builds hand an appid over as a signed int32; every store is keyed unsigned (guardrail 6).
--- One line per method per session says which calls still arrive signed.
local function normalise_appids(data, name)
  for _, key in ipairs({ "appid", "shortcut_appid" }) do
    local n = tonumber(data[key])
    if n and n < 0 and n >= -0x80000000 then
      data[key] = n + 0x100000000
      signed_seen[name] = (signed_seen[name] or 0) + 1
      if signed_seen[name] == 1 then logger:info("[rpc] " .. name .. ": " .. key .. " arrived signed, turned unsigned") end
    end
  end
  return data
end

--- A handler that answers { error = "..." } did not throw, so nothing logged it: a failing call looked like "no result".
--- One line per method and message per session (the first 40), never the payload; paths are taken out.
local function note_error_answer(name, result)
  if type(result) ~= "table" or type(result.error) ~= "string" then return end
  local text = require("tp_log").scrub(result.error:sub(1, 160))
  local key = name .. "|" .. text:sub(1, 80)
  if error_seen[key] or error_count >= 40 then return end
  error_seen[key] = true
  error_count = error_count + 1
  logger:info("[rpc] " .. name .. " answered an error: " .. text)
end

--- Wrap a handler so it decodes/encodes JSON and never throws across the
--- boundary.
---
--- Returning a bare nil crashes Millennium (it tries to parse the result as an
--- integer), so a nil result must become the string 'null'.
---@param name string
---@param func fun(data: table): any
---@return fun(payload: string): string
local function method(name, func)
  return function(payload)
    if jit and jit.off then jit.off() end
    local data = normalise_appids(decode_payload(payload) or {}, name)

    local success, result = pcall(func, data)
    if not success then
      logger:error("RPC " .. name .. " failed: " .. require("tp_log").scrub(tostring(result)))
      return json.encode({ error = tostring(result) })
    end
    note_error_answer(name, result)

    if result == nil then return "null" end
    return json.encode(result)
  end
end

--- Exported so other RPC modules share one wrapper.
RPC.method = method

return RPC
