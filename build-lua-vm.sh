#!/bin/bash
# build-lua-vm.sh — Compile Lua to Wasm for Eaglercraft 26.2 mod support
#
# Prerequisites: none (installs emsdk automatically)
# Run: bash build-lua-vm.sh
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EMSCRIPTEN_DIR="$HOME/emsdk"
LUA_VERSION="5.4.7"

echo "=== Step 1: Install Emscripten SDK ==="
if [ ! -d "$EMSCRIPTEN_DIR" ]; then
  git clone https://github.com/emscripten-core/emsdk.git "$EMSCRIPTEN_DIR"
fi
cd "$EMSCRIPTEN_DIR"
./emsdk install latest
./emsdk activate latest
source ./emsdk_env.sh

echo "=== Step 2: Download Lua source ==="
cd "$SCRIPT_DIR"
if [ ! -d "lua-src" ]; then
  curl -L "https://www.lua.org/ftp/lua-$LUA_VERSION.tar.gz" -o lua-src.tar.gz
  tar -xzf lua-src.tar.gz
  mv "lua-$LUA_VERSION" lua-src
  rm lua-src.tar.gz
fi

echo "=== Step 3: Compile Lua to Wasm ==="
cd lua-src
emcc \
  src/lapi.c src/lcode.c src/lctype.c src/ldebug.c src/ldo.c src/ldump.c \
  src/lfunc.c src/lgc.c src/llex.c src/lmem.c src/lobject.c src/lopcodes.c \
  src/lparser.c src/lstate.c src/lstring.c src/lstrlib.c src/ltable.c \
  src/ltablib.c src/ltm.c src/lundump.c src/lvm.c src/lzio.c \
  src/auxlib.c src/lbaselib.c src/lcorolib.c src/ldblib.c src/liolib.c \
  src/lmathlib.c src/loslib.c src/lstrlib.c src/ltablib.c src/lutf8lib.c \
  -s WASM=1 \
  -s EXPORTED_FUNCTIONS="['_luaL_newstate','_luaL_loadstring','_lua_pcall',\
  '_lua_tostring','_lua_tolstring','_lua_getglobal','_lua_setglobal',\
  '_lua_pushnumber','_lua_pushstring','_lua_call','_lua_pop',\
  '_lua_gettop','_lua_isstring','_lua_isnumber','_lua_tonumber',\
  '_lua_pushnil','_lua_next','_lua_rawgeti','_lua_rawseti',\
  '_lua_createtable','_lua_setfield','_lua_getfield']" \
  -s EXPORTED_RUNTIME_METHODS="['ccall','cwrap','UTF8ToString',\
  'stringToUTF8','lengthBytesUTF8','_free','malloc','UTF8ArrayToString']" \
  -s ALLOW_MEMORY_GROWTH=1 \
  -o "$SCRIPT_DIR/split/bin/lua.js"

echo "=== Step 4: Verify ==="
cd "$SCRIPT_DIR"
ls -lh split/bin/lua.js split/bin/lua.wasm
echo ""
echo "Done! Commit and push:"
echo "  git add split/bin/lua.js split/bin/lua.wasm"
echo "  git commit -m \"Add compiled Lua VM for mod support\""
echo "  git push"
