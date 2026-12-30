var Clay = require('@rebble/clay');
var clayConfig = require('./config');
var customClay = require('./modifications');
var messageKeys = require('message_keys');
var messages = require('./messages')(messageKeys);
var createWeatherMessages = require('./weather_messages');
var THEMES = require('./themes');
var BACKGROUND_STYLES = require('./background_styles.json').styles;
var BACKGROUND_MAPS = require('./background_maps.json');
var PREVIEW_FONTS = require('./preview_fonts.json');
var PREVIEW_ACCENTS = require('./preview_accents.json');   // the colour watches' accented letters (tools/README.md)
var PREVIEW_ICONS = require('./preview_icons.json');       // and the preview's weather icons
// Characters that aren't in the font, spelt out with ones that are
var SPELT_OUT = { '€': 'EUR ', '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...',
                  'Æ': 'AE', 'æ': 'ae', 'Œ': 'OE', 'œ': 'oe', 'Þ': 'TH', 'þ': 'th', 'ß': 'ss', 'ẞ': 'SS', 'Ŋ': 'N', 'ŋ': 'n' };

// The settings page gets the themes, the patterns and the watch's own fonts (for its preview) with it
var clay = new Clay(clayConfig, customClay, {
  autoHandleEvents: false,
  userData: { themes: THEMES, fonts: PREVIEW_FONTS, accents: PREVIEW_ACCENTS, icons: PREVIEW_ICONS, speltOut: SPELT_OUT, dates: require('./date_names.json'),
              backgrounds: BACKGROUND_STYLES, backgroundMaps: BACKGROUND_MAPS }
});

// ---- Settings saved by older versions -----------------------------------------------------------

function migrate(settings) {
  // 3.0.0: "Vibrate during Quiet Time" (on / off) became a choice of three
  if (settings.VibeMode === undefined && settings.VibeOn !== undefined) {
    settings.VibeMode = settings.VibeOn ? '1' : '0';
  }
  // 3.0.0: "Battery Value visible" and "Logo visible" became a choice for each line
  if (settings.TopLine === undefined && settings.EnableBattery !== undefined) { settings.TopLine = settings.EnableBattery ? '1' : '0'; }
  if (settings.SecondLine === undefined && settings.EnableLogo !== undefined) { settings.SecondLine = settings.EnableLogo ? '2' : '0'; }
  // (3.0.0 test builds had "30 SEP" as a choice of its own, 9: it's a date format now)
  ['Top', 'Second'].forEach(function(line) {
    if (String(settings[line + 'Line']) === '9') { settings[line + 'Line'] = '8'; settings[line + 'DateFormat'] = '2'; }
  });
  // 3.0.0: the centre of the hands has its own colour. It was always the same as inside the hour hand
  if (settings.HandsCentreColor === undefined && settings.HoursHandColor !== undefined) { settings.HandsCentreColor = settings.HoursHandColor; }
  if (settings.BWHandsCentreColor === undefined && settings.BWTextColor1 !== undefined) { settings.BWHandsCentreColor = settings.BWTextColor1; }
  // (3.0.0 test builds had one AM/PM switch for both lines)
  if (settings.TimesAmPm !== undefined) {
    ['TopAmPm', 'SecondAmPm'].forEach(function(key) { if (settings[key] === undefined) { settings[key] = settings.TimesAmPm; } });
    delete settings.TimesAmPm;
  }
  delete settings.EnableBattery;
  delete settings.EnableLogo;
  // (3.0.0 test builds had menus for these two, whose answers are text: "0" would turn a switch on)
  if (typeof settings.DialShape === 'string') { settings.DialShape = settings.DialShape === '1'; }
  if (settings.ShadowOffset !== undefined) { settings.ShadowOffset = Number(settings.ShadowOffset) || 100; }
  // 3.0.0: the second hand's switch, and slider whose far end (135) was "always", became Offset's settings
  if (settings.SecondsMode === undefined && (settings.EnableSecondsHand !== undefined || settings.SecondsVisibleTime !== undefined)) {
    var seconds = Math.round(Number(settings.SecondsVisibleTime === undefined ? 135 : settings.SecondsVisibleTime) / 15) * 15;
    var always = !(seconds >= 15 && seconds < 135);
    var on = settings.EnableSecondsHand === undefined || (settings.EnableSecondsHand && String(settings.EnableSecondsHand) !== '0');
    settings.SecondsMode = !on ? '1' : always ? '0' : '2';
    settings.SecondsDuration = always ? 15 : seconds;
  }
  delete settings.EnableSecondsHand;
  delete settings.SecondsVisibleTime;
  return themes.migrate(settings);   // (colours saved before 1.5 had themes: open on Custom)
}

// Each watch's settings, kept apart on the phone (but the weather's place, unit and provider are for all of them)
var watchSettings = require('./watch_settings')(clay, {
  prefix: 'titanium-watch-settings:',
  sharedKeys: createWeatherMessages.SHARED,
  firstTimeDrop: ['CustomColourMemory', 'PicColorMemory', 'BezelPicColorMemory'],
  migrate: migrate
});

// ---- A dial or bezel with a flat colour of its own ------------------------------------------------
// The same rules as the preview's ownDialColour, ownBezelColour, onOwnColour and onOwnBezel (modifications.js): change both.

function brightness(colour) { return ((colour >> 16) * 3 + ((colour >> 8) & 255) * 6 + (colour & 255)) / 10; }

// The dial's colour if it isn't the theme's or a pattern, or null
function ownDialColour(settings, bw) {
  if (bw) {
    var pick = String(settings.BWDialColour);
    return pick === '1' ? 0x000000 : pick === '2' ? 0xFFFFFF : null;
  }
  return String(settings.BackgroundStyle) === '1' ? colourNumber(settings.PicColor1, BACKGROUND_STYLES['1'].defaults[0]) : null;
}
function colourNumber(c, usual) {
  if (typeof c === 'string') { c = parseInt(c.replace(/^#|^0x/i, ''), 16); }
  return typeof c === 'number' && !isNaN(c) ? c : parseInt(usual, 16);
}

// And the bezel's
var BEZEL_OWN_COLOUR = '100';
function ownBezelColour(settings, bw) {
  if (bw) {
    var pick = String(settings.BWBezelColour);
    return pick === '1' ? 0x000000 : pick === '2' ? 0xFFFFFF : null;
  }
  return String(settings.BezelStyle) === BEZEL_OWN_COLOUR ? colourNumber(settings.BezelPicColor1, '555555') : null;
}

// Puts the theme's colours for that bezel in `changed`: the ticks, 12 and 6, black or white if they wouldn't show,
// and the date window, which matches it (unless the theme has one of its own)
function onOwnBezel(changed, theme, bezel, bw) {
  var hex = ('00000' + bezel.toString(16)).slice(-6).toUpperCase(), plain = brightness(bezel) >= 128 ? '000000' : 'FFFFFF';
  var shown = function(colour) { return Math.abs(brightness(parseInt(colour, 16)) - brightness(bezel)) < 100 ? plain : colour; };
  (bw ? ['marks'] : ['ticks', 'digits']).forEach(function(k) { changed[k] = shown(theme[k]); });
  if (!theme.markFill) { changed.markFill = hex; }
  if (!theme.window) {
    changed.window = hex;
    changed.date = shown(theme.date || theme.text);
    changed.windowShadow = ('00000' + shadeOf(bezel).toString(16)).slice(-6);
  }
}

// The theme's colours, changed where they wouldn't show on that dial
function onOwnColour(theme, dial, bw) {
  var changed = {}, light = brightness(dial) >= 128, top = THEMES.onPattern[light ? 'black' : 'white'];
  Object.keys(theme).forEach(function(k) { changed[k] = theme[k]; });
  if (!changed.date) { changed.date = theme.text; }   // (it's in its window)
  Object.keys(top).forEach(function(k) { changed[k] = top[k]; });
  if (bw) {
    changed.hand = light ? '000000' : 'FFFFFF';
    changed.fill = light ? 'FFFFFF' : '000000';
    if (theme.centre === theme.fill) { changed.centre = changed.fill; }
    return changed;
  }
  var apart = function(hex) { return Math.abs(brightness(parseInt(hex, 16)) - brightness(dial)); };
  ['hour', 'minute'].forEach(function(hand) {   // a hand whose edge would be lost: its edge and fill swap over
    var edge = theme[hand + 'Edge'], fill = theme[hand];
    if (apart(edge) < 45 && apart(fill) > apart(edge)) {
      changed[hand + 'Edge'] = fill;
      changed[hand] = edge;
    }
  });
  if (theme.centre === theme.hour) { changed.centre = changed.hour; }   // (the same as the hour hand's, still)
  var second = parseInt(theme.second, 16);   // the second hand, on nearly its own colour
  var difference = [16, 8, 0].reduce(function(sum, bits) { return sum + Math.abs(((second >> bits) & 255) - ((dial >> bits) & 255)); }, 0);
  if (difference <= 85) { changed.second = top.text; }
  return changed;
}

// The chosen theme's colours, sent to the watch in place of the custom ones
var themes = require('./colour_themes')({
  themes: THEMES,
  slots: {   // themes.js's names -> settings, for colour and black & white watches
    bg: ['BackgroundColor1', 'BWBackgroundColor1'],
    shadow: ['BackgroundColor2', 'BWBackgroundColor2'],
    ticks: ['TextColor2'],
    digits: ['TextColor3'],
    markFill: ['MarkFillColor'],
    marks: ['BWTextColor3'],
    fill: ['BWTextColor1'],
    hand: ['BWTextColor2'],
    text: ['DateColor', 'BWDateColor'],
    hour: ['HoursHandColor'],
    hourEdge: ['HoursHandBorderColor'],
    minute: ['MinutesHandColor'],
    minuteEdge: ['MinutesHandBorderColor'],
    second: ['SecondsHandColor'],
    centre: ['HandsCentreColor', 'BWHandsCentreColor'],
    line: ['BatteryLineColor'],
    icons: ['BTQTColor', 'BWBTQTColor'],
    window: ['DateWindowColor'],
    windowShadow: ['DateWindowShadowColor'],
    date: ['DateTextColor']
  },
  fallbacks: { markFill: 'bg', window: 'bg', windowShadow: 'shadow', date: 'text' },
  // on a dial with a flat colour of its own, onOwnColour. And with a pattern on, what's drawn straight on it is white or black instead (themes.js's onPattern).
  // The date is in its window, so it keeps the theme's. (onPatternBezel: the ticks, 12 and 6 too)
  replace: function(settings, theme, bw) {
    var own = ownDialColour(settings, bw), pattern = bw ? null : BACKGROUND_STYLES[String(settings.BackgroundStyle)], changed = {};
    var ownBezel = ownBezelColour(settings, bw), original = theme, bezel = bw ? '0' : String(settings.BezelStyle);
    bezel = own === null && bezel === '1' ? pattern : bezel > '1' ? BACKGROUND_STYLES[bezel] : null;   // '1': the dial's
    if (own !== null) { theme = onOwnColour(theme, own, bw); }
    if (own === null && !pattern && !bezel && ownBezel === null) { return null; }
    Object.keys(theme).forEach(function(k) { changed[k] = theme[k]; });
    if (!changed.date) { changed.date = theme.text; }
    var use = function(colours) { Object.keys(colours).forEach(function(k) { changed[k] = colours[k]; }); };
    if (own === null && pattern) { use(THEMES.onPattern[pattern.onTop]); }
    if (bezel) { use(THEMES.onPatternBezel[bezel.onTop]); }
    if (ownBezel !== null) { onOwnBezel(changed, original, ownBezel, bw); }
    return changed;
  },
  select: { day: 'ThemeSelect', dayBW: 'BWThemeSelect' },
  defaults: { day: 'wh', dayBW: 'wh' },
  messageKeys: messageKeys,
  watchSettings: watchSettings,
  prefix: 'titanium-theme-sent:'
});

// Settings only the phone uses, and ones each kind of watch has no use for
var PHONE_ONLY_KEYS = themes.phoneOnlyKeys().concat(['PreviewPlatformOverride', 'PicColorMemory', 'BezelPicColorMemory',
  'DateWindowStyle', 'CustomDateWindow', 'CustomDateText', 'CustomDateShadow',
  'BWDialColour', 'BWBezelColour', 'TopTimeZone', 'SecondTimeZone']).concat(createWeatherMessages.PHONE_ONLY);
var COLOUR_KEYS = ['ShadowOn', 'BackgroundColor1', 'BackgroundColor2', 'TextColor2', 'TextColor3', 'MarkFillColor', 'DateColor',
                   'HoursHandColor', 'HoursHandBorderColor', 'MinutesHandColor', 'MinutesHandBorderColor', 'SecondsHandColor', 'HandsCentreColor',
                   'BatteryLineColor', 'BTQTColor', 'BackgroundStyle', 'PicColor1', 'PicColor2', 'PicColor3', 'PicColor4',
                   'BezelStyle', 'BezelPicColor1', 'BezelPicColor2', 'BezelPicColor3', 'BezelPicColor4'];
var BW_KEYS = ['BWHandsCentreColor', 'BWShadowOn', 'BWBackgroundColor1', 'BWBackgroundColor2', 'BWTextColor1', 'BWTextColor2', 'BWTextColor3',
               'BWDateColor', 'BWBTQTColor'];
function forThisWatch(dict) {
  messages.strip(dict, PHONE_ONLY_KEYS);
  messages.strip(dict, themes.isBW() ? COLOUR_KEYS : BW_KEYS);
  if (themes.isBW()) {   // its own menu, but the watch keeps it where a colour watch does
    var own = ownDialColour(watchSettings.current() || {}, true), bezel = ownBezelColour(watchSettings.current() || {}, true);
    dict[messageKeys.BezelStyle] = bezel === null ? 0 : Number(BEZEL_OWN_COLOUR);
    if (bezel !== null) { dict[messageKeys.BezelPicColor1] = bezel; }
    dict[messageKeys.BackgroundStyle] = own === null ? 0 : 1;
    if (own !== null) { dict[messageKeys.PicColor1] = own; }
  }
  return dict;
}

// ---- What the lines show that only the phone knows ---------------------------------------------------

// What the watch's font can show: the preview's fonts are the watch's, so they have the same characters
var CHARACTERS = Object.keys(PREVIEW_FONTS.TEXT.glyphs).concat(Object.keys(PREVIEW_ACCENTS.TEXT.letters)).join('');
var BW_CHARACTERS = Object.keys(PREVIEW_FONTS.C8.glyphs).join('');
// Text with only that: letters it hasn't got are spelt out or lose their accent, and anything else is left out
function fontText(text) {
  var has = themes.isBW() ? BW_CHARACTERS : CHARACTERS, out = '';
  text = text.normalize ? text.normalize('NFC') : text;
  Array.from(text).forEach(function(c) {
    (has.indexOf(c) >= 0 ? c : SPELT_OUT[c] || messages.plainLetters(c)).split('').forEach(function(p) {
      if (/\s/.test(p)) { p = ' '; }
      if (has.indexOf(p) >= 0) { out += p; }
    });
  });
  return out.trim();
}
// The Pebble app's complications, and each line's other time zone
var readings = require('./readings')({
  messageKeys: messageKeys, messages: messages, prefix: 'titanium', fontText: fontText, textBytes: 15,
  zones: [{ code: 'tz0', setting: 'TopTimeZone', key: 'TopZoneOffset' }, { code: 'tz1', setting: 'SecondTimeZone', key: 'SecondZoneOffset' }]
});
function updateReadings() {   // starts what the two lines show, stops the rest
  var settings = watchSettings.current() || {};
  readings.update(settings, [settings.TopLine, settings.SecondLine].map(function(shows, line) {
    return shows >= 3 && shows <= 7 ? 'p' + (shows - 2) : Number(shows) === 20 ? 'tz' + line : '';
  }));
}
// The weather, sun and moon. The numbers are LINE_... in Titanium.h, the letters weather_messages.js's
var WEATHER_LINES = { 10: 'we', 11: 'wi', 12: 'wt', 13: 'fi', 14: 'hl', 15: 'fc', 16: 'sn', 17: 'ss', 18: 'mo' };
var weatherMessages = createWeatherMessages({
  messageKeys: messageKeys, messages: messages, watchSettings: watchSettings, prefix: 'titanium',
  shown: function(settings) { return [settings.TopLine, settings.SecondLine].map(function(shows) { return WEATHER_LINES[shows] || ''; }); }
});

// ---- The date window ------------------------------------------------------------------------------
// The same rules as the preview's dateWindow (modifications.js): change both.

// A colour one step darker, for the shadow in the window (dark grey in a black one, and on black & white)
function shadeOf(colour) {
  if (themes.isBW() || !colour) { return 0x555555; }
  return [16, 8, 0].reduce(function(sum, bits) { return sum + (Math.max(0, ((colour >> bits) & 255) - 85) << bits); }, 0);
}
// Puts the window's three colours in a message about to go to the watch. (A theme's are there already.)
function addDateWindow(dict, settings) {
  var bw = themes.isBW(), number = function(v) { return typeof v === 'string' ? parseInt(v.replace(/^#|^0x/i, ''), 16) : v; };
  var set = function(window, text, shadow) {
    if (window === undefined || text === undefined) { return; }
    dict[messageKeys.DateWindowColor] = window;
    dict[messageKeys.DateTextColor] = text;
    dict[messageKeys.DateWindowShadowColor] = shadow;
  };
  if (String(settings.DateWindowStyle) === '1') {
    var window = number(settings.CustomDateWindow);
    var shade = number(settings.CustomDateShadow);
    set(window, number(settings.CustomDateText), shade === undefined ? shadeOf(window) : shade);
  } else if (settings[bw ? 'BWThemeSelect' : 'ThemeSelect'] === 'cu') {
    var own = ownBezelColour(settings, bw), bezel = own !== null ? own : number(settings[bw ? 'BWBackgroundColor1' : 'BackgroundColor1']);
    var text = number(settings[bw ? 'BWDateColor' : 'DateColor']);
    // (a battery and logo colour picked to be read on a pattern may not show in the window: the ticks' does)
    if (Math.abs(brightness(bezel) - brightness(text)) < 60) { text = number(settings[bw ? 'BWTextColor3' : 'TextColor2']); }
    set(bezel, text, own !== null ? shadeOf(own) : number(settings[bw ? 'BWBackgroundColor2' : 'BackgroundColor2']));
  }
}

// ---- Events ---------------------------------------------------------------------------------------

Pebble.addEventListener('showConfiguration', function() {
  watchSettings.beforeOpen();
  // (the preview's copies of the patterns are most of the page's size, and only colour watches show them)
  clay.meta.userData.backgroundMaps = themes.isBW() ? {} : BACKGROUND_MAPS;
  clay.meta.userData.appTexts = readings.texts();
  clay.meta.userData.timeZones = require('./time_zones.json');   // (for the search boxes)
  Pebble.openURL(clay.generateUrl());
});

Pebble.addEventListener('webviewclosed', function(e) {
  if (!e || !e.response) { return; }   // closed without saving
  var dict = watchSettings.afterSave(e.response);
  themes.applyTo(dict);
  var ownBezel = ownBezelColour(watchSettings.current() || {}, themes.isBW());
  var bezel = ownBezel !== null ? ownBezel : dict[messageKeys.BackgroundColor1];
  if (dict[messageKeys.MarkFillColor] === undefined && bezel !== undefined) { dict[messageKeys.MarkFillColor] = bezel; }   // (Custom)
  addDateWindow(dict, watchSettings.current() || {});
  var logo = messageKeys.LogoText;
  if (dict[logo] !== undefined) { dict[logo] = messages.watchText(Array.from(fontText(String(dict[logo]))).slice(0, 17).join(''), 35); }   // (the watch's buffer)
  [messageKeys.TopZoneLabel, messageKeys.SecondZoneLabel].forEach(function(key) {
    if (dict[key] !== undefined) { dict[key] = messages.watchText(Array.from(fontText(String(dict[key]))).slice(0, 6).join(''), 9); }
  });
  messages.send(forThisWatch(dict));
  updateReadings();
  weatherMessages.send();
});

// The watch says when it falls asleep and wakes (sleep mode). Anything else is it asking for the weather
Pebble.addEventListener('appmessage', function(e) {
  var asleep = e && e.payload ? e.payload.Asleep : undefined;
  if (asleep === undefined && e && e.payload) { asleep = e.payload[messageKeys.Asleep]; }
  if (asleep === undefined) { weatherMessages.send(); return; }
  readings.pause(!!asleep);
  if (!asleep) { weatherMessages.sendIfDue(); }
});

Pebble.addEventListener('ready', function() {
  updateReadings();
  weatherMessages.sendIfDue();
  // Settings saved before 3.0.0 were shared by every watch on this phone, so they may be another
  // watch's: leave this one's colours as they are until its settings are next saved
  var saved = watchSettings.readStored() || {};
  var own = localStorage.getItem('titanium-watch-settings:' + watchSettings.watchId());
  if (!own && Object.keys(saved).length) { return; }
  // A theme's colours changed in this version, or a new install: the watch gets them, once
  themes.sendIfChanged(function(dict, onDone) {
    addDateWindow(dict, watchSettings.current() || {});
    messages.send(forThisWatch(dict), onDone);
  });
});
