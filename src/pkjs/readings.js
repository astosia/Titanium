// What the watch can't work out by itself, sent while the face shows it: the second time zone's
// offset from UTC, and the five complications picked in the Pebble app (Plugins > Complications).
// Each is a message of its own, sent when it changes. From Monologue 3.4 (references/plugins.md).
//
//   var readings = require('./readings')({
//     messageKeys: messageKeys, messages: messages,
//     prefix: 'myface',                               // for its own copy on the phone
//     fontText: function(text, settings) { ... },     // the text with only what the watch's font can show
//     textBytes: 15                                   // the watch's buffer, without the end mark
//   });
//   (zones: more than one time zone. A list of { code: 'tz1', setting: 'TopTimeZone', key: 'TopZoneOffset' },
//   in place of 'tz', TimeZone and TZOffset)
//   readings.update(settings, ['tz', 'p1'...])   // on 'ready' and after saving, with what the face
//                               // shows now: 'tz' the time zone, 'p1'-'p5' the complications.
//                               // Starts those, stops the rest
//   readings.pause(true)        // the watch is in sleep mode: no complications until pause(false) or update
//                               // (a time zone's offset still goes, as it only changes twice a year)
//   readings.texts()            // the complications as last sent (for the settings preview)
//
// Message keys: AppText1-5 (text; one that starts with \u0001 is a time in seconds, for the watch to
// write in its own clock style) and TZOffset (seconds from UTC, TZ_UNKNOWN if the phone can't say).
// Setting: TimeZone (an IANA name; phone-only). Needs plugins.js.
var plugins = require('./plugins');

var COUNT = 5;                                          // (the Pebble app's list has up to five)
var TZ_UNKNOWN = 99999;
var TZ_CHECK_MINUTES = 15;                              // clocks going forward or back, there

// New names for old zones, for phones that only know the old one
var OLD_NAMES = {
  'Europe/Kyiv': 'Europe/Kiev', 'America/Nuuk': 'America/Godthab', 'Pacific/Kanton': 'Pacific/Enderbury',
  'Asia/Kolkata': 'Asia/Calcutta', 'Asia/Ho_Chi_Minh': 'Asia/Saigon', 'Asia/Kathmandu': 'Asia/Katmandu',
  'Asia/Yangon': 'Asia/Rangoon', 'America/Ciudad_Juarez': 'America/Ojinaga', 'America/Coyhaique': 'America/Punta_Arenas'
};

// A zone's seconds from UTC at `date`: its clock there read back as if it were UTC (from Tangent's
// timezones.js). Throws for a zone the phone doesn't know.
function offsetSeconds(zone, date) {
  var v = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric'
  }).formatToParts(date).forEach(function(part) { v[part.type] = parseInt(part.value, 10); });
  // (% 24: some phones call midnight 24)
  var there = Date.UTC(v.year, v.month - 1, v.day, v.hour % 24, v.minute, v.second);
  var offset = Math.round((there - Math.floor(date.getTime() / 1000) * 1000) / 1000);
  if (isNaN(offset) || offset < -12 * 3600 || offset > 14 * 3600) { throw new Error('offset out of range: ' + offset); }
  return offset;
}
function zoneOffset(zone) {
  try { return offsetSeconds(zone, new Date()); } catch (e) { /* try its old name */ }
  try { return offsetSeconds(OLD_NAMES[zone], new Date()); } catch (e) { console.log('Time zone ' + zone + ': ' + e); }
  return TZ_UNKNOWN;
}

module.exports = function(opts) {
  var keys = opts.messageKeys, messages = opts.messages;
  var textsKey = (opts.prefix || 'myface') + '-app-texts', textBytes = opts.textBytes || 15;
  var saved = {}, texts = ['', '', '', '', ''];
  var sent = {};                  // by message key, since this started
  var listSubscription = null, list = null, readingSubscriptions = [], wanted = [], round = 0;
  var timer = null, lastShows = [];
  var zones = opts.zones || [{ code: 'tz', setting: 'TimeZone', key: 'TZOffset' }];
  try { texts = JSON.parse(localStorage.getItem(textsKey)) || texts; } catch (e) { /* none yet */ }

  function send(name, value) {
    var key = keys[name];
    if (sent[key] === value) { return; }
    sent[key] = value;
    var msg = {};
    msg[key] = value;
    messages.send(msg, function(ok) { if (!ok && sent[key] === value) { delete sent[key]; } });
  }

  function forWatch(text) {
    if (text.charAt(0) === '\u0001') { return text; }   // a time: the watch writes it
    return messages.watchText(opts.fontText ? opts.fontText(text.toUpperCase(), saved) : text.toUpperCase(), textBytes).trim();
  }

  function sendText(n, text) {
    texts[n] = forWatch(text);
    try { localStorage.setItem(textsKey, JSON.stringify(texts)); } catch (e) { /* only for the preview */ }
    send('AppText' + (n + 1), texts[n]);
  }

  function stop(subscription) { try { if (subscription) { subscription.unsubscribe(); } } catch (e) { /* gone */ } }

  function subscribeReadings() {
    readingSubscriptions.forEach(stop);
    readingSubscriptions = [];
    if (!list) { return; }
    var mine = ++round;
    wanted.forEach(function(n) {   // (an empty place on the list sends "", shown as "--")
      readingSubscriptions.push(plugins.subscribe(list[n], function(text) { if (mine === round) { sendText(n, String(text)); } }));
    });
  }

  function updateComplications(shows) {
    wanted = [];
    for (var n = 0; n < COUNT; n++) { if (shows.indexOf('p' + (n + 1)) >= 0) { wanted.push(n); } }
    if (!wanted.length) {
      round++;
      readingSubscriptions.concat([listSubscription]).forEach(stop);
      readingSubscriptions = [];
      listSubscription = list = null;
    } else if (listSubscription) {
      subscribeReadings();
    } else {
      // calls back whenever the list is changed in the Pebble app (and with an empty one if that app is too old for plugins)
      listSubscription = plugins.preferredComplications(function(l) { list = l; subscribeReadings(); });
    }
  }

  function updateZones(shows) {
    if (timer) { clearInterval(timer); }
    timer = null;
    var shown = zones.filter(function(z) { return shows.indexOf(z.code) >= 0; });
    if (!shown.length) { return; }
    var check = function() { shown.forEach(function(z) { send(z.key, zoneOffset(saved[z.setting] || 'UTC')); }); };
    check();
    timer = setInterval(check, TZ_CHECK_MINUTES * 60 * 1000);
  }

  return {
    update: function(settings, shows) {
      saved = settings || {};
      lastShows = shows;
      updateZones(shows);
      updateComplications(shows);
    },
    pause: function(paused) { updateComplications(paused ? [] : lastShows); },
    texts: function() { return texts.slice(); },
    forWatch: forWatch
  };
};
module.exports.offsetSeconds = offsetSeconds;
