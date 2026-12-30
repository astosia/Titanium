///////modifies the behaviour of the clay settings page
// Titanium's settings page: the shared framework from Tangent, with Titanium's own parts marked
// FACE:  below. Clay serialises this whole function into the page, so it can't require() anything:
// the themes and the preview's fonts come from themes.js and preview_fonts.json through index.js.
//
// What the framework does:
//   - a live preview pinned to the top of the page (position: sticky), tap or the corner icon to
//     switch it between 60% and full size (remembered), errors drawn on the preview itself
//   - tabs under the pinned preview, one group of settings at a time (remembered)
//   - landscape: the preview moves to a column on the left, the tabs stay pinned beside it
//   - "Preview watch model" (PreviewPlatformOverride) for when the watch isn't known
//   - a guard against web views "restoring" stale control values when the page reopens
//   - Android sliders that don't move when a scroll starts on them
//   - colour helpers: sunlight-corrected palette, Clay colour parsing, preset loading and
//     "My previous custom colours"
// Everything else (what the preview draws, show/hide rules) stays the face's own.

module.exports = function(minified) {
    var config = this;
    var $ = minified.$;
    var HTML = minified.HTML;

    // FACE: a short id for this face's own page storage (preview size, last tab)
    var FACE_ID = "titanium";

    // =================================================================
    // Settings helpers
    // =================================================================
    var inputOf = function(item) { return item && item.$manipulatorTarget && item.$manipulatorTarget[0]; };
    var setVisible = function(item, visible) {
        if (!item) return;
        if (visible) item.show(); else item.hide();
    };
    var getVal = function(key, fallback) {
        var item = config.getItemByMessageKey(key);
        if (!item) return fallback;
        var v = item.get();
        return (v === undefined || v === null || v === '') ? fallback : v;
    };
    var getIntVal = function(key, fallback) {
        var v = parseInt(getVal(key, fallback), 10);
        return isNaN(v) ? fallback : v;
    };
    var getBoolVal = function(key, fallback) {
        var item = config.getItemByMessageKey(key);
        if (!item) return fallback;
        return !!item.get();
    };

    // =================================================================
    // Colours
    // =================================================================
    // Pebble's reflective LCD shows the 64-colour palette more muted than its nominal RGB. This is
    // the sunlight-corrected table (developer.rebble.io's colour picker): raw hex -> as on the watch.
    var SUNLIGHT_CORRECTED = {
        "000000": "000000", "000055": "001E41", "0000AA": "004387", "0000FF": "0068CA", "005500": "2B4A2C",
        "005555": "27514F", "0055AA": "16638D", "0055FF": "007DCE", "00AA00": "5E9860", "00AA55": "5C9B72",
        "00AAAA": "57A5A2", "00AAFF": "4CB4DB", "00FF00": "8EE391", "00FF55": "8EE69E", "00FFAA": "8AEBC0",
        "00FFFF": "84F5F1", "550000": "4A161B", "550055": "482748", "5500AA": "40488A", "5500FF": "2F6BCC",
        "555500": "564E36", "555555": "545454", "5555AA": "4F6790", "5555FF": "4180D0", "55AA00": "759A64",
        "55AA55": "759D76", "55AAAA": "71A6A4", "55AAFF": "69B5DD", "55FF00": "9EE594", "55FF55": "9DE7A0",
        "55FFAA": "9BECC2", "55FFFF": "95F6F2", "AA0000": "99353F", "AA0055": "983E5A", "AA00AA": "955694",
        "AA00FF": "8F74D2", "AA5500": "9D5B4D", "AA5555": "9D6064", "AA55AA": "9A7099", "AA55FF": "9587D5",
        "AAAA00": "AFA072", "AAAA55": "AEA382", "AAAAAA": "ABABAB", "AAAAFF": "A7BAE2", "AAFF00": "C9E89D",
        "AAFF55": "C9EAA7", "AAFFAA": "C7F0C8", "AAFFFF": "C3F9F7", "FF0000": "E35462", "FF0055": "E25874",
        "FF00AA": "E16AA3", "FF00FF": "DE83DC", "FF5500": "E66E6B", "FF5555": "E6727C", "FF55AA": "E37FA7",
        "FF55FF": "E194DF", "FFAA00": "F1AA86", "FFAA55": "F1AD93", "FFAAAA": "EFB5B8", "FFAAFF": "ECC3EB",
        "FFFF00": "FFEEAB", "FFFF55": "FFF1B5", "FFFFAA": "FFF6D3", "FFFFFF": "FFFFFF"
    };
    var applySunlightCorrection = function(hex) {
        if (!hex) return hex;
        var corrected = SUNLIGHT_CORRECTED[String(hex).replace('#', '').toUpperCase()];
        return corrected ? ('#' + corrected) : hex;
    };
    // A Clay colour value (number, "#RRGGBB" or "0xRRGGBB") -> "#RRGGBB", or fallback
    var parseClayColor = function(value, fallback) {
        if (value === undefined || value === null || value === '') return fallback;
        var hex = typeof value === 'number' ? value.toString(16) : String(value).replace(/^#|^0x/i, '');
        while (hex.length < 6) hex = '0' + hex;
        if (hex.length > 6) hex = hex.slice(-6);   // a stray alpha byte
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) return fallback;
        return '#' + hex.toUpperCase();
    };
    var getColourVal = function(key, fallback) { return parseClayColor(getVal(key), fallback); };

    // The preset themes come from the face's src/pkjs/themes.js, the ONE place they're written
    // (references/colour-themes.md): index.js hands it over as Clay's userData,
    //   new Clay(clayConfig, customClay, { autoHandleEvents: false, userData: { themes: require('./themes.js') } })
    // as { colour: [ {id, name, <slot>: "RRGGBB"...} ], bw: [...] }. Never copy colours into this file.
    // PREVIEW_THEMES / PREVIEW_BW_THEMES: id -> theme, colours as "#RRGGBB" ("cu" is Custom).
    var THEMES_FILE = (config.meta && config.meta.userData && config.meta.userData.themes) || { colour: [], bw: [] };
    // FACE (optional, same as index.js's `fallbacks`): a slot a theme may leave out, and the slot
    // it borrows then.
    var THEME_FALLBACKS = { markFill: "bg", window: "bg", windowShadow: "shadow", date: "text" };
    var themeTable = function(list) {
        var out = {};
        (list || []).forEach(function(t) {
            var c = {};
            Object.keys(t).forEach(function(k) { c[k] = /^[0-9a-fA-F]{6}$/.test(String(t[k])) ? "#" + t[k] : t[k]; });
            Object.keys(THEME_FALLBACKS).forEach(function(k) { if (c[k] === undefined) c[k] = c[THEME_FALLBACKS[k]]; });
            out[t.id] = c;
        });
        return out;
    };
    var PREVIEW_THEMES = themeTable(THEMES_FILE.colour);
    var PREVIEW_BW_THEMES = themeTable(THEMES_FILE.bw);
    // white and black: what's drawn straight on a pattern, on the dial and on the bezel (index.js's `replace`)
    var patternColours = function(sets, onTop) {
        var out = {}, set = (THEMES_FILE[sets] || {})[onTop] || {};
        Object.keys(set).forEach(function(k) { out[k] = "#" + set[k]; });
        return out;
    };

    // ---- Custom colours: show only with the custom theme; load a preset into them; remember yours
    // FACE: the custom theme's items, and which theme slot (themes.js) fills each custom picker.
    // (A face with day and night themes, like Phoenix vertical, leaves these empty and has its own
    // loaders and show/hide rule: see colour-themes.md.)
    var THEME_SELECT_KEYS = ["ThemeSelect", "BWThemeSelect"];          // colour watches / B&W watches
    var CUSTOM_COLOUR_IDS = ["CUSTOM_COLOURS_HEADING", "LOAD_PRESET", "BW_LOAD_PRESET"];
    var PRESET_TO_CUSTOM = {
        BackgroundColor1: "bg", BackgroundColor2: "shadow", TextColor2: "ticks", TextColor3: "digits",
        HoursHandColor: "hour", HoursHandBorderColor: "hourEdge", MinutesHandColor: "minute", MinutesHandBorderColor: "minuteEdge",
        SecondsHandColor: "second", HandsCentreColor: "centre", DateColor: "text", BatteryLineColor: "line", BTQTColor: "icons"
    };
    var BW_PRESET_TO_CUSTOM = {
        BWBackgroundColor1: "bg", BWBackgroundColor2: "shadow", BWTextColor3: "marks", BWTextColor1: "fill",
        BWTextColor2: "hand", BWHandsCentreColor: "centre", BWDateColor: "text", BWBTQTColor: "icons"
    };
    var CUSTOM_COLOUR_KEYS = Object.keys(PRESET_TO_CUSTOM).concat(Object.keys(BW_PRESET_TO_CUSTOM));

    var updateCustomColourVisibility = function() {
        var isCustom = THEME_SELECT_KEYS.some(function(key) {
            var item = config.getItemByMessageKey(key);
            return item && item.get() === "cu";
        });
        CUSTOM_COLOUR_IDS.forEach(function(id) { setVisible(config.getItemById(id), isCustom); });
        CUSTOM_COLOUR_KEYS.forEach(function(key) {
            setVisible(config.getItemByMessageKey(key), isCustom);
        });
    };

    // A theme's colours for the custom pickers
    var presetColours = function(themes, map) {
        return function(id) {
            var t = themes[id], out = {};
            if (!t) return null;
            Object.keys(map).forEach(function(k) { out[k] = t[map[k]]; });
            return out;
        };
    };
    var PRESET_LOADERS = [
        { id: "LOAD_PRESET", set: "colour", keys: Object.keys(PRESET_TO_CUSTOM), colours: presetColours(PREVIEW_THEMES, PRESET_TO_CUSTOM) },
        { id: "BW_LOAD_PRESET", set: "bw", keys: Object.keys(BW_PRESET_TO_CUSTOM), colours: presetColours(PREVIEW_BW_THEMES, BW_PRESET_TO_CUSTOM) }
    ];

    // "My previous custom colours": the custom colours as you last set them yourself, kept in the
    // hidden, phone-only CustomColourMemory setting (kept per watch by watch_settings.js), so loading
    // a preset can be undone. Colours set by loading a preset don't count.
    var loadingPreset = false;
    var readColourMemory = function() {
        var item = config.getItemByMessageKey("CustomColourMemory");
        try { return JSON.parse((item && item.get()) || "{}") || {}; } catch (err) { return {}; }
    };
    var rememberCustomColours = function(loader) {
        if (loadingPreset) return;
        var item = config.getItemByMessageKey("CustomColourMemory");
        if (!item) return;
        var memory = readColourMemory(), mine = {};
        loader.keys.forEach(function(k) {
            var it = config.getItemByMessageKey(k);
            if (it) mine[k] = it.get();
        });
        memory[loader.set] = mine;
        item.set(JSON.stringify(memory));
    };
    var loadPreset = function(loader) {
        var pick = config.getItemById(loader.id);
        var choice = pick && pick.get();
        if (!choice) return;
        var values = choice === "mine" ? readColourMemory()[loader.set] : loader.colours(choice);
        if (values) {
            loadingPreset = true;
            try {
                Object.keys(values).forEach(function(k) {
                    var it = config.getItemByMessageKey(k), v = values[k];
                    if (!it || v === undefined || v === null) return;
                    it.set(typeof v === 'number' ? v : parseInt(String(v).replace(/^#|^0x/i, ''), 16));
                });
            } finally {
                loadingPreset = false;
            }
        }
        pick.set("");   // back to "Choose a preset...", ready for another
    };
    var initPresetLoaders = function() {
        var memoryItem = config.getItemByMessageKey("CustomColourMemory");
        if (memoryItem) memoryItem.hide();
        PRESET_LOADERS.forEach(function(loader) {
            var pick = config.getItemById(loader.id);
            if (!pick) return;   // (only one of the two is on any watch's page)
            if (!readColourMemory()[loader.set]) rememberCustomColours(loader);   // last saved = yours
            pick.on('change', function() { loadPreset(loader); });
            loader.keys.forEach(function(k) {
                var it = config.getItemByMessageKey(k);
                if (it) it.on('change', function() { rememberCustomColours(loader); });
            });
        });
    };

    // =================================================================
    // Live preview
    // =================================================================
    // FACE: each watch's screen. geom picks the face's per-platform layout block (UIConfig in C).
    var PREVIEW_SCREENS = {
        aplite:  { w: 144, h: 168, round: false, bw: true,  geom: "bw" },
        basalt:  { w: 144, h: 168, round: false, bw: false, geom: "default" },
        chalk:   { w: 180, h: 180, round: true,  bw: false, geom: "round" },
        diorite: { w: 144, h: 168, round: false, bw: true,  geom: "bw" },
        emery:   { w: 200, h: 228, round: false, bw: false, geom: "emery" },
        flint:   { w: 144, h: 168, round: false, bw: true,  geom: "bw" },
        gabbro:  { w: 260, h: 260, round: true,  bw: false, geom: "gabbro" }
    };
    // The watch the preview shows: "Preview watch model" if set, else the connected watch
    var getPreviewScreen = function() {
        var override = getVal("PreviewPlatformOverride", "auto");
        if (override !== "auto" && PREVIEW_SCREENS[override]) return PREVIEW_SCREENS[override];
        var info = config.meta && config.meta.activeWatchInfo;
        return PREVIEW_SCREENS[info && info.platform] || PREVIEW_SCREENS.basalt;
    };

    // (Titanium's own preview is below the font helpers)

    // FACE (optional, prefer PEBBLE_FONTS below): phone fonts as base64 woff2 subsets.
    // [{ family: "MyFacePreview", b64: "..." }]. Leave empty to use system fonts.
    var PREVIEW_FONTS = [];
    // ---- The watch's own fonts (references/clay-settings-page.md, "Fonts that match the watch"):
    // the face's src/pkjs/preview_fonts.json (made by its tools/preview_fonts.py), handed over by
    // index.js as Clay's userData ({ fonts: require('./preview_fonts.json') }). Bitmap fonts (system
    // Gothic/LECO and the face's own TTF resources) are drawn with pebbleText, fctx fonts with
    // fctxText. Prefer these to PREVIEW_FONTS: a phone font is never quite the watch's.
    var PEBBLE_FONTS = (config.meta && config.meta.userData && config.meta.userData.fonts) || {};
    // the fctx font's accented letters, put together as src/c/accents.c does
    var ACCENTS = (config.meta && config.meta.userData && config.meta.userData.accents) || {};
    Object.keys(ACCENTS).forEach(function(name) {
        var glyphs = (PEBBLE_FONTS[name] || {}).glyphs, set = ACCENTS[name];
        if (glyphs) Object.keys(set.letters).forEach(function(letter) {
            var a = set.letters[letter], base = glyphs[a[0]];   // [plain letter or "", outline, x or width, y]
            glyphs[letter] = base ? { d: base.d, adv: base.adv, mark: { d: set.outlines[a[1]], x: a[2], y: a[3] } } :
                                    { d: set.outlines[a[1]], adv: a[2] };
        });
    });
    // and the weather icons (tools/weather_icons.py)
    var WEATHER_ICONS = (config.meta && config.meta.userData && config.meta.userData.icons) || {};
    Object.keys(WEATHER_ICONS).forEach(function(name) {
        var glyphs = (PEBBLE_FONTS[name] || {}).glyphs, set = WEATHER_ICONS[name];
        if (glyphs) Object.keys(set.letters).forEach(function(c) {
            glyphs[c] = { d: set.outlines[set.letters[c][1]], adv: set.letters[c][2] };
        });
    });

    // Text as graphics_draw_text draws it: the watch's glyph bitmaps, the line's top at the box's
    // top, centred or right-aligned by whole pixels (as text_layout.c's prv_line_justify does).
    // Characters past the box's width aren't drawn: the watch wraps them onto a line the box has
    // no room for. Characters missing from PEBBLE_FONTS are skipped: add them to the spec.
    var pebbleText = function(ctx, str, fontName, r, colour, align) {
        var font = PEBBLE_FONTS[fontName];
        if (!font) return;
        var glyphs = [], width = 0, i;
        for (i = 0; i < str.length; i++) {
            var g = font.glyphs[str[i]];
            if (!g) continue;
            if (width + g[4] > r.w && glyphs.length) break;
            glyphs.push(g);
            width += g[4];
        }
        var x = r.x;
        if (align === "right") x += r.w - width;
        else if (align !== "left") x += Math.floor((r.w - width) / 2);
        ctx.fillStyle = colour;
        glyphs.forEach(function(g) {
            var w = g[0], h = g[1], rowNibbles = Math.ceil(w / 4), bits = g[5];
            for (var y = 0; y < h; y++) {
                for (var gx = 0; gx < w; gx++) {
                    var nib = parseInt(bits.charAt(y * rowNibbles + (gx >> 2)), 16);
                    if (nib & (8 >> (gx & 3))) ctx.fillRect(x + g[2] + gx, r.y + g[3] + y, 1, 1);
                }
            }
            x += g[4];
        });
    };

    // An fctx font at em height px, as fctx_draw_string draws it: centred on x (align "left" /
    // "right" also work) and anchored on y ("middle" = FTextAnchorMiddle, "baseline", "top").
    var fctxText = function(ctx, str, fontName, x, y, px, colour, align, anchor) {
        var font = PEBBLE_FONTS[fontName];
        if (!font) return;
        var width = 0, i, g;
        for (i = 0; i < str.length; i++) { g = font.glyphs[str[i]]; if (g) width += g.adv; }
        var dx = align === "left" ? 0 : align === "right" ? -width : -width / 2;
        var dy = anchor === "baseline" ? 0 : anchor === "top" ? font.ascent : font.ascent / 2;
        ctx.fillStyle = colour;
        if (typeof Path2D === "undefined") {   // (very old web views)
            ctx.font = "bold " + px + "px sans-serif";
            ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
            ctx.fillText(str, x + dx * px, y + dy * px);
            return;
        }
        ctx.save();
        ctx.translate(x + dx * px, y + dy * px);
        ctx.scale(px, px);
        for (i = 0; i < str.length; i++) {
            g = font.glyphs[str[i]];
            if (!g) continue;
            ctx.fill(new Path2D(g.d), "evenodd");
            if (g.mark) {
                ctx.save();
                ctx.translate(g.mark.x, g.mark.y);
                ctx.fill(new Path2D(g.mark.d), "evenodd");
                ctx.restore();
            }
            ctx.translate(g.adv, 0);
        }
        ctx.restore();
    };

    // =================================================================
    // FACE: patterned backgrounds, as Tangent's (colour watches only). Each is a map: one byte per
    // pixel saying where it sits along the pattern's colours (PicColor1-4). The watch turns the map
    // into colours with a 256-entry table and dithers to the 64 Pebble colours (backgrounds.c); this
    // does exactly the same, from its own copy of the maps. Names and default colours:
    // background_styles.json; maps: background_maps.json; both through index.js.
    // =================================================================
    var BACKGROUND_STYLES = (config.meta && config.meta.userData && config.meta.userData.backgrounds) || {};
    var BACKGROUND_MAPS = (config.meta && config.meta.userData && config.meta.userData.backgroundMaps) || {};
    var PIC_KEYS = ["PicColor1", "PicColor2", "PicColor3", "PicColor4"];
    var BEZEL_PIC_KEYS = ["BezelPicColor1", "BezelPicColor2", "BezelPicColor3", "BezelPicColor4"];   // the bezel's own pattern's
    var PIC_BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
    var PICTURE_SOURCES = {};    // decoded map bytes, by name + size
    var BG_PICTURE_CACHE = {};   // finished canvases, by style + size + colours

    // ---- colour table: the same integer arithmetic as prv_build_picture_lut (backgrounds.c) ----
    var picStep = function(a, b, num, den) {
        return b >= a ? a + Math.floor((b - a) * num / den) : a - Math.floor((a - b) * num / den);
    };
    var picToHsv = function(c) {
        var r = c[0], g = c[1], b = c[2];
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
        var s = mx ? Math.floor(d * 255 / mx) : 0, h;
        if (d === 0) h = 0;
        else if (mx === r) h = g >= b ? Math.floor(256 * (g - b) / d) : 1536 - Math.floor(256 * (b - g) / d);
        else if (mx === g) h = b >= r ? 512 + Math.floor(256 * (b - r) / d) : 512 - Math.floor(256 * (r - b) / d);
        else h = r >= g ? 1024 + Math.floor(256 * (r - g) / d) : 1024 - Math.floor(256 * (g - r) / d);
        return [h % 1536, s, mx];
    };
    var picFromHsv = function(h, s, v) {
        var region = Math.floor(h / 256), f = h % 256;
        var p = Math.floor(v * (255 - s) / 255);
        var q = Math.floor(v * (255 - Math.floor(s * f / 256)) / 255);
        var t = Math.floor(v * (255 - Math.floor(s * (256 - f) / 256)) / 255);
        return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][region];
    };
    var picBlend = function(a, b, num, den) {
        var A = picToHsv(a), B = picToHsv(b);
        if (A[1] === 0) A[0] = B[0];
        if (B[1] === 0) B[0] = A[0];
        var dh = B[0] - A[0];
        if (dh > 768) dh -= 1536; else if (dh < -768) dh += 1536;
        var h = dh >= 0 ? A[0] + Math.floor(dh * num / den) : A[0] - Math.floor(-dh * num / den);
        h = (h + 1536) % 1536;
        return picFromHsv(h, picStep(A[1], B[1], num, den), picStep(A[2], B[2], num, den));
    };
    // A rose colour: `pos` along the stops (left side 0..127 via stop 2, right side 128..255 via
    // stop 3), lightened by `white`, darkened to `value`.
    var rainbowColour = function(stops, pos, white, value) {
        var mid = pos >= 128 ? stops[2] : stops[1], q = pos & 127;
        var c = 2 * q <= 127 ? picBlend(stops[0], mid, 2 * q, 127) : picBlend(mid, stops[3], 2 * q - 127, 127);
        return c.map(function(x) { return Math.floor((x + Math.floor((255 - x) * white / 255)) * value / 255); });
    };

    // style 2 rose, 3+ finishes; stops: 4 x [r, g, b]; table: rainbow bytes or null
    var buildPictureLut = function(style, stops, table) {
        var lut = new Uint8Array(768);
        for (var b = 0; b < 256; b++) {
            var c;
            if (style >= 3) {
                // shadow (black, or sunburst's colour 2) -> main -> highlight
                var m = stops[0], hi = stops[1], sh = style === 3 ? stops[1] : [0, 0, 0];
                c = b <= 128 ? [picStep(sh[0], m[0], b, 128), picStep(sh[1], m[1], b, 128), picStep(sh[2], m[2], b, 128)]
                             : [picStep(m[0], hi[0], b - 128, 127), picStep(m[1], hi[1], b - 128, 127),
                                picStep(m[2], hi[2], b - 128, 127)];
            } else {
                var pos = table[b * 3], white = table[b * 3 + 1], value = table[b * 3 + 2];
                c = rainbowColour(stops, pos, white, value);
            }
            for (var k = 0; k < 3; k++) lut[b * 3 + k] = Math.floor((c[k] * 48 + 127) / 255);
        }
        return lut;
    };

    // Map bytes for one background at one size: {mode, w, h, bytes, table}, null while the
    // embedded PNG is loading (the preview redraws when it's ready), undefined if missing.
    var getPictureSource = function(name, w, h) {
        var set = BACKGROUND_MAPS[name];
        var label = set && (set.tile ? "tile" : w + "x" + h);
        var entry = set && set[label];
        if (!entry) return undefined;
        var key = name + ":" + label;
        var src = PICTURE_SOURCES[key];
        if (src) return src.bytes ? src : null;
        src = PICTURE_SOURCES[key] = { mode: entry[0] };
        if (entry[2]) {
            var bin = atob(entry[2]);
            src.table = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) src.table[i] = bin.charCodeAt(i);
        }
        var img = new Image();
        img.onload = function() {
            try {
                var cv = document.createElement('canvas');
                cv.width = img.naturalWidth;
                cv.height = img.naturalHeight;
                var g2 = cv.getContext('2d');
                g2.drawImage(img, 0, 0);
                var px = g2.getImageData(0, 0, cv.width, cv.height).data;
                var bytes = new Uint8Array(cv.width * cv.height);
                for (var j = 0; j < bytes.length; j++) bytes[j] = px[j * 4];
                src.w = cv.width;
                src.h = cv.height;
                src.bytes = bytes;
                drawPreview();
            } catch (err) {
                console.error("Couldn't read background map " + key + ":", err);
            }
        };
        img.src = entry[1];
        return null;
    };

    // The map byte for every screen pixel (as background_draw reads it)
    var expandPictureMap = function(src, w, h) {
        var out = new Uint8Array(w * h), sw = src.w, sh = src.h, b = src.bytes;
        for (var y = 0; y < h; y++) {
            var sy = src.mode === 0 ? y : (src.mode === 3 ? y % sh : y >> 1);
            if (sy >= sh) sy = sh - 1;
            var k2 = (y & 1) ? sy + 1 : sy - 1;
            if (k2 < 0) k2 = 0;
            if (k2 >= sh) k2 = sh - 1;
            for (var x = 0; x < w; x++) {
                var s;
                if (src.mode === 0) s = b[sy * sw + Math.min(x, sw - 1)];
                else if (src.mode === 2) s = b[sy * sw + Math.min(x >> 1, sw - 1)];
                else if (src.mode === 3) s = b[sy * sw + x % sw];
                else {
                    var j = Math.min(x >> 1, sw - 1);
                    var j2 = (x & 1) ? j + 1 : j - 1;
                    if (j2 < 0) j2 = 0;
                    if (j2 >= sw) j2 = sw - 1;
                    var near = 3 * b[sy * sw + j] + b[k2 * sw + j];
                    var far = 3 * b[sy * sw + j2] + b[k2 * sw + j2];
                    s = (3 * near + far + 8) >> 4;
                }
                out[y * w + x] = s;
            }
        }
        return out;
    };

    var hexToRgbArray = function(hex) {
        var n = parseInt(hex.replace('#', ''), 16);
        // the watch only has 4 levels per channel (GColorFromHEX keeps the top 2 bits)
        return [((n >> 22) & 3) * 85, ((n >> 14) & 3) * 85, ((n >> 6) & 3) * 85];
    };

    // The colours picked for a pattern (keys: PIC_KEYS or BEZEL_PIC_KEYS), falling back to the style's own
    var pictureStops = function(style, keys) {
        var info = BACKGROUND_STYLES[String(style)] || { defaults: ["FFFFFF", "FFFFFF"] };
        return keys.map(function(key, i) {
            var fallback = '#' + (info.defaults[i] || info.defaults[info.defaults.length - 1]);
            return hexToRgbArray(getColourVal(key, fallback));
        });
    };

    // Sunlight correction for pictures, same table as every other colour in the preview
    // (SUNLIGHT_CORRECTED). Indexed by palette position: (R/85)*16 + (G/85)*4 + B/85.
    var SUNLIGHT_RGB = (function() {
        var table = [];
        for (var i = 0; i < 64; i++) {
            var raw = [Math.floor(i / 16), Math.floor(i / 4) % 4, i % 4].map(function(n) {
                var hx = (n * 85).toString(16).toUpperCase();
                return hx.length < 2 ? "0" + hx : hx;
            }).join("");
            var c = SUNLIGHT_CORRECTED[raw];
            table.push([parseInt(c.substr(0, 2), 16), parseInt(c.substr(2, 2), 16), parseInt(c.substr(4, 2), 16)]);
        }
        return table;
    })();

    // What to draw for BackgroundStyle `style` at this screen size (sunlight corrected), or
    // null for the flat colour (also while its map is still loading). shade: a step darker, as it is in
    // the bezel's shadow (background_draw).
    // keys: whose colours. bezel: the bezel's pattern, a little bigger (prv_bezel_from in backgrounds.c).
    var BEZEL_PATTERN_SIZE = 115;   // %, as in backgrounds.h
    var bezelFrom = function(v, size) { return idiv(size, 2) + idiv((v - idiv(size, 2)) * 100, BEZEL_PATTERN_SIZE); };
    var stepDown = function(level, shade) { return shade && level > 0 ? level - 1 : level; };
    var buildBackgroundPicture = function(style, w, h, keys, shade, bezel) {
        var info = BACKGROUND_STYLES[String(style)];
        if (!info) return null;
        var stops = pictureStops(style, keys);
        var cacheKey = style + (shade ? "s:" : bezel ? "b:" : ":") + w + "x" + h + ":" + stops.join(",");
        if (BG_PICTURE_CACHE[cacheKey]) return BG_PICTURE_CACHE[cacheKey];
        var src = getPictureSource(info.name, w, h);
        if (!src) return null;

        var lut = buildPictureLut(style, stops, src.table);
        var map = expandPictureMap(src, w, h);
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var gctx = canvas.getContext('2d');
        var img = gctx.createImageData(w, h);
        for (var y = 0; y < h; y++) {
            for (var x = 0; x < w; x++) {
                var from = bezel ? bezelFrom(y, h) * w + bezelFrom(x, w) : y * w + x;
                var e = map[from] * 3, t = PIC_BAYER[y & 3][x & 3];
                var idx = stepDown((lut[e] + t) >> 4, shade) * 16 + stepDown((lut[e + 1] + t) >> 4, shade) * 4 + stepDown((lut[e + 2] + t) >> 4, shade);
                var c = SUNLIGHT_RGB[idx], o = (y * w + x) * 4;
                img.data[o] = c[0];
                img.data[o + 1] = c[1];
                img.data[o + 2] = c[2];
                img.data[o + 3] = 255;
            }
        }
        gctx.putImageData(img, 0, 0);
        BG_PICTURE_CACHE[cacheKey] = canvas;
        return canvas;
    };

    // The rose for the preview, drawn at the preview's own resolution (scale x the watch's) so
    // the petals have smooth edges, and each petal in one solid colour: the average of what its
    // dithered pixels look like in sunlight. (Drawing the watch's dithered pixels blown up by a
    // non-whole amount looked blotchy on phones.) Same petal geometry as the watch's map
    // (rose_map in tools/make_backgrounds.py), same colour arithmetic.
    var ROSE_PREVIEW_CACHE = {};
    var buildRosePreview = function(w, h, scale, keys, shade, bezel) {
        var stops = pictureStops(2, keys);
        var key = (shade ? "s" : bezel ? "b" : "") + w + "x" + h + "@" + scale + ":" + stops.join(",");
        if (ROSE_PREVIEW_CACHE[key]) return ROSE_PREVIEW_CACHE[key];
        var W = Math.round(w * scale), H = Math.round(h * scale);
        var canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        var gctx = canvas.getContext('2d');
        var img = gctx.createImageData(W, H);
        var n = 24, pale = 0.12, darkEdge = 0.45, paleReach = 0.6;
        var cx = (w - 1) / 2, cy = (h - 1) / 2;
        var maxR = Math.sqrt(cx * cx + cy * cy), r0 = maxR / 2, step = 2 * Math.PI / n;
        var clip = function(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); };
        var petalColours = {};
        var petalColour = function(pos, white, value) {
            var k = (pos * 256 + white) * 256 + value;
            if (petalColours[k]) return petalColours[k];
            var c = rainbowColour(stops, pos, white, value).map(function(x) { return Math.floor((x * 48 + 127) / 255); });
            var sum = [0, 0, 0];
            for (var t = 0; t < 16; t++) {
                var sc = SUNLIGHT_RGB[stepDown((c[0] + t) >> 4, shade) * 16 + stepDown((c[1] + t) >> 4, shade) * 4 + stepDown((c[2] + t) >> 4, shade)];
                sum[0] += sc[0]; sum[1] += sc[1]; sum[2] += sc[2];
            }
            return (petalColours[k] = [sum[0] / 16, sum[1] / 16, sum[2] / 16]);
        };
        for (var Y = 0; Y < H; Y++) {
            for (var X = 0; X < W; X++) {
                var dx = (X + 0.5) / scale - 0.5 - cx, dy = (Y + 0.5) / scale - 0.5 - cy;
                if (bezel) { dx = dx * 100 / BEZEL_PATTERN_SIZE; dy = dy * 100 / BEZEL_PATTERN_SIZE; }
                var r = Math.sqrt(dx * dx + dy * dy), th = Math.atan2(dy, dx);
                var alpha = Math.acos(clip(r / (2 * r0), 0, 1));
                var uc = Math.floor((th - alpha) / step) + 0.5, vc = Math.floor((th + alpha) / step) + 0.5;
                var thC = (uc + vc) * step / 2;
                var rn = 2 * r0 * Math.cos(clip((vc - uc) * step / 2, 0, Math.PI / 2)) / maxR;
                var signed = ((((thC + 1.5 * Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
                var d = Math.abs(signed) / Math.PI;
                var sat = clip(pale + (rn / paleReach) * (1 - pale), pale, 1);
                var val = 1 - darkEdge * clip((rn - 0.5) / 0.5, 0, 1);
                var col = petalColour(Math.round(d * 127) + (signed < 0 ? 0 : 128),
                                      Math.round((1 - sat) * 255), Math.round(val * 255));
                var o = (Y * W + X) * 4;
                img.data[o] = col[0];
                img.data[o + 1] = col[1];
                img.data[o + 2] = col[2];
                img.data[o + 3] = 255;
            }
        }
        gctx.putImageData(img, 0, 0);
        ROSE_PREVIEW_CACHE[key] = canvas;
        return canvas;
    };

    // Background picture colours: how many show and what they're called depends on the
    // background (the rose has four colours, the finishes a main colour and a highlight).
    var PIC_LABELS = {
        flat: ["Dial colour"],
        flatBezel: ["Bezel colour"],
        rose: ["Top colour", "Left colour (9 o'clock)", "Right colour (3 o'clock)", "Bottom colour"],
        sunburst: ["Main colour", "Shadow colour"],
        fume: ["Colour (fades to black)"],
        finish: ["Main colour", "Highlight colour"]
    };

    var setItemLabel = function(item, text) {
        try {
            var el = item.$element && item.$element[0];
            var label = el && el.querySelector('.label');
            if (label) label.textContent = text;
        } catch (err) {
            // keep Clay's own label
        }
    };

    // The colour pickers under a menu of patterns: the dial's or the bezel's. Each pattern remembers its own
    // colours: they're kept (in the hidden, phone-only `memoryKey` setting) whenever they change, and brought
    // back when that pattern is picked again. One that's never been changed starts with its own defaults, and
    // the reset button puts the current one back to them.
    // styles: this menu's choices that have colours of their own
    var patternPickers = function(styleKey, keys, memoryKey, resetId, styles) {
        var shown = null;          // the pattern the pickers currently show
        var styleItem = config.getItemByMessageKey(styleKey), memoryItem = config.getItemByMessageKey(memoryKey);
        if (!styleItem) return;    // black & white watches

        var infoFor = function(style) { return styles[style] || null; };
        var readMemory = function() {
            try { return JSON.parse((memoryItem && memoryItem.get()) || "{}") || {}; } catch (err) { return {}; }
        };
        var remember = function() {
            if (!shown || !infoFor(shown)) return;
            var memory = readMemory();
            memory[shown] = keys.map(function(key) {
                var item = config.getItemByMessageKey(key);
                return item ? item.get() : null;
            });
            if (memoryItem) memoryItem.set(JSON.stringify(memory));
        };
        var setColours = function(values) {
            keys.forEach(function(key, i) {
                var item = config.getItemByMessageKey(key);
                if (item && values[i] !== undefined && values[i] !== null) item.set(values[i]);
            });
        };
        var defaults = function(info) {
            return keys.map(function(key, i) { return parseInt(info.defaults[i] || info.defaults[info.defaults.length - 1], 16); });
        };
        // Shows the pickers this pattern uses, with its names for them. switching: the pattern has just been
        // changed, so bring back its remembered (or default) colours.
        var update = function(switching) {
            var style = String(parseInt(styleItem.get(), 10)), info = infoFor(style);
            var labels = info ? (PIC_LABELS[info.name] || PIC_LABELS.finish) : [];
            if (switching && info) {
                var remembered = readMemory()[style];
                if (remembered && remembered.length !== keys.length) remembered = null;   // (from a version with more)
                shown = null;                               // don't record while swapping
                setColours(remembered || defaults(info));
            }
            shown = style;
            keys.forEach(function(key, i) {
                var item = config.getItemByMessageKey(key);
                if (!item) return;
                setVisible(item, i < labels.length);
                if (i < labels.length) setItemLabel(item, labels[i]);
            });
            setVisible(config.getItemById(resetId), labels.length > 0);
        };

        if (memoryItem) memoryItem.hide();
        // one that isn't offered shows, and saves, as flat
        var saved = String(styleItem.get());
        if (!styles[saved] && !BACKGROUND_STYLES[saved] && saved !== "0") {
            styleItem.set("0");
            acceptPageChanges([styleKey]);
        }
        styleItem.on('change', function() { update(true); });
        keys.forEach(function(key) {
            var item = config.getItemByMessageKey(key);
            if (item) item.on('change', remember);
        });
        var reset = config.getItemById(resetId);
        if (reset) reset.on('click', function() {
            var info = shown && infoFor(shown);
            if (!info) return;
            setColours(defaults(info));
            remember();
            drawPreview();
        });
        update(false);
        remember();     // the colours saved last time belong to the saved pattern
    };

    var BEZEL_OWN_COLOUR = 100;   // (Titanium.h)
    var initBackgrounds = function() {
        patternPickers("BackgroundStyle", PIC_KEYS, "PicColorMemory", "PIC_COLOURS_RESET", BACKGROUND_STYLES);
        // (the bezel's "1" is the dial's pattern, in the dial's colours)
        var styles = {};
        Object.keys(BACKGROUND_STYLES).forEach(function(style) { if (style !== "1") styles[style] = BACKGROUND_STYLES[style]; });
        styles[BEZEL_OWN_COLOUR] = { name: "flatBezel", defaults: ["555555"] };
        patternPickers("BezelStyle", BEZEL_PIC_KEYS, "BezelPicColorMemory", "BEZEL_COLOURS_RESET", styles);
    };

    // =================================================================
    // FACE: Titanium's preview. A copy of the watch's drawing (Titanium.c), step for step, so it shows
    // what the watch will. Change both together.
    // =================================================================
    // layout.h's numbers, by the same names (Layout, then `side`: SideDate)
    var LAYOUTS = {
        "emery": {
            name: "emery",
            dial_radius: 92, dial_lit_radius: 87, dial_lit_offset: 2, bezel_radius: 106, bezel_width: 29,
            tick_inner: 89, tick_shadow_outer: 108, tick_outer: 110, minor_inner: 96, minor_outer: 102,
            band: 17, corner: 32,
            tick_inner_inset: 344, tick_outer_inset: 56, minor_inner_inset: 216, minor_outer_inset: 112,
            rect_hour_length: 53, rect_minute_length: 68, rect_second_length: 71,
            tick_width: 7, tick_fill_width: 3, minor_width: 1, tick_shadow: 4, shadow: 6,
            around_12: [78, -20, 45, 53], around_6: [83, 196, 36, 52], corner_12: 2, corner_6: 8,
            digits_size: 41, twelve_x: -1, twelve_y: -2, six_x: 2, six_y: -35, rect_12_out: 43, rect_6_out: 37,
            hour_length: 59, hour_width: 11, hour_fill_width: 5,
            minute_length: 75, minute_width: 9, minute_fill_width: 3,
            second_length: 76, second_tail: 26, second_width: 3,
            hand_fill_start: 22, hub: 7, hub_fill: 4, second_hub: 6,
            battery_size: 12, battery_y: 45, battery_y_no_line: 51,
            battery_line_y: 59, battery_line_width: 61, battery_line_height: 2, logo_size: 10, logo_y: 64,
            date_right_x: 112, date_left_x: 34, date_bottom_x: 71, date_bottom_y: 166,
            date_width: 58, date_height: 18, date_shadow: 5, date_size: 11,
            date_text_y: 4,
            icon_above: 24, icon_below: 4, icon_height: 24, icon_size: 19,
            side: { right_middle: 141, left_middle: 57, width: 58, height: 18, size: 11, text_y: 4, second_line: 0, weekday_16ths: -176, day_16ths: 304 }
        },
        "gabbro": {
            name: "gabbro",
            dial_radius: 105, dial_lit_radius: 99, dial_lit_offset: 3, bezel_radius: 122, bezel_width: 35,
            tick_inner: 99, tick_shadow_outer: 123, tick_outer: 126, minor_inner: 108, minor_outer: 116,
            tick_width: 7, tick_fill_width: 3, minor_width: 1, tick_shadow: 4, shadow: 7,
            around_12: [105, -20, 53, 58], around_6: [110, 223, 43, 58], corner_12: 2, corner_6: 10,
            digits_size: 49, twelve_x: -1, twelve_y: -3, six_x: 3, six_y: -42,
            hour_length: 63, hour_width: 11, hour_fill_width: 5,
            minute_length: 85, minute_width: 9, minute_fill_width: 3,
            second_length: 83, second_tail: 27, second_width: 3,
            hand_fill_start: 22, hub: 8, hub_fill: 4, second_hub: 6,
            battery_size: 14, battery_y: 55, battery_y_no_line: 61,
            battery_line_y: 71, battery_line_width: 74, battery_line_height: 3, logo_size: 12, logo_y: 77,
            date_right_x: 150, date_left_x: 43, date_bottom_x: 95, date_bottom_y: 181,
            date_width: 69, date_height: 22, date_shadow: 6, date_size: 13,
            date_text_y: 5,
            icon_above: 29, icon_below: 4, icon_height: 29, icon_size: 23
        },
        "round": {
            name: "round",
            dial_radius: 73, dial_lit_radius: 69, dial_lit_offset: 2, bezel_radius: 85, bezel_width: 24,
            tick_inner: 70, tick_shadow_outer: 85, tick_outer: 86, minor_inner: 75, minor_outer: 80,
            tick_width: 7, tick_fill_width: 3, minor_width: 1, tick_shadow: 3, shadow: 5,
            around_12: [72, -21, 38, 48], around_6: [76, 153, 30, 48], corner_12: 2, corner_6: 7,
            digits_size: 34, twelve_x: -1, twelve_y: -2, six_x: 2, six_y: -29,
            hour_length: 40, hour_width: 11, hour_fill_width: 5,
            minute_length: 56, minute_width: 9, minute_fill_width: 3,
            second_length: 55, second_tail: 22, second_width: 3,
            hand_fill_start: 18, hub: 7, hub_fill: 3, second_hub: 5,
            battery_size: 10, battery_y: 38, battery_y_no_line: 42,
            battery_line_y: 49, battery_line_width: 51, battery_line_height: 2, logo_size: 8, logo_y: 53,
            date_right_x: 104, date_left_x: 30, date_bottom_x: 66, date_bottom_y: 125,
            date_width: 48, date_height: 15, date_shadow: 4, date_size: 9,
            date_text_y: 3,
            icon_above: 20, icon_below: 3, icon_height: 20, icon_size: 16
        },
        "default": {
            name: "default",
            dial_radius: 66, dial_lit_radius: 62, dial_lit_offset: 2, bezel_radius: 78, bezel_width: 24,
            tick_inner: 64, tick_shadow_outer: 79, tick_outer: 80, minor_inner: 69, minor_outer: 74,
            band: 14, corner: 24,
            tick_inner_inset: 272, tick_outer_inset: 64, minor_inner_inset: 176, minor_outer_inset: 96,
            rect_hour_length: 34, rect_minute_length: 45, rect_second_length: 48,
            tick_width: 7, tick_fill_width: 3, minor_width: 1, tick_shadow: 3, shadow: 5,
            around_12: [54, -21, 38, 48], around_6: [58, 141, 30, 48], corner_12: 2, corner_6: 7,
            digits_size: 34, twelve_x: -1, twelve_y: -2, six_x: 2, six_y: -29, rect_12_out: 11, rect_6_out: 16,
            hour_length: 37, hour_width: 11, hour_fill_width: 5,
            minute_length: 50, minute_width: 9, minute_fill_width: 3,
            second_length: 52, second_tail: 22, second_width: 3,
            hand_fill_start: 18, hub: 7, hub_fill: 3, second_hub: 5,
            battery_size: 10, battery_y: 38, battery_y_no_line: 42,
            battery_line_y: 49, battery_line_width: 51, battery_line_height: 2, logo_size: 8, logo_y: 53,
            date_right_x: 82, date_left_x: 17, date_bottom_x: 48, date_bottom_y: 116,
            date_width: 48, date_height: 15, date_shadow: 4, date_size: 9,
            date_text_y: 3,
            icon_above: 20, icon_below: 3, icon_height: 20, icon_size: 16,
            side: { right_middle: 102, left_middle: 42, width: 32, height: 26, size: 9, text_y: 3, second_line: 11, weekday_16ths: 0, day_16ths: 0 }
        },
        "bw": {
            name: "bw",
            dial_radius: 66, dial_lit_radius: 62, dial_lit_offset: 2, bezel_radius: 78, bezel_width: 24,
            tick_inner: 64, tick_shadow_outer: 79, tick_outer: 80, minor_inner: 69, minor_outer: 74,
            band: 14, corner: 24,
            tick_inner_inset: 272, tick_outer_inset: 64, minor_inner_inset: 176, minor_outer_inset: 96,
            rect_hour_length: 34, rect_minute_length: 45, rect_second_length: 48,
            tick_width: 7, tick_fill_width: 3, minor_width: 1, tick_shadow: 3, shadow: 5,
            around_12: [54, -21, 38, 48], around_6: [58, 141, 30, 48], corner_12: 2, corner_6: 7,
            digits_size: 34, twelve_x: -1, twelve_y: -2, six_x: 2, six_y: -29, rect_12_out: 16, rect_6_out: 16,
            hour_length: 37, hour_width: 11, hour_fill_width: 5,
            minute_length: 50, minute_width: 9, minute_fill_width: 3,
            second_length: 52, second_tail: 22, second_width: 3,
            hand_fill_start: 18, hub: 7, hub_fill: 3, second_hub: 5,
            battery_size: 10, battery_y: 38, battery_y_no_line: 42,
            battery_line_y: 49, battery_line_width: 51, battery_line_height: 2, logo_size: 8, logo_y: 53,
            date_right_x: 82, date_left_x: 16, date_bottom_x: 48, date_bottom_y: 116,
            date_width: 48, date_height: 15, date_shadow: 3, date_size: 9,
            date_text_y: 4,
            icon_above: 20, icon_below: 3, icon_height: 20, icon_size: 16,
            side: { right_middle: 102, left_middle: 42, width: 32, height: 26, size: 9, text_y: 3, second_line: 11, weekday_16ths: 0, day_16ths: 0 }
        }
    };
    // 10:08 (the usual time for an analogue face), Wednesday 30 September, 80% battery, both icons
    // The time shown, for each default place of the date window: one when the hands leave it there
    var SAMPLE_TIMES = [{ hour: 10, minute: 7 }, { hour: 1, minute: 53 }, { hour: 10, minute: 8 }];
    var SAMPLE = { second: 40, weekday: 3, day: 30, month: 8, week: 40, battery: 80 };
    var APP_TEXTS = (config.meta && config.meta.userData && config.meta.userData.appTexts) || [];   // as the watch last got them
    var DATE_NAMES = (config.meta && config.meta.userData && config.meta.userData.dates) || {};      // date_names.json
    var idiv = function(a, b) { var q = a / b; return q < 0 ? Math.ceil(q) : Math.floor(q); };   // C's division

    // The date window's colours: the same rules as index.js's addDateWindow, change both
    var brightness = function(hex) { var c = hexToRgbArray(hex); return (c[0] * 3 + c[1] * 6 + c[2]) / 10; };
    var rgbArrayToHex = function(c) { return "#" + c.map(function(v) { return (v < 16 ? "0" : "") + v.toString(16).toUpperCase(); }).join(""); };
    var shadeOf = function(bw, hex) {
        if (bw || hex === "#000000") return "#555555";
        return rgbArrayToHex(hexToRgbArray(hex).map(function(v) { return Math.max(0, v - 85); }));
    };
    var dateWindow = function(bw, theme, c) {   // c: the raw colours in use
        if (String(getVal("DateWindowStyle", "0")) === "1") {
            var own = getColourVal("CustomDateWindow", "#000000");
            return { window: own, date: getColourVal("CustomDateText", "#FFFFFF"), windowShadow: getColourVal("CustomDateShadow", shadeOf(bw, own)) };
        }
        if (theme) return { window: theme.window, date: theme.date, windowShadow: theme.windowShadow };
        var marks = bw ? c.marks : c.ticks;
        return { window: c.bg, date: Math.abs(brightness(c.bg) - brightness(c.text)) < 60 ? marks : c.text, windowShadow: c.shadow };
    };

    // A dial with a flat colour of its own: the same rules as index.js's ownDialColour and onOwnColour, change both
    var ownDialColour = function(bw) {
        if (bw) return { "1": "#000000", "2": "#FFFFFF" }[String(getVal("BWDialColour", "0"))] || null;
        if (getIntVal("BackgroundStyle", 0) !== 1) return null;
        return rgbArrayToHex(hexToRgbArray(getColourVal("PicColor1", "#" + BACKGROUND_STYLES["1"].defaults[0])));
    };
    // And a bezel's: ownBezelColour and onOwnBezel
    var ownBezelColour = function(bw) {
        if (bw) return { "1": "#000000", "2": "#FFFFFF" }[String(getVal("BWBezelColour", "0"))] || null;
        return getIntVal("BezelStyle", 0) === BEZEL_OWN_COLOUR ? rgbArrayToHex(hexToRgbArray(getColourVal("BezelPicColor1", "#555555"))) : null;
    };
    var onOwnBezel = function(c, date, theme, bezel, bw) {
        var plain = brightness(bezel) >= 128 ? "#000000" : "#FFFFFF";
        var shown = function(colour) { return Math.abs(brightness(colour) - brightness(bezel)) < 100 ? plain : colour; };
        (bw ? ["marks"] : ["ticks", "digits"]).forEach(function(k) { c[k] = shown(theme[k]); });
        if (theme.markFill === theme.bg) c.markFill = bezel;
        if (theme.window === theme.bg && String(getVal("DateWindowStyle", "0")) !== "1") {
            date.window = bezel;
            date.date = shown(theme.date);
            date.windowShadow = shadeOf(bw, bezel);
        }
    };
    var onOwnColour = function(c, theme, dial, bw) {
        var light = brightness(dial) >= 128, top = patternColours("onPattern", light ? "black" : "white");
        Object.keys(top).forEach(function(k) { c[k] = top[k]; });
        if (bw) {
            c.hand = light ? "#000000" : "#FFFFFF";
            c.fill = light ? "#FFFFFF" : "#000000";
            if (theme.centre === theme.fill) c.centre = c.fill;
            return;
        }
        var apart = function(hex) { return Math.abs(brightness(hex) - brightness(dial)); };
        ["hour", "minute"].forEach(function(hand) {
            var edge = theme[hand + "Edge"], fill = theme[hand];
            if (apart(edge) < 45 && apart(fill) > apart(edge)) {
                c[hand + "Edge"] = fill;
                c[hand] = edge;
            }
        });
        if (theme.centre === theme.hour) c.centre = c.hour;
        var a = hexToRgbArray(theme.second), b = hexToRgbArray(dial);
        if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= 85) c.second = top.text;
    };

    // The date's language: the setting, or the watch's own (prv_date_language, prv_names in date_names.c)
    var dateNames = function() {
        var locale = String(getVal("DateLanguage", "auto")), info = config.meta && config.meta.activeWatchInfo;
        if (locale === "auto") locale = (info && info.language) || "en_US";
        var language = locale.slice(0, 2) === "nb" ? "no" : locale.slice(0, 2);
        return DATE_NAMES[language] || DATE_NAMES.en || { weekdays: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"], months: [], week: "WK" };
    };
    // Text with only what the watch's font can show (fontText in index.js)
    var fontText = function(bw, text) {
        var glyphs = (PEBBLE_FONTS[bw ? "C8" : "TEXT"] || { glyphs: {} }).glyphs, out = "";
        var spelt = (config.meta && config.meta.userData && config.meta.userData.speltOut) || {};
        if (text.normalize) text = text.normalize("NFC");
        text.split("").forEach(function(c) {
            (glyphs[c] ? c : spelt[c] || (c.normalize ? c.normalize("NFD") : c)).split("").forEach(function(p) { if (glyphs[p]) out += p; });
        });
        return out.trim();
    };

    // The sizes with the "Shadow size" setting (prv_shadow_size, prv_lit_radius, prv_window_shadow)
    var withShadows = function(layout, percent) {
        var L = {}, size = function(px) { return idiv(px * percent + 50, 100); };
        Object.keys(layout).forEach(function(k) { L[k] = layout[k]; });
        ["shadow", "tick_shadow", "dial_lit_offset"].forEach(function(k) { L[k] = size(layout[k]); });
        L.dial_lit_radius = L.dial_radius - size(L.dial_radius - layout.dial_lit_radius);
        L.date_shadow_full = layout.date_shadow;
        L.date_shadow = Math.min(size(layout.date_shadow), layout.date_shadow);
        L.deeper = Math.max(0, L.shadow - layout.shadow);
        L.hand_shadow = size;
        return L;
    };

    // Where the second hand is: one that stays on the dial is shown resting (SecondsRest: 6, 12, where it stopped)
    var sampleSecond = function() {
        var rest = getIntVal("SecondsRest", 0);
        if (getIntVal("SecondsMode", 2) !== 2 || !getBoolVal("SecondsSticky", false) || rest === 2) return SAMPLE.second;
        return rest === 1 ? 0 : 30;
    };
    var getPreviewModel = function() {
        var screen = getPreviewScreen(), bw = screen.bw;
        var theme = (bw ? PREVIEW_BW_THEMES : PREVIEW_THEMES)[getVal(bw ? "BWThemeSelect" : "ThemeSelect", "wh")];
        var pattern = bw ? 0 : getIntVal("BackgroundStyle", 0), info = pattern === 1 ? null : BACKGROUND_STYLES[String(pattern)];
        var own = ownDialColour(bw);
        var map = bw ? BW_PRESET_TO_CUSTOM : PRESET_TO_CUSTOM, c = {};
        Object.keys(map).forEach(function(key) { c[map[key]] = theme ? theme[map[key]] : getColourVal(key, "#000000"); });
        var ownBezel = ownBezelColour(bw), themeColour = c.bg;
        if (ownBezel) c.bg = ownBezel;   // (from here on, the bezel's)
        var date = dateWindow(bw, theme, c);
        if (ownBezel && !theme && String(getVal("DateWindowStyle", "0")) !== "1") date.windowShadow = shadeOf(bw, ownBezel);
        var bezel = bw ? 0 : getIntVal("BezelStyle", 0), asDial = bezel === 1;
        if (asDial) bezel = info ? pattern : 0;
        if (!BACKGROUND_STYLES[String(bezel)]) bezel = 0;
        c.markFill = theme ? theme.markFill : c.bg;
        // index.js's `replace`
        var use = function(over) { Object.keys(over).forEach(function(k) { c[k] = over[k]; }); };
        if (theme && info) use(patternColours("onPattern", info.onTop));
        if (theme && own) onOwnColour(c, theme, own, bw);
        if (theme && bezel) use(patternColours("onPatternBezel", BACKGROUND_STYLES[String(bezel)].onTop));
        if (theme && ownBezel) onOwnBezel(c, date, theme, ownBezel, bw);
        Object.keys(date).forEach(function(k) { c[k] = date[k]; });
        c.dial = own || (info ? c.bg : themeColour);
        if (info && ownBezel) c.shadow = shadeOf(bw, ownBezel);   // (prv_shadow)
        if (own) {
            c.shadow = shadeOf(bw, own);
            if (!bw && c.windowShadow === own) c.windowShadow = shadeOf(bw, own);   // (prv_draw_date_window)
        }
        if (bw) { c.ticks = c.digits = c.marks; c.hourEdge = c.minuteEdge = c.second = c.line = c.hand; c.hour = c.minute = c.fill; }
        var shadowOn = getBoolVal(bw ? "BWShadowOn" : "ShadowOn", true);
        c.handShadow = bw ? c.dial : c.shadow;   // (none with shadows off)
        if (!shadowOn) { c.shadow = c.dial; c.windowShadow = c.window; }
        // the hands' colours where another hand's shadow falls on them, on a pattern
        if (info) ["hourEdge", "hour", "minuteEdge", "minute"].forEach(function(k) { c[k + "Shaded"] = c[k] === "#000000" ? c[k] : shadeOf(bw, c[k]); });
        if (!bw) Object.keys(c).forEach(function(k) { c[k] = applySunlightCorrection(c[k]); });
        return {
            w: screen.w, h: screen.h, round: screen.round, bw: bw, colours: c, L: withShadows(LAYOUTS[screen.geom], getIntVal("ShadowOffset", 100)),
            rectangular: !screen.round && getBoolVal("DialShape", false),
            pattern: info ? pattern : 0, bezelPattern: bezel, bezelKeys: asDial ? PIC_KEYS : BEZEL_PIC_KEYS, shadowOn: shadowOn,
            framed: !!info || c.window !== c.dial,
            date: getBoolVal("EnableDate", true), dateFormat: getIntVal("DateFormat", 0), datePosition: getIntVal("DatePosition", 0), shortSide: getBoolVal("ShortSideDate", false),
            time: SAMPLE_TIMES[getIntVal("DatePosition", 0)] || SAMPLE_TIMES[0], names: dateNames(),
            line: getBoolVal("EnableBatteryLine", true), shows: [getIntVal("TopLine", 1), getIntVal("SecondLine", 2)],
            lineFormats: [getIntVal("TopDateFormat", 0), getIntVal("SecondDateFormat", 0)],
            sizes: { top: getIntVal("TopSize", 100), second: getIntVal("SecondSize", 100), date: getIntVal("DateSize", 100), icons: getIntVal("IconSize", 100) },
            customText: fontText(bw, String(getVal("LogoText", "TITANIUM"))).slice(0, 17) || "TITANIUM", 
            amPm: [getBoolVal("TopAmPm", false), getBoolVal("SecondAmPm", false)],
            zones: ["Top", "Second"].map(function(line) {
                return { name: String(getVal(line + "TimeZone", "UTC")), label: fontText(bw, String(getVal(line + "ZoneLabel", ""))).slice(0, 6) };
            }),
            separator: getIntVal("StepSeparator", 0), fahrenheit: getBoolVal("WeatherUnit", false),
            secondWidth: idiv(idiv(3 * getIntVal("SecondHandWidth", 100), 100), 2) * 2 + 1,   // (prv_second_update_proc)
            seconds: getIntVal("SecondsMode", 2) !== 1 && !(showAside && getBoolVal("ShakeAside", false)), aside: showAside && getBoolVal("ShakeAside", false), second: sampleSecond(), icons: getBoolVal("ShowBTQTIcons", true)
        };
    };

    // ---- Points on the dial (MathUtils.c)
    var polar = function(m, deg, distance) {
        var a = deg * Math.PI / 180;
        return { x: m.w / 2 + idiv(Math.round(Math.cos(a) * 65535) * distance, 65536), y: m.h / 2 + idiv(Math.round(Math.sin(a) * 65535) * distance, 65536) };
    };
    var roundedRectPoint = function(m, deg, inset, corner) {   // inset in 16ths of a pixel
        var dx = Math.cos(deg * Math.PI / 180), dy = Math.sin(deg * Math.PI / 180);
        var radius = Math.max(32, corner * 16 - inset);
        var cornerX = m.w * 8 - 8 - inset - radius, cornerY = m.h * 8 - 8 - inset - radius, inside = 0, outside = 4096;
        while (outside - inside > 1) {
            var t = idiv(inside + outside, 2), x = Math.abs(dx * t) - cornerX, y = Math.abs(dy * t) - cornerY;
            if (x > 0 && y > 0 ? x * x + y * y < radius * radius : Math.max(x, y) < radius) inside = t; else outside = t;
        }
        var px = idiv(Math.floor(Math.abs(dx * inside)) + 8, 16), py = idiv(Math.floor(Math.abs(dy * inside)) + 8, 16);
        return { x: m.w / 2 + (dx < 0 ? -px : px), y: m.h / 2 + (dy < 0 ? -py : py) };
    };
    var bezelPoint = function(m, deg, distance, inset) {
        return m.rectangular ? roundedRectPoint(m, deg, inset, m.L.corner) : polar(m, deg, distance);
    };

    // ---- Shapes, as paths (a watch pixel's middle is at + 0.5)
    var roundRectPath = function(ctx, x, y, w, h, r) {
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    };
    var circlePath = function(ctx, x, y, r) { ctx.moveTo(x + 1 + r, y + 0.5); ctx.arc(x + 0.5, y + 0.5, r + 0.5, 0, 2 * Math.PI); };
    var linePath = function(ctx, a, b, width) {   // a line with round ends, as an outline
        var angle = Math.atan2(b.y - a.y, b.x - a.x);
        ctx.arc(b.x + 0.5, b.y + 0.5, width / 2, angle - Math.PI / 2, angle + Math.PI / 2);
        ctx.arc(a.x + 0.5, a.y + 0.5, width / 2, angle + Math.PI / 2, angle + 3 * Math.PI / 2);
        ctx.closePath();
    };
    var strokeLine = function(ctx, a, b, width, colour) {
        ctx.fillStyle = colour;
        ctx.beginPath();
        linePath(ctx, a, b, width);
        ctx.fill();
    };
    var fillCircle = function(ctx, m, r, colour) {
        ctx.fillStyle = colour;
        ctx.beginPath();
        circlePath(ctx, m.w / 2, m.h / 2, r);
        ctx.fill();
    };
    // Black & white watches show grey as a checkerboard
    var bwPaint = function(ctx, m, colour) {
        if (!m.bw || (colour !== "#555555" && colour !== "#AAAAAA")) return colour;
        var tile = document.createElement("canvas");
        tile.width = tile.height = 2;
        var t = tile.getContext("2d");
        t.fillStyle = "#FFFFFF"; t.fillRect(0, 0, 2, 2);
        t.fillStyle = "#000000"; t.fillRect(0, 0, 1, 1); t.fillRect(1, 1, 1, 1);
        ctx.imageSmoothingEnabled = false;
        return ctx.createPattern(tile, "repeat");
    };

    // Where the 12 and 6 are: further out on the rectangular dial (prv_12_out, prv_around_12...)
    var digitPlaces = function(m) {
        var L = m.L, up = m.rectangular ? L.rect_12_out : 0, down = m.rectangular ? L.rect_6_out : 0;
        var moved = function(r, by) { return [r[0], r[1] + by, r[2], r[3]]; };
        return { around12: moved(L.around_12, -idiv(up + 8, 16)), around6: moved(L.around_6, idiv(down + 8, 16)),
                 twelveY: L.twelve_y - up / 16, sixY: m.h + L.six_y + down / 16 };
    };

    // The dial in the bezel's shadow (prv_draw_dial): everything here is cut off at the bezel's inner edge
    var drawDial = function(ctx, m, scale) {
        var L = m.L, c = m.colours, i;
        ctx.fillStyle = bwPaint(ctx, m, c.bg);
        ctx.fillRect(0, 0, m.w, m.h);
        var dial = function() {
            if (m.rectangular) roundRectPath(ctx, L.band, L.band, m.w - 2 * L.band, m.h - 2 * L.band, L.corner - L.band);
            else circlePath(ctx, m.w / 2, m.h / 2, L.dial_radius - 0.5);
        };
        var picture = function(style, keys, shade, bezel) {
            return style === 2 ? buildRosePreview(m.w, m.h, scale, keys, shade, bezel) : style ? buildBackgroundPicture(style, m.w, m.h, keys, shade, bezel) : null;
        };
        var lit = picture(m.pattern, PIC_KEYS, false), dark = m.shadowOn ? picture(m.pattern, PIC_KEYS, true) : null;
        m.darkPicture = dark;
        m.bezelPicture = picture(m.bezelPattern, m.bezelKeys, false, true);
        m.bezelDrawn = !!m.bezelPicture;   // (not while a pattern is still loading)
        ctx.imageSmoothingEnabled = false;
        if (m.bezelDrawn) ctx.drawImage(m.bezelPicture, 0, 0, m.w, m.h);
        ctx.save();
        ctx.beginPath();
        dial();
        ctx.clip();
        ctx.imageSmoothingEnabled = false;
        if (lit) ctx.drawImage(lit, 0, 0, m.w, m.h);
        else {
            ctx.fillStyle = bwPaint(ctx, m, c.dial);
            ctx.fillRect(0, 0, m.w, m.h);
        }
        var shadow = function(path, gap) {   // gap: the flat colour instead
            if (!m.shadowOn) return;
            ctx.save();
            ctx.beginPath();
            path();
            ctx.clip("evenodd");
            if (dark) {
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(dark, 0, 0, m.w, m.h);
            } else {
                ctx.fillStyle = bwPaint(ctx, m, gap ? c.dial : c.shadow);
                ctx.fillRect(0, 0, m.w, m.h);
            }
            ctx.restore();
        };
        shadow(function() {   // the bezel's: the dial, less the part in the light
            ctx.rect(0, 0, m.w, m.h);
            if (m.rectangular) {
                roundRectPath(ctx, L.band + L.shadow, L.band + L.shadow, m.w - 2 * L.band - L.shadow - 1, m.h - 2 * L.band - L.shadow - 1, L.corner - L.band - 3);
            } else circlePath(ctx, m.w / 2 + L.dial_lit_offset, m.h / 2 + L.dial_lit_offset, L.dial_lit_radius);
        });
        var tickShadow = function(deg) {
            var a = bezelPoint(m, deg, L.tick_inner, L.tick_inner_inset), b = bezelPoint(m, deg, L.tick_shadow_outer, L.tick_outer_inset), s = L.tick_shadow;
            shadow(function() {
                linePath(ctx, { x: a.x + s, y: a.y + s }, { x: a.x + idiv(b.x - a.x, 2) + s, y: a.y + idiv(b.y - a.y, 2) + s }, L.tick_width);
            }, m.bw);
        };
        for (i = 1; i < 12; i++) if (i !== 6) tickShadow(i * 30 - 90);
        [[digitPlaces(m).around12, L.corner_12], [digitPlaces(m).around6, L.corner_6]].forEach(function(a) {
            shadow(function() { roundRectPath(ctx, a[0][0] + L.shadow, a[0][1] + L.shadow, a[0][2], a[0][3], a[1]); });
        });
        ctx.restore();
    };

    // What the 12 and 6 are drawn on: the bezel, pattern and all (prv_fill_surrounds)
    var drawSurrounds = function(ctx, m, scale) {
        var L = m.L, a = digitPlaces(m).around12, b = digitPlaces(m).around6;
        ctx.save();
        ctx.beginPath();
        roundRectPath(ctx, a[0], a[1], a[2], a[3], L.corner_12);
        roundRectPath(ctx, b[0], b[1], b[2], b[3], L.corner_6);
        ctx.clip();
        if (m.bezelDrawn) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(m.bezelPicture, 0, 0, m.w, m.h);
        } else {
            ctx.fillStyle = bwPaint(ctx, m, m.colours.bg);
            ctx.fillRect(0, 0, m.w, m.h);
        }
        ctx.restore();
    };

    var drawTicks = function(ctx, m) {
        var L = m.L, c = m.colours, fill = bwPaint(ctx, m, c.markFill), places = digitPlaces(m), i, a, b;
        var hits = function(r, p, q) {   // prv_tick_hits
            for (var k = 0; k <= 4; k++) {
                var x = p.x + idiv((q.x - p.x) * k, 4), y = p.y + idiv((q.y - p.y) * k, 4);
                if (x >= r[0] - 1 && x <= r[0] + r[2] && y >= r[1] - 1 && y <= r[1] + r[3]) return true;
            }
            return false;
        };
        for (i = 1; i < 12; i++) {
            if (i === 6) continue;
            a = bezelPoint(m, i * 30 - 90, L.tick_inner, L.tick_inner_inset);
            b = bezelPoint(m, i * 30 - 90, L.tick_outer, L.tick_outer_inset);
            strokeLine(ctx, a, b, L.tick_width, c.ticks);
            strokeLine(ctx, a, b, L.tick_fill_width, fill);
        }
        for (i = 0; i < 60; i++) {
            if (i % 5 === 0) continue;
            a = bezelPoint(m, i * 6, L.minor_inner, L.minor_inner_inset);
            b = bezelPoint(m, i * 6, L.minor_outer, L.minor_outer_inset);
            if (!hits(places.around12, a, b) && !hits(places.around6, a, b)) strokeLine(ctx, a, b, L.minor_width, c.ticks);
        }
        var digits = function(font, colour) {
            fctxText(ctx, "12", font, m.w / 2 + L.twelve_x, places.twelveY, L.digits_size, colour, "center", "top");
            fctxText(ctx, "6", font, m.w / 2 + L.six_x, places.sixY, L.digits_size, colour, "center", "top");
        };
        if (m.bezelDrawn) digits("DIGITS_FILL", fill);
        digits("DIGITS", c.digits);
    };

    // Where the hands leave room for the date (prv_date_place)
    var datePlace = function(position, hour, minute) {
        var h = hour % 12, places = [["right", "left", "bottom"], ["left", "right", "bottom"], ["bottom", "right", "left"]][position];
        var taken = {
            right: (minute > 7 && minute < 23) || (h > 1 && h < 5),
            left: (minute > 37 && minute < 53) || (h > 7 && h < 11),
            bottom: (minute > 22 && minute < 38) || (h > 4 && h < 8)
        };
        return places.filter(function(p) { return !taken[p]; })[0];
    };
    var dateWords = function(m, f, longMonth) {   // prv_date_words: [first, second], or only the first. f: the format
        var months = (longMonth && m.names.longMonths) || m.names.months;
        var name = f === 1 || f === 2 || f === 7 ? months[SAMPLE.month] : f === 5 ? m.names.week : m.names.weekdays[SAMPLE.weekday];
        var number = f === 5 ? SAMPLE.week : SAMPLE.day;
        return f === 2 ? [String(number), name] : f === 3 ? [String(number)] : f === 4 ? [(number < 10 ? "0" : "") + number] : f >= 6 ? [name] : [name, String(number)];
    };
    // Text sizes: prv_usable_size, prv_scaled_size, prv_capitals, prv_text_width, prv_above (pixels over the letters)
    var BITMAP_SIZES = [8, 9, 10, 12, 14, 16, 20, 24], BITMAP_ABOVE = { 8: 1, 9: 2, 10: 2, 12: 2, 14: 3, 16: 3, 20: 5, 24: 5 };
    var usableSize = function(m, px) {
        return m.bw ? BITMAP_SIZES.filter(function(s) { return s <= px; }).pop() || BITMAP_SIZES[0] : Math.max(px, 7);
    };
    var scaledSize = function(m, px, percent) { return usableSize(m, idiv(px * percent + 50, 100)); };
    var capitals = function(px) { return idiv(px * 23 + 31, 32); };
    // The weather icons (black & white watches have fonts of their own for them: prv_next_piece, prv_piece_width)
    var WEATHER_ICON = /[\uF000-\uF0FF]/, ICON_MIDDLE = { W12: 15, W16: 20 };
    var iconHeight = function(m, px) { return m.bw ? (px >= 12 ? 18 : 13) : idiv(px * 83 + 63, 64); };
    var iconPieces = function(text, px) {
        return (text.match(/[\uF000-\uF0FF]|[^\uF000-\uF0FF]+/g) || []).map(function(piece, i, all) {
            var icon = WEATHER_ICON.test(piece), font = icon ? (px >= 12 ? "W16" : "W12") : "C" + px, width = 0;
            piece.split("").forEach(function(c) { var g = (PEBBLE_FONTS[font] || { glyphs: {} }).glyphs[c]; if (g) width += g[4]; });
            return { text: piece, icon: icon, font: font, width: width + (icon && i < all.length - 1 ? 2 : 0) };
        });
    };
    var textWidth = function(m, text, px) {
        var glyphs = (PEBBLE_FONTS[m.bw ? "C" + px : "TEXT"] || { glyphs: {} }).glyphs, sum = 0;
        if (m.bw && WEATHER_ICON.test(text)) return iconPieces(text, px).reduce(function(all, p) { return all + p.width; }, 0);
        text.split("").forEach(function(c) { if (glyphs[c]) sum += m.bw ? glyphs[c][4] : glyphs[c].adv * px; });
        return sum;
    };
    var dateLayout = function(m, place) {   // prv_date_layout (text middles in pixels)
        var f = m.shortSide && m.dateFormat <= 2 && place !== "bottom" ? 3 : m.dateFormat;   // prv_date_format
        var L = m.L, s = L.side, words = dateWords(m, f, f === 7), alone = words.length === 1;
        var wanted = scaledSize(m, L.date_size, m.sizes.date);
        var x = place === "bottom" ? L.date_bottom_x : place === "left" ? L.date_left_x : L.date_right_x;
        var y = place === "bottom" ? L.date_bottom_y : m.h / 2 - idiv(L.date_height - 1, 2), width = L.date_width;
        if (m.rectangular && place !== "bottom") {
            var sideMiddle = place === "right" ? s.right_middle : s.left_middle;
            width = s.width;
            x = sideMiddle - idiv(width, 2);
            if (s.second_line && !alone) {
                var each = wanted;
                while (each > L.date_size && Math.max(textWidth(m, words[0], each), textWidth(m, words[1], each)) > width) each = usableSize(m, each - 1);
                var more = each - L.date_size, first = m.h / 2 - idiv(s.height, 2) - more + s.text_y + more / 16;
                y = m.h / 2 - idiv(s.height, 2) - more;
                return { x: x, y: y, w: width, h: s.height + 2 * more, icons: { x: x, w: width }, size: each, words: words, wx: sideMiddle + s.weekday_16ths / 16,
                         dx: sideMiddle + s.day_16ths / 16, wy: first, dy: first + s.second_line + more };
            }
        }
        // one piece of text in a window that fits it, no longer than date_width
        var text = words.join(" "), size = wanted, wide, margin = L.date_shadow_full + 1;
        var room = function() {   // prv_date_room: a bigger one at the bottom can be longer, if it's clear of the ticks
            if (place !== "bottom" || m.sizes.date <= 100) return width;
            var down = L.date_bottom_y + L.date_height + idiv(capitals(size) - capitals(L.date_size) + 1, 2) - m.h / 2, reach = L.tick_inner - 4;
            return Math.max(width, Math.floor(Math.sqrt(reach * reach - down * down)) * 2);
        };
        var fitDate = function() {   // prv_fit_date
            wide = textWidth(m, text, size);
            while (size > usableSize(m, 0) && wide > room() + 0.5) { size = usableSize(m, size - 1); wide = textWidth(m, text, size); }
        };
        fitDate();
        if (f === 7 && ((size < 8 && size < wanted) || wide > room() + 0.5)) {     // no room for the long name
            text = dateWords(m, f)[0];
            size = wanted;
            fitDate();
        }
        var longer = room() - width;
        x -= idiv(longer, 2);
        width += longer;
        var taller = capitals(size) - capitals(L.date_size);
        if (taller < 0 && wanted >= L.date_size) taller = 0;
        y -= idiv(taller, 2);
        var fits = Math.min(width, 2 * margin + Math.ceil(wide));
        var left = x + (place === "right" ? width - fits : place === "left" ? 0 : idiv(width - fits, 2));
        var middle = left + fits / 2;                              // the middle of the shadow's top edge
        return { x: left, y: y, w: fits, h: L.date_height + taller, icons: place === "bottom" ? { x: L.date_bottom_x, w: L.date_width } : { x: left, w: fits },
                 size: size, words: [text], wx: middle, wy: y + L.date_text_y + taller / 2 + (L.date_size - size) * 7 / 16 };
    };
    // The two lines above the hands (prv_line_text, prv_line_room, prv_fit_line)
    var isIconLine = function(shows) { return shows >= 10 && shows <= 18; };   // prv_shows_icons
    var clockText = function(hour, minute, amPm) {
        return (hour % 12 || 12) + ":" + ("0" + minute).slice(-2) + (amPm ? (hour < 12 ? " AM" : " PM") : "");
    };
    var zoneTime = function(m, zone) {   // the preview's time, there
        var minutes = m.time.hour * 60 + m.time.minute, now = new Date();
        try {
            var there = new Date(now.toLocaleString("en-US", { timeZone: zone })), here = new Date(now.toLocaleString("en-US"));
            minutes += Math.round((there - here) / 60000);
        } catch (e) { return null; }
        return isNaN(minutes) ? null : (minutes % 1440 + 1440) % 1440;
    };
    var lineText = function(m, which, narrow) {
        var shows = m.shows[which], format = m.lineFormats[which], amPm = m.amPm[which];
        var highLow = (m.fahrenheit ? "61\u00b0 / 48\u00b0" : "16\u00b0 / 9\u00b0").replace(/ /g, narrow ? "" : " ");
        if (shows === 10) return "\uF002" + (m.fahrenheit ? "57\u00b0" : "14\u00b0");
        if (shows === 11) return "\uF002";
        if (shows === 12) return m.fahrenheit ? "57\u00b0" : "14\u00b0";
        if (shows === 13) return "\uF00D";
        if (shows === 14) return highLow;
        if (shows === 15) return "\uF00D" + highLow;
        if (shows === 16) return "\uF052" + clockText(17, 36, amPm);
        if (shows === 17 && narrow > 1) return clockText(7, 52) + "  " + clockText(17, 36);
        if (shows === 17) return "\uF051" + clockText(7, 52, amPm && !narrow) + " \uF052" + clockText(17, 36, amPm && !narrow);
        if (shows === 18) return "\uF099";
        if (shows === 19) {
            var info = config.meta && config.meta.activeWatchInfo, language = String(getVal("DateLanguage", "auto"));
            if (language === "auto") language = (info && info.language) || "en_US";
            return "8" + ([language.slice(0, 2) === "en" ? "," : ".", ",", ".", ""][m.separator] || "") + "432";
        }
        if (shows === 20) {
            var there = zoneTime(m, m.zones[which].name);
            return (m.zones[which].label ? m.zones[which].label + " " : "") + (there === null ? "--" : clockText(idiv(there, 60), there % 60, amPm));
        }
        if (shows === 1) return String(SAMPLE.battery);
        if (shows === 2) return m.customText;
        if (shows === 8) return dateWords(m, format, true).join(" ");
        if (shows < 3 || shows > 7) return "";
        var text = APP_TEXTS[shows - 3];
        if (!text) return "APP " + (shows - 2);   // (not known until the watch has shown it)
        if (text.charCodeAt(0) !== 1) return fontText(m.bw, text);
        var when = new Date(parseInt(text.slice(1), 10) * 1000);
        if (Math.abs(when - Date.now()) >= 86400000) return when.getDate() + " " + m.names.months[when.getMonth()];
        return clockText(when.getHours(), when.getMinutes(), amPm);
    };
    var lineRoom = function(m, top) {
        var L = m.L, half;
        if (m.rectangular) {
            half = m.w / 2 - Math.max(L.band + L.shadow, idiv(L.tick_inner_inset, 16) + idiv(L.tick_width, 2) + L.tick_shadow);
        } else {
            var up = m.h / 2 - top + L.dial_lit_offset;
            half = Math.floor(Math.sqrt(L.dial_lit_radius * L.dial_lit_radius - up * up)) - L.dial_lit_offset;
        }
        return (half - 3) * 2;
    };
    var fitLine = function(m, which, text, size, top) {   // { text, size }
        var width = function(px) { return textWidth(m, text, px); };
        var accents = /[^\x00-\x7F]/.test(text);   // these stand above the letters, where a round dial is narrower
        var room = lineRoom(m, top - (accents ? idiv(size, 3) : 0)), px = size, smallest = usableSize(m, idiv(Math.min(size, m.L.logo_size) * 2, 3));
        while (px > smallest && width(px) > room) px = usableSize(m, px - 1);
        if (isIconLine(m.shows[which]) && width(px) > room) {   // (never cut short: it'd be a wrong number)
            for (var narrow = 1; narrow <= 2; narrow++) {
                text = lineText(m, which, narrow);
                px = size;
                while (px > usableSize(m, 0) && width(px) > room) px = usableSize(m, px - 1);
                if (width(px) <= room) break;
            }
            return { text: text, size: px, font: "C" + px };
        }
        while (text && width(px) > room) text = text.slice(0, -1).replace(/ +$/, "");
        return { text: text, size: px, font: "C" + px };
    };
    var lineHeight = function(m, which, size) {   // prv_line_height
        var shows = m.shows[which], height = isIconLine(shows) ? iconHeight(m, size) : capitals(size);
        return shows === 12 || shows === 14 ? idiv(height * 2 + 2, 3) : height;
    };
    var linesLimit = function(m) {   // prv_lines_limit: how far down the second line can go
        var L = m.L;
        if (!m.date) return m.h / 2 - L.second_hub - 3;
        var size = scaledSize(m, L.date_size, m.sizes.date), taller = capitals(size) - capitals(L.date_size), two = !m.shortSide && m.dateFormat <= 2;
        var half = idiv(L.date_height + (two || taller < 0 ? 0 : taller) + 1, 2);
        if (m.rectangular && L.side.second_line && two) half = idiv(L.side.height, 2) + Math.max(0, size - L.date_size);
        return m.h / 2 - half - 1;
    };
    var secondTop = function(m, size, line) {   // prv_second_top
        var L = m.L, top = line + L.logo_y - L.battery_line_y;
        return isIconLine(m.shows[1]) ? Math.max(top, line + L.battery_line_height + 2 + idiv(lineHeight(m, 1, size) + 1, 2) - idiv(size * 7, 16)) : top;
    };
    var scaleLines = function(m) {   // prv_place_lines: how big each is, and where, and the battery line's top
        var L = m.L, usual = L.battery_size, size = scaledSize(m, usual, m.sizes.top), icons = isIconLine(m.shows[0]);
        var second = scaledSize(m, m.shows[1] === 2 ? L.logo_size : usual, m.sizes.second), words = lineText(m, 0, 0);
        var accents = /[^\x00-\x7F]/.test(words), high = /[\u00C0-\u07FF]/.test(words);
        var least = Math.min(size, icons ? usableSize(m, 0) : usual), limit = linesLimit(m), middle, line, over, top;
        for (;; size = usableSize(m, size - 1)) {
            var bigger = size > usual, half = idiv(lineHeight(m, 0, size) + 1, 2);
            var above = L.around_12[1] + L.around_12[3] + L.shadow + 2 + (bigger && high ? idiv(size, 4) : 0);
            middle = (m.line ? L.battery_y : L.battery_y_no_line) + idiv(usual * 7, 16);
            line = L.battery_line_y;
            over = 0;
            if (bigger || icons) {
                middle = Math.max(middle, above + half);
                var gap = !bigger ? 2 : m.shows[0] === 19 ? 3 + idiv(size, 8) : 3;   // (the comma hangs below)
                var next = middle + half + gap - (m.line ? 0 : L.battery_line_height);
                var up = Math.max(0, Math.min(next - line, middle - above - half));
                middle -= up;
                line = Math.max(line, next - up);
                var bottom = line + L.battery_line_height;
                if (m.shows[1]) bottom = secondTop(m, second, line) + idiv(second * 7, 16) + idiv(lineHeight(m, 1, second) + 1, 2);
                over = bottom - limit;
            }
            top = middle - idiv(size * 7, 16);
            if (size <= least) break;
            if ((over <= 0 || line === L.battery_line_y) &&
                (!bigger || textWidth(m, words, size) <= lineRoom(m, top - (accents ? idiv(size, 3) : 0)))) break;
        }
        if (over > 0 && line > L.battery_line_y) {
            var back = Math.min(over, line - L.battery_line_y);
            line -= back;
            top -= idiv(back, 2);
        }
        return { line: line, lines: [{ size: size, top: top }, { size: second, top: secondTop(m, second, line) }] };
    };
    var SIGN_SIZES = [10, 12, 14, 16, 20, 24, 28, 32];   // black & white watches' (SIGN_FONTS)
    var placeIcons = function(m, d, place) {   // prv_place_icons, with both showing: their size, and where each one's square is
        var L = m.L, box = place === "bottom" ? d.icons : { x: d.x, w: d.w }, below = d.y + d.h + L.icon_below, space = L.icon_above - L.icon_size;
        var room = place === "bottom" ? d.y - space - m.h / 2 - L.hub - 2 : L.around_6[1] - 1 - below;
        var size = idiv(L.icon_size * m.sizes.icons + 50, 100);
        var halfRoom = function(size) {   // prv_icons_room
            return idiv(lineRoom(m, m.h / 2 - idiv(d.h + 1, 2) - L.icon_below - idiv(L.icon_height * size + idiv(L.icon_size, 2), L.icon_size)), 2);
        };
        if (size > L.icon_size) size = Math.min(size, Math.max(room, L.icon_size));
        while (place !== "bottom" && size > L.icon_size && size * 2 > halfRoom(size)) size--;
        if (m.bw) size = SIGN_SIZES.filter(function(s) { return s <= size; }).pop() || SIGN_SIZES[0];
        var height = idiv(L.icon_height * size + idiv(L.icon_size, 2), L.icon_size), blank = idiv(height, 6);
        var ink = size - 2 * blank, gap = idiv(height, 3), width = ink + gap + size;
        var x = box.x + idiv(box.w, 2) - idiv(width, 2), y = d.y - space - size;
        if (place !== "bottom") {
            y = below;
            var half = halfRoom(size);
            x = Math.max(Math.min(x, m.w / 2 + half - width), m.w / 2 - half);
        }
        return { size: size, y: y, lost: x - blank, quiet: x + ink + gap };
    };
    var drawLine = function(ctx, m, which, size, top, colour) {   // which: 0 the top line, 1 the second
        var words = lineText(m, which, 0), first = which === 0;
        if (first && size <= m.L.battery_size && !isIconLine(m.shows[0]) && /[^\x00-\x7F]/.test(words)) top += m.L.deeper;   // (clear of the 12's shadow: prv_fit_line)
        var fit = fitLine(m, which, words, size, top);
        if (m.bw && WEATHER_ICON.test(fit.text)) {   // prv_draw_bitmap_text
            var x = m.w / 2 - idiv(textWidth(m, fit.text, fit.size) + 1, 2), y = top - BITMAP_ABOVE[fit.size] + idiv(size - fit.size, 2);
            iconPieces(fit.text, fit.size).forEach(function(p) {
                var up = p.icon ? idiv(ICON_MIDDLE[p.font], 2) - BITMAP_ABOVE[fit.size] - idiv(capitals(fit.size), 2) : 0;
                pebbleText(ctx, p.text, p.font, { x: x, y: y - up, w: 200, h: 40 }, colour, "left");
                x += p.width;
            });
        } else if (m.bw) {
            pebbleText(ctx, fit.text, fit.font, { x: 0, y: top - BITMAP_ABOVE[fit.size] + idiv(size - fit.size, 2), w: m.w, h: 40 }, colour, "center");
        } else fctxText(ctx, fit.text, "TEXT", m.w / 2, top + (size - fit.size) * 7 / 16, fit.size, colour, "center", "top");
    };
    var drawText = function(ctx, m, text, size, x, y, colour) {   // (bitmap text sits lower in its box)
        if (m.bw) {
            pebbleText(ctx, text, "C" + size, { x: Math.floor(x) - 50, y: Math.floor(y + 0.5) - BITMAP_ABOVE[size], w: 100, h: 40 }, colour, "center");
        } else fctxText(ctx, text, "TEXT", x, y, size, colour, "center", "top");
    };

    // How far each hand's shadow is moved, as in Titanium.c
    var HUB_SHADOW = 3;   // colour watches: what the hands turn on
    var HAND_SHADOWS = { colour: { hour: 2, minute: 3, second: 4, secondWidth: 3 }, bw: { hour: 1, minute: 1, second: 2, secondWidth: 1 } };
    // Where the hands and their shadows go
    var handPlaces = function(m) {
        var L = m.L, sizes = HAND_SHADOWS[m.bw ? "bw" : "colour"], centre = { x: m.w / 2, y: m.h / 2 };
        var by = { hour: sizes.hour, minute: sizes.minute, second: sizes.second, secondWidth: sizes.secondWidth };
        if (!m.bw) ["hour", "minute", "second"].forEach(function(k) { by[k] = L.hand_shadow(sizes[k]); });
        var place = function(deg, from, length, move, shadowWidth) {
            // colour watches: the shadow stops at most a pixel past the hand's tip (prv_draw_shadow_line)
            var a = deg * Math.PI / 180, past = idiv(Math.round(1000 * move * (Math.cos(a) + Math.sin(a))), 1000);
            var end = polar(m, deg, !m.bw && past > 1 ? length - (past - 1) : length);
            return { deg: deg, from: from, tip: polar(m, deg, length), shadowWidth: shadowWidth,
                     shadow: [{ x: from.x + move, y: from.y + move }, { x: end.x + move, y: end.y + move }] };
        };
        var side = m.date ? datePlace(m.datePosition, m.time.hour, m.time.minute) : "right", left = side === "left";   // prv_hour_angle, prv_minute_angle
        return {
            hour: place(m.aside ? (left ? 30 : side === "bottom" ? 0 : 150) : (m.time.hour % 12) * 30 + idiv(m.time.minute, 2) - 90, centre, m.rectangular ? L.rect_hour_length : L.hour_length, by.hour, L.hour_width),
            minute: place(m.aside ? (left ? 0 : 180) : m.time.minute * 6 - 90, centre, m.rectangular ? L.rect_minute_length : L.minute_length, by.minute, L.minute_width),
            second: place(m.second * 6 - 90, polar(m, m.second * 6 + 90, L.second_tail),
                          (m.rectangular ? L.rect_second_length : L.second_length) - Math.max(0, idiv(m.secondWidth - L.second_width, 2)),
                          by.second, Math.max(1, by.secondWidth + m.secondWidth - L.second_width))
        };
    };

    var paintPreview = function(ctx, m, scale) {
        var c = m.colours, L = m.L, place = datePlace(m.datePosition, m.time.hour, m.time.minute), d = dateLayout(m, place);
        drawDial(ctx, m, scale);
        drawSurrounds(ctx, m, scale);
        drawTicks(ctx, m);
        var hands = handPlaces(m);
        if (m.darkPicture) {   // the hands' shadows on a pattern make it a step darker (background_shade_line)
            ["hour", "minute", "second"].forEach(function(k) {
                if (k === "second" && !m.seconds) return;
                ctx.save();
                ctx.beginPath();
                linePath(ctx, hands[k].shadow[0], hands[k].shadow[1], hands[k].shadowWidth);
                if (k === "hour") circlePath(ctx, m.w / 2 + L.hand_shadow(HUB_SHADOW), m.h / 2 + L.hand_shadow(HUB_SHADOW), L.hub);
                ctx.clip();
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(m.darkPicture, 0, 0, m.w, m.h);
                ctx.restore();
            });
        }
        if (m.icons) {
            var icons = placeIcons(m, d, place);
            [["z", icons.lost], ["\uE061", icons.quiet]].forEach(function(icon) {
                if (m.bw) pebbleText(ctx, icon[0], "ICONS" + icons.size, { x: icon[1], y: icons.y, w: icons.size, h: icons.size }, c.icons, "left");
                else fctxText(ctx, icon[0], "ICONS", icon[1], icons.y, icons.size, c.icons, "left", "top");
            });
        }
        if (m.date) {
            var second = d.words[1], wide = d.w;
            ctx.fillStyle = bwPaint(ctx, m, c.windowShadow);
            ctx.fillRect(d.x, d.y, wide, d.h);
            ctx.fillStyle = bwPaint(ctx, m, c.window);
            ctx.fillRect(d.x + L.date_shadow, d.y + L.date_shadow, wide - L.date_shadow, d.h - L.date_shadow);
            drawText(ctx, m, d.words[0], d.size, d.wx, d.wy, c.date);
            if (second) drawText(ctx, m, second, d.size, d.dx, d.dy, c.date);
            if (!m.bw && m.shadowOn) {   // prv_shade_date_window: the shadow goes over the text, a step darker
                ctx.save();
                ctx.beginPath();
                ctx.rect(d.x, d.y, wide, L.date_shadow);
                ctx.rect(d.x, d.y + L.date_shadow, L.date_shadow, d.h - L.date_shadow);
                ctx.clip();
                ctx.fillStyle = c.windowShadow;
                ctx.fillRect(d.x, d.y, wide, d.h);
                var dim = rgbArrayToHex(hexToRgbArray(c.date).map(function(v) { return Math.max(0, v - 85); }));
                drawText(ctx, m, d.words[0], d.size, d.wx, d.wy, dim);
                if (second) drawText(ctx, m, second, d.size, d.dx, d.dy, dim);
                ctx.restore();
            }
        }
        var text = scaleLines(m);
        text.lines.forEach(function(line, i) { drawLine(ctx, m, i, line.size, line.top, c.text); });
        if (m.line) {
            var width = idiv(SAMPLE.battery * L.battery_line_width, 100);
            ctx.fillStyle = c.line;
            ctx.fillRect(m.w / 2 - idiv(width, 2), text.line, width, L.battery_line_height);
        }

        // the hands (prv_draw_hour_and_minute, prv_second_update_proc)
        var handShadow = bwPaint(ctx, m, c.handShadow), under = [];   // under: what later shadows fall on
        var shadowOf = function(h) {
            if (!m.shadowOn) return;
            if (!m.pattern) { strokeLine(ctx, h.shadow[0], h.shadow[1], h.shadowWidth, handShadow); return; }
            if (!m.darkPicture) return;
            under.forEach(function(u) {   // (the pattern itself was darkened before the text)
                ctx.save();
                ctx.beginPath();
                linePath(ctx, h.shadow[0], h.shadow[1], h.shadowWidth);
                ctx.clip();
                strokeLine(ctx, u[0], u[1], u[2], u[3]);
                ctx.restore();
            });
        };
        var hand = function(h, width, fillWidth, edge, fill) {
            var from = polar(m, h.deg, L.hand_fill_start);
            shadowOf(h);
            strokeLine(ctx, h.from, h.tip, width, c[edge]);
            strokeLine(ctx, from, h.tip, fillWidth, c[fill]);
            under.push([h.from, h.tip, width, c[edge + "Shaded"]], [from, h.tip, fillWidth, c[fill + "Shaded"]]);
        };
        if (!m.pattern && !m.bw && m.shadowOn) {
            ctx.save();
            ctx.translate(L.hand_shadow(HUB_SHADOW), L.hand_shadow(HUB_SHADOW));
            fillCircle(ctx, m, L.hub, handShadow);
            ctx.restore();
        }
        hand(hands.hour, L.hour_width, L.hour_fill_width, "hourEdge", "hour");
        fillCircle(ctx, m, L.hub, c.hourEdge);
        hand(hands.minute, L.minute_width, L.minute_fill_width, "minuteEdge", "minute");
        if (m.seconds) {
            shadowOf(hands.second);
            strokeLine(ctx, hands.second.from, hands.second.tip, m.secondWidth, c.second);
            fillCircle(ctx, m, L.second_hub, c.second);
        }
        fillCircle(ctx, m, L.hub_fill, c.centre);
    };

    // Every setting that changes the preview
    var PREVIEW_WATCHED_KEYS = ["PreviewPlatformOverride", "DialShape", "EnableDate", "DateFormat", "DatePosition", "ShortSideDate", "ShadowOffset", "DateLanguage", "TopLine", "SecondLine", "TopDateFormat", "SecondDateFormat", "TopSize", "SecondSize", "DateSize", "IconSize", "EnableBatteryLine",
        "TopAmPm", "SecondAmPm", "TopTimeZone", "SecondTimeZone", "TopZoneLabel", "SecondZoneLabel", "StepSeparator", "WeatherUnit", "SecondHandWidth",
        "LogoText", "SecondsMode", "SecondsSticky", "SecondsRest", "ShakeAside", "ThemeSelect", "BWThemeSelect", "ShadowOn", "BWShadowOn", "BackgroundStyle", "BezelStyle", "BWDialColour", "BWBezelColour", "ShowBTQTIcons",
        "DateWindowStyle", "CustomDateWindow", "CustomDateText", "CustomDateShadow"].concat(PIC_KEYS, BEZEL_PIC_KEYS, CUSTOM_COLOUR_KEYS);
    // Text boxes to redraw on as the user types (they only send 'change' on losing focus)
    var PREVIEW_TYPED_KEYS = ["LogoText", "TopZoneLabel", "SecondZoneLabel"];

    var previewFontsReady = null;
    var loadPreviewFonts = function() {
        if (previewFontsReady) return previewFontsReady;
        if (!PREVIEW_FONTS.length || typeof FontFace === 'undefined' || !document.fonts) {
            previewFontsReady = Promise.resolve();
            return previewFontsReady;
        }
        previewFontsReady = Promise.all(PREVIEW_FONTS.map(function(f) {
            return new FontFace(f.family, "url(data:font/woff2;base64," + f.b64 + ")").load();
        })).then(function(faces) {
            faces.forEach(function(face) { document.fonts.add(face); });
        }).catch(function(err) {
            console.error("Preview font load failed, falling back to system fonts:", err);
        });
        return previewFontsReady;
    };

    // ---- Canvas placement ----
    // Every "text" item in config.js whose id starts with WATCH_PREVIEW becomes a preview canvas.
    // The first is pinned to the top of the page: moved out of its "text" item (whose small box
    // would leave it no room to stay put) to sit directly in Clay's page-long <form>, with
    // position: sticky. If the web view takes that, the other previews are hidden; if not, they
    // stay spread down the page.
    var PREVIEW_ANCHOR_IDS = ["WATCH_PREVIEW", "WATCH_PREVIEW_2", "WATCH_PREVIEW_3", "WATCH_PREVIEW_4"];   // (older Clay)
    var getPreviewAnchorIds = function() {
        if (typeof config.getAllItems !== 'function') return PREVIEW_ANCHOR_IDS;
        var ids = [];
        config.getAllItems().forEach(function(item) {
            if (item.id && /^WATCH_PREVIEW/.test(item.id) && ids.indexOf(item.id) === -1) ids.push(item.id);
        });
        return ids;
    };

    var previewInstances = [];   // [{ id, canvas, ctx, pinned, sizeIcon }]
    var previewBuiltIds = [];
    var stickyPreview = false;
    var PREVIEW_SMALL_PCT = 60;   // the pinned preview's size, folded
    var previewSmall = true;
    try { previewSmall = window.localStorage.getItem(FACE_ID + "PreviewFull") !== "1"; } catch (e) { /* default */ }

    var sizeIconSvg = function(d) {
        return '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#FFFFFF" stroke-width="2" ' +
               'stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>';
    };
    var SIZE_ICON_EXPAND = sizeIconSvg("M12 3h5v5M17 3l-6 6M8 17H3v-5M3 17l6-6");
    var SIZE_ICON_SHRINK = sizeIconSvg("M16 9h-5V4M11 9l6-6M4 11h5v5M9 11l-6 6");
    var previewCssWidth = function(inst, w) {
        return inst.pinned && previewSmall ? Math.round(w * PREVIEW_SMALL_PCT / 100) : w;
    };

    // Moves the first preview's wrapper to the top of the form and pins it. True if it pinned.
    var pinPreview = function(wrapper, item) {
        var form = document.getElementById ? document.getElementById("main-form") : null;
        if (!form || !wrapper.style || !window.getComputedStyle) return false;
        var top = wrapper;
        while (top && top.parentNode !== form) top = top.parentNode;
        if (!top) return false;
        wrapper.style.position = '-webkit-sticky';
        wrapper.style.position = 'sticky';
        wrapper.style.top = '0';
        wrapper.style.zIndex = '50';   // under the colour picker (100)
        wrapper.style.padding = '8px 0';
        var bodyStyle = window.getComputedStyle(document.body);   // full width, over the body's padding
        wrapper.style.marginLeft = '-' + bodyStyle.paddingLeft;
        wrapper.style.marginRight = '-' + bodyStyle.paddingRight;
        wrapper.style.background = bodyStyle.backgroundColor || '#333333';
        wrapper.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.5)';
        form.insertBefore(wrapper, top);
        var pos = window.getComputedStyle(wrapper).position;
        if (pos !== 'sticky' && pos !== '-webkit-sticky') return false;
        if (item) item.hide();   // the anchor's now-empty box
        return true;
    };

    // Titanium: a button beside the preview, as Offset's, to see the hands aside: on the watch that only lasts a moment.
    // Orange while they are. Only there while a shake does that. Not a setting
    var showAside = false, asideButton = null;
    // On its side, or on a narrow phone, there may not be room for it beside a preview in the middle: the preview moves left
    var fitAsideButton = function() {
        var holder = asideButton && asideButton.parentNode, box = holder && holder.parentNode;
        if (!box || asideButton.style.position === "static" || !asideButton.getBoundingClientRect) return;
        holder.style.left = "0";
        if (asideButton.style.display === "none") return;
        var edges = box.getBoundingClientRect(), over = asideButton.getBoundingClientRect().right + 4 - edges.right;
        var spare = holder.getBoundingClientRect().left - edges.left - 2;
        if (over > 0 && spare > 0) holder.style.left = -Math.min(over, spare) + "px";
    };
    var updateAsideButton = function() {
        var can = getBoolVal("ShakeAside", false);
        if (!can) showAside = false;
        if (!asideButton) return;
        asideButton.style.display = can ? "inline-block" : "none";
        asideButton.style.background = showAside ? "#ff4700" : "transparent";
        asideButton.style.color = showAside ? "#fff" : "";
        asideButton.setAttribute("aria-pressed", showAside ? "true" : "false");
        fitAsideButton();
    };
    var addAsideButton = function(holder) {
        asideButton = document.createElement("div");
        asideButton.id = "aside-button";
        asideButton.style.cssText = "position:absolute;left:100%;top:0;margin-left:6px;padding:4px 6px;line-height:16px;" +
            "font-size:12px;border:1px solid #888;border-radius:12px;white-space:nowrap;cursor:pointer";
        asideButton.textContent = "Aside";
        asideButton.setAttribute("role", "button");
        asideButton.setAttribute("aria-label", "Show the hands moved aside");
        asideButton.addEventListener("click", function() {
            showAside = !showAside;
            updateAsideButton();
            drawPreview();
        });
        holder.appendChild(asideButton);
        updateAsideButton();
    };

    var ensurePreviewCanvases = function() {
        var anchorIds = getPreviewAnchorIds();
        var spares = [];
        for (var i = 0; i < anchorIds.length; i++) {
            var id = anchorIds[i];
            if (previewBuiltIds.indexOf(id) >= 0) continue;
            // A "text" item's id is a ClayItem property, not an HTML id: go through its
            // $manipulatorTarget (the inner <p>)
            var anchor = config.getItemById(id);
            var container = anchor && anchor.$manipulatorTarget ? (anchor.$manipulatorTarget[0] || anchor.$manipulatorTarget) : null;
            if (!container || !container.parentNode) continue;   // not in this watch's page

            var wrapper = document.createElement('div');
            wrapper.style.display = 'flex';
            wrapper.style.justifyContent = 'center';
            wrapper.style.padding = '12px 0';
            var canvas = document.createElement('canvas');
            canvas.style.height = 'auto';
            canvas.style.maxWidth = '100%';
            canvas.style.border = '1px solid #888';
            wrapper.appendChild(canvas);
            container.parentNode.replaceChild(wrapper, container);

            previewBuiltIds.push(id);
            var inst = { id: id, canvas: canvas, ctx: canvas.getContext('2d'), pinned: false };
            if (previewBuiltIds.length === 1) {
                var pinned = false;
                try { pinned = pinPreview(wrapper, anchor); } catch (e) { console.error("Couldn't pin the preview:", e); }
                if (pinned) {
                    stickyPreview = inst.pinned = true;
                    var toggleSize = function() {
                        previewSmall = !previewSmall;
                        try { window.localStorage.setItem(FACE_ID + "PreviewFull", previewSmall ? "0" : "1"); } catch (e) { /* memory only */ }
                        drawPreview();
                    };
                    // The size icon sits just off the canvas's bottom-right corner: beside the face,
                    // not over it (outside the circle on round watches)
                    var holder = document.createElement('div');
                    holder.style.position = 'relative';
                    holder.style.display = 'inline-block';
                    holder.style.lineHeight = '0';
                    wrapper.replaceChild(holder, canvas);
                    holder.appendChild(canvas);
                    var icon = document.createElement('div');
                    icon.style.position = 'absolute';
                    icon.style.left = '100%';
                    icon.style.bottom = '0';
                    icon.style.marginLeft = '6px';
                    icon.style.padding = '4px';
                    icon.style.opacity = '0.7';
                    icon.style.cursor = 'pointer';
                    icon.setAttribute('role', 'button');
                    icon.setAttribute('aria-label', 'Change preview size');
                    holder.appendChild(icon);
                    inst.sizeIcon = icon;
                    addAsideButton(holder);
                    canvas.style.cursor = 'pointer';
                    canvas.addEventListener('click', toggleSize);
                    icon.addEventListener('click', toggleSize);
                }
            } else {
                spares.push(anchor);
            }
            previewInstances.push(inst);
        }
        if (stickyPreview) {   // the pinned preview stands in for the rest
            spares.forEach(function(a) { a.hide(); });
            previewInstances = previewInstances.filter(function(p) { return p.pinned; });
        }
        return previewInstances.length > 0;
    };

    // The preview is a nicety: if it fails, say so on the preview (visible on a phone) and leave
    // the rest of the page working
    var drawPreview = function() {
        try {
            drawPreviewUnsafe();
        } catch (err) {
            console.error("Preview failed to draw:", err);
            try {
                previewInstances.forEach(function(inst) {
                    var c = inst.canvas, ctx = c && c.getContext && c.getContext("2d");
                    if (!ctx) return;
                    ctx.save();
                    ctx.setTransform(1, 0, 0, 1, 0, 0);
                    var size = Math.max(10, Math.round(c.width / 22));
                    ctx.font = size + "px sans-serif";
                    ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
                    ctx.fillRect(0, c.height - size * 5, c.width, size * 5);
                    ctx.fillStyle = "#ff6060";
                    var text = "Preview error: " + (err && (err.message || err)) +
                               (err && err.stack ? " @ " + String(err.stack).split("\n").slice(0, 2).join(" ") : "");
                    var words = text.split(" "), line = "", y = c.height - size * 4;
                    words.forEach(function(word) {
                        if (ctx.measureText(line + word).width > c.width - 8 && line) { ctx.fillText(line, 4, y); y += size; line = ""; }
                        line += word + " ";
                    });
                    ctx.fillText(line, 4, y);
                    ctx.restore();
                });
            } catch (e) { /* nothing more to do */ }
        }
    };

    var drawPreviewUnsafe = function() {
        if (!ensurePreviewCanvases()) return;
        var model = getPreviewModel();
        // 2-3x, so shapes stay crisp when the canvas is scaled up
        var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 2;
        var scale = Math.max(2, Math.min(3, Math.ceil(dpr)));
        previewInstances.forEach(function(inst) {
            inst.canvas.width = model.w * scale;
            inst.canvas.height = model.h * scale;
            inst.canvas.style.width = previewCssWidth(inst, model.w) + 'px';
            if (inst.sizeIcon) inst.sizeIcon.innerHTML = previewSmall ? SIZE_ICON_EXPAND : SIZE_ICON_SHRINK;
            inst.canvas.style.borderRadius = model.round ? '50%' : '4px';
            inst.ctx.save();
            inst.ctx.scale(scale, scale);
            paintPreview(inst.ctx, model, scale);
            inst.ctx.restore();
        });
        fitAsideButton();
    };

    var initPreview = function() {
        PREVIEW_WATCHED_KEYS.forEach(function(key) {
            var item = config.getItemByMessageKey(key);
            if (item) item.on('change', drawPreview);
        });
        PREVIEW_TYPED_KEYS.forEach(function(key) {
            var input = inputOf(config.getItemByMessageKey(key));
            if (input && input.addEventListener) input.addEventListener('input', drawPreview);
        });
        drawPreview();                         // system fonts first,
        loadPreviewFonts().then(drawPreview);  // then again with the real ones
    };

    // =================================================================
    // Tabs (and landscape)
    // =================================================================
    // FACE: the tabs and the headings ("heading" items' text) that go in each. Each setting goes
    // with the heading above it; what comes before a section's first heading goes with that
    // heading. Tabs hide with their own class, so Clay's hide/show still works inside a tab.
    // Only the last Save button is kept, at the end of whichever tab is open.
    var TABS = [
        { name: "Dial", heads: ["Features", "Text", "Weather", "Date", "Second Hand", "All the Hands", "Sleep"] },
        { name: "Colours", heads: ["Background", "Colours", "Custom Colours"] },
        { name: "Bluetooth", heads: ["Bluetooth & Quiet Time"] }
    ];
    // FACE (optional): move items between tabs or sections before they're tagged
    var beforeTabs = function(form, tabOfHeading) { };
    // FACE (optional): controls that sit under the pinned preview, above the tab bar (Phoenix's
    // Day/Night preview switch). `box` is the pinned preview's box (or the tab bar's own holder
    // when the preview couldn't be pinned). They stay with the preview in landscape.
    // (Titanium's one button is beside the preview: it's only down here if there's no pinned preview)
    var underPreview = function(box) {
        if (asideButton) return;
        addAsideButton(box);
        asideButton.style.position = "static";
        asideButton.style.margin = "0 0 8px";
    };
    // FACE (optional): runs whenever a tab is shown (at the start too), with the tab's name
    // (Phoenix: the preview shows night colours on the Night tab)
    var onTabChange = function(tabName, byUser) { };

    var initTabs = function() {
        var form = document.getElementById ? document.getElementById("main-form") : null;
        if (!form || !form.querySelectorAll) return;
        var tabOfHeading = function(el) {
            var text = (el.textContent || "").trim().toLowerCase();
            for (var t = 0; t < TABS.length; t++) {
                for (var h = 0; h < TABS[t].heads.length; h++) {
                    if (TABS[t].heads[h].toLowerCase() === text) return t;
                }
            }
            return -1;
        };
        beforeTabs(form, tabOfHeading);

        var sections = [].slice.call(form.querySelectorAll(".section"));
        var tagged = [];   // [{ el, tab }]
        sections.forEach(function(section) {
            var comps = [].slice.call(section.children);
            var tab = -1;
            comps.some(function(c) {
                if (c.classList.contains("component-heading")) { tab = tabOfHeading(c); return tab >= 0; }
                return false;
            });
            comps.forEach(function(c) {
                if (c.classList.contains("component-heading")) {
                    var t = tabOfHeading(c);
                    if (t >= 0) tab = t;
                }
                if (c.classList.contains("component-submit")) return;
                tagged.push({ el: c, tab: tab });
            });
        });
        if (!tagged.length) return;
        var submits = [].slice.call(form.querySelectorAll(".component-submit"));
        submits.forEach(function(c, k) { if (k < submits.length - 1) c.classList.add(FACE_ID + "-tab-off"); });

        var style = document.createElement("style");
        style.textContent =
            "." + FACE_ID + "-tab-off { display: none !important; }" +
            "." + FACE_ID + "-tabs { display: flex; width: 100%; overflow-x: auto; scrollbar-width: none; margin-top: 8px;" +
            "  border-top: 1px solid #484848; }" +
            "." + FACE_ID + "-tabs::-webkit-scrollbar { display: none; }" +
            "." + FACE_ID + "-tabs button { flex: 1 1 auto; width: auto !important; min-width: 0 !important; height: auto !important;" +
            "  line-height: 1.2 !important; margin: 0 !important; padding: 11px 6px 8px; background: none !important;" +
            "  border: 0; border-radius: 0; border-bottom: 3px solid transparent; box-shadow: none; color: #bbb;" +
            "  font: inherit; font-size: 15px; text-transform: none; white-space: nowrap; }" +
            "." + FACE_ID + "-tabs button.on { color: #fff; border-bottom-color: #ff4700; }";
        document.head.appendChild(style);

        // The bar goes in the pinned preview, so it stays on screen; if the preview couldn't be
        // pinned, it's pinned on its own at the top of the settings
        var pinned = null;
        previewInstances.forEach(function(p) { if (p.pinned) pinned = p.canvas; });
        while (pinned && pinned.parentNode !== form) pinned = pinned.parentNode;
        var bar = document.createElement("div");
        bar.className = FACE_ID + "-tabs";
        bar.setAttribute("role", "tablist");
        var marker = document.createElement("div");   // where the settings start, to scroll back to
        if (pinned) {
            pinned.style.flexDirection = "column";
            pinned.style.alignItems = "center";
            pinned.style.paddingBottom = "0";
            try { underPreview(pinned); } catch (e) { console.log('underPreview: ' + e); }
            pinned.appendChild(bar);
            form.insertBefore(marker, pinned);
        } else {
            var holder = document.createElement("div");
            holder.style.position = "-webkit-sticky";
            holder.style.position = "sticky";
            holder.style.top = "0";
            holder.style.zIndex = "50";
            holder.style.background = "#333333";
            try { underPreview(holder); } catch (e) { console.log('underPreview: ' + e); }
            holder.appendChild(bar);
            form.insertBefore(holder, sections[0]);
            form.insertBefore(marker, holder);
        }

        var buttons = TABS.map(function(t, i) {
            var b = document.createElement("button");
            b.type = "button";
            b.textContent = t.name;
            b.setAttribute("role", "tab");
            b.addEventListener("click", function() { select(i, true); });
            bar.appendChild(b);
            return b;
        });
        var select = function(i, byUser) {
            buttons.forEach(function(b, k) {
                b.classList.toggle("on", k === i);
                b.setAttribute("aria-selected", k === i ? "true" : "false");
            });
            tagged.forEach(function(t) { t.el.classList.toggle(FACE_ID + "-tab-off", t.tab !== i); });
            sections.forEach(function(section) {   // (no empty section boxes)
                var any = tagged.some(function(t) { return t.tab === i && t.el.parentNode === section; });
                section.classList.toggle(FACE_ID + "-tab-off", !any);
            });
            try { window.localStorage.setItem(FACE_ID + "Tab", String(i)); } catch (e) { /* memory only */ }
            try { onTabChange(TABS[i].name, byUser); } catch (e) { console.log('onTabChange: ' + e); }
            if (byUser) {   // back to the start of the tab, if scrolled past it
                var top = marker.getBoundingClientRect().top + (window.pageYOffset || 0);
                if ((window.pageYOffset || 0) > top) window.scrollTo(0, top);
            }
        };
        // A tab with nothing to show on this watch is left out
        var offered = TABS.map(function(t, i) {
            return tagged.some(function(x) {
                return x.tab === i && !x.el.classList.contains("hide") && !x.el.classList.contains("component-heading");
            });
        });
        buttons.forEach(function(b, i) { if (!offered[i]) b.style.display = "none"; });
        var first = offered.indexOf(true);
        if (first < 0) first = 0;
        try {
            var saved = parseInt(window.localStorage.getItem(FACE_ID + "Tab"), 10);
            if (saved >= 0 && saved < TABS.length && offered[saved]) first = saved;
        } catch (e) { /* first tab */ }
        select(first, false);

        // Landscape on a phone (wider than tall, and short): the page has hardly any height, so the
        // pinned preview moves to a column of its own on the left, and the tabs are pinned at the
        // top of the settings beside it. Back as it was when the phone turns upright.
        if (!pinned) return;
        var side = null;
        var landscape = false;
        var toLandscape = function() {
            var body = document.body;
            var box = pinned.firstChild;   // the canvas's box: the preview and its size icon
            var width = Math.min(Math.round(window.innerWidth * 0.5), (box ? box.offsetWidth : 140) + 56);
            pinned.dataset.portraitStyle = pinned.getAttribute("style") || "";
            pinned.style.position = "fixed";
            pinned.style.left = "0";
            pinned.style.top = "0";
            pinned.style.bottom = "0";
            pinned.style.width = width + "px";
            pinned.style.margin = "0";
            pinned.style.padding = "8px 0";
            pinned.style.justifyContent = "center";
            pinned.style.boxShadow = "2px 0 6px rgba(0, 0, 0, 0.5)";
            pinned.style.overflowY = "auto";
            pinned.style.overflowX = "hidden";   // (the size icon sits just outside the canvas)
            body.dataset.portraitPadding = body.style.paddingLeft || "";
            var bodyLeft = parseFloat(window.getComputedStyle(body).paddingLeft) || 0;
            body.style.paddingLeft = (width + bodyLeft) + "px";
            if (!side) {
                side = document.createElement("div");
                side.style.position = "-webkit-sticky";
                side.style.position = "sticky";
                side.style.top = "0";
                side.style.zIndex = "50";
                side.style.background = window.getComputedStyle(body).backgroundColor || "#333333";
                side.style.boxShadow = "0 2px 6px rgba(0, 0, 0, 0.5)";
            }
            side.style.marginLeft = "-" + bodyLeft + "px";
            side.style.marginRight = "-" + (parseFloat(window.getComputedStyle(body).paddingRight) || 0) + "px";
            form.insertBefore(side, pinned);
            side.appendChild(bar);
            bar.style.marginTop = "0";
            bar.style.borderTop = "0";
        };
        var toPortrait = function() {
            pinned.setAttribute("style", pinned.dataset.portraitStyle || "");
            document.body.style.paddingLeft = document.body.dataset.portraitPadding || "";
            pinned.appendChild(bar);
            bar.style.marginTop = "";
            bar.style.borderTop = "";
            if (side && side.parentNode) side.parentNode.removeChild(side);
        };
        var layout = function(force) {
            var want = window.innerWidth > window.innerHeight && window.innerHeight <= 500;
            if (landscape && (!want || force)) { toPortrait(); landscape = false; }   // (force: re-measure)
            if (want && !landscape) { toLandscape(); landscape = true; }
            fitAsideButton();
        };
        layout();
        window.addEventListener("resize", function() { layout(); });
        pinned.addEventListener("click", function() { setTimeout(function() { layout(true); }, 50); });   // (size change)
        window.addEventListener("orientationchange", function() { setTimeout(layout, 200); });
    };

    // =================================================================
    // Guard against restored form values
    // =================================================================
    // Some web views (the Pebble Android app's especially) "restore" a page's controls from an
    // earlier visit when settings open again, matching them by position, not by setting: sliders
    // and menus can show stale or other settings' values, and Save then sends them. So every
    // control is autocomplete="off", and until the user first touches, clicks, types or moves
    // focus, any setting that changes without this page's own code setting it is put back.
    // Call acceptPageChanges(['Key']) when the page itself fills a setting in before then.
    var acceptPageChanges = function() {};
    var readItem = function(item) { try { return item.get(); } catch (e) { return undefined; } };
    var guardAgainstFormRestore = function() {
        var controls = document.querySelectorAll('form, input, select, textarea');
        for (var c = 0; c < controls.length; c++) controls[c].setAttribute('autocomplete', 'off');
        if (typeof config.getAllItems !== 'function') return;
        var items = config.getAllItems().filter(function(item) {
            return item.messageKey && typeof item.get === 'function' && typeof item.set === 'function';
        });
        var saved = {};
        items.forEach(function(item) { saved[item.messageKey] = readItem(item); });
        acceptPageChanges = function(keys) {
            keys.forEach(function(key) {
                var item = config.getItemByMessageKey(key);
                if (item && key in saved) saved[key] = readItem(item);
            });
        };
        var active = true;
        var putBack = function(when) {
            if (!active) return;
            items.forEach(function(item) {
                var want = saved[item.messageKey], have = readItem(item);
                if (String(have) !== String(want)) {
                    console.log('Settings page: ' + item.messageKey + ' put back to ' + want + ' (changed to ' + have + ' by itself, ' + when + ')');
                    item.set(want);
                }
            });
            // custom pickers standing in for hidden settings: show those settings again
            var inputs = document.querySelectorAll('input');
            for (var i = 0; i < inputs.length; i++) {
                if (inputs[i].facePicker && inputs[i].facePicker.sync) inputs[i].facePicker.sync();
            }
        };
        var stop = function() {
            if (!active) return;
            active = false;
            acceptPageChanges = function() {};
            ['touchstart', 'mousedown', 'keydown', 'focusin'].forEach(function(type) {
                document.removeEventListener(type, stop, true);
            });
        };
        ['touchstart', 'mousedown', 'keydown', 'focusin'].forEach(function(type) {
            document.addEventListener(type, stop, true);
        });
        window.addEventListener('pageshow', function() { putBack('page shown'); });
        window.addEventListener('load', function() { putBack('page loaded'); });
        [100, 500, 1500, 3000].forEach(function(ms) { setTimeout(function() { putBack('after ' + ms + 'ms'); }, ms); });
        setTimeout(stop, 3100);
    };

    // =================================================================
    // Android sliders
    // =================================================================
    // On Android, Chrome's slider jumps to wherever a finger lands on its track before it can tell
    // a scroll from a tap, so starting a scroll on a slider moved it. iPhones only drag from the
    // thumb. So on Android: the slider takes no touches itself, and its box handles them:
    //  - a touch on the thumb drags it once it moves sideways (up or down scrolls the page)
    //  - a tap on the track moves the slider there when the finger lifts
    //  - anything else (a scroll starting on the track) only scrolls
    var SLIDER_SLOP = 8;   // px a finger may move and still be a tap
    var sliderLikeIOS = function() {
        if (!/Android/i.test(navigator.userAgent || '')) return;
        if (typeof config.getAllItems !== 'function') return;
        var style = document.createElement('style');
        style.textContent = '.component-slider input[type=range] { pointer-events: none; }' +
                            '.component-slider .input { touch-action: pan-y; }';
        document.head.appendChild(style);
        config.getAllItems().forEach(function(item) {
            if (!item || !item.config || item.config.type !== 'slider') return;
            var range = inputOf(item);
            var box = range && range.parentNode;
            if (!box || !box.addEventListener) return;
            var min = parseFloat(range.min) || 0, max = parseFloat(range.max), step = parseFloat(range.step) || 1;
            if (!(max > min)) return;
            var geometry = function() {   // (the thumb is as wide as the slider is tall)
                var r = range.getBoundingClientRect();
                return { left: r.left + r.height / 2, span: Math.max(1, r.width - r.height), half: r.height / 2 };
            };
            var valueAt = function(x) {
                var g = geometry();
                var f = Math.max(0, Math.min(1, (x - g.left) / g.span));
                var v = min + Math.round(f * (max - min) / step) * step;
                return Math.max(min, Math.min(max, parseFloat(v.toFixed(6))));
            };
            var setTo = function(v) { if (item.get() !== v) item.set(v); };
            var touch = null;
            box.addEventListener('touchstart', function(e) {
                var t = e.touches && e.touches.length === 1 ? e.touches[0] : null;
                if (!t) { touch = null; return; }
                var g = geometry();
                var thumb = g.left + g.span * (item.get() - min) / (max - min);
                touch = { x: t.clientX, y: t.clientY, offset: t.clientX - thumb,
                          onThumb: Math.abs(t.clientX - thumb) <= g.half + SLIDER_SLOP, mode: null };
            }, { passive: true });
            box.addEventListener('touchmove', function(e) {
                var t = e.touches && e.touches[0];
                if (!touch || !t || touch.mode === 'scroll') return;
                var dx = Math.abs(t.clientX - touch.x), dy = Math.abs(t.clientY - touch.y);
                if (!touch.mode) {
                    if (dx <= SLIDER_SLOP && dy <= SLIDER_SLOP) return;
                    touch.mode = (touch.onThumb && dx >= dy) ? 'drag' : 'scroll';
                }
                if (touch.mode === 'drag') {
                    if (e.cancelable) e.preventDefault();
                    setTo(valueAt(t.clientX - touch.offset));
                }
            }, { passive: false });
            box.addEventListener('touchend', function(e) {
                if (touch && !touch.mode) {
                    setTo(valueAt(touch.onThumb ? touch.x - touch.offset : touch.x));
                    if (e.cancelable) e.preventDefault();
                }
                touch = null;
            });
            box.addEventListener('touchcancel', function() { touch = null; });
            // (the slider sits in a <label>: a click would focus the number box and open the keyboard)
            box.addEventListener('click', function(e) { e.preventDefault(); });
        });
    };

    // ---- Type-in searches (from the shared search_box.js)
    // A time zone's search shows every zone that has all the words typed, in its name or its country's.
    var TIME_ZONES = (config.meta && config.meta.userData && config.meta.userData.timeZones) || [];
    var plain = function(text) {
        text = String(text).toLowerCase().replace(/_/g, " ");
        return text.normalize ? text.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : text;
    };
    var findZones = function(typed) {
        var words = plain(typed).split(/[\s,]+/).filter(function(w) { return w; });
        var whole = [], starts = [], rest = [];   // the best matches first: the first word typed as a whole word, or starting one
        TIME_ZONES.forEach(function(zone) {
            var text = plain(zone.join(" "));
            if (!words.every(function(w) { return text.indexOf(w) >= 0; })) return;
            text = " " + text.replace(/[\/,()]+/g, " ") + " ";
            var first = words[0] || "";
            (text.indexOf(" " + first + " ") >= 0 ? whole : text.indexOf(" " + first) >= 0 ? starts : rest).push(zone);
        });
        return whole.concat(starts, rest);
    };
    // A text box with a list to pick from under it. find(typed, show) calls show([[label, value]...], what to
    // say if there are none) with what matches; done(typed, value) gets the value picked, or undefined if the
    // box was left without picking, and returns the text the box is to keep.
    var searchBox = function(item, onOpen, find, done) {
        var input = inputOf(item);
        if (!input) return;
        var box = document.createElement("ul"), row = "padding:0.5rem 0.6rem;";
        box.className = "zone-list";
        box.style.cssText = "position:absolute;top:100%;left:0;right:0;z-index:1000;list-style:none;margin:0;padding:0;" +
            "background:#333;color:#fff;border:1px solid #767676;border-radius:0.25rem;max-height:14rem;overflow-y:auto;display:none";
        input.parentNode.style.position = "relative";
        input.parentNode.insertBefore(box, input.nextSibling);
        ["autocapitalize", "autocorrect", "spellcheck"].forEach(function(a) { input.setAttribute(a, a === "spellcheck" ? "false" : "off"); });
        var keep = function(typed, value) {
            var text = done(typed, value);
            if (item.get() !== text || input.value !== text) item.set(text);
        };
        var show = function(found, none) {
            if (document.activeElement !== input) return;   // (left while a search was still going)
            box.innerHTML = "";
            found.forEach(function(entry) {
                var li = document.createElement("li");
                li.style.cssText = row + "cursor:pointer;border-bottom:1px solid #484848";
                li.textContent = entry[0];
                li.addEventListener("mousedown", function(e) {   // (before the box loses focus)
                    e.preventDefault();
                    keep(entry[0], entry[1]);
                    input.blur();
                });
                box.appendChild(li);
            });
            if (!found.length && none) {
                var li = document.createElement("li");
                li.style.cssText = row + "color:#aaa";
                li.textContent = none;
                box.appendChild(li);
            }
            box.scrollTop = 0;
            box.style.display = found.length || none ? "block" : "none";
        };
        box.addEventListener("click", function(e) { e.preventDefault(); });   // (it's inside the box's label, which would focus it again)
        input.addEventListener("focus", function() { input.select(); if (onOpen) find("", show); });
        input.addEventListener("input", function() { find(input.value, show); });
        input.addEventListener("blur", function() {
            box.style.display = "none";
            keep(input.value, undefined);
        });
    };

    var initTimeZone = function(key) {
        var item = config.getItemByMessageKey(key);
        if (!item || !TIME_ZONES.length) return;
        var kept = item.get();
        searchBox(item, true, function(typed, show) {
            show(findZones(typed).map(function(zone) {
                return [zone[0].replace(/_/g, " ") + (zone[1] ? " (" + zone[1] + ")" : ""), zone[0]];
            }), "No time zone matches");
        }, function(typed, zone) {
            // typed in full counts; anything else goes back to the last one picked
            var whole = zone ? null : TIME_ZONES.filter(function(z) { return plain(z[0]) === plain(typed).trim(); })[0];
            kept = zone || (whole ? whole[0] : kept);
            return kept;
        });
    };

    // Places for the weather, from Photon (OpenStreetMap), as Tangent. Lat and Long are only ever set by picking
    // one; leaving the box empty goes back to the phone's location.
    var initPlaceSearch = function() {
        var item = config.getItemByMessageKey("LocationQuery");
        var lat = config.getItemByMessageKey("Lat"), lon = config.getItemByMessageKey("Long");
        if (!item || !lat || !lon) return;
        lat.hide();
        lon.hide();
        var timer = null, latest = 0, kept = item.get();
        searchBox(item, false, function(typed, show) {
            clearTimeout(timer);
            var mine = ++latest;
            if (typed.trim().length < 2) { show([]); return; }
            timer = setTimeout(function() {
                var xhr = new XMLHttpRequest();
                var failed = function() { if (mine === latest) show([], "The search didn't work: check the phone's internet"); };
                xhr.onload = function() {
                    if (mine !== latest) return;
                    var found = [], seen = {};
                    try {
                        JSON.parse(xhr.responseText).features.forEach(function(f) {
                            var p = f.properties || {}, at = f.geometry.coordinates;   // (longitude first)
                            var name = p.name || p.city || p.street;
                            if (!name) return;
                            var label = [name, p.county, p.state, p.country].filter(function(part, i, all) {
                                return part && all.indexOf(part) === i;
                            }).join(", ");
                            if (seen[label]) return;
                            seen[label] = true;
                            found.push([label, { lat: at[1], lon: at[0] }]);
                        });
                    } catch (e) { failed(); return; }
                    show(found, "No place matches");
                };
                xhr.onerror = xhr.ontimeout = failed;
                xhr.open("GET", "https://photon.komoot.io/api/?limit=8&lang=en&q=" + encodeURIComponent(typed));
                xhr.timeout = 8000;
                xhr.send();
            }, 300);
        }, function(typed, place) {
            if (place) {
                kept = typed;
                lat.set(String(place.lat));
                lon.set(String(place.lon));
            } else if (!typed.trim()) {
                kept = "";
                lat.set("");
                lon.set("");
            }
            return kept;
        });
    };

    // =================================================================
    // FACE: the face's own show/hide rules go here, each run once at build and on 'change'.
    // =================================================================
    var initFaceRules = function() {
        var show = function(key, visible) { setVisible(config.getItemByMessageKey(key), visible); };
        // [ the settings it depends on, the rule ]
        var rules = [
            // the reconnect buzz follows the disconnect one, so there's nothing to choose with "Never"
            [["VibeMode"], function() { show("ReconnectBuzz", getVal("VibeMode", "0") !== "2"); }],
            [["ShowBTQTIcons"], function() { show("IconSize", getBoolVal("ShowBTQTIcons", true)); }],
            [["TopLine", "SecondLine"], function() {
                var shows = [getIntVal("TopLine", 1), getIntVal("SecondLine", 2)], app = shows.some(function(n) { return n >= 3 && n <= 7; });
                show("LogoText", shows.indexOf(2) >= 0);
                show("TopDateFormat", shows[0] === 8);
                show("SecondDateFormat", shows[1] === 8);
                show("TopSize", shows[0] > 0);
                show("SecondSize", shows[1] > 0);
                setVisible(config.getItemById("APP_HELP"), app);
                ["Top", "Second"].forEach(function(line, i) {
                    show(line + "TimeZone", shows[i] === 20);
                    show(line + "ZoneLabel", shows[i] === 20);
                    show(line + "AmPm", (shows[i] >= 3 && shows[i] <= 7) || shows[i] === 16 || shows[i] === 17 || shows[i] === 20);
                });
                show("StepSeparator", shows.indexOf(19) >= 0);
            }],
            [["TopLine", "SecondLine", "WeatherProv"], function() {
                var shows = [getIntVal("TopLine", 1), getIntVal("SecondLine", 2)];
                var weather = shows.some(function(n) { return n >= 10 && n <= 15; }), sun = shows.some(function(n) { return n >= 16 && n <= 18; });
                setVisible(config.getItemById("WEATHER_HEADING"), weather || sun);
                show("LocationQuery", weather || sun);
                ["WeatherUnit", "WeatherProv", "UpSlider", "RefreshWeatherOnLaunch", "ShakeToRefreshWeather"].forEach(function(key) { show(key, weather); });
                show("APIKEY_User", weather && getVal("WeatherProv", "ds") !== "ds");
            }],
            [["ShakeAside"], function() {
                show("AsideSeconds", getBoolVal("ShakeAside", false));
                updateAsideButton();
            }],
            [["SecondsMode", "SecondsSticky"], function() {
                var shake = getIntVal("SecondsMode", 2) === 2;
                show("SecondsDuration", shake);
                show("SecondsSticky", shake);
                show("SecondsRest", shake && getBoolVal("SecondsSticky", false));
                show("SecondHandWidth", getIntVal("SecondsMode", 2) !== 1);
            }],
            [["SleepMode"], function() {
                var sleep = getIntVal("SleepMode", 0);
                setVisible(config.getItemById("SLEEP_HELP"), sleep === 1);
                show("SleepStart", sleep === 3);
                show("SleepEnd", sleep === 3);
                show("SleepHide", sleep > 0);
            }],
            // the date window's own colours
            [["ShadowOn", "BWShadowOn"], function() {
                show("ShadowOffset", getBoolVal(getPreviewScreen().bw ? "BWShadowOn" : "ShadowOn", true));
            }],
            [["EnableDate", "DateWindowStyle", "DateFormat", "TopLine", "SecondLine"], function() {
                var date = getBoolVal("EnableDate", true), own = date && String(getVal("DateWindowStyle", "0")) === "1";
                show("DateFormat", date);
                show("DatePosition", date);
                show("DateSize", date);
                show("ShortSideDate", date && getIntVal("DateFormat", 0) <= 2);
                show("DateLanguage", date || [getIntVal("TopLine", 1), getIntVal("SecondLine", 2)].some(function(n) { return (n >= 3 && n <= 8) || n === 19; }));
                show("DateWindowStyle", date);
                show("CustomDateWindow", own);
                show("CustomDateText", own);
                show("CustomDateShadow", own);
            }]
        ];
        rules.forEach(function(rule) {
            rule[0].forEach(function(key) {
                var item = config.getItemByMessageKey(key);
                if (item) item.on('change', rule[1]);
            });
            rule[1]();
        });
    };

    config.on(config.EVENTS.AFTER_BUILD, function() {
        try { sliderLikeIOS(); } catch (e) { console.log('sliders: ' + e); }
        ["TopTimeZone", "SecondTimeZone"].forEach(function(key) { try { initTimeZone(key); } catch (e) { console.log('time zone: ' + e); } });
        try { initPlaceSearch(); } catch (e) { console.log('places: ' + e); }
        initFaceRules();
        try { initBackgrounds(); } catch (e) { console.log('backgrounds: ' + e); }
        THEME_SELECT_KEYS.forEach(function(key) {
            var item = config.getItemByMessageKey(key);
            if (item) item.on('change', updateCustomColourVisibility);
        });
        updateCustomColourVisibility();
        initPresetLoaders();
        initPreview();
        try { initTabs(); } catch (e) { console.error("Couldn't add the tabs:", e); }   // after the preview: the bar goes in it
        guardAgainstFormRestore();   // last: what the page shows now is what it keeps
    });
};
