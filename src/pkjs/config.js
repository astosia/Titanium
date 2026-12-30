var THEMES = require('./themes');

// A theme menu's options, from themes.js. kind "load": for "Load colours from a preset"
function themeOptions(set, kind) {
  var list = THEMES[set].map(function(t) { return { "label": t.name, "value": t.id }; });
  if (kind === 'load') {
    return [{ "label": "Choose a preset...", "value": "" }].concat(list, [{ "label": "My previous custom colours", "value": "mine" }]);
  }
  return list.concat([{ "label": "Custom colours", "value": "cu" }]);
}

function item(basic, more) {
  Object.keys(more || {}).forEach(function(k) { basic[k] = more[k]; });
  return basic;
}
function toggle(key, label, on, more) {
  return item({ "type": "toggle", "messageKey": key, "label": label, "defaultValue": on }, more);
}
// watches: "COLOR" or "BW"; left out, both
function colour(key, label, value, watches, more) {
  return item(item({ "type": "color", "messageKey": key, "label": label, "defaultValue": value, "sunlight": watches !== "BW" },
                   watches ? { "capabilities": [watches] } : {}), more);
}

// The patterns, for the dial or the bezel (background_styles.json has their default colours)
var PATTERNS = [
  { "label": "Rose", "value": "2" },
  { "label": "Sunburst", "value": "3" },
  { "label": "Hammered", "value": "4" },
  { "label": "Fumé", "value": "6" },
  { "label": "Enamel", "value": "7" },
  { "label": "Textured", "value": "9" }
];

// A pattern's four colours (which show, and what they're called, depends on the pattern: modifications.js),
// a button to reset them, and, hidden and phone only, the colours last used with each pattern
function patternColours(key, label, resetId, resetLabel) {
  return [1, 2, 3, 4].map(function(n) { return colour(key + n, label + " " + n, "FFFFFF", "COLOR"); }).concat([
    { "type": "button", "id": resetId, "defaultValue": resetLabel },
    { "type": "input", "messageKey": key + "Memory", "label": "", "defaultValue": "" }
  ]);
}

var DATE_FORMATS = [   // (DATE_... in Titanium.h; as Monologue's)
  { "label": "DDD D (WED 9)", "value": "0" },
  { "label": "MMM D (SEP 9)", "value": "1" },
  { "label": "D MMM (9 SEP)", "value": "2" },
  { "label": "D (9), one digit day", "value": "3" },
  { "label": "DD (09), two digit day", "value": "4" },
  { "label": "Week number (WK 40)", "value": "5" },
  { "label": "DDD (WED), weekday only", "value": "6" },
  { "label": "MMM (SEP), month only", "value": "7" }
];

// In % of the usual size. Text is only made as big as there's room for, on the watch and in the preview
function size(key, label, more) {
  return item({ "type": "slider", "messageKey": key, "label": label, "defaultValue": 100, "min": 60, "max": 200, "step": 5 }, more);
}

// What one of the two lines above the hands can show (LINE_... in Titanium.h)
function options(names) { return names.map(function(n) { return { "label": n[0], "value": String(n[1]) }; }); }
var SHOWS = [["Empty", 0], ["Battery", 1], ["Custom text", 2], ["Date", 8]];
var ZONE = [["Another time zone", 20]];
var SHOWS_MORE = [   // (Pebble and Pebble Steel haven't the memory for these, or count steps)
  ["Steps", 19], ["Weather now", 10], ["Current weather icon", 11], ["Current temperature", 12],
  ["Today's forecast icon", 13], ["Today's high and low", 14], ["Today's forecast with high and low", 15],
  ["Next sunrise or sunset", 16], ["Sunrise and sunset", 17], ["Moon", 18]
];
var APP = [1, 2, 3, 4, 5].map(function(n) { return ["Pebble app complication " + n, n + 2]; });

// A line's settings. modifications.js shows the ones that go with what it shows
function line(name, label, value) {
  var what = function(shows, capability) {
    return { "type": "select", "messageKey": name + "Line", "label": label, "defaultValue": value, "capabilities": [capability], "options": options(shows) };
  };
  return [
    what(SHOWS.concat(SHOWS_MORE.slice(0, 1), ZONE, SHOWS_MORE.slice(1), APP), "NOT_PLATFORM_APLITE"),
    what(SHOWS.concat(ZONE, APP), "PLATFORM_APLITE"),
    { "type": "select", "messageKey": name + "DateFormat", "label": label + " date format", "defaultValue": "0", "options": DATE_FORMATS },
    // (a search box: initTimeZone in modifications.js)
    { "type": "input", "messageKey": name + "TimeZone", "label": label + " time zone", "defaultValue": "UTC",
      "description": "Start typing a city, region or country, then pick from the list" },
    { "type": "input", "messageKey": name + "ZoneLabel", "label": label + " time zone label", "defaultValue": "",
      "description": "Up to 6 letters before the time, such as NYC. Leave it empty for just the time", "attributes": { "maxlength": 6 } },
    toggle(name + "AmPm", label + " AM/PM after times", false, { "description": "On a 12-hour clock" }),
    size(name + "Size", label + " size (%)", name === "Top" ? { "max": 250, "description": "It moves the lines below it down, and stops growing when there's no more room" } : {})
  ];
}

// Sleep mode (SLEEP_... in utils/sleep_mode.h). Pebble and Pebble Steel can't tell when anyone's asleep
var SLEEP = [["Off", 0], ["When asleep", 1], ["During Quiet Time", 2], ["At set hours", 3]];
var HOURS = [];
for (var h = 0; h < 24; h++) { HOURS.push([(h < 10 ? '0' : '') + h + ':00', h]); }
function sleepMenu(choices, capability) {
  return { "type": "select", "messageKey": "SleepMode", "label": "Sleep mode", "defaultValue": "0", "capabilities": [capability], "options": options(choices),
           "description": "Stops the second hand, and weather, steps and other updates, until it's over. The time and date carry on, and a shake doesn't wake it" };
}

// The headings decide which tab each group goes in: TABS in modifications.js
module.exports = [
  { "type": "heading", "defaultValue": "Titanium" },
  { "type": "text", "defaultValue": "<p>by astosia</p>" },
  {
    "type": "select",
    "messageKey": "PreviewPlatformOverride",
    "label": "Preview watch model<br>(if preview looks wrong)",
    "defaultValue": "auto",
    "options": [
      { "label": "Auto-detect", "value": "auto" },
      { "label": "Pebble / Steel", "value": "aplite" },
      { "label": "Time / Time Steel", "value": "basalt" },
      { "label": "Time Round", "value": "chalk" },
      { "label": "P2 HR/SE", "value": "diorite" },
      { "label": "Time 2", "value": "emery" },
      { "label": "P2 Duo", "value": "flint" },
      { "label": "Round 2", "value": "gabbro" }
    ]
  },
  {
    "type": "section",
    "items": [
      { "type": "text", "id": "WATCH_PREVIEW", "defaultValue": "" },
      { "type": "heading", "defaultValue": "Features" },
      toggle("DialShape", "Rectangular dial", false, { "capabilities": ["RECT"] })
    ]
  },
  {
    "type": "section",
    "items": [
      { "type": "heading", "defaultValue": "Text" }
    ].concat(line("Top", "Top line", "1"), [
      toggle("EnableBatteryLine", "Battery line between them", true)
    ], line("Second", "Second line", "2"), [
      { "type": "input", "messageKey": "LogoText", "label": "Custom text", "defaultValue": "TITANIUM",
        "description": "Up to 17 letters (accents too), numbers and symbols. Long text is made smaller to fit. Leave it empty for TITANIUM",
        "attributes": { "placeholder": "TITANIUM", "maxlength": 17 } },
      { "type": "select", "messageKey": "StepSeparator", "label": "Steps thousands separator", "defaultValue": "0",
        "options": options([["Automatic (from the date language)", 0], ["Comma (8,432)", 1], ["Dot (8.432)", 2], ["None (8432)", 3]]) },
      { "type": "text", "id": "APP_HELP",
        "defaultValue": "Pebble app complications 1 to 5 are the ones you've listed in the Pebble app, under Plugins > Complications, in the same order. They need Pebble app 2.0 or later." },
      // Shown while a line has the weather, sun or moon
      { "type": "heading", "id": "WEATHER_HEADING", "defaultValue": "Weather" },
      toggle("WeatherUnit", "Temperature in °C (off) or °F (on)", false),
      // (a search box: initPlaceSearch in modifications.js)
      { "type": "input", "messageKey": "LocationQuery", "label": "Location", "defaultValue": "",
        "description": "Start typing a town, city or postcode, then pick from the list. Leave blank to use your phone's location. Places are from © OpenStreetMap.",
        "attributes": { "placeholder": "Phone's location" } },
      { "type": "input", "messageKey": "Lat", "label": "", "defaultValue": "" },    // (hidden: the place picked)
      { "type": "input", "messageKey": "Long", "label": "", "defaultValue": "" },
      { "type": "select", "messageKey": "WeatherProv", "label": "Weather provider", "defaultValue": "ds",
        "options": options([["Open-Meteo", "ds"], ["OpenWeatherMap (One Call 3.0)", "owm"], ["OpenWeatherMap (One Call 4.0)", "owm4"]]) },
      { "type": "input", "messageKey": "APIKEY_User", "label": "OpenWeatherMap API key", "defaultValue": "",
        "description": "OpenWeatherMap needs a key of your own, and a One Call subscription on your account",
        "attributes": { "placeholder": "Paste your key here" } },
      { "type": "slider", "messageKey": "UpSlider", "label": "Minutes between weather updates", "defaultValue": 30, "min": 15, "max": 120, "step": 15 },
      toggle("RefreshWeatherOnLaunch", "Refresh weather on launch", false,
             { "description": "Each time the watchface opens. Off: only when the last reading is older than the time above" }),
      toggle("ShakeToRefreshWeather", "Double shake to refresh weather", false,
             { "description": "Shake twice within 2 seconds (at most once a minute)" })
    ])
  },
  {
    "type": "section",
    "items": [
      { "type": "heading", "defaultValue": "Date" },
      toggle("EnableDate", "Date window visible", true),
      { "type": "select", "messageKey": "DatePosition", "label": "Date position", "defaultValue": "0",
        "description": "It moves while the hands are in the way. The preview's time is one when it's in its usual place",
        "options": [ { "label": "Right", "value": "0" }, { "label": "Left", "value": "1" }, { "label": "Bottom", "value": "2" } ] },
      { "type": "select", "messageKey": "DateFormat", "label": "Date format", "defaultValue": "0",
        "options": DATE_FORMATS },
      size("DateSize", "Date size (%)", { "description": "Longer dates only grow as far as there's room, so there's more to gain at the bottom, or with a shorter format" }),
      toggle("ShortSideDate", "Only the day at the sides", false, { "description": "The window has the full date at the bottom, and only the number on the left or right" }),
      { "type": "select", "messageKey": "DateLanguage", "label": "Date language", "defaultValue": "auto",
        "options": [
          { "label": "Automatic (match watch)", "value": "auto" },
          { "label": "English", "value": "en_EN" },
          { "label": "Español", "value": "es_ES" },
          { "label": "Français", "value": "fr_FR" },
          { "label": "Deutsch", "value": "de_DE" },
          { "label": "Italiano", "value": "it_IT" },
          { "label": "Português", "value": "pt_PT" },
          { "label": "Svenska", "value": "sv_SE" },
          { "label": "Dansk", "value": "da_DK" },
          { "label": "Norsk", "value": "no_NO" },
          { "label": "Suomi", "value": "fi_FI" },
          { "label": "Nederlands", "value": "nl_NL" }
        ] }
    ]
  },
  {
    "type": "section",
    "items": [
      { "type": "heading", "defaultValue": "Second Hand" },
      // (the same choices as Offset's)
      { "type": "select", "messageKey": "SecondsMode", "label": "Show second hand", "defaultValue": "2",
        "options": [ { "label": "Always", "value": "0" }, { "label": "Never", "value": "1" }, { "label": "When shaken", "value": "2" } ] },
      { "type": "slider", "messageKey": "SecondsDuration", "label": "Seconds to show it for", "defaultValue": 15, "min": 15, "max": 120, "step": 15 },
      toggle("SecondsSticky", "Stay on the dial afterwards", false, { "description": "Once its time is up the hand stops, and waits for the next shake" }),
      { "type": "select", "messageKey": "SecondsRest", "label": "Resting position", "defaultValue": "0", "description": "It goes there at the next minute",
        "options": [ { "label": "At 6", "value": "0" }, { "label": "At 12", "value": "1" }, { "label": "Where it stopped", "value": "2" } ] },
      { "type": "slider", "messageKey": "SecondHandWidth", "label": "Thickness (%)", "defaultValue": 100, "min": 50, "max": 200, "step": 50 }
    ]
  },
  {
    "type": "section",
    "items": [
      { "type": "heading", "defaultValue": "All the Hands" },
      toggle("ShakeAside", "Shake to move hands aside", false,
             { "description": "They point away from the date for a moment, so that you can read the text and date under them" }),
      { "type": "slider", "messageKey": "AsideSeconds", "label": "Seconds to move them for", "defaultValue": 5, "min": 2, "max": 20, "step": 1 }
    ]
  },
  {
    "type": "section",
    "items": [
      { "type": "heading", "defaultValue": "Sleep" },
      sleepMenu(SLEEP, "NOT_PLATFORM_APLITE"),
      sleepMenu([SLEEP[0], SLEEP[2], SLEEP[3]], "PLATFORM_APLITE"),
      { "type": "text", "id": "SLEEP_HELP",
        "defaultValue": "This needs Pebble Health turned on. The watch takes about an hour to be sure that you're asleep, and about 15 minutes to be sure that you're up." },
      { "type": "select", "messageKey": "SleepStart", "label": "From", "defaultValue": "23", "options": options(HOURS) },
      { "type": "select", "messageKey": "SleepEnd", "label": "Until", "defaultValue": "7", "options": options(HOURS) },
      toggle("SleepHide", "Hide battery, weather and other readings", false,
             { "description": "Leaves only the date and your custom text beside the hands. Off: the last readings stay, and stop changing" })
    ]
  },
  {
    "type": "section",
    "capabilities": ["COLOR"],
    "items": [
      { "type": "heading", "defaultValue": "Background" },
      { "type": "select", "messageKey": "BackgroundStyle", "label": "Dial", "defaultValue": "0",
        "description": "The battery, logo and icons turn white or black to be read on it, unless Colour Theme is Custom colours",
        "options": [
          { "label": "Theme colour", "value": "0" },
          { "label": "Own flat colour", "value": "1" }
        ].concat(PATTERNS) }
    ].concat(patternColours("PicColor", "Dial colour", "PIC_COLOURS_RESET", "Reset dial colours"), [
      { "type": "select", "messageKey": "BezelStyle", "label": "Bezel", "defaultValue": "0",
        "description": "The ticks, 12 and 6 turn white or black if they couldn't be read on it, unless Colour Theme is Custom colours",
        "options": [
          { "label": "Theme colour", "value": "0" },
          { "label": "Own flat colour", "value": "100" },   // (BEZEL_OWN_COLOUR: 2 up are patterns)
          { "label": "Same pattern as dial", "value": "1" }
        ].concat(PATTERNS) }
    ], patternColours("BezelPicColor", "Bezel colour", "BEZEL_COLOURS_RESET", "Reset bezel colours"))
  },
  {
    "type": "section",
    "capabilities": ["BW"],
    "items": [
      { "type": "heading", "defaultValue": "Background" },
      { "type": "select", "messageKey": "BWDialColour", "label": "Dial colour", "defaultValue": "0",
        "options": [
          { "label": "Theme colour", "value": "0" },
          { "label": "Black", "value": "1" },
          { "label": "White", "value": "2" }
        ] },
      { "type": "select", "messageKey": "BWBezelColour", "label": "Bezel colour", "defaultValue": "0",
        "options": [
          { "label": "Theme colour", "value": "0" },
          { "label": "Black", "value": "1" },
          { "label": "White", "value": "2" }
        ] }
    ]
  },
  {
    "type": "section",
    "items": [
      { "type": "heading", "defaultValue": "Colours" },
      { "type": "select", "messageKey": "ThemeSelect", "label": "Colour Theme", "defaultValue": "wh",
        "capabilities": ["COLOR"], "options": themeOptions("colour") },
      { "type": "select", "messageKey": "BWThemeSelect", "label": "Colour Theme", "defaultValue": "wh",
        "capabilities": ["BW"], "options": themeOptions("bw") },
      toggle("ShadowOn", "Shadow on", true, { "capabilities": ["COLOR"] }),
      toggle("BWShadowOn", "Shadow on", true, { "capabilities": ["BW"] }),
      { "type": "slider", "messageKey": "ShadowOffset", "label": "Shadow size (%)", "defaultValue": 100, "min": 50, "max": 150, "step": 5 },
      { "type": "select", "messageKey": "DateWindowStyle", "label": "Date window colours", "defaultValue": "0",
        "options": [ { "label": "Match the bezel", "value": "0" }, { "label": "Custom", "value": "1" } ] },
      colour("CustomDateWindow", "Date window background", "000000"),
      colour("CustomDateShadow", "Date window shadow", "555555", null, { "allowGray": true }),
      colour("CustomDateText", "Date text", "FFFFFF"),
      // Custom colours: they only show with "Custom colours" picked, and start as the White theme's
      { "type": "heading", "id": "CUSTOM_COLOURS_HEADING", "defaultValue": "Custom Colours" },
      { "type": "select", "id": "LOAD_PRESET", "label": "Load colours from a preset (then change them here)",
        "defaultValue": "", "capabilities": ["COLOR"], "options": themeOptions("colour", "load") },
      { "type": "select", "id": "BW_LOAD_PRESET", "label": "Load colours from a preset (then change them here)",
        "defaultValue": "", "capabilities": ["BW"], "options": themeOptions("bw", "load") },
      colour("BackgroundColor1", "Background & Bezel", "FFFFFF", "COLOR"),
      colour("BackgroundColor2", "Shadow", "AAAAAA", "COLOR"),
      colour("TextColor2", "Tickmark Border", "000000", "COLOR"),
      colour("TextColor3", "6 & 12 Digits Border", "000000", "COLOR"),
      colour("HoursHandColor", "Hours Hand Fill", "FFFFFF", "COLOR"),
      colour("HoursHandBorderColor", "Hours Hand Border", "000000", "COLOR"),
      colour("MinutesHandColor", "Minutes Hand Fill", "FFFFFF", "COLOR"),
      colour("MinutesHandBorderColor", "Minutes Hand Border", "000000", "COLOR"),
      colour("SecondsHandColor", "Second Hand", "FF5500", "COLOR"),
      colour("HandsCentreColor", "Centre of the Hands", "FFFFFF", "COLOR"),
      colour("DateColor", "Top Complications", "000000", "COLOR"),
      colour("BatteryLineColor", "Battery Line", "FF5500", "COLOR"),
      colour("BTQTColor", "Bluetooth & Quiet Time Icons", "000000", "COLOR"),
      colour("BWBackgroundColor1", "Background & Bezel", "FFFFFF", "BW", { "allowGray": true }),
      colour("BWBackgroundColor2", "Shadow", "AAAAAA", "BW", { "allowGray": true }),
      colour("BWTextColor3", "Tickmarks & Digits", "000000", "BW"),
      colour("BWTextColor1", "Hands Fill", "FFFFFF", "BW"),
      colour("BWTextColor2", "Hands Border & Battery Line", "000000", "BW"),
      colour("BWHandsCentreColor", "Centre of the Hands", "FFFFFF", "BW"),
      colour("BWDateColor", "Top Complications", "000000", "BW"),
      colour("BWBTQTColor", "Bluetooth & Quiet Time Icons", "000000", "BW"),
      // (hidden, phone only: what "My previous custom colours" brings back)
      { "type": "input", "messageKey": "CustomColourMemory", "label": "", "defaultValue": "" }
    ]
  },
  {
    "type": "section",
    "items": [
      { "type": "heading", "defaultValue": "Bluetooth & Quiet Time" },
      { "type": "select", "messageKey": "VibeMode", "label": "Vibrate when the phone disconnects", "defaultValue": "0",
        "options": [
          { "label": "Respects Quiet Time", "value": "0" },
          { "label": "Always", "value": "1" },
          { "label": "Never", "value": "2" }
        ] },
      toggle("ReconnectBuzz", "Buzz when the phone reconnects", true,
             { "description": "A short buzz when it comes back after being away for 10 seconds or more (follows the vibration setting above)" }),
      toggle("ShowBTQTIcons", "Bluetooth & Quiet Time icons visible", true),
      size("IconSize", "Icon size (%)", { "description": "They grow as far as there's room, so less with the date at the bottom" })
    ]
  },
  { "type": "submit", "defaultValue": "Save" }
];
