// Eaglercraft 26.2 — Example Lua Mod
// Place this file in split/mods/ and it will appear in the Mods menu.

mod.info({
    id = "example",
    name = "Example Mod",
    version = "1.0.0",
    description = "A simple example mod written in Lua for Eaglercraft 26.2",
    author = "You"
});

mod.onLoad(function()
    print("[Example Mod] Loaded!");
    game.chat("§aExample mod loaded!");
end);

mod.onTick(function()
    -- Example: run code every tick
end);

mod.onChatMessage(function(player, message)
    if message == "/hello" then
        game.chat("§eHello, " .. player.name .. "!");
        return true; -- cancel the original message
    end
end);

print("[Example Mod] Registered.");
