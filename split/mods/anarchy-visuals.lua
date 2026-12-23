-- name: Anarchy Visuals + ESP
-- version: 1.3.0

local guiPos = storage.guiPos or { x = 30, y = 30 }
storage.states = storage.states or {}

local dragging = false
local dragOffsetX, dragOffsetY = 0, 0

local modules = {
    { key = "arrayList",     label = "Active ArrayList",     default = true },
    { key = "playerEsp",     label = "Player ESP + Box",     default = true },
    { key = "tracers",       label = "Player Tracers",       default = true },
    { key = "storageEsp",    label = "Chest/Shulker ESP",    default = false },
    { key = "coordsHud",     label = "Coords + Nether",      default = true },
    { key = "armorTotem",    label = "Armor & Totems",       default = true },
    { key = "targetHud",     label = "Target Info HUD",      default = true },
    { key = "lowHealthWarn", label = "Low Health Alert",     default = true },
    { key = "rainbowTheme",  label = "Rainbow RGB Mode",     default = false }
}

for _, m in ipairs(modules) do
    if storage.states[m.key] == nil then
        storage.states[m.key] = m.default
    end
end

local function isEnabled(key)
    return storage.states[key] == true
end

local function getAccentColor(offset)
    if not isEnabled("rainbowTheme") then
        return "#FF55FF"
    end
    local hue = ((timer.time() * 0.35) + (offset or 0)) % 1.0
    return util.hsv(hue, 0.8, 1.0)
end

local function drawBoxOutline(ctx, x, y, w, h, color)
    ctx:rect(x, y, w, 1, color)
    ctx:rect(x, y + h - 1, w, 1, color)
    ctx:rect(x, y, 1, h, color)
    ctx:rect(x + w - 1, y, 1, h, color)
end

local function drawLine(ctx, x1, y1, x2, y2, color)
    local dx, dy = x2 - x1, y2 - y1
    local steps = math.max(math.abs(dx), math.abs(dy))
    if steps < 1 then return end
    local stepSize = math.max(1, math.floor(steps / 80))
    for i = 0, steps, stepSize do
        local t = i / steps
        ctx:rect(x1 + dx * t, y1 + dy * t, 1.5, 1.5, color)
    end
end

local cachedStorage = {}
local lastScan = 0
local lastPlayerPos = {x = 0, y = 0, z = 0}

local function scanStorageBlocks()
    local now = timer.time()
    if now - lastScan < 2.0 then return end
    lastScan = now

    local px, py, pz = player.blockPos()
    -- Only rescan if player moved significantly (>4 blocks)
    if math.abs(px - lastPlayerPos.x) < 4 and math.abs(py - lastPlayerPos.y) < 4 and math.abs(pz - lastPlayerPos.z) < 4 then
        return
    end
    lastPlayerPos.x, lastPlayerPos.y, lastPlayerPos.z = px, py, pz

    cachedStorage = {}
    local r = 10  -- reduced from 16 for fewer block checks
    for x = px - r, px + r do
        for y = math.max(-64, py - r), math.min(320, py + r) do
            for z = pz - r, pz + r do
                local id = world.block(x, y, z)
                if id then
                    if id:find("chest") or id:find("shulker_box") or id:find("barrel") then
                        local col = id:find("ender") and "#AA00FF" or (id:find("shulker") and "#FF55FF" or "#FFAA00")
                        table.insert(cachedStorage, { x = x + 0.5, y = y + 0.5, z = z + 0.5, color = col })
                    end
                end
            end
        end
    end
end

local winW = 156
local headerH = 16
local rowH = 16

-- 1. Draggable ClickGUI Screen (Press M to open)
local menu = ui.screen({
    title = "",
    pause = false,
    render = function(screen, ctx, mouseX, mouseY, delta)
        if dragging and not mouse.isDown(0) then
            dragging = false
            storage.guiPos = guiPos
            mod.save()
        end

        local totalH = headerH + (#modules * rowH)
        if dragging then
            guiPos.x = math.max(0, math.min(ctx.width - winW, mouseX - dragOffsetX))
            guiPos.y = math.max(0, math.min(ctx.height - totalH, mouseY - dragOffsetY))
        end

        local x, y = guiPos.x, guiPos.y
        local accent = getAccentColor(0)

        ctx:rect(x - 1, y - 1, winW + 2, totalH + 2, accent)
        ctx:rect(x, y, winW, totalH, "#D8101015")
        ctx:rect(x, y, winW, headerH, "#FF1E0A24")
        ctx:text("Anarchy Visuals [Drag]", x + 5, y + 4, accent)
        ctx:text("X", x + winW - 11, y + 4, "#FF5555")

        for i, modItem in ipairs(modules) do
            local rowY = y + headerH + (i - 1) * rowH
            local hovered = mouseX >= x and mouseX <= x + winW and mouseY >= rowY and mouseY < rowY + rowH
            local active = isEnabled(modItem.key)

            if active then
                ctx:rect(x, rowY, winW, rowH, hovered and "#55FFFFFF" or "#35FFFFFF")
                ctx:text(modItem.label, x + 6, rowY + 4, "#FFFFFF")
                ctx:text("ON", x + winW - 18, rowY + 4, "#55FF55")
            else
                if hovered then
                    ctx:rect(x, rowY, winW, rowH, "#25FFFFFF")
                end
                ctx:text(modItem.label, x + 6, rowY + 4, "#999999")
                ctx:text("OFF", x + winW - 22, rowY + 4, "#FF5555")
            end
        end
    end,

    onClick = function(screen, mouseX, mouseY, button)
        if button ~= 0 then return end
        local x, y = guiPos.x, guiPos.y

        if mouseX >= x + winW - 15 and mouseX <= x + winW and mouseY >= y and mouseY <= y + headerH then
            screen:close()
            return true
        end

        if mouseX >= x and mouseX <= x + winW and mouseY >= y and mouseY <= y + headerH then
            dragging = true
            dragOffsetX = mouseX - x
            dragOffsetY = mouseY - y
            return true
        end

        for i, modItem in ipairs(modules) do
            local rowY = y + headerH + (i - 1) * rowH
            if mouseX >= x and mouseX <= x + winW and mouseY >= rowY and mouseY < rowY + rowH then
                storage.states[modItem.key] = not isEnabled(modItem.key)
                mod.save()
                return true
            end
        end
    end,

    onClose = function()
        dragging = false
        storage.guiPos = guiPos
        mod.save()
    end
})

-- 2. Main HUD + 3D Projected ESP & Tracers Loop
hud.add("anarchy_hud", function(ctx)
    if not player.exists() then return end

    -- A. Player ESP Boxes, Nametags & Tracers
    if isEnabled("playerEsp") or isEnabled("tracers") then
        local entities = world.entities(64) or {}
        local centerX, centerY = ctx.width / 2, ctx.height / 2

        for _, ent in ipairs(entities) do
            if ent.isPlayer then
                local footX, footY = camera.project(ent.x, ent.y, ent.z)
                local headX, headY = camera.project(ent.x, ent.y + 1.9, ent.z)

                if footX and headX then
                    local boxH = math.abs(footY - headY)
                    local boxW = boxH * 0.55
                    local left = headX - (boxW / 2)
                    local top = headY
                    local espColor = getAccentColor(0.2)

                    if isEnabled("playerEsp") then
                        drawBoxOutline(ctx, left, top, boxW, boxH, espColor)

                        local tag = string.format("%s [%.0fm]", ent.name or "Player", ent.distance or 0)
                        if ent.health then
                            tag = string.format("%s %.0fHP", tag, ent.health)
                        end
                        local tw = ctx:textWidth(tag)
                        ctx:rect(headX - (tw / 2) - 2, top - 11, tw + 4, 10, "#90000000")
                        ctx:text(tag, headX - (tw / 2), top - 10, "#FFFFFF")
                    end

                    if isEnabled("tracers") then
                        drawLine(ctx, centerX, centerY, footX, footY, espColor)
                    end
                end
            end
        end
    end

    -- B. Storage ESP (Chests, Ender Chests, Shulker Boxes)
    if isEnabled("storageEsp") then
        scanStorageBlocks()
        for _, blk in ipairs(cachedStorage) do
            local sx, sy = camera.project(blk.x, blk.y, blk.z)
            if sx then
                drawBoxOutline(ctx, sx - 5, sy - 5, 10, 10, blk.color)
            end
        end
    end

    -- C. Top-Right ArrayList
    if isEnabled("arrayList") then
        local activeList = {}
        for _, m in ipairs(modules) do
            if isEnabled(m.key) and m.key ~= "arrayList" then
                table.insert(activeList, m.label)
            end
        end
        table.sort(activeList, function(a, b) return ctx:textWidth(a) > ctx:textWidth(b) end)

        for i, label in ipairs(activeList) do
            local w = ctx:textWidth(label)
            local x = ctx.width - w - 6
            local y = 4 + (i - 1) * 12
            local color = getAccentColor(i * 0.08)

            ctx:rect(x - 3, y - 1, w + 7, 11, "#90000000")
            ctx:rect(ctx.width - 2, y - 1, 2, 11, color)
            ctx:text(label, x, y, color)
        end
    end

    -- D. Top-Left Coords + Nether Ratio
    if isEnabled("coordsHud") then
        local x, y, z = player.blockPos()
        local dim = tostring(player.dimension() or "")
        local altCoords = dim:find("nether")
            and string.format("Overworld: %d, %d", x * 8, z * 8)
            or string.format("Nether: %d, %d", math.floor(x / 8), math.floor(z / 8))

        local line1 = string.format("XYZ: %d, %d, %d [%s]", x, y, z, player.facing())
        local w = math.max(ctx:textWidth(line1), ctx:textWidth(altCoords))

        ctx:rect(4, 4, w + 8, 25, "#80000000")
        ctx:text(line1, 8, 7, "#55FFFF")
        ctx:text(altCoords, 8, 18, "#AAAAAA")
    end

    -- E. Armor Durability & Totem Counter
    if isEnabled("armorTotem") then
        local inv = player.inventory() or {}
        local totems = 0
        local armorSlots = { [40] = "Helm", [39] = "Chest", [38] = "Legs", [37] = "Boots" }
        local armorLines = {}

        for _, item in ipairs(inv) do
            if item.id == "minecraft:totem_of_undying" then
                totems = totems + (item.count or 1)
            elseif armorSlots[item.slot] and item.maxDamage and item.maxDamage > 0 then
                local pct = math.floor(((item.maxDamage - (item.damage or 0)) / item.maxDamage) * 100)
                table.insert(armorLines, { slot = item.slot, name = armorSlots[item.slot], pct = pct })
            end
        end

        table.sort(armorLines, function(a, b) return a.slot > b.slot end)

        local yStart = ctx.height - 22 - (#armorLines * 11)
        ctx:rect(ctx.width - 76, yStart - 3, 72, (#armorLines + 1) * 11 + 5, "#80000000")
        ctx:text("Totems: " .. totems, ctx.width - 72, yStart, (totems == 0) and "#FF5555" or "#FFFF55")
        for i, a in ipairs(armorLines) do
            local col = a.pct <= 25 and "#FF5555" or (a.pct <= 50 and "#FFAA00" or "#55FF55")
            ctx:text(string.format("%s: %d%%", a.name, a.pct), ctx.width - 72, yStart + i * 11, col)
        end
    end

    -- F. Center Target Info
    if isEnabled("targetHud") then
        local target = player.lookingAt()
        if target and target.name then
            local text = tostring(target.name)
            if target.health then
                text = string.format("%s | %.1f HP (%.1fm)", text, target.health, target.distance or 0)
            end
            local w = ctx:textWidth(text)
            local cx = (ctx.width - w) / 2
            local cy = (ctx.height / 2) + 15
            ctx:rect(cx - 4, cy - 2, w + 8, 12, "#95000000")
            ctx:text(text, cx, cy, "#FF5555")
        end
    end

    -- G. Low Health Alert
    if isEnabled("lowHealthWarn") then
        local hp = player.health() or 20
        if hp <= 6 then
            local warn = string.format("LOW HEALTH (%.1f HP) - POP TOTEM!", hp)
            local w = ctx:textWidth(warn)
            ctx:rect((ctx.width - w) / 2 - 6, 36, w + 12, 14, "#B0AA0000")
            ctx:text(warn, (ctx.width - w) / 2, 39, "#FFFFFF")
        end
    end
end)

-- 3. Open ClickGUI with M
keys.bind({
    id = "open_anarchy_gui",
    label = "Open Anarchy Visuals",
    default = "m",
    onPress = function()
        ui.open(menu)
    end
})

mod.info({
    id = "anarchy-visuals",
    name = "Anarchy Visuals + ESP",
    version = "1.3.0",
    description = "ClickGUI menu, player ESP, tracers, chest/shulker ESP, arrayList, coords, armor/totems, target HUD, low health alert",
    author = "You"
})
