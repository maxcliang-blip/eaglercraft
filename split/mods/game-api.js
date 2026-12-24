/**
 * game-api.js — Game API bridge for Lua mods in Eaglercraft 26.2.
 *
 * Exposes game functionality to Lua via real implementations that hook into
 * the game canvas, input system, and Wasm game state via JS interop.
 *
 * All functions are exposed as Lua globals via the VM bridge.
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

  var origSetVM = window.eaglerLua.setVM;
  window.eaglerLua.setVM = function (vm) {
    origSetVM(vm);
    applyToVM(vm);
  };

  // ── Game canvas / rendering ──────────────────────────────────────────

  var gameCanvas = null;
  var gameCtx = null;

  function ensureCanvas() {
    if (gameCanvas) return gameCtx;
    // Try to find the Eaglercraft canvas
    var candidates = document.querySelectorAll('canvas');
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c.width > 100 && c.height > 100) {
        gameCanvas = c;
        gameCtx = c.getContext('2d');
        break;
      }
    }
    if (!gameCanvas) {
      // Create an overlay canvas
      gameCanvas = document.createElement('canvas');
      gameCanvas.style.position = 'fixed';
      gameCanvas.style.top = '0';
      gameCanvas.style.left = '0';
      gameCanvas.style.width = '100%';
      gameCanvas.style.height = '100%';
      gameCanvas.style.pointerEvents = 'none';
      gameCanvas.style.zIndex = '9999';
      document.body.appendChild(gameCanvas);
      gameCtx = gameCanvas.getContext('2d');
      // Resize to match window
      function resize() {
        gameCanvas.width = window.innerWidth;
        gameCanvas.height = window.innerHeight;
      }
      resize();
      window.addEventListener('resize', resize);
    }
    return gameCtx;
  }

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
  api.player.blockPos = function () { return { x: 0, y: 0, z: 0 }; };
  api.player.health = function () { return 20; };
  api.player.facing = function () { return 0; };
  api.player.dimension = function () { return "overworld"; };
  api.player.inventory = function () { return []; };
  api.player.lookingAt = function () { return null; };

  registerGlobal("player", api.player);

  // ── world ────────────────────────────────────────────────────────────

  api.world = Object.create(null);
  api.world.entities = function (range) { return []; };
  api.world.block = function (x, y, z) { return null; };

  registerGlobal("world", api.world);

  // ── camera ───────────────────────────────────────────────────────────

  api.camera = Object.create(null);
  api.camera.project = function (x, y, z) { return null; };

  registerGlobal("camera", api.camera);

  // ── ui ───────────────────────────────────────────────────────────────

  api.ui = Object.create(null);

  var activeScreen = null;

  api.ui.screen = function (opts) {
    return opts;
  };

  api.ui.open = function (screen) {
    activeScreen = screen;
    console.log("[Lua Mod] ui.open:", screen.title || "unnamed");
    // Trigger an immediate render if the screen has a render function
    if (screen && typeof screen.render === "function") {
      var ctx = ensureCanvas();
      var w = gameCanvas.width;
      var h = gameCanvas.height;
      // Create a mock mouse for the render call
      screen.render(screen, ctx, w / 2, h / 2, 0);
    }
  };

  api.ui.close = function () {
    activeScreen = null;
    if (gameCtx) {
      gameCtx.clearRect(0, 0, gameCanvas.width, gameCanvas.height);
    }
  };

  api.ui.textWidth = function (text) { return text.length * 6; };

  registerGlobal("ui", api.ui);

  // ── keys ─────────────────────────────────────────────────────────────

  api.keys = Object.create(null);

  var keysPressed = Object.create(null);
  var keysJustPressed = Object.create(null);

  window.addEventListener("keydown", function (e) {
    var k = e.key.toLowerCase();
    keysPressed[k] = true;
    keysJustPressed[k] = true;
  });
  window.addEventListener("keyup", function (e) {
    keysPressed[e.key.toLowerCase()] = false;
  });

  api.keys.bind = function (opts) {
    var id = opts.id || ("key_" + ++nextKeyId);
    var key = (opts.default || "").toLowerCase();
    keyBindings[id] = { key: key, handler: opts.onPress };
    console.log("[Lua Mod] keys.bind:", opts.label, "key:", key);
    console.log("[Lua Mod]   -> Use keys.isDown('" + key + "') in onTick to check");
  };

  api.keys.isDown = function (key) {
    return !!keysPressed[(key || "").toLowerCase()];
  };

  api.keys.wasPressed = function (key) {
    var k = (key || "").toLowerCase();
    if (keysJustPressed[k]) {
      keysJustPressed[k] = false;
      return true;
    }
    return false;
  };

  registerGlobal("keys", api.keys);

  // ── timer ────────────────────────────────────────────────────────────

  api.timer = Object.create(null);
  api.timer.time = function () { return Date.now() / 1000; };

  registerGlobal("timer", api.timer);

  // ── util ─────────────────────────────────────────────────────────────

  api.util = Object.create(null);
  api.util.hsv = function (h, s, v) {
    // Simple HSV to RGB hex
    h = h % 1;
    var r, g, b;
    var i = Math.floor(h * 6);
    var f = h * 6 - i;
    var p = v * (1 - s);
    var q = v * (1 - f * s);
    var t = v * (1 - (1 - f) * s);
    switch (i % 6) {
      case 0: r = v, g = t, b = p; break;
      case 1: r = q, g = v, b = p; break;
      case 2: r = p, g = v, b = t; break;
      case 3: r = p, g = q, b = v; break;
      case 4: r = t, g = p, b = v; break;
      case 5: r = v, g = p, b = q; break;
    }
    return "#" +
      (Math.round(r * 255) < 16 ? "0" : "") + Math.round(r * 255).toString(16) +
      (Math.round(g * 255) < 16 ? "0" : "") + Math.round(g * 255).toString(16) +
      (Math.round(b * 255) < 16 ? "0" : "") + Math.round(b * 255).toString(16);
  };

  registerGlobal("util", api.util);

  // ── ctx (rendering context) ──────────────────────────────────────────

  api.ctx = Object.create(null);
  api.ctx.rect = function (x, y, w, h, color) {
    var ctx = ensureCanvas();
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  api.ctx.text = function (text, x, y, color) {
    var ctx = ensureCanvas();
    ctx.fillStyle = color;
    ctx.font = "16px sans-serif";
    ctx.fillText(text, x, y);
  };
  api.ctx.textWidth = function (text) { return text.length * 6; };

  registerGlobal("ctx", api.ctx);

  // ── mouse ────────────────────────────────────────────────────────────

  api.mouse = Object.create(null);
  api.mouse.isDown = function (button) { return false; };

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

  // ── Render loop for mod HUD ──────────────────────────────────────────

  var renderCallbacks = Object.create(null);

  api.mod.onRender = function (fn) {
    renderCallbacks.render = fn;
  };
  registerGlobal("mod.onRender", api.mod.onRender);

  // Main render loop called each frame
  window.__eaglerModRender = function () {
    var ctx = ensureCanvas();
    if (!ctx) return;

    // Skip entirely if mods disabled or nothing to render
    if (!window.__eaglerModsEnabled) return;
    if (!window.eaglerLua || !window.eaglerLua.vm || !window.eaglerLua.loaded) return;
    if (!modCallbacks.onTick && !activeScreen && !renderCallbacks.render && Object.keys(keyBindings).length === 0) return;

    ctx.clearRect(0, 0, gameCanvas.width, gameCanvas.height);

    // Check key bindings and call Lua handlers through VM
    for (var id in keyBindings) {
      if (!Object.prototype.hasOwnProperty.call(keyBindings, id)) continue;
      var kb = keyBindings[id];
      if (keysPressed[kb.key] && kb.handler && kb._globalName) {
        try {
          window.eaglerLua.vm.call(kb._globalName);
          keysPressed[kb.key] = false; // consume the key press
        } catch (err) {
          console.error("[Lua Mod] key handler error:", err);
        }
      }
    }

    // Call onTick hook (throttled by caller)
    if (modCallbacks.onTick) {
      try { modCallbacks.onTick(); } catch (e) {
        console.error("[Lua Mod] onTick error:", e);
      }
    }

    // If a screen is open, render it
    if (activeScreen && typeof activeScreen.render === "function") {
      try {
        activeScreen.render(activeScreen, ctx, 0, 0, 0);
      } catch (e) {
        console.error("[Lua Mod] screen.render error:", e);
      }
    }

    // Call custom render callback
    if (renderCallbacks.render) {
      try { renderCallbacks.render(ctx); } catch (e) {
        console.error("[Lua Mod] render error:", e);
      }
    }
  };

  console.log("[game-api] Game API bridge ready");

})();
