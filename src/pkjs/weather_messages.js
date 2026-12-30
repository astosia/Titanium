// Sends the weather, sunrise, sunset and moon that a face's positions show, in messages of their own.
// From Monologue 3.5 and Offset (references/text-positions.md has the watch side).
//
//   var weatherMessages = require('./weather_messages')({
//     messageKeys: messageKeys, messages: messages, watchSettings: watchSettings,
//     prefix: 'myface',                                    // for its own note on the phone
//     shown: function(settings) { return ['we', 'hr']; }   // what the positions show now
//   });
//   Pebble.addEventListener('ready', ...):          weatherMessages.sendIfDue();
//   Pebble.addEventListener('appmessage', weatherMessages.send);     // (if weather is all the watch asks for)
//   'webviewclosed', after sending the settings:    weatherMessages.send();
//
// What's shown: 'we' weather now ('wi' its icon, 'wt' the temperature), 'hl' the high and low, 'fc' the forecast ('fi' its icon); 'sn', 'ss' and 'mo' sunrise,
// sunset and the moon. If only the last three show, no weather is fetched: the phone works them out.
// Message keys: WeatherRefreshing (1 a fetch has started, 0 it failed), WeatherTemp, WeatherHighLow
// ("16° / 9°"), WeatherIcon, WeatherForecastIcon, Sunrise, Sunset (minutes), MoonPhase.
// Settings: weather.js's, UpSlider (minutes) and RefreshWeatherOnLaunch. Phone-only, so strip them:
// module.exports.PHONE_ONLY. Shared by all watches (watch_settings.js's sharedKeys): module.exports.SHARED.
var weather = require('./weather.js');

var SUN = { Sunrise: 'sunrise', Sunset: 'sunset', MoonPhase: 'moonPhase' };
var WEATHER = { WeatherTemp: 'temp', WeatherIcon: 'icon', WeatherForecastIcon: 'forecastIcon',
                WeatherHighLow: function(r) { return r.high + '\u00b0 / ' + r.low + '\u00b0'; } };

module.exports = function(opts) {
    var keys = opts.messageKeys, ws = opts.watchSettings;
    var shows = function(codes) {
        return opts.shown(ws.current() || {}).some(function(code) { return codes.indexOf(code) >= 0; });
    };
    var showsWeather = function() { return shows(['we', 'wi', 'wt', 'fi', 'hl', 'fc']); };
    var sentKey = function() { return (opts.prefix || 'myface') + '-weather-sent:' + ws.watchId(); };

    var fetch = function() {
        var settings = {}, saved = ws.current() || {};
        Object.keys(saved).forEach(function(k) { settings[k] = saved[k]; });
        settings.UseWeather = showsWeather();
        return weather.get(settings);
    };
    var sendResult = function(r) {
        var msg = {};
        if (r.lat !== null) weather.toMessage(r, SUN, keys, msg);   // (null: no location, so nothing at all)
        if (r.ok) weather.toMessage(r, WEATHER, keys, msg);
        else msg[keys.WeatherRefreshing] = 0;
        var complete = r.ok || (r.lat !== null && !showsWeather());
        opts.messages.send(msg, function(ok) {
            if (ok && complete) localStorage.setItem(sentKey(), String(Date.now()));
        });
    };
    var send = function() {
        var wanted = showsWeather();
        if (!wanted && !shows(['sn', 'ss', 'mo'])) return;
        var go = function() {
            fetch().then(function(r) {
                sendResult(r);
                if (!r.ok && (wanted || r.lat === null)) weather.retrySoon(fetch, sendResult);
            });
        };
        if (!wanted) { go(); return; }
        var msg = {};
        msg[keys.WeatherRefreshing] = 1;   // the watch shows its refreshing icon
        opts.messages.send(msg, go);       // (first, so it can't arrive after the weather)
    };
    var sendIfDue = function() {
        var settings = ws.current() || {};
        var minutes = (Date.now() - Number(localStorage.getItem(sentKey()) || 0)) / 60000;
        if (settings.RefreshWeatherOnLaunch || minutes < 0 || minutes >= (Number(settings.UpSlider) || 30)) send();
    };
    return { send: send, sendIfDue: sendIfDue };
};
module.exports.SHARED = ['WeatherProv', 'WeatherUnit', 'LocationQuery', 'Lat', 'Long', 'APIKEY_User'];
module.exports.PHONE_ONLY = module.exports.SHARED.concat(['RefreshWeatherOnLaunch']);
