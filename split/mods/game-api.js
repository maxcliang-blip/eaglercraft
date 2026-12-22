/**
 * game-api.js — Game API bridge for Lua mods in Eaglercraft 26.2.
 *
 * Exposes game functionality to Lua via a JSON bridge:
 *   - eagler_api.call("method.name", [arg1, arg2]) -> result
 *   - eagler_api.get("path.to.value") -> value
 *   - eagler_api.set("path.to.value", value)
 *
 * All functions are registered as Lua globals once the VM is ready.
 * JS-side hooks (onTick, onChatMessage, etc.) are forwarded to Lua.
 */
(function () {
  "use strict";

  window.eaglerLuaApi = Object.create(null);
  var api = window.eaglerLuaApi;

  // ── Pending registrations (applied when VM is ready) ─────────────────

  var pendingGlobals = Object.create(null);
  var pendingFunctions = Object.create(null);

  function registerGlobal(name, value) {
    pendingGlobals[name] = value;
    if (window.eaglerLua && window.eaglerLua.vm && window.eaglerLua.loaded) {
      window.eaglerLua.vm.setglobal(name, value);
    }
  }

  function registerFunction(name, fn) {
    pendingFunctions[name] = fn;
    if (window.eaglerLua && window.eaglerLua.vm && window.eaglerLua.loaded) {
      window.eaglerLua.vm.setglobal(name, fn);
    }
  }

  // ── Apply all pending registrations to the VM ────────────────────────

  function applyToVM(vm) {
    for (var name in pendingGlobals) {
      if (Object.prototype.hasOwnProperty.call(pendingGlobals, name)) {
        vm.setglobal(name, pendingGlobals[name]);
      }
    }
    for (var name in pendingFunctions) {
      if (Object.prototype.hasOwnProperty.call(pendingFunctions, name)) {
        vm.setglobal(name, pendingFunctions[name]);
      }
    }
  }

  // Hook into VM readiness
  var origSetVM = window.eaglerLua.setVM;
  window.eaglerLua.setVM = function (vm) {
    origSetVM(vm);
    applyToVM(vm);
  };

  // ── eagler_api JSON bridge (Lua calls this via vm.callJSON / vm.globalJSON) ─

  api.eagler_api = Object.create(null);

  api.eagler_api.call = function (method, argsJson) {
    var args = argsJson ? JSON.parse(argsJson) : [];
    // Dispatch to registered handlers
    var handler = pendingFunctions[method] ||
                  pendingFunctions[method.split(".")[0]];
    if (handler && typeof handler === "function") {
      try {
        var result = handler.apply(null, args);
        return JSON.stringify(result);
      } catch (e) {
        return JSON.stringify({ error: String(e) });
      }
    }
    return JSON.stringify({ error: "no handler for " + method });
  };

  api.eagler_api.get = function (pathJson) {
    var path = JSON.parse(pathJson);
    var parts = path.split(".");
    var obj = window;
    for (var i = 0; i < parts.length; i++) {
      obj = obj[parts[i]];
      if (obj === undefined) return JSON.stringify({ error: "path not found: " + path });
    }
    return JSON.stringify(obj);
  };

  api.eagler_api.set = function (pathJson, valueJson) {
    var path = JSON.parse(pathJson);
    var value = JSON.parse(valueJson);
    var parts = path.split(".");
    var obj = window;
    for (var i = 0; i < parts.length - 1; i++) {
      obj = obj[parts[i]];
      if (obj === undefined) return JSON.stringify({ error: "path not found: " + path });
    }
    obj[parts[parts.length - 1]] = value;
    return JSON.stringify({ ok: true });
  };

  // ── Register eagler_api as a Lua global table ────────────────────────

  registerGlobal("eagler_api", api.eagler_api);

  // ── mod ──────────────────────────────────────────────────────────────

  api.mod = Object.create(null);
  api.mod._meta = null;

  api.mod.info = function (info) {
    api.mod._meta = info;
    console.log("[Lua Mod] " + (info.name || info.id) + " v" + (info.version || "?"));
  };

  var modCallbacks = Object.create(null);
  api.mod.onLoad = function (fn) { modCallbacks.onLoad = fn; };
  api.mod.onTick = function (fn) { modCallbacks.onTick = fn; };
  api.mod.onChatMessage = function (fn) { modCallbacks.onChatMessage = fn; };
  api.mod.onPlayerJoin = function (fn) { modCallbacks.onPlayerJoin = fn; };
  api.mod.onPlayerLeave = function (fn) { modCallbacks.onPlayerLeave = fn; };
  api.mod.onBlockBreak = function (fn) { modCallbacks.onBlockBreak = fn; };
  api.mod.onBlockPlace = function (fn) { modCallbacks.onBlockPlace = fn; };

  api.mod.save = function () {
    if (typeof window.eaglerMods !== "undefined" && window.eaglerMods.fireHook) {
      window.eaglerMods.fireHook("modSave", api.mod._meta);
    }
  };

  registerGlobal("mod", api.mod);

  // ── storage (localStorage-backed) ────────────────────────────────────

  api.storage = Object.create(null);
  api.storage.get = function (key) {
    try { return JSON.parse(localStorage.getItem("eagler_mod_" + key)); }
    catch (e) { return localStorage.getItem("eagler_mod_" + key); }
  };
  api.storage.set = function (key, value) {
    localStorage.setItem("eagler_mod_" + key,
      typeof value === "string" ? value : JSON.stringify(value));
  };
  api.storage.remove = function (key) {
    localStorage.removeItem("eagler_mod_" + key);
  };

  registerGlobal("storage", api.storage);

  // ── player ───────────────────────────────────────────────────────────

  api.player = Object.create(null);
  api.player.exists = function () {
    return typeof window.__eaglerPlayer !== "undefined" && window.__eaglerPlayer !== null;
  };
  api.player.blockPos = function () { return { x: 0, y: 0, z: 0 }; };          // STUB
  api.player.health = function () { return 20; };                               // STUB
  api.player.facing = function () { return 0; };                                // STUB
  api.player.dimension = function () { return "overworld"; };                   // STUB
  api.player.inventory = function () { return []; };                            // STUB
  api.player.lookingAt = function () { return null; };                          // STUB

  registerGlobal("player", api.player);

  // ── world ────────────────────────────────────────────────────────────

  api.world = Object.create(null);
  api.world.entities = function (range) { return []; };                         // STUB
  api.world.block = function (x, y, z) { return null; };                        // STUB

  registerGlobal("world", api.world);

  // ── camera ───────────────────────────────────────────────────────────

  api.camera = Object.create(null);
  api.camera.project = function (x, y, z) { return null; };                     // STUB

  registerGlobal("camera", api.camera);

  // ── ui ───────────────────────────────────────────────────────────────

  api.ui = Object.create(null);
  api.ui.screen = function (opts) { return opts; };                             // STUB
  api.ui.open = function (screen) {                                             // STUB
    console.log("[Lua Mod] ui.open(screen)");
  };
  api.ui.textWidth = function (text) { return text.length * 6; };               // STUB

  registerGlobal("ui", api.ui);

  // ── keys ─────────────────────────────────────────────────────────────

  api.keys = Object.create(null);
  api.keys.bind = function (opts) {                                             // STUB
    console.log("[Lua Mod] keys.bind " + (opts.label || opts.id));
  };

  registerGlobal("keys", api.keys);

  // ── timer ────────────────────────────────────────────────────────────

  api.timer = Object.create(null);
  api.timer.time = function () { return Date.now() / 1000; };

  registerGlobal("timer", api.timer);

  // ── util ─────────────────────────────────────────────────────────────

  api.util = Object.create(null);
  api.util.hsv = function (h, s, v) { return "#FFFFFF"; };                      // STUB

  registerGlobal("util", api.util);

  // ── ctx (rendering context) ──────────────────────────────────────────

  api.ctx = Object.create(null);
  api.ctx.rect = function (x, y, w, h, color) {                                 // STUB
    console.log("[Lua Mod] ctx:rect", x, y, w, h, color);
  };
  api.ctx.text = function (text, x, y, color) {                                 // STUB
    console.log("[Lua Mod] ctx:text", text, x, y, color);
  };
  api.ctx.textWidth = function (text) { return text.length * 6; };              // STUB

  registerGlobal("ctx", api.ctx);

  // ── mouse ────────────────────────────────────────────────────────────

  api.mouse = Object.create(null);
  api.mouse.isDown = function (button) { return false; };                       // STUB

  registerGlobal("mouse", api.mouse);

  // ── game ─────────────────────────────────────────────────────────────

  api.game = Object.create(null);
  api.game.chat = function (message) {
    if (typeof window.game !== "undefined" && window.game.chat) {
      window.game.chat(message);
    } else if (typeof window.__eaglerChat === "function") {
      window.__eaglerChat(message);
    } else {
      console.log("[Lua Mod] Chat: " + message);
    }
  };

  registerGlobal("game", api.game);

  // ── Forward JS hooks to Lua ──────────────────────────────────────────

  window.eaglerMods.registerHook("onTick", function () {
    if (window.eaglerLua && window.eaglerLua.vm && window.eaglerLua.loaded) {
      window.eaglerLua.callHook("onTick");
    }
  });

  window.eaglerMods.registerHook("onLoad", function () {
    if (window.eaglerLua && window.eaglerLua.vm && window.eaglerLua.loaded) {
      window.eaglerLua.callHook("onLoad");
    }
  });

  window.eaglerMods.registerHook("onChatMessage", function (player, message) {
    if (window.eaglerLua && window.eaglerLua.vm && window.eaglerLua.loaded) {
      var fn = window.eaglerLua.vm.global("onChatMessage");
      if (typeof fn === "function") {
        try { window.eaglerLua.vm.call("onChatMessage", player, message); } catch (e) {
          console.error("[Lua VM] onChatMessage error:", e);
        }
      }
    }
  });

  console.log("[game-api] Game API bridge ready — waiting for Lua VM");

})();
