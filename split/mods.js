/**
 * mods.js — Mod loading infrastructure for Eaglercraft 26.2.
 *
 * Supports both JS mods and Lua mods.
 *   - JS mods: loaded via the existing api bridge
 *   - Lua mods: fetched from /mods/*.lua and run through the Lua VM loader
 *
 * Include this in index.html after payload-loader.js, and include
 * lua-vm-loader.js and game-api.js after this file.
 */
(function () {
  "use strict";

  window.eaglerMods = {
    mods: Object.create(null),
    enabled: Object.create(null),
    api: Object.create(null),
  };

  // ── Game API exposed to JS mods ───────────────────────────────────────

  var api = window.eaglerMods.api;

  api.chat = function (message) {
    if (typeof window.game !== "undefined" && window.game.chat) {
      window.game.chat(message);
    } else if (typeof window.__eaglerChat === "function") {
      window.__eaglerChat(message);
    } else {
      console.log("[Mod] Chat: " + message);
    }
  };

  api.player = Object.create(null);
  api.player.getName = function () {
    if (window.__eaglerPlayer && window.__eaglerPlayer.name) {
      return window.__eaglerPlayer.name;
    }
    return "Player";
  };

  api.getMods = function () {
    var list = [];
    for (var id in window.eaglerMods.mods) {
      list.push(window.eaglerMods.mods[id]);
    }
    return list;
  };

  // ── Event hooks (JS mods) ─────────────────────────────────────────────

  var hooks = Object.create(null);

  function registerHook(name, fn) {
    if (!hooks[name]) hooks[name] = [];
    hooks[name].push(fn);
  }

  function fireHook(name) {
    var fns = hooks[name];
    if (!fns) return;
    var args = Array.prototype.slice.call(arguments, 1);
    for (var i = 0; i < fns.length; i++) {
      try { fns[i].apply(null, args); } catch (e) {
        console.error("[Mod] Hook error in " + name + ":", e);
      }
    }
  }

  window.eaglerMods.registerHook = registerHook;
  window.eaglerMods.fireHook = fireHook;

  api.onLoad = function (fn) { registerHook("onLoad", fn); };
  api.onTick = function (fn) { registerHook("onTick", fn); };
  api.onChatMessage = function (fn) { registerHook("onChatMessage", fn); };
  api.onPlayerJoin = function (fn) { registerHook("onPlayerJoin", fn); };
  api.onPlayerLeave = function (fn) { registerHook("onPlayerLeave", fn); };
  api.onBlockBreak = function (fn) { registerHook("onBlockBreak", fn); };
  api.onBlockPlace = function (fn) { registerHook("onBlockPlace", fn); };

  // ── Load mod manifest ──────────────────────────────────────────────────

  async function loadMods() {
    try {
      var resp = await fetch("./mods/mods.json");
      if (!resp.ok) {
        console.log("[Mods] No mods.json found, skipping mod load.");
        return;
      }
      var manifest = await resp.json();
      if (!manifest || !Array.isArray(manifest.mods)) return;

      for (var i = 0; i < manifest.mods.length; i++) {
        var m = manifest.mods[i];
        if (m.enabled !== false) {
          window.eaglerMods.mods[m.id] = m;
          window.eaglerMods.enabled[m.id] = true;
          console.log("[Mods] Registered mod: " + m.name + " v" + m.version + " (" + m.file + ") [" + m.type + "]");

          if (m.type === "lua" && m.file) {
            // Fetch and queue the Lua script
            (function (mod) {
              fetch("/mods/" + mod.file).then(function (r) {
                if (!r.ok) throw new Error("HTTP " + r.status);
                return r.text();
              }).then(function (code) {
                if (window.eaglerLua) {
                  window.eaglerLua.loadScript(mod.id, code);
                } else {
                  console.error("[Mods] Lua VM loader not available for mod: " + mod.id);
                }
              }).catch(function (e) {
                console.error("[Mods] Failed to load Lua mod '" + mod.id + "':", e);
              });
            })(m);
          }
        }
      }

      // Fire onLoad hooks for all enabled mods
      fireHook("onLoad");
    } catch (e) {
      console.error("[Mods] Failed to load mods:", e);
    }
  }

  loadMods();

})();
