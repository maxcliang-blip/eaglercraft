// Wrapper functions for Lua 5.4 API that are macros in the headers.
// These provide real exported symbols for the JS bridge to call.
#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"

int lua_pcall_wrapper(lua_State *L, int nargs, int nresults, int errfunc) {
    return lua_pcallk(L, nargs, nresults, errfunc, 0, NULL);
}

const char* lua_tostring_wrapper(lua_State *L, int index) {
    return lua_tolstring(L, index, NULL);
}

void lua_call_wrapper(lua_State *L, int nargs, int nresults) {
    lua_callk(L, nargs, nresults, 0, NULL);
}

lua_Number lua_tonumber_wrapper(lua_State *L, int index) {
    return lua_tonumberx(L, index, NULL);
}

int lua_isnil_wrapper(lua_State *L, int index) {
    return lua_isnil(L, index);
}

int lua_istable_wrapper(lua_State *L, int index) {
    return lua_istable(L, index);
}
