/**
 * lua-vm-loader.js — Lua VM embedding for Eaglercraft 26.2.
 *
 * Loads an Emscripten-compiled Lua VM (bin/lua.js + bin/lua.wasm),
 * bridges Lua globals <-> JavaScript, and runs queued .lua mod scripts.
 *
 * Compile the VM with (requires Emscripten SDK):
 *
 *   emcc \
 *     src/lapi.c src/lcode.c src/lctype.c src/ldebug.c src/ldo.c src/ldump.c \
 *     src/lfunc.c src/lgc.c src/llex.c src/lmem.c src/lobject.c src/lopcodes.c \
 *     src/lparser.c src/lstate.c src/lstring.c src/lstrlib.c src/ltable.c \
 *     src/ltablib.c src/ltm.c src/lundump.c src/lvm.c src/lzio.c \
 *     src/auxlib.c src/lbaselib.c src/lcorolib.c src/ldblib.c src/liolib.c \
 *     src/lmathlib.c src/loslib.c src/lstrlib.c src/ltablib.c src/lutf8lib.c \
 *     -s WASM=1 \
 *     -s EXPORTED_FUNCTIONS="['_luaL_newstate','_luaL_loadstring','_lua_pcall',\
 *       '_lua_tostring','_lua_tolstring','_lua_getglobal','_lua_setglobal',\
 *       '_lua_pushnumber','_lua_pushstring','_lua_call','_lua_pop',\
 *       '_lua_gettop','_lua_isstring','_lua_isnumber','_lua_tonumber',\
 *       '_lua_pushnil','_lua_next','_lua_rawgeti','_lua_rawseti',\
 *       '_lua_createtable','_lua_setfield','_lua_getfield']" \
 *     -s EXPORTED_RUNTIME_METHODS="['ccall','cwrap','UTF8ToString',\
 *       'stringToUTF8','lengthBytesUTF8','_free','malloc','UTF8ArrayToString']" \
 *     -s ALLOW_MEMORY_GROWTH=1 \
 *     -o split/bin/lua.js
 *
 * This produces bin/lua.js (glue) and bin/lua.wasm (the VM).
 */
(function () {
  "use strict";

  window.eaglerLua = {
    vm: null,            // { state, exec, global, setglobal, call, callJSON }
    loaded: false,
    queue: [],           // { id, code } waiting for VM
    mods: Object.create(null),
    api: window.eaglerLuaApi || Object.create(null),
    tickThrottle: 4,     -- run Lua onTick every N frames (4 = 15 FPS on 60Hz)
    tickCounter: 0,
  };

  // ── Helpers for Emscripten heap strings ──────────────────────────────

  function pushString(Module, str) {
    var len = Module.lengthBytesUTF8(str) + 1;
    var ptr = Module._malloc(len);
    Module.stringToUTF8(str, ptr, len);
    return ptr;
  }

  function popString(Module, ptr) {
    var result = Module.UTF8ToString(ptr);
    Module._free(ptr);
    return result;
  }

  // ── Create the Lua VM bridge over an Emscripten Module ───────────────

  function createLuaVM(Module) {
    var state = Module._luaL_newstate();

    function exec(code) {
      var ptr = pushString(Module, code);
      var err = Module._luaL_loadstring(state, ptr);
      Module._free(ptr);
      if (err !== 0) throw new Error("Lua load error");

      var pcallErr = Module._lua_pcall(state, 0, 0, 0);
      if (pcallErr !== 0) {
        var errMsg = popString(Module, Module._lua_tostring(state, -1));
        Module._lua_pop(state, 1);
        throw new Error("Lua runtime error: " + errMsg);
      }
    }

    function global(name) {
      Module._lua_getglobal(state, name);
      var top = Module._lua_gettop(state);
      var value;
      if (Module._lua_isstring(state, top)) {
        value = popString(Module, Module._lua_tolstring(state, top, 0));
      } else if (Module._lua_isnumber(state, top)) {
        value = Module._lua_tonumber_wrapper(state, top);
      } else if (Module._lua_isnil_wrapper(state, top)) {
        value = null;
      } else if (Module._lua_istable_wrapper(state, top)) {
        value = readLuaTable(Module, state, top);
      }
      Module._lua_settop(state, -2);
      return value;
    }

    function setglobal(name, value) {
      if (typeof value === "string") {
        var ptr = pushString(Module, value);
        Module._lua_pushstring(state, ptr);
        Module._free(ptr);
      } else if (typeof value === "number") {
        Module._lua_pushnumber(state, value);
      } else if (value === null) {
        Module._lua_pushnil(state);
      } else if (typeof value === "object" && value !== null) {
        pushLuaTable(Module, state, value);
      } else {
        Module._lua_pushnil(state);
      }
      Module._lua_setglobal(state, name);
    }

    function call(name) {
      var args = Array.prototype.slice.call(arguments, 1);
      Module._lua_getglobal(state, name);
      for (var i = 0; i < args.length; i++) {
        var arg = args[i];
        if (typeof arg === "string") {
          var ptr = pushString(Module, arg);
          Module._lua_pushstring(state, ptr);
          Module._free(ptr);
        } else if (typeof arg === "number") {
          Module._lua_pushnumber(state, arg);
        } else if (arg === null) {
          Module._lua_pushnil(state);
        } else if (typeof arg === "object" && arg !== null) {
          pushLuaTable(Module, state, arg);
        } else {
          Module._lua_pushnil(state);
        }
      }
      var err = Module._lua_pcall_wrapper(state, args.length, 0, 0);
      if (err !== 0) {
        var errMsg = popString(Module, Module._lua_tostring_wrapper(state, -1));
        Module._lua_settop(state, -2);
        throw new Error("Lua call error: " + errMsg);
      }
    }

    // ── JSON bridge: call a Lua global with JSON args, get JSON result ─

    function callJSON(name, argsJson) {
      var args = argsJson ? JSON.parse(argsJson) : [];
      call.apply(null, [name].concat(args));
      // After call, check stack for a return value (top of stack)
      var top = Module._lua_gettop(state);
      if (top > 0) {
        var raw = popString(Module, Module._lua_tolstring(state, -1));
        Module._lua_pop(state, 1);
        try {
          return JSON.parse(raw);
        } catch (e) {
          return raw;
        }
      }
      return null;
    }

    function setglobalJSON(name, jsonStr) {
      try {
        var value = JSON.parse(jsonStr);
      } catch (e) {
        var value = jsonStr;
      }
      setglobal(name, value);
    }

    function globalJSON(name) {
      var value = global(name);
      return value !== null && typeof value === "object"
        ? JSON.stringify(value)
        : String(value !== null ? value : "");
    }

    return {
      state: state,
      exec: exec,
      global: global,
      setglobal: setglobal,
      call: call,
      callJSON: callJSON,
      setglobalJSON: setglobalJSON,
      globalJSON: globalJSON,
    };
  }

  // ── Lua table <-> JS object helpers ─────────────────────────────────

  function readLuaTable(Module, state, index) {
    var result = {};
    // index may be negative; make it absolute
    if (index < 0) index = Module._lua_gettop(state) + index + 1;
    Module._lua_pushnil(state);  // first key
    while (Module._lua_next(state, index) !== 0) {
      // key at -2, value at -1
      var key;
      if (Module._lua_isstring(state, -2)) {
        key = popString(Module, Module._lua_tolstring(state, -2, 0));
      } else if (Module._lua_isnumber(state, -2)) {
        key = Module._lua_tonumber(state, -2);
      } else {
        key = String(Module._lua_tonumber(state, -2));
      }
      var val;
      if (Module._lua_isstring(state, -1)) {
        val = popString(Module, Module._lua_tolstring(state, -1, 0));
      } else if (Module._lua_isnumber(state, -1)) {
        val = Module._lua_tonumber(state, -1);
      } else if (Module._lua_isnil(state, -1)) {
        val = null;
      } else {
        val = null;
      }
      result[key] = val;
      Module._lua_pop(state, 1);  // pop value, keep key for next iteration
    }
    return result;
  }

  function pushLuaTable(Module, state, obj) {
    Module._lua_createtable(state, 0, 0);
    for (var key in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
      var val = obj[key];
      var kPtr = pushString(Module, String(key));
      Module._lua_pushstring(state, kPtr);
      Module._free(kPtr);
      if (typeof val === "string") {
        var vPtr = pushString(Module, val);
        Module._lua_pushstring(state, vPtr);
        Module._free(vPtr);
      } else if (typeof val === "number") {
        Module._lua_pushnumber(state, val);
      } else if (val === null) {
        Module._lua_pushnil(state);
      } else {
        Module._lua_pushnil(state);
      }
      Module._lua_setfield(state, -3, String(key));
    }
  }

  // ── Load the Emscripten Lua module ──────────────────────────────────

  function loadLuaVM() {
    var script = document.createElement("script");
    script.src = "bin/lua.js";
    script.onerror = function () {
      console.warn("[Lua VM] bin/lua.js not found — Lua mods will not run. " +
        "Compile Lua to Wasm with Emscripten and place it in bin/.");
      // Still allow manual setVM injection
      window.eaglerLua.loaded = false;
    };
    document.head.appendChild(script);

    return new Promise(function (resolve, reject) {
      script.onload = function () {
        var check = setInterval(function () {
          if (window.Module && typeof window.Module._luaL_newstate === "function") {
            clearInterval(check);
            try {
              window.eaglerLua.setVM(createLuaVM(window.Module));
              console.log("[Lua VM] Emscripten Lua VM ready");
              resolve();
            } catch (e) {
              console.error("[Lua VM] Failed to create VM:", e);
              reject(e);
            }
          }
        }, 25);

        // Timeout after 10 seconds
        setTimeout(function () {
          clearInterval(check);
          if (!window.eaglerLua.loaded) {
            console.warn("[Lua VM] Module not ready after 10s — mods queued");
            resolve();
          }
        }, 10000);
      };
    });
  }

  // ── Script queueing & running ───────────────────────────────────────

  function loadScript(id, code) {
    if (!window.eaglerLua.enabled) return;  -- mods disabled for performance
    if (window.eaglerLua.vm && window.eaglerLua.loaded) {
      runScript(id, code);
    } else {
      window.eaglerLua.queue.push({ id: id, code: code });
      console.log("[Lua VM] Queued mod '" + id + "' (VM not ready)");
    }
  }
  window.eaglerLua.loadScript = loadScript;

  function runScript(id, code) {
    try {
      window.eaglerLua.vm.exec(code);
      window.eaglerLua.mods[id] = { loaded: true, code: code };
      console.log("[Lua VM] Loaded mod:", id);

      var onLoad = window.eaglerLua.vm.global("onLoad");
      if (typeof onLoad === "function") {
        window.eaglerLua.vm.call("onLoad");
      }
    } catch (e) {
      console.error("[Lua VM] Error loading mod '" + id + "':", e);
    }
  }

  function callHook(name) {
    if (!window.eaglerLua.vm || !window.eaglerLua.loaded || !window.eaglerLua.enabled) return;
    -- Throttle onTick to reduce main-thread load
    if (name === "onTick") {
      window.eaglerLua.tickCounter = (window.eaglerLua.tickCounter + 1) % window.eaglerLua.tickThrottle;
      if (window.eaglerLua.tickCounter !== 0) return;
    }
    var fn = window.eaglerLua.vm.global(name);
    if (typeof fn === "function") {
      try { window.eaglerLua.vm.call(name); } catch (e) {
        console.error("[Lua VM] Hook '" + name + "' error:", e);
      }
    }
  }
  window.eaglerLua.callHook = callHook;

  function flushQueue() {
    var q = window.eaglerLua.queue;
    window.eaglerLua.queue = [];
    for (var i = 0; i < q.length; i++) {
      runScript(q[i].id, q[i].code);
    }
  }
  window.eaglerLua.flushQueue = flushQueue;

  // ── Allow manual VM injection (for testing or alternate VMs) ─────────

  window.eaglerLua.setVM = function (vm) {
    window.eaglerLua.vm = vm;
    window.eaglerLua.loaded = true;
    flushQueue();
  };

  // ── Start loading the VM ────────────────────────────────────────────

  loadLuaVM();

})();
