// Titanium's colour themes: the ONLY place their colours are written. Edit one and rebuild, and the
// watch, the settings page's preview, the theme menus and "Load colours from a preset" all change
// together. (Watches already on that theme get the new colours when the face next starts.)
//
// colour (colour watches):                         setting it fills
//   bg          bezel, dial, and inside the ticks  BackgroundColor1
//   shadow      shadows                            BackgroundColor2
//   ticks       tick marks                         TextColor2
//   digits      12 and 6                           TextColor3
//   text        battery value and logo             DateColor
//   hour        inside the hour hand               HoursHandColor
//   hourEdge    round the hour hand                HoursHandBorderColor
//   minute      inside the minute hand             MinutesHandColor
//   minuteEdge  round the minute hand              MinutesHandBorderColor
//   second      second hand                        SecondsHandColor
//   centre      the dot in the middle of the hands HandsCentreColor
//   line        battery line                       BatteryLineColor
//   icons       Bluetooth and Quiet Time           BTQTColor
// bw (black & white watches): marks = ticks, 12 and 6; hand = round the hands, second hand and battery
// line; fill = inside the hands; centre = the dot in the middle of them.
//
// Any theme can also have a date window of its own. Left out, it matches the bezel:
//   window (else bg), windowShadow (else shadow), date (else text)
// and a colour inside its ticks: markFill (else bg)
//
// onPattern: the battery, logo, battery line and icons while a pattern is on the dial, or a flat colour of its
// own (white on a dark one, black on a light one), so they can be read
// (Custom colours stay as they are). Each pattern says which set it uses ("onTop" in background_styles.json).
//
// onPatternBezel: the ticks, 12 and 6, and what they're filled with, while there's a pattern on the bezel.
//
// Colours are the Pebble palette: 00, 55, AA or FF for each pair. Don't change an id: it's what people's
// saved settings hold. "cu" is always Custom.
module.exports = {
  "colour": [
    { "id": "wh", "name": "White",         "bg": "FFFFFF", "shadow": "AAAAAA", "ticks": "000000", "digits": "000000", "text": "000000", "hour": "FFFFFF", "hourEdge": "000000", "minute": "FFFFFF", "minuteEdge": "000000", "second": "FF5500", "centre": "FFFFFF", "line": "FF5500", "icons": "000000" },
    { "id": "bl", "name": "Black",         "bg": "000000", "shadow": "555555", "ticks": "FFFFFF", "digits": "FFFFFF", "text": "FFFFFF", "hour": "000000", "hourEdge": "FFFFFF", "minute": "000000", "minuteEdge": "FFFFFF", "second": "FF5500", "centre": "000000", "line": "FF5500", "icons": "FFFFFF" },
    { "id": "bu", "name": "Blue",          "bg": "0000AA", "shadow": "000055", "ticks": "FFFF55", "digits": "FFFF55", "text": "FFFFFF", "hour": "0000AA", "hourEdge": "FFFF00", "minute": "0000AA", "minuteEdge": "FFFF00", "second": "FF0000", "centre": "0000AA", "line": "FF0000", "icons": "FFFFFF" },
    { "id": "pl", "name": "Purple",        "bg": "AA00AA", "shadow": "550055", "ticks": "000000", "digits": "000000", "text": "FFFFFF", "hour": "AAAAAA", "hourEdge": "000000", "minute": "AAAAAA", "minuteEdge": "000000", "second": "550000", "centre": "AAAAAA", "line": "550000", "icons": "FFFFFF" },
    { "id": "gr", "name": "Black & Green", "bg": "000000", "shadow": "005500", "ticks": "55FF00", "digits": "55FF00", "text": "55FF00", "hour": "005500", "hourEdge": "55FF00", "minute": "005500", "minuteEdge": "55FF00", "second": "FFFFAA", "centre": "005500", "line": "FFFFAA", "icons": "55FF00" }
  ],
  "onPattern": {
    "white": { "text": "FFFFFF", "line": "FFFFFF", "icons": "FFFFFF" },
    "black": { "text": "000000", "line": "000000", "icons": "000000" }
  },
  "onPatternBezel": {
    "white": { "ticks": "FFFFFF", "digits": "FFFFFF", "markFill": "000000" },
    "black": { "ticks": "000000", "digits": "000000", "markFill": "FFFFFF" }
  },
  "bw": [
    { "id": "wh", "name": "White", "bg": "FFFFFF", "shadow": "555555", "marks": "000000", "fill": "FFFFFF", "hand": "000000", "centre": "FFFFFF", "text": "000000", "icons": "000000" },
    { "id": "bl", "name": "Black", "bg": "000000", "shadow": "555555", "marks": "FFFFFF", "fill": "000000", "hand": "FFFFFF", "centre": "000000", "text": "FFFFFF", "icons": "FFFFFF" }
  ]
};
