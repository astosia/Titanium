#include <pebble.h>
#include "Titanium.h"
#include "layout.h"
#include "backgrounds.h"
#include "fctx/fctx.h"
#include "fctx/ffont.h"
#include "fctx/fctx_text.h"
#include "utils/face_cache.h"
#include "utils/MathUtils.h"
#include "utils/messages.h"
#include "utils/sleep_mode.h"
#include "utils/date_names.h"
#include "accents.h"
#include "utils/squish.h"
#ifndef PBL_PLATFORM_APLITE   // (Pebble and Pebble Steel haven't the memory for the weather, sun and moon)
#define HAS_WEATHER
#include "utils/Weather.h"
#endif

#define PHONE_LOST_MIN_SECONDS 10     // shorter drops than this don't get a reconnect buzz
#define IGNORE_SHAKE_SECONDS 2        // a buzz reads as a shake

// A setting that has one version for colour watches and one for black & white
#define COLOUR(colour_setting, bw_setting) PBL_IF_COLOR_ELSE(settings.colour_setting, settings.bw_setting)

// The original Pebble has 2KB of stack, for the face and the system calls it makes, and drawing text takes the system
// over 1KB of that. Past the end the whole watch restarts. The compiler would put most of the drawing into one function,
// with room on the stack for all of it at once, so the parts with much of their own are kept apart
#ifdef PBL_BW
#define OWN_STACK __attribute__((noinline))
#define BW_STATIC static
#else
#define OWN_STACK
#define BW_STATIC
#endif
#define LINE_SIZE 40                  // bytes: the longest text a line shows

#ifdef PBL_PLATFORM_APLITE
#define PBL_IF_APLITE_ELSE(yes, no) (yes)
#else
#define PBL_IF_APLITE_ELSE(yes, no) (no)
#endif

static Window *s_window;
static Layer *s_face_layer;           // everything but the hands
static Layer *s_second_layer;
static int s_w, s_h;                  // the screen
static GPoint s_centre;               // of the screen

static FFont *s_digits_font;
#ifdef PBL_BW
// The Bluetooth and Quiet Time icons (colour watches draw them at any size: prv_draw_outlined_icons)
static const struct { uint8_t size; uint32_t resource; } SIGN_FONTS[] = {
  { 10, RESOURCE_ID_FONT_DRIPICONS_10 },
  { 12, RESOURCE_ID_FONT_DRIPICONS_12 },
  { 14, RESOURCE_ID_FONT_DRIPICONS_14 },
  { 16, RESOURCE_ID_FONT_DRIPICONS_16 },
  { 20, RESOURCE_ID_FONT_DRIPICONS_20 },
  { 24, RESOURCE_ID_FONT_DRIPICONS_24 },
  { 28, RESOURCE_ID_FONT_DRIPICONS_28 },
  { 32, RESOURCE_ID_FONT_DRIPICONS_32 },
};
static GFont s_icons_font;            // loaded the first time they show
static int s_icons_size;
#endif
#ifdef PBL_COLOR
static FFont *s_text_font;
static FFont *s_digits_fill_font;     // the inside of the digits (tools/digits_fill.py)
#else                                 // black & white: small text is sharper as bitmaps (and s_text_font is 13 KB)
static const struct { uint8_t size, blank; uint32_t resource; } BITMAP_FONTS[] = {   // blank: pixels over the letters
  { 8, 1, RESOURCE_ID_FONT_DATE_8 }, { 9, 2, RESOURCE_ID_FONT_DATE_9 }, { 10, 2, RESOURCE_ID_FONT_DATE_10 },
  { 12, 2, RESOURCE_ID_FONT_DATE_12 }, { 14, 3, RESOURCE_ID_FONT_DATE_14 }, { 16, 3, RESOURCE_ID_FONT_DATE_16 },
  { 20, 5, RESOURCE_ID_FONT_DATE_20 }, { 24, 5, RESOURCE_ID_FONT_DATE_24 },
};
static GFont s_bitmap_fonts[ARRAY_LENGTH(BITMAP_FONTS)];   // (loaded when they're first used)
#ifdef HAS_WEATHER
// The weather icons, for text up to 11 and bigger. middle: half pixels from the top of the box to an icon's middle
static const struct { uint8_t middle; uint32_t resource; } ICON_FONTS[] = {
  { 15, RESOURCE_ID_FONT_WEATHER_12 }, { 20, RESOURCE_ID_FONT_WEATHER_16 },
};
static GFont s_weather_fonts[ARRAY_LENGTH(ICON_FONTS)];
#endif
#endif

static ClaySettings settings;
static Readings s_readings;
static struct tm s_time;
static bool s_seconds_shown;            // the second hand is moving
static bool s_second_resting;           // it's on the dial, stopped, at s_second_rest
static int s_second_rest;
static AppTimer *s_seconds_timer;
static AppTimer *s_aside_timer;       // running while the hands are aside
static time_t s_ignore_shake_until;
static bool s_pattern_drawn;
static bool s_bezel_patterned;

// ---------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------

static void prv_save_settings(void) {
  persist_write_data(SETTINGS_KEY, &settings, sizeof(settings));
}

// The White theme (themes.js), until the phone sends the chosen one's colours
static void prv_default_settings(void) {
  settings = (ClaySettings) {
    .EnableSecondsHand = true,
    .SecondsVisibleTime = 15,         // (new installs: on a shake. SecondsMode and SecondsDuration are filled in from this)
    .EnableDate = true,
    .EnableBattery = true,
    .EnableBatteryLine = true,
    .EnableLogo = true,
    .LogoText = "TITANIUM",
    .Font = 1,
    .BackgroundColor1 = GColorWhite,
    .BackgroundColor2 = GColorLightGray,
    .TextColor1 = GColorWhite,
    .TextColor2 = GColorBlack,
    .TextColor3 = GColorBlack,
    .DateColor = GColorBlack,
    .BWDateColor = GColorBlack,
    .HoursHandColor = GColorWhite,
    .HoursHandBorderColor = GColorBlack,
    .MinutesHandColor = GColorWhite,
    .MinutesHandBorderColor = GColorBlack,
    .SecondsHandColor = GColorOrange,
    .BatteryLineColor = GColorOrange,
    .BWBackgroundColor1 = GColorWhite,
    .BWBackgroundColor2 = GColorDarkGray,
    .BWTextColor1 = GColorWhite,
    .BWTextColor2 = GColorBlack,
    .BWTextColor3 = GColorBlack,
    .BTQTColor = GColorBlack,
    .BWBTQTColor = GColorBlack,
    .BWShadowOn = true,
    .ShadowOn = true,
  };
}

static void prv_load_settings(void) {
  prv_default_settings();
  int bytes_read = persist_read_data(SETTINGS_KEY, &settings, sizeof(settings));
  // Settings saved by 1.5 to 2.5 end at ShadowOn (and a new install has none): fill in the rest
  if (bytes_read <= (int)offsetof(ClaySettings, DialShape)) {
    settings.DialShape = DIAL_ROUND;
    settings.BackgroundStyle = 0;
    settings.PicColor[0] = settings.PicColor[1] = settings.PicColor[2] = settings.PicColor[3] = GColorWhite;
    settings.DateWindowColor = COLOUR(BackgroundColor1, BWBackgroundColor1);
    settings.DateTextColor = COLOUR(DateColor, BWDateColor);
    settings.DateWindowShadowColor = COLOUR(BackgroundColor2, BWBackgroundColor2);
    settings.VibeMode = settings.VibeOn ? VIBE_ALWAYS : VIBE_NOT_IN_QUIET_TIME;
    settings.ReconnectBuzz = true;
    settings.ShowBTQTIcons = true;
  }
  // (and test versions of 3.0.0 end at one of these)
  if (bytes_read <= (int)offsetof(ClaySettings, BezelStyle)) {
    settings.BezelStyle = BEZEL_FLAT;
    settings.MarkFillColor = settings.BackgroundColor1;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, BezelPicColor)) {
    settings.BezelPicColor[0] = settings.BezelPicColor[1] = settings.BezelPicColor[2] = settings.BezelPicColor[3] = GColorWhite;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, DateFormat)) {
    settings.DateFormat = DATE_WEEKDAY_DAY;
    strcpy(settings.DateLanguage, "auto");
    settings.TopLine = settings.EnableBattery ? LINE_BATTERY : LINE_EMPTY;
    settings.SecondLine = settings.EnableLogo ? LINE_TEXT : LINE_EMPTY;
    snprintf(settings.CustomText, sizeof(settings.CustomText), "%s", settings.LogoText);
    settings.TimesAmPm = false;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, DatePosition)) {
    settings.DatePosition = POSITION_RIGHT;
    settings.ShortSideDate = false;
    settings.ShadowOffset = 100;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, TopDateFormat)) {
    settings.TopDateFormat = settings.SecondDateFormat = DATE_WEEKDAY_DAY;
    // (3.0.0 test builds had "30 SEP" as a choice of its own, 9)
    if (settings.TopLine == LINE_DATE + 1) { settings.TopLine = LINE_DATE; settings.TopDateFormat = DATE_DAY_MONTH; }
    if (settings.SecondLine == LINE_DATE + 1) { settings.SecondLine = LINE_DATE; settings.SecondDateFormat = DATE_DAY_MONTH; }
  }
  if (bytes_read <= (int)offsetof(ClaySettings, TopSize)) { settings.TopSize = settings.SecondSize = settings.DateSize = 100; }
  if (bytes_read <= (int)offsetof(ClaySettings, HandsCentreColor)) {   // (it was always the same as inside the hour hand)
    settings.HandsCentreColor = settings.HoursHandColor;
    settings.BWHandsCentreColor = settings.BWTextColor1;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, SecondsMode)) {
    bool always = settings.SecondsVisibleTime >= SECONDS_ALWAYS;
    settings.SecondsMode = !settings.EnableSecondsHand ? SECONDS_OFF : always ? SECONDS_ON : SECONDS_ON_SHAKE;
    settings.SecondsDuration = always || settings.SecondsVisibleTime < 1 ? 15 : settings.SecondsVisibleTime;
    settings.SecondsSticky = false;
    settings.SecondsRest = REST_AT_6;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, SecondHandWidth)) {
    settings.SecondHandWidth = 100;
    settings.ZoneLabel[0][0] = settings.ZoneLabel[1][0] = '\0';
    settings.AmPm[0] = settings.AmPm[1] = settings.TimesAmPm;
    settings.StepSeparator = 0;
    settings.WeatherMinutes = 30;
    settings.ShakeWeather = false;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, ShakeAside)) {
    settings.ShakeAside = false;
    settings.AsideSeconds = 5;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, SleepMode)) {
    settings.SleepMode = SLEEP_NEVER;
    settings.SleepStart = 23;
    settings.SleepEnd = 7;
    settings.SleepHide = false;
  }
  if (bytes_read <= (int)offsetof(ClaySettings, IconSize)) { settings.IconSize = 100; }
  s_readings.zone_offset[0] = s_readings.zone_offset[1] = ZONE_UNKNOWN;
  s_readings.sunrise = s_readings.sunset = -1;
  if (persist_exists(READINGS_KEY)) { persist_read_data(READINGS_KEY, &s_readings, sizeof(s_readings)); }
}

#ifdef PBL_RECT
static bool prv_rectangular(void) { return settings.DialShape == DIAL_RECTANGULAR; }
#endif

// ---------------------------------------------------------------------------------------------
// Quick View on rectangular watches (utils/squish.h). A round dial moves up, for the hands to be in the middle
// of the space above it: it's all drawn as usual, then moved. The rectangular one squishes up: the dial is
// drawn full size and squished as a picture. Everything on it is drawn afterwards, at its squished place,
// so that lines stay as thick and small text as big as ever.
// ---------------------------------------------------------------------------------------------

#ifdef SQUISHES
static int s_view_h;                  // the height the face has: the screen's, less Quick View

static bool s_quick_view_moving;      // it's sliding in or out

static bool prv_squished(void) { return s_view_h < s_h && prv_rectangular(); }
static int prv_shifted_up(void) { return prv_rectangular() ? 0 : s_h / 2 - s_view_h / 2; }
// Once a round dial has moved up, only scraps of the 12, the 6 and their shadows would show: leave them out
static bool prv_no_digits(void) { return prv_shifted_up() > 0 && !s_quick_view_moving; }
static int prv_squish_y(int y) { return prv_squished() ? (y * s_view_h + s_h / 2) / s_h : y; }
// How tall something that doesn't squish is, beside things that do
static int prv_unsquish(int height) { return prv_squished() ? (height * s_h + s_view_h - 1) / s_view_h : height; }
// How far something `height` tall at y moves, for its middle to be in the right place
static int prv_squish_shift(int y, int height) { return prv_squish_y(y + height / 2) - (y + height / 2); }
#else                                 // round watches, and aplite has no Quick View
static bool prv_no_digits(void) { return false; }
static int prv_squish_y(int y) { return y; }
static int prv_unsquish(int height) { return height; }
static int prv_squish_shift(int y, int height) { return 0; }
#endif
static GPoint prv_squish_point(GPoint p) { return GPoint(p.x, prv_squish_y(p.y)); }

// ---------------------------------------------------------------------------------------------
// The dial and bezel
// ---------------------------------------------------------------------------------------------

// The bezel, if it's flat: the theme's colour, or its own
static GColor prv_background(void) {
  return settings.BezelStyle == BEZEL_OWN_COLOUR ? settings.BezelPicColor[0] : COLOUR(BackgroundColor1, BWBackgroundColor1);
}

// The dial, if it's flat, in the same way. (Under a pattern it's the bezel's: background_draw goes by one flat colour)
static GColor prv_dial_colour(void) {
  if (settings.BackgroundStyle == BACKGROUND_OWN_COLOUR) { return settings.PicColor[0]; }
  return settings.BackgroundStyle > BACKGROUND_OWN_COLOUR ? prv_background() : COLOUR(BackgroundColor1, BWBackgroundColor1);
}

// A step darker (dark grey for black, and on black & white watches). shadeOf in index.js and modifications.js
// must match
static GColor prv_darker(GColor c) {
  if (PBL_IF_BW_ELSE(true, false) || c.argb == GColorBlack.argb) { return GColorDarkGray; }
  c.r -= c.r > 0;
  c.g -= c.g > 0;
  c.b -= c.b > 0;
  return c;
}

// How far a shadow is moved, with the "Shadow size" setting. `getPreviewModel` in modifications.js must match
static int prv_shadow_size(int pixels) { return (pixels * settings.ShadowOffset + 50) / 100; }
static int prv_lit_radius(void) { return L.dial_radius - prv_shadow_size(L.dial_radius - L.dial_lit_radius); }

static GColor prv_shadow(void) {
  if (!COLOUR(ShadowOn, BWShadowOn)) { return prv_dial_colour(); }
  if (settings.BackgroundStyle == BACKGROUND_OWN_COLOUR) { return prv_darker(settings.PicColor[0]); }
  // (under a pattern: it can't be the same as the flat colour)
  if (settings.BackgroundStyle > BACKGROUND_OWN_COLOUR && settings.BezelStyle == BEZEL_OWN_COLOUR) { return prv_darker(prv_background()); }
  return COLOUR(BackgroundColor2, BWBackgroundColor2);
}

// A point on the bezel: `distance` from the centre of the round dial, `inset_16ths` from the
// screen's edge on the rectangular one
static GPoint prv_bezel_point(int angle, int distance, int inset_16ths) {
#ifdef PBL_RECT
  if (prv_rectangular()) { return rounded_rect_point(s_w, s_h, angle, inset_16ths, L.corner); }
#endif
  return polar_to_point_offset(s_centre, angle, distance);
}

static GRect prv_moved(GRect r, int by) {
  return GRect(r.origin.x + by, r.origin.y + by, r.size.w, r.size.h);
}

// How much further out the 12 and 6 are on the rectangular dial, in 16ths of a pixel
static int prv_12_out(void) { return PBL_IF_RECT_ELSE(settings.DialShape == DIAL_RECTANGULAR ? L.rect_12_out : 0, 0); }
static int prv_6_out(void) { return PBL_IF_RECT_ELSE(settings.DialShape == DIAL_RECTANGULAR ? L.rect_6_out : 0, 0); }
// What's behind them moves with them, by whole pixels
static GRect prv_around_12(void) {
  GRect r = L.around_12;
  r.origin.y -= (prv_12_out() + 8) / 16;
  return r;
}
static GRect prv_around_6(void) {
  GRect r = L.around_6;
  r.origin.y += (prv_6_out() + 8) / 16;
  return r;
}

#ifdef PBL_COLOR
// The part of row y that's inside the dial (backgrounds.h)
static bool prv_dial_span(int y, int grow, int *x0, int *x1) {
  int dy = abs(y - s_h / 2), half;
#ifdef PBL_RECT
  if (prv_rectangular()) {
    int half_w = s_w / 2 - L.band + grow, half_h = s_h / 2 - L.band + grow, corner = L.corner - L.band + grow;
    if (dy >= half_h) { return false; }
    int into_corner = dy - (half_h - corner);
    half = into_corner <= 0 ? half_w - 1 :
           half_w - corner + (int)isqrt(corner * corner - into_corner * into_corner - 1);
  } else
#endif
  {
    int radius = L.dial_radius + grow;
    if (dy >= radius) { return false; }
    half = isqrt(radius * radius - dy * dy - 1);
  }
  *x0 = s_w / 2 - half;
  *x1 = s_w / 2 + half;
  return true;
}
#endif

// What the 12 and 6 are drawn on
static void prv_fill_surrounds(GContext *ctx) {
  if (prv_no_digits()) { return; }
  graphics_context_set_fill_color(ctx, prv_background());
  graphics_fill_rect(ctx, prv_around_12(), L.corner_12, GCornersAll);
  graphics_fill_rect(ctx, prv_around_6(), L.corner_6, GCornersAll);
}

static void prv_draw_flat_bezel(GContext *ctx) {
  graphics_context_set_stroke_color(ctx, prv_background());
  graphics_context_set_stroke_width(ctx, L.bezel_width);
#ifdef PBL_RECT
  if (prv_rectangular()) {
    int out = L.bezel_width / 2 + 1 - L.band;   // how far the middle of the line is off the screen
    graphics_draw_round_rect(ctx, GRect(-out, -out, s_w + 2 * out, s_h + 2 * out), L.corner + out);
  } else
#endif
  { graphics_draw_circle(ctx, s_centre, L.bezel_radius); }
  prv_fill_surrounds(ctx);
}

// The dial in the bezel's shadow, with the light coming from the top left
OWN_STACK static void prv_draw_dial(GContext *ctx) {
  bool bezel_last = false;            // a patterned bezel round a flat dial, which it's drawn over the edges of
#ifdef PBL_COLOR
  bool patterned = settings.BackgroundStyle > BACKGROUND_OWN_COLOUR, as_dial = settings.BezelStyle == BEZEL_AS_DIAL;
  int bezel_style = as_dial ? (patterned ? settings.BackgroundStyle : BEZEL_FLAT) : settings.BezelStyle;
  if (bezel_style == BEZEL_OWN_COLOUR) { bezel_style = BEZEL_FLAT; }   // (prv_background has it)
  bezel_last = bezel_style != BEZEL_FLAT && !patterned;
#endif
  graphics_context_set_antialiased(ctx, true);
  graphics_context_set_fill_color(ctx, bezel_last ? prv_shadow() : prv_background());
  graphics_fill_rect(ctx, GRect(0, 0, s_w, s_h), 0, GCornerNone);

  graphics_context_set_fill_color(ctx, prv_shadow());
#ifdef PBL_RECT
  if (prv_rectangular()) {
    int inside_w = s_w - 2 * L.band, inside_h = s_h - 2 * L.band, corner = L.corner - L.band;
    graphics_fill_rect(ctx, GRect(L.band, L.band, inside_w, inside_h), corner, GCornersAll);
    graphics_context_set_fill_color(ctx, prv_dial_colour());
    int shadow = prv_shadow_size(L.shadow);
    graphics_fill_rect(ctx, GRect(L.band + shadow, L.band + shadow, inside_w - shadow - 1, inside_h - shadow - 1),
                       corner - 3, GCornersAll);
  } else
#endif
  {
    graphics_fill_circle(ctx, s_centre, L.dial_radius);
    graphics_context_set_fill_color(ctx, prv_dial_colour());
    int offset = prv_shadow_size(L.dial_lit_offset);
    graphics_fill_circle(ctx, GPoint(s_centre.x + offset, s_centre.y + offset), prv_lit_radius());
  }

  // the ticks' shadows (they stop halfway along the tick: the rest is over the bezel). Black & white
  // watches can't draw grey lines, so there it's a gap in the bezel's shadow, which sets the tick off
  graphics_context_set_stroke_color(ctx, PBL_IF_COLOR_ELSE(prv_shadow(), prv_dial_colour()));
  graphics_context_set_stroke_width(ctx, L.tick_width);
  for (int i = 1; i < 12; i++) {
    if (i == 6) { continue; }
    GPoint inner = prv_bezel_point(i * 30 - 90, L.tick_inner, L.tick_inner_inset);
    GPoint outer = prv_bezel_point(i * 30 - 90, L.tick_shadow_outer, L.tick_outer_inset);
    int by = prv_shadow_size(L.tick_shadow);
    graphics_draw_line(ctx, GPoint(inner.x + by, inner.y + by),
                       GPoint(inner.x + (outer.x - inner.x) / 2 + by, inner.y + (outer.y - inner.y) / 2 + by));
  }

  // the shadows of the 12 and 6. They reach under the bezel, so they join its own
  graphics_context_set_fill_color(ctx, prv_shadow());
  if (!prv_no_digits()) {
    graphics_fill_rect(ctx, prv_moved(prv_around_12(), prv_shadow_size(L.shadow)), L.corner_12, GCornersAll);
    graphics_fill_rect(ctx, prv_moved(prv_around_6(), prv_shadow_size(L.shadow)), L.corner_6, GCornersAll);
  }

  // the bezel, over the outer ends of all those shadows
  if (!bezel_last) { prv_draw_flat_bezel(ctx); }

  s_pattern_drawn = s_bezel_patterned = false;
#ifdef PBL_COLOR
  BackgroundRaised raised[2] = { { prv_around_12(), L.corner_12 }, { prv_around_6(), L.corner_6 } };
  if (prv_no_digits()) { raised[0].rect = raised[1].rect = GRectZero; }
  if (bezel_style != BEZEL_FLAT) {
    s_bezel_patterned = background_draw(ctx, bezel_last ? BACKGROUND_BEZEL_ALONE : BACKGROUND_BEZEL, bezel_style,
                                        as_dial ? settings.PicColor : settings.BezelPicColor, prv_background(), prv_dial_span, raised);
    if (bezel_last && !s_bezel_patterned) { prv_draw_flat_bezel(ctx); }
  }
  if (patterned) {
    s_pattern_drawn = background_draw(ctx, s_bezel_patterned ? BACKGROUND_DIAL_ONLY : BACKGROUND_DIAL, settings.BackgroundStyle,
                                      settings.PicColor, prv_background(), prv_dial_span, raised);
    if (s_pattern_drawn && !s_bezel_patterned) { prv_fill_surrounds(ctx); }   // (the pattern covered the part on the dial)
  }
#endif
}

// Whether a minute tick would run into the surround of the 12 or 6
static bool prv_tick_hits(GRect around, GPoint inner, GPoint outer) {
  for (int i = 0; i <= 4; i++) {
    int x = inner.x + (outer.x - inner.x) * i / 4, y = inner.y + (outer.y - inner.y) * i / 4;
    if (x >= around.origin.x - 1 && x <= around.origin.x + around.size.w &&
        y >= around.origin.y - 1 && y <= around.origin.y + around.size.h) { return true; }
  }
  return false;
}

OWN_STACK static void prv_draw_ticks(GContext *ctx) {
  graphics_context_set_antialiased(ctx, true);
  for (int i = 1; i < 12; i++) {
    if (i == 6) { continue; }
    GPoint inner = prv_bezel_point(i * 30 - 90, L.tick_inner, L.tick_inner_inset);
    GPoint outer = prv_bezel_point(i * 30 - 90, L.tick_outer, L.tick_outer_inset);
    graphics_context_set_stroke_color(ctx, COLOUR(TextColor2, BWTextColor3));
    graphics_context_set_stroke_width(ctx, L.tick_width);
    graphics_draw_line(ctx, prv_squish_point(inner), prv_squish_point(outer));
    graphics_context_set_stroke_color(ctx, PBL_IF_COLOR_ELSE(settings.MarkFillColor, prv_background()));
    graphics_context_set_stroke_width(ctx, L.tick_fill_width);
    graphics_draw_line(ctx, prv_squish_point(inner), prv_squish_point(outer));
  }
  graphics_context_set_stroke_color(ctx, COLOUR(TextColor2, BWTextColor3));
  graphics_context_set_stroke_width(ctx, L.minor_width);
  for (int i = 0; i < 60; i++) {
    if (i % 5 == 0) { continue; }
    GPoint inner = prv_bezel_point(i * 6, L.minor_inner, L.minor_inner_inset);
    GPoint outer = prv_bezel_point(i * 6, L.minor_outer, L.minor_outer_inset);
    if (prv_tick_hits(prv_around_12(), inner, outer) || prv_tick_hits(prv_around_6(), inner, outer)) { continue; }
    graphics_draw_line(ctx, prv_squish_point(inner), prv_squish_point(outer));
  }
}

// ---------------------------------------------------------------------------------------------
// Date window, battery, logo and icons
// ---------------------------------------------------------------------------------------------

typedef enum { DATE_RIGHT, DATE_LEFT, DATE_BOTTOM } DatePlace;

// Where the hands leave room for the date
static DatePlace prv_date_place(void) {
  // the first of these without a hand over it: there always is one, with three places and two hands
  static const DatePlace TRY[][3] = {
    [POSITION_RIGHT] = { DATE_RIGHT, DATE_LEFT, DATE_BOTTOM },
    [POSITION_LEFT] = { DATE_LEFT, DATE_RIGHT, DATE_BOTTOM },
    [POSITION_BOTTOM] = { DATE_BOTTOM, DATE_RIGHT, DATE_LEFT },
  };
  int hour = s_time.tm_hour % 12, minute = s_time.tm_min;
  bool taken[3];
  taken[DATE_RIGHT] = (minute > 7 && minute < 23) || (hour > 1 && hour < 5);
  taken[DATE_LEFT] = (minute > 37 && minute < 53) || (hour > 7 && hour < 11);
  taken[DATE_BOTTOM] = (minute > 22 && minute < 38) || (hour > 4 && hour < 8);
  const DatePlace *places = TRY[settings.DatePosition];
  return !taken[places[0]] ? places[0] : !taken[places[1]] ? places[1] : places[2];
}

typedef struct {
  GRect window;
  GRect icons;                        // what the icons go under (or over, at the bottom)
  int size;
  char first[DATE_NAME_SIZE * 2], second[DATE_NAME_SIZE];   // e.g. "WED 30" and "", or one above the other
  int first_x, second_x;              // the middle of each, in 16ths of a pixel
  int first_y, second_y;              // their tops
} DateLayout;

// The language for the date: the setting, or the watch's own
static const char *prv_date_language(void) {
  return strcmp(settings.DateLanguage, "auto") == 0 ? i18n_get_system_locale() : settings.DateLanguage;
}

// The window's date format there: the setting, or the day alone
static int prv_date_format(DatePlace place) {
  bool two = settings.DateFormat <= DATE_DAY_MONTH;   // (a day and a name)
  return two && settings.ShortSideDate && place != DATE_BOTTOM ? DATE_DAY : settings.DateFormat;
}

OWN_STACK static void prv_date_words(DateLayout *date, int format, bool long_month) {
  const char *language = prv_date_language();
  char name[DATE_NAME_SIZE], number[DATE_NAME_SIZE];
  bool month = format == DATE_MONTH_DAY || format == DATE_DAY_MONTH || format == DATE_MONTH;
  bool week = format == DATE_WEEK;
  if (month) { (long_month ? date_month_long : date_month)(language, s_time.tm_mon, name); }
  else if (week) { date_week_word(language, name); }
  else { date_weekday(language, s_time.tm_wday, name); }
  snprintf(number, sizeof(number), format == DATE_DAY2 ? "%02d" : "%d", week ? date_iso_week(&s_time) : s_time.tm_mday);
  bool number_first = format >= DATE_DAY_MONTH && format <= DATE_DAY2;
  bool alone = format == DATE_DAY || format == DATE_DAY2 || format == DATE_WEEKDAY || format == DATE_MONTH;
  strcpy(date->first, number_first ? number : name);
  strcpy(date->second, alone ? "" : number_first ? name : number);
}

// The window's shadow never gets bigger than it is in layout.h: the text is beside it
static int prv_window_shadow(void) {
  int size = prv_shadow_size(L.date_shadow);
  return size < L.date_shadow ? size : L.date_shadow;
}

OWN_STACK static void prv_draw_date_window(GContext *ctx, const DateLayout *date) {
  GRect window = date->window;
#ifdef PBL_COLOR   // (its shadow goes over the text: prv_shade_date_window)
  graphics_context_set_fill_color(ctx, settings.DateWindowColor);
  graphics_fill_rect(ctx, window, 0, GCornerNone);
#else
  int shadow = prv_window_shadow();
  graphics_context_set_fill_color(ctx, settings.BWShadowOn ? settings.DateWindowShadowColor : settings.DateWindowColor);
  graphics_fill_rect(ctx, window, 0, GCornerNone);
  graphics_context_set_fill_color(ctx, settings.DateWindowColor);
  graphics_fill_rect(ctx, GRect(window.origin.x + shadow, window.origin.y + shadow, window.size.w - shadow, window.size.h - shadow),
                     0, GCornerNone);
#endif
}

#ifdef PBL_COLOR
// The window's shadow, over the text as well: the window under it becomes the shadow's colour, and anything on
// the window (the date) a step darker. Drawn once the date is there (dateShadow in modifications.js must match)
static void prv_shade_date_window(GContext *ctx, const DateLayout *date) {
  if (!settings.ShadowOn) { return; }
  GRect window = date->window;
  int shadow = prv_window_shadow();
  GColor shade = settings.DateWindowShadowColor;
  // (a shadow the same colour as the dial would look like a bite out of the window)
  if (settings.BackgroundStyle == BACKGROUND_OWN_COLOUR && shade.argb == settings.PicColor[0].argb) { shade = prv_darker(shade); }
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (!fb) { return; }
  int height = gbitmap_get_bounds(fb).size.h;
  for (int y = window.origin.y; y < window.origin.y + window.size.h; y++) {
    if (y < 0 || y >= height) { continue; }
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    int width = y < window.origin.y + shadow ? window.size.w : shadow;      // the top edge, then the left one
    for (int x = window.origin.x; x < window.origin.x + width; x++) {
      if (x < row.min_x || x > row.max_x) { continue; }
      GColor8 pixel = (GColor8){ .argb = row.data[x] };
      if (pixel.argb == settings.DateWindowColor.argb) {
        pixel = shade;
      } else {                                                              // (black stays black)
        pixel.r -= pixel.r > 0;
        pixel.g -= pixel.g > 0;
        pixel.b -= pixel.b > 0;
      }
      row.data[x] = pixel.argb;
    }
  }
  graphics_release_frame_buffer(ctx, fb);
}
#endif


static void prv_draw_digits(FContext *fctx, FFont *font, GColor colour) {
  if (!font) { return; }   // (no memory for it at launch)
  fctx_set_fill_color(fctx, colour);
  if (prv_no_digits()) { return; }
  fctx_set_text_em_height(fctx, font, L.digits_size);
#ifdef SQUISHES
  if (prv_squished()) {   // these squish too, to fit what's behind them
    fctx->transform_scale_from.y *= s_h;
    fctx->transform_scale_to.y *= s_view_h;
  }
#endif
  fctx_text_fill(fctx, font, "6", GTextAlignmentCenter, FTextAnchorTop, 0, 
                 FPoint(INT_TO_FIXED(s_w / 2 + L.six_x), prv_squish_y(INT_TO_FIXED(s_h + L.six_y) + prv_6_out())));
  fctx_text_fill(fctx, font, "12", GTextAlignmentCenter, FTextAnchorTop, 0, 
                 FPoint(INT_TO_FIXED(s_w / 2 + L.twelve_x), prv_squish_y(INT_TO_FIXED(L.twelve_y) - prv_12_out())));
}

#ifdef PBL_COLOR
// For the battery and logo if there was no memory for the pattern: their own colour is picked for the pattern,
// and may not show on the flat dial
static GColor prv_flat_text(void) {
  GColor c = prv_background();
  return c.r * 3 + c.g * 6 + c.b >= 15 ? GColorBlack : GColorWhite;
}
#endif

// ---- The two lines above the hands: the battery, the custom text or one of the Pebble app's complications

typedef struct {
  char text[LINE_SIZE];
  int size, top;                      // its usual size, and where its top is
  uint8_t which;                      // 0 the top line, 1 the second
} Line;

// Asleep, with the readings left out: only the date and custom text stay
static bool prv_readings_hidden(void) { return sleep_mode_on() && settings.SleepHide; }
static int prv_line_shows(int which) {
  int shows = which ? settings.SecondLine : settings.TopLine;
  return prv_readings_hidden() && shows != LINE_TEXT && shows != LINE_DATE ? LINE_EMPTY : shows;
}
#ifdef HAS_WEATHER
static bool prv_needs_weather(int shows) { return shows >= LINE_WEATHER && shows <= LINE_FORECAST; }
static bool prv_needs_sun(int shows) { return shows >= LINE_SUN_NEXT && shows <= LINE_MOON; }
static bool prv_shows_icons(int shows) { return prv_needs_weather(shows) || prv_needs_sun(shows); }
static bool prv_any_line(bool (*test)(int shows)) { return test(settings.TopLine) || test(settings.SecondLine); }
static bool prv_is_weather_now(int shows) { return shows == LINE_WEATHER || shows == LINE_WEATHER_ICON; }
// (the ones that always have an icon to say the weather's old)
static bool prv_has_weather_icon(int shows) { return prv_needs_weather(shows) && shows != LINE_TEMPERATURE; }

// ---- Weather. The phone sends it when asked, after saving, and as the face opens if it's due.
#define SUNRISE_ICON    "\uF051"   // (WeatherIcons.ttf's; also in tools/weather_icons.py)
#define SUNSET_ICON     "\uF052"
#define STALE_ICON      "\uF03E"
#define REFRESHING_ICON "\uF04C"
#define STALE_AFTER (3 * SECONDS_PER_HOUR)

// The refreshing icon shows from a request until the weather comes: for a second at least, so it can be
// seen, and no longer than 15 if there's no answer
#define REFRESH_MIN_MS     1000
#define REFRESH_TIMEOUT_MS 15000
static bool s_awaiting_weather;
static AppTimer *s_refresh_min_timer, *s_refresh_timeout_timer;

// The icon that says the weather is being fetched, or is too old to say anything about now, or NULL
static const char *prv_weather_state_icon(void) {
  if (s_awaiting_weather || s_refresh_min_timer) { return REFRESHING_ICON; }
  time_t now = sleep_mode_on() ? sleep_mode_since() : time(NULL);   // (not fetched while asleep: no icon to say so)
  bool fresh = s_readings.weather_time && now - s_readings.weather_time < STALE_AFTER;
  return fresh ? NULL : STALE_ICON;
}

#else
static bool prv_shows_icons(int shows) { return false; }
#endif

// A time in the watch's clock style
static void prv_clock_text(int hour, int minute, bool am_pm, char *out, size_t size) {
  if (clock_is_24h_style()) {
    snprintf(out, size, "%02d:%02d", hour, minute);
  } else {
    snprintf(out, size, "%d:%02d%s", hour % 12 ? hour % 12 : 12, minute, !am_pm ? "" : hour < 12 ? " AM" : " PM");
  }
}

#ifdef HAS_WEATHER
// What a line about the weather, sun or moon says. (An old temperature stays, beside the icon that says so.)
// narrow: it doesn't fit, so 1, without what can be left out, or 2, without sunrise and sunset's icons too (cut
// short, a number would be wrong)
static void prv_weather_text(int which, int narrow, char out[LINE_SIZE]) {
  int shows = prv_line_shows(which);
  strcpy(out, "--");
  if (prv_needs_weather(shows)) {
    // only one line says the weather's old or being fetched: the one with its icon now, if there is one
    bool now = prv_is_weather_now(shows), known = s_readings.weather_time;
    const char *icon = now || !prv_any_line(shows == LINE_TEMPERATURE ? prv_has_weather_icon : prv_is_weather_now) ? prv_weather_state_icon() : NULL;
    if (!icon && now) { icon = safe_weather_condition(s_readings.icon); }
    if (!icon && known && (shows == LINE_FORECAST || shows == LINE_FORECAST_ICON)) { icon = safe_weather_condition(s_readings.forecast_icon); }
    if (!icon && !known) { return; }
    int length = snprintf(out, LINE_SIZE, "%s", icon ? icon : "");
    if (!known || shows == LINE_WEATHER_ICON || shows == LINE_FORECAST_ICON) { return; }
    if (shows == LINE_WEATHER || shows == LINE_TEMPERATURE) {
      snprintf(out + length, LINE_SIZE - length, "%s°", s_readings.temp);
      return;
    }
    for (const char *c = s_readings.high_low; *c && length < LINE_SIZE - 1; c++) {
      if (*c != ' ' || !narrow) { out[length++] = *c; }
    }
    out[length] = '\0';
  } else if (shows == LINE_MOON) {
    if (s_readings.sun_time) { snprintf(out, LINE_SIZE, "%s", safe_moon_phase(s_readings.moon)); }
  } else if (s_readings.sun_time && s_readings.sunrise >= 0 && s_readings.sunset >= 0) {
    char rise[10], set[10];
    bool am_pm = settings.AmPm[which] && !(narrow && shows == LINE_SUN_BOTH);   // (which is which is plain with both)
    prv_clock_text(s_readings.sunrise / 60, s_readings.sunrise % 60, am_pm, rise, sizeof(rise));
    prv_clock_text(s_readings.sunset / 60, s_readings.sunset % 60, am_pm, set, sizeof(set));
    int now = s_time.tm_hour * 60 + s_time.tm_min;
    if (shows == LINE_SUN_BOTH) {
      snprintf(out, LINE_SIZE, narrow > 1 ? "%s  %s" : SUNRISE_ICON "%s " SUNSET_ICON "%s", rise, set);
    } else {
      bool rises = now < s_readings.sunrise || now >= s_readings.sunset;
      snprintf(out, LINE_SIZE, "%s%s", rises ? SUNRISE_ICON : SUNSET_ICON, rises ? rise : set);
    }
  }
}

#endif

// Steps, read before drawing: health calls are slow, and share memory with it
static int32_t s_steps = -1;          // today's, -1 = not available
static void prv_read_steps(void) {
#ifdef PBL_HEALTH
  if (settings.TopLine != LINE_STEPS && settings.SecondLine != LINE_STEPS) { return; }
  if (sleep_mode_on() && s_steps >= 0) { return; }   // (as they were)
  time_t start = time_start_of_today(), now = time(NULL);
  bool available = health_service_metric_accessible(HealthMetricStepCount, start, now) & HealthServiceAccessibilityMaskAvailable;
  s_steps = available ? (int32_t)health_service_sum_today(HealthMetricStepCount) : -1;
#endif
}
static void prv_steps_text(char out[LINE_SIZE]) {
  char separator = settings.StepSeparator == 1 ? ',' : settings.StepSeparator == 2 ? '.' : 0;
  if (settings.StepSeparator == 0) { separator = strncmp(prv_date_language(), "en", 2) == 0 ? ',' : '.'; }
  if (s_steps < 0) {
    strcpy(out, "--");
  } else if (s_steps >= 1000 && separator) {
    snprintf(out, LINE_SIZE, "%d%c%03d", (int)s_steps / 1000, separator, (int)s_steps % 1000);
  } else {
    snprintf(out, LINE_SIZE, "%d", (int)s_steps);
  }
}

static void prv_zone_text(int which, char out[LINE_SIZE]) {
  char clock[10] = "--";
  if (s_readings.zone_offset[which] != ZONE_UNKNOWN) {
    time_t there = time(NULL) + s_readings.zone_offset[which];
    struct tm *t = gmtime(&there);
    prv_clock_text(t->tm_hour, t->tm_min, settings.AmPm[which], clock, sizeof(clock));
  }
  snprintf(out, LINE_SIZE, settings.ZoneLabel[which][0] ? "%s %s" : "%s%s", settings.ZoneLabel[which], clock);
}

// (lineText in modifications.js must match)
OWN_STACK static void prv_line_text(int which, int narrow, char out[LINE_SIZE]) {
  int shows = prv_line_shows(which);
  out[0] = '\0';
  if (shows == LINE_BATTERY) { snprintf(out, LINE_SIZE, "%d", battery_state_service_peek().charge_percent); }
  if (shows == LINE_TEXT) { snprintf(out, LINE_SIZE, "%s", settings.CustomText); }
  if (shows == LINE_DATE) {
    DateLayout date;
    prv_date_words(&date, which ? settings.SecondDateFormat : settings.TopDateFormat, true);
    snprintf(out, LINE_SIZE, "%s", date.first);
    if (date.second[0]) {
      strcat(out, " ");                               // (two names' worth fits in LINE_SIZE)
      strcat(out, date.second);
    }
  }
#ifdef HAS_WEATHER
  if (prv_shows_icons(shows)) { prv_weather_text(which, narrow, out); }
#endif
  if (shows == LINE_STEPS) { prv_steps_text(out); }
  if (shows == LINE_ZONE) { prv_zone_text(which, out); }
  if (shows < LINE_APP || shows >= LINE_APP + APP_TEXT_COUNT) { return; }
  const char *text = s_readings.app[shows - LINE_APP];
  if (text[0] != 1) {
    snprintf(out, LINE_SIZE, "%s", text[0] ? text : "--");
    return;
  }
  time_t when = 0;   // a time: as a date when it's more than a day away
  for (const char *c = text + 1; *c >= '0' && *c <= '9'; c++) { when = when * 10 + (*c - '0'); }
  struct tm t = *localtime(&when);
  int32_t away = when - time(NULL);
  if (away <= -SECONDS_PER_DAY || away >= SECONDS_PER_DAY) {
    char month[DATE_NAME_SIZE];
    date_month(prv_date_language(), t.tm_mon, month);
    snprintf(out, LINE_SIZE, "%d %s", t.tm_mday, month);
  } else {
    prv_clock_text(t.tm_hour, t.tm_min, settings.AmPm[which], out, LINE_SIZE);
  }
}

// How wide a line can be with its top there, clear of the bezel, its shadow and the ticks
OWN_STACK static int prv_line_room(int top) {
  int half;
#ifdef PBL_RECT
  if (prv_rectangular()) {
    int bezel = L.band + prv_shadow_size(L.shadow);
    int ticks = L.tick_inner_inset / 16 + L.tick_width / 2 + prv_shadow_size(L.tick_shadow);
    half = s_w / 2 - (bezel > ticks ? bezel : ticks);
  } else
#endif
  {
    int offset = prv_shadow_size(L.dial_lit_offset), radius = prv_lit_radius();
    int up = s_h / 2 - top + offset;   // (the part in the light is a little down and right)
    half = (int)isqrt(radius * radius - up * up) - offset;
  }
  return (half - 3) * 2;
}

#ifdef PBL_COLOR
static int prv_text_width(const char *text, int size) {   // in 16ths of a pixel
  int width = 0;
  for (const uint8_t *c = (const uint8_t *)text; *c;) {
    uint16_t code = *c++;
    if (code >= 0xE0) { code = (code & 0x0F) << 12 | (c[0] & 0x3F) << 6 | (c[1] & 0x3F); c += 2; }
    else if (code >= 0xC0) { code = (code & 0x1F) << 6 | (c[0] & 0x3F); c += 1; }
    FGlyph *glyph = ffont_glyph_info(s_text_font, code);
    if (glyph) { width += glyph->horiz_adv_x; }
  }
  return width * size * 16 / s_text_font->units_per_em;
}
#else
// The biggest font there is up to that size (or the smallest)
static int prv_bitmap_index(int size) {
  int i = ARRAY_LENGTH(BITMAP_FONTS) - 1;
  while (i > 0 && BITMAP_FONTS[i].size > size) { i--; }
  return i;
}
static GFont prv_bitmap_font(int size) {
  int i = prv_bitmap_index(size);
  if (!s_bitmap_fonts[i]) { s_bitmap_fonts[i] = fonts_load_custom_font(resource_get_handle(BITMAP_FONTS[i].resource)); }
  return s_bitmap_fonts[i];
}
static int prv_above(int size) { return BITMAP_FONTS[prv_bitmap_index(size)].blank; }
// The weather icons are in fonts of their own. Copies the next piece of text that's all one icon, or none, and
// returns what's after it
#define ICON_GAP 2   // px after an icon, unless it ends the text
#ifdef HAS_WEATHER
static const char *prv_next_piece(const char *text, char piece[LINE_SIZE], bool *icon) {
  *icon = (uint8_t)text[0] == 0xEF;    // (how U+F000 - U+FFFF start)
  int length = *icon ? 3 : strcspn(text, "\xEF");
  memcpy(piece, text, length);
  piece[length] = '\0';
  return text + length;
}
static int prv_icon_index(int size) { return size >= 12; }
static GFont prv_weather_font(int size) {
  int i = prv_icon_index(size);
  if (!s_weather_fonts[i]) { s_weather_fonts[i] = fonts_load_custom_font(resource_get_handle(ICON_FONTS[i].resource)); }
  return s_weather_fonts[i];
}
#else
#define prv_weather_font prv_bitmap_font
#endif
OWN_STACK static int prv_piece_width(const char *piece, bool icon, bool last, int size) {
  return graphics_text_layout_get_content_size(piece, icon ? prv_weather_font(size) : prv_bitmap_font(size), GRect(0, 0, 500, 40),
                                               GTextOverflowModeWordWrap, GTextAlignmentLeft).w + (icon && !last ? ICON_GAP : 0);
}
#ifdef HAS_WEATHER
static int prv_text_width(const char *text, int size) {
  char piece[LINE_SIZE];
  bool icon;
  int width = 0;
  while (*text) {
    text = prv_next_piece(text, piece, &icon);
    width += prv_piece_width(piece, icon, !*text, size);
  }
  return width * 16;
}
#else   // (no weather icons, so it's all one piece, and needs no copy of it on the stack)
static int prv_text_width(const char *text, int size) { return *text ? prv_piece_width(text, false, true, size) * 16 : 0; }
#endif
#endif

// Text can be any size from 7 up; black & white watches have a font for each of a few
static int prv_usable_size(int size) { return PBL_IF_BW_ELSE(BITMAP_FONTS[prv_bitmap_index(size)].size, size < 7 ? 7 : size); }
static int prv_scaled_size(int size, int percent) { return prv_usable_size((size * percent + 50) / 100); }
// The weather icons are centred on the capitals, and the tallest are this high (tools/weather_icons.py: TALLEST, x the
// capitals; on black & white watches, the font's)
static int prv_icon_height(int size) { return PBL_IF_BW_ELSE(size >= 12 ? 18 : 13, (size * 83 + 63) / 64); }
static int prv_capitals(int size) { return (size * 23 + 31) / 32; }   // how tall they are; their middle is 7/16 of the size down

#if defined(PBL_BW) && !defined(HAS_WEATHER)
OWN_STACK static void prv_draw_bitmap_text(GContext *ctx, const char *text, int size, int middle, int y) {
  if (!*text) { return; }
  int width = prv_text_width(text, size) / 16;
  graphics_draw_text(ctx, text, prv_bitmap_font(size), GRect(middle - (width + 1) / 2, y, width + 20, 40),
                     GTextOverflowModeWordWrap, GTextAlignmentLeft, NULL);
}
#elif defined(PBL_BW)
OWN_STACK static void prv_draw_bitmap_text(GContext *ctx, const char *text, int size, int middle, int y) {
  char piece[LINE_SIZE];
  bool icon;
  int x = middle - (prv_text_width(text, size) / 16 + 1) / 2;
  while (*text) {
    text = prv_next_piece(text, piece, &icon);
    int width = prv_piece_width(piece, icon, !*text, size);
    // (an icon's middle level with the capitals')
#ifdef HAS_WEATHER
    int up = icon ? ICON_FONTS[prv_icon_index(size)].middle / 2 - prv_above(size) - prv_capitals(size) / 2 : 0;
#else
    int up = 0;
#endif
    graphics_draw_text(ctx, piece, icon ? prv_weather_font(size) : prv_bitmap_font(size), GRect(x, y - up, width + 20, 40),
                       GTextOverflowModeWordWrap, GTextAlignmentLeft, NULL);
    x += width;
  }
}
#endif

// The size a line fits at: its usual one, or down to two thirds of it. If that's still too wide, what can be left out
// is, or letters are cut off its end. (fitLine in modifications.js must match)
OWN_STACK static int prv_fit_line(Line *line) {
  bool icons = prv_shows_icons(prv_line_shows(line->which)), accents = false;
  // accents and icons stand above the letters, where a round dial is narrower
  for (const char *c = line->text; *c; c++) { accents = accents || ((uint8_t)*c & 0x80); }
  int deeper = prv_shadow_size(L.shadow) - L.shadow;
  if (line->which == 0 && line->size <= L.battery_size && accents && !icons && deeper > 0) { line->top += deeper; }   // (and clear of the 12's shadow)
  int room = prv_line_room(line->top - (accents ? line->size / 3 : 0)) * 16, size = line->size;
  int smallest = (size < L.logo_size ? size : L.logo_size) * 2 / 3;   // (then it's cut short)
  smallest = prv_usable_size(smallest);
  while (size > smallest && prv_text_width(line->text, size) > room) { size = prv_usable_size(size - 1); }
  if (icons && prv_text_width(line->text, size) > room) {   // (the high and low, or sunrise and sunset)
    for (int narrow = 1; narrow <= 2; narrow++) {
      prv_line_text(line->which, narrow, line->text);
      size = line->size;
      while (size > prv_usable_size(0) && prv_text_width(line->text, size) > room) { size = prv_usable_size(size - 1); }
      if (prv_text_width(line->text, size) <= room) { break; }
    }
    return size;
  }
  int length = strlen(line->text);
  while (length > 0 && prv_text_width(line->text, size) > room) {
    do { length--; } while (length > 0 && ((uint8_t)line->text[length] & 0xC0) == 0x80);   // (a whole letter)
    while (length > 0 && line->text[length - 1] == ' ') { length--; }
    line->text[length] = '\0';
  }
  return size;
}

#ifdef PBL_COLOR
// The text font with the accented letters and weather icons these words need: all of them would fill the memory
static void prv_load_text_font(const Line lines[2], const DateLayout *date) {
  static uint16_t s_accents[ACCENTS_MAX];
  static int s_accent_count;
  uint16_t accents[ACCENTS_MAX];
  int count = accents_collect(lines[0].text, accents, 0);
  count = accents_collect(lines[1].text, accents, count);
  count = accents_collect(date->first, accents, count);
  count = accents_collect(date->second, accents, count);
  if (s_text_font && count == s_accent_count && memcmp(accents, s_accents, count * sizeof(accents[0])) == 0) { return; }
  if (s_text_font) { ffont_destroy(s_text_font); }
  static const uint32_t files[] = { RESOURCE_ID_CONTHRAX_ACCENTS, RESOURCE_ID_WEATHER_ICONS };
  s_text_font = accents_load_font(RESOURCE_ID_FONT_DATE_FCTX, files, 2, accents, count);
  s_accent_count = count;
  memcpy(s_accents, accents, count * sizeof(accents[0]));
}
#endif

#ifdef PBL_COLOR
// Between minutes only the second hand's drawn, so where memory's short the text's font makes way for the saved face
static bool prv_free_text_font(void) {
  if (!s_text_font) { return false; }
  ffont_destroy(s_text_font);
  s_text_font = NULL;
  return true;
}
#endif

// The longest the window can be with the date that size: usually `width`, but with a "Date size" over 100% it can
// be longer at the bottom, while its lower corners are clear of the ticks
static int prv_date_room(DatePlace place, int size, int width) {
  if (place != DATE_BOTTOM || settings.DateSize <= 100) { return width; }
  int down = L.date_bottom_y + L.date_height + (prv_capitals(size) - prv_capitals(L.date_size) + 1) / 2 - s_h / 2;
  int reach = L.tick_inner - 4, longest = (int)isqrt(reach * reach - down * down) * 2;
  return longest > width ? longest : width;
}

// Makes the date smaller until there's room for it, and gives its width in 16ths of a pixel
static int prv_fit_date(DateLayout *date, DatePlace place, int width) {
  int text = prv_text_width(date->first, date->size), smallest = prv_usable_size(0);
  while (date->size > smallest && text > prv_date_room(place, date->size, width) * 16 + 8) {
    date->size = prv_usable_size(date->size - 1);
    text = prv_text_width(date->first, date->size);
  }
  return text;
}

OWN_STACK static void prv_date_layout(DateLayout *date, DatePlace place, const Line lines[2]) {
  int wanted = prv_scaled_size(L.date_size, settings.DateSize);
  *date = (DateLayout) { .size = wanted };
  int format = prv_date_format(place);
  prv_date_words(date, format, format == DATE_MONTH);   // (room for a longer name alone)
#ifdef PBL_COLOR   // (here, for every way out of this: the two lines are drawn with the same font)
  prv_load_text_font(lines, date);
  bool can_measure = s_text_font != NULL;
#else
  (void)lines;
  bool can_measure = true;
#endif
  bool alone = !date->second[0];
  int x = place == DATE_BOTTOM ? L.date_bottom_x : place == DATE_LEFT ? L.date_left_x : L.date_right_x;
  int y = place == DATE_BOTTOM ? L.date_bottom_y : s_h / 2 - (L.date_height - 1) / 2;
  int width = L.date_width;
#ifdef PBL_RECT
  if (prv_rectangular() && place != DATE_BOTTOM) {   // beside the 3 or 9 marker
    int middle = place == DATE_RIGHT ? SIDE_DATE.right_middle : SIDE_DATE.left_middle;
    width = SIDE_DATE.width;
    x = middle - width / 2;
    if (SIDE_DATE.second_line && !alone) {           // one above the other
      while (date->size > L.date_size && can_measure && (prv_text_width(date->first, date->size) > width * 16 ||
                                                        prv_text_width(date->second, date->size) > width * 16)) {
        date->size = prv_usable_size(date->size - 1);
      }
      int taller = date->size - L.date_size;          // each of the two, and as much again in the window
      y = s_h / 2 - SIDE_DATE.height / 2 - taller;
      date->window = date->icons = GRect(x, y, width, SIDE_DATE.height + 2 * taller);
      date->first_x = middle * 16 + SIDE_DATE.weekday_16ths;
      date->second_x = middle * 16 + SIDE_DATE.day_16ths;
      date->first_y = (y + SIDE_DATE.text_y) * 16 + taller;   // (half of that, less 7/16 for its own size)
      date->second_y = date->first_y + (SIDE_DATE.second_line + taller) * 16;
      return;
    }
  }
#endif
  // Otherwise it's one piece of text, with an ordinary space between the two, in a window that fits it: no longer
  // than date_width (at the bottom, a bigger date has a longer one if it's clear of the ticks), where its outside
  // end stays put. The text is centred on the whole window, shadow and all
  // (on the middle of the shadow's two edges), so long ones run onto the shadow (dateLayout in modifications.js
  // must match)
  if (!alone) {
    strcat(date->first, " ");                          // (each is shorter than DATE_NAME_SIZE)
    strcat(date->first, date->second);
    date->second[0] = '\0';
  }
  int margin = L.date_shadow + 1;                  // each side: clear of the usual shadow
  int text = can_measure ? prv_fit_date(date, place, width) : 0;
  if (format == DATE_MONTH && ((date->size < 8 && date->size < wanted) ||
                               text > prv_date_room(place, date->size, width) * 16 + 8)) {   // no room for the long name
    date_month(prv_date_language(), s_time.tm_mon, date->first);
    date->size = wanted;
    text = can_measure ? prv_fit_date(date, place, width) : 0;
  }
  int longer = prv_date_room(place, date->size, width) - width;
  x -= longer / 2;
  width += longer;
  // The window is as much taller as the letters are (a date shrunk to fit is in the usual one), round the same middle
  int taller = prv_capitals(date->size) - prv_capitals(L.date_size);
  if (taller < 0 && wanted >= L.date_size) { taller = 0; }
  y -= taller / 2;
  int height = L.date_height + taller;
  int fits = 2 * margin + (text + 15) / 16;
  if (fits > width) { fits = width; }
  int left = x + (place == DATE_RIGHT ? width - fits : place == DATE_LEFT ? 0 : (width - fits) / 2);
  date->window = GRect(left, y, fits, height);
  date->icons = place == DATE_BOTTOM ? GRect(L.date_bottom_x, y, L.date_width, height) : date->window;   // (two icons, side by side)
  date->first_y = date->second_y = (y + L.date_text_y) * 16 + taller * 8 + (L.date_size - date->size) * 7;
  date->first_x = (left * 2 + fits) * 8;
}

static void prv_squish_date(DateLayout *date) {
  int up = prv_squish_shift(date->window.origin.y, date->window.size.h);
  date->window.origin.y += up;
  date->icons.origin.y += up;
  date->first_y += up * 16;
  date->second_y += up * 16;
}

// The two lines' words, before the font with their accents is loaded
OWN_STACK static void prv_line_words(Line lines[2]) {
  for (int i = 0; i < 2; i++) {
    lines[i].which = i;
    prv_line_text(i, 0, lines[i].text);
  }
}

// How much height a line that size is given: a line that can have weather icons has room for the tallest, so that it
// stays where it is whatever the weather. (The temperature, or high and low, can only have the "old" one)
static int prv_line_height(int which, int size) {
  int shows = prv_line_shows(which), height = prv_capitals(size);
  if (prv_shows_icons(shows)) {
    height = prv_icon_height(size);
    if (shows == LINE_TEMPERATURE || shows == LINE_HIGH_LOW) { height = (height * 2 + 2) / 3; }
  }
  return prv_unsquish(height);
}

// How far down the second line can go: clear of the window at the side (it moves there, wherever it usually is), or of
// what the hands turn on
static int prv_lines_limit(void) {
  if (!settings.EnableDate) { return s_h / 2 - prv_unsquish(L.second_hub + 3); }
  int size = prv_scaled_size(L.date_size, settings.DateSize), taller = prv_capitals(size) - prv_capitals(L.date_size);
  bool two = prv_date_format(DATE_RIGHT) <= DATE_DAY_MONTH;   // (a day and a name: too long to get bigger there)
  int half = (L.date_height + (two || taller < 0 ? 0 : taller) + 1) / 2;
#ifdef PBL_RECT
  if (prv_rectangular() && SIDE_DATE.second_line && two) { half = SIDE_DATE.height / 2 + (size > L.date_size ? size - L.date_size : 0); }
#endif
  return s_h / 2 - prv_unsquish(half + 1);
}

// The second line's top, under the battery line (or where that would be)
static int prv_second_top(int size, int line) {
  int top = line + L.logo_y - L.battery_line_y;
  if (prv_shows_icons(settings.SecondLine)) {
    int clear = line + L.battery_line_height + 2 + (prv_line_height(1, size) + 1) / 2 - size * 7 / 16;
    if (clear > top) { top = clear; }
  }
  return top;
}

// The two lines' sizes and places, and the battery line's (scaleLines in modifications.js must match). A bigger top line
// fills the space under the 12, then moves the battery line and the second one down, until that one's at its limit
static int s_line_y;                  // the battery line's top
OWN_STACK static void prv_place_lines(Line lines[2], bool can_measure) {
  Line *top = &lines[0], *second = &lines[1];
  // (only the custom text, the logo's place, is smaller than the top line)
  second->size = prv_scaled_size(settings.SecondLine == LINE_TEXT ? L.logo_size : L.battery_size, settings.SecondSize);
  bool icons = prv_shows_icons(settings.TopLine), accents = false, high = false;
  for (const char *c = top->text; *c; c++) {
    accents = accents || ((uint8_t)*c & 0x80);
    high = high || ((uint8_t)*c >= 0xC3 && (uint8_t)*c < 0xE0);     // (letters with accents, not a degree sign or icon)
  }
  int usual = L.battery_size, size = prv_scaled_size(usual, settings.TopSize), least = icons ? prv_usable_size(0) : usual;
  int usual_middle = (settings.EnableBatteryLine ? L.battery_y : L.battery_y_no_line) + usual * 7 / 16;
  int limit = prv_lines_limit(), middle, over;
  if (size < least) { least = size; }
  while (true) {
    bool bigger = size > usual;
    int half = (prv_line_height(0, size) + 1) / 2;
    int above = L.around_12.origin.y + L.around_12.size.h + prv_shadow_size(L.shadow) + 2 + (bigger && high ? size / 4 : 0);
    middle = usual_middle;
    s_line_y = L.battery_line_y;
    over = 0;
    if (bigger || icons) {
      if (middle < above + half) { middle = above + half; }
      int gap = !bigger ? 2 : settings.TopLine == LINE_STEPS ? 3 + size / 8 : 3;   // (the comma hangs below)
      int line = middle + half + gap - (settings.EnableBatteryLine ? 0 : L.battery_line_height);
      // (it can go up by what there's room for before it moves the line)
      if (line > s_line_y) {
        int up = line - s_line_y;
        if (up > middle - above - half) { up = middle - above - half; }
        middle -= up;
        line -= up;
      }
      if (line > s_line_y) { s_line_y = line; }
      int bottom = s_line_y + L.battery_line_height;
      if (settings.SecondLine) { bottom = prv_second_top(second->size, s_line_y) + second->size * 7 / 16 + (prv_line_height(1, second->size) + 1) / 2; }
      over = bottom - limit;
    }
    top->top = middle - size * 7 / 16;
    if (size <= least) { break; }
    bool fits = over <= 0 || s_line_y == L.battery_line_y;
    if (fits && bigger && can_measure) {
      fits = prv_text_width(top->text, size) <= prv_line_room(top->top - (accents ? size / 3 : 0)) * 16;
    }
    if (fits) { break; }
    size = prv_usable_size(size - 1);
  }
  if (over > 0 && s_line_y > L.battery_line_y) {   // no room even so: as far as it goes, with the top line squeezed in
    int back = s_line_y - L.battery_line_y;
    if (back > over) { back = over; }
    s_line_y -= back;
    top->top -= back / 2;
  }
  top->size = size;
  second->top = prv_second_top(second->size, s_line_y);
}

// Bluetooth (when the phone is away) and Quiet Time: under the date, or over it at the bottom of the dial, where the 6 is
// in the way. One's centred on the window, and two are centred together, a space apart (preview: placeIcons)
typedef struct {
  int size;                           // of each, square, or 0 for neither
  int lost_x, quiet_x, y;             // -1: not that one
} Icons;
// Half the width there is where they'd end, `size` big, under a window that tall
static int prv_icons_room(int window_height, int size) {
  int box = (L.icon_height * size + L.icon_size / 2) / L.icon_size;
  return prv_line_room(s_h / 2 - (window_height + 1) / 2 - L.icon_below - box) / 2;
}
OWN_STACK static Icons prv_place_icons(DatePlace place, GRect window) {
  Icons icons = { 0 };
  bool lost = !connection_service_peek_pebble_app_connection(), quiet = quiet_time_is_active();
  if (!settings.ShowBTQTIcons || (!lost && !quiet)) { return icons; }
  // As big as was asked, but clear of the hands' middle, or the 6, and with room for both on the date's side of the
  // dial, which the hands are kept off (at their usual size they are). Both together are twice as wide as one's high
  int below = window.origin.y + window.size.h + L.icon_below, space = L.icon_above - L.icon_size;
  int room = place == DATE_BOTTOM ? window.origin.y - space - prv_squish_y(s_h / 2) - L.hub - 2 : prv_squish_y(L.around_6.origin.y) - 1 - below;
  int size = (L.icon_size * settings.IconSize + 50) / 100;
  if (size > L.icon_size && size > room) { size = room > L.icon_size ? room : L.icon_size; }
  while (place != DATE_BOTTOM && size > L.icon_size && size * 2 > prv_icons_room(window.size.h, size)) { size--; }
#ifdef PBL_BW
  int font = ARRAY_LENGTH(SIGN_FONTS) - 1;
  while (font > 0 && SIGN_FONTS[font].size > size) { font--; }
  size = SIGN_FONTS[font].size;
#endif
  int box = (L.icon_height * size + L.icon_size / 2) / L.icon_size;
  int blank = box / 6;                // either side of the Bluetooth icon, in its square
  int lost_ink = lost ? size - 2 * blank : 0, gap = lost && quiet ? box / 3 : 0;
  int width = lost_ink + gap + (quiet ? size : 0), x = window.origin.x + window.size.w / 2 - width / 2;
  int y = window.origin.y - space - size;
  if (place != DATE_BOTTOM) {
    y = below;
    // (a short date's window is close to the bezel: clear of that, and of its shadow)
    int half = prv_icons_room(window.size.h, size);
    if (x + width > s_w / 2 + half) { x = s_w / 2 + half - width; }
    if (x < s_w / 2 - half) { x = s_w / 2 - half; }
  }
  icons = (Icons) { .size = size, .lost_x = lost ? x - blank : -1, .quiet_x = quiet ? x + lost_ink + gap : -1, .y = y };
  return icons;
}

#define LOST_ICON "z"
#define QUIET_ICON "\U0000E061"
#ifdef PBL_COLOR
static void prv_draw_outlined_icons(FContext *fctx, FFont *font, const Icons *icons) {
  fctx_set_fill_color(fctx, settings.BTQTColor);
  fctx_set_text_em_height(fctx, font, icons->size);
  if (icons->lost_x >= 0) { fctx_text_fill(fctx, font, LOST_ICON, GTextAlignmentLeft, FTextAnchorTop, 0, FPointI(icons->lost_x, icons->y)); }
  if (icons->quiet_x >= 0) { fctx_text_fill(fctx, font, QUIET_ICON, GTextAlignmentLeft, FTextAnchorTop, 0, FPointI(icons->quiet_x, icons->y)); }
}
#else
static void prv_draw_icons(GContext *ctx, const Icons *icons) {
  if (!icons->size) { return; }
  if (s_icons_size != icons->size) {
    if (s_icons_font) { fonts_unload_custom_font(s_icons_font); }
    int font = 0;
    while (SIGN_FONTS[font].size != icons->size) { font++; }
    s_icons_font = fonts_load_custom_font(resource_get_handle(SIGN_FONTS[font].resource));
    s_icons_size = icons->size;
  }
  graphics_context_set_text_color(ctx, settings.BWBTQTColor);
  GSize box = GSize(icons->size, (L.icon_height * icons->size + L.icon_size / 2) / L.icon_size);
  if (icons->lost_x >= 0) { graphics_draw_text(ctx, LOST_ICON, s_icons_font, (GRect) { { icons->lost_x, icons->y }, box }, GTextOverflowModeFill, GTextAlignmentLeft, NULL); }
  if (icons->quiet_x >= 0) { graphics_draw_text(ctx, QUIET_ICON, s_icons_font, (GRect) { { icons->quiet_x, icons->y }, box }, GTextOverflowModeFill, GTextAlignmentLeft, NULL); }
}
#endif

// What's drawn with fctx: the 12 and 6, and all the text on colour watches
OWN_STACK static void prv_draw_fctx_text(GContext *ctx, const DateLayout *date, const Line lines[2], const int fitted[2], const Icons *icons) {
#ifdef PBL_COLOR   // (only in memory while they're drawn)
  FFont *icons_font = icons->size ? ffont_create_from_resource(RESOURCE_ID_FONT_ICONS_FCTX) : NULL;
#endif
  FContext fctx;
  if (fctx_text_begin(&fctx, ctx)) {
#ifdef PBL_COLOR
    if (icons_font) { prv_draw_outlined_icons(&fctx, icons_font, icons); }
    if (s_bezel_patterned && s_digits_fill_font) {   // filled like the ticks (on a flat bezel they are already)
      prv_draw_digits(&fctx, s_digits_fill_font, settings.MarkFillColor);
    }
#endif
    prv_draw_digits(&fctx, s_digits_font, COLOUR(TextColor3, BWTextColor3));
#ifdef PBL_COLOR
    if (s_text_font) {
      fctx_set_fill_color(&fctx, settings.BackgroundStyle > BACKGROUND_OWN_COLOUR && !s_pattern_drawn ? prv_flat_text() : settings.DateColor);
      for (int i = 0; i < 2; i++) {
        if (!lines[i].text[0]) { continue; }
        fctx_set_text_em_height(&fctx, s_text_font, fitted[i]);
        // (a smaller one's capitals stay level with where the usual ones' middle would be)
        fctx_text_fill(&fctx, s_text_font, lines[i].text, GTextAlignmentCenter, FTextAnchorTop, 0,
                       FPoint(INT_TO_FIXED(s_w / 2), INT_TO_FIXED(lines[i].top) + (lines[i].size - fitted[i]) * 7));
      }
      if (settings.EnableDate) {
        fctx_set_fill_color(&fctx, settings.DateTextColor);
        fctx_set_text_em_height(&fctx, s_text_font, date->size);
        fctx_text_fill(&fctx, s_text_font, date->first, GTextAlignmentCenter, FTextAnchorTop, 0,
                       FPoint(date->first_x, date->first_y));
        if (date->second[0]) {
          fctx_text_fill(&fctx, s_text_font, date->second, GTextAlignmentCenter, FTextAnchorTop, 0,
                         FPoint(date->second_x, date->second_y));
        }
      }
    }
#endif
    fctx_deinit_context(&fctx);
  }
#ifdef PBL_COLOR
  if (icons_font) { ffont_destroy(icons_font); }
#endif
}

OWN_STACK static void prv_draw_text(GContext *ctx, const DateLayout *date, Line lines[2], const Icons *icons) {
  int fitted[2] = { 0, 0 };
  for (int i = 0; i < 2; i++) {
    if (PBL_IF_COLOR_ELSE(s_text_font != NULL, true)) { fitted[i] = prv_fit_line(&lines[i]); }
    int height = i == 1 && lines[i].size > L.logo_size ? L.logo_size : lines[i].size;   // (a bigger second line grows down)
    lines[i].top += prv_squish_shift(lines[i].top, height);
  }
#ifdef SQUISHES
  if (prv_squished()) { lines[1].top++; }   // (clear of the battery line)
#endif

  prv_draw_fctx_text(ctx, date, lines, fitted, icons);

#ifdef PBL_BW   // (bitmap text has 2 pixels above the letters, and 1 at the smallest size)
  graphics_context_set_text_color(ctx, settings.BWDateColor);
  for (int i = 0; i < 2; i++) {
    prv_draw_bitmap_text(ctx, lines[i].text, fitted[i], s_w / 2, lines[i].top - prv_above(fitted[i]) + (lines[i].size - fitted[i]) / 2);
  }
  if (settings.EnableDate) {
    graphics_context_set_text_color(ctx, settings.DateTextColor);
    int above = prv_above(date->size);
    prv_draw_bitmap_text(ctx, date->first, date->size, date->first_x / 16, (date->first_y + 8) / 16 - above);
    prv_draw_bitmap_text(ctx, date->second, date->size, date->second_x / 16, (date->second_y + 8) / 16 - above);
  }
#endif

  if (settings.EnableBatteryLine && !prv_readings_hidden()) {
    int width = battery_state_service_peek().charge_percent * L.battery_line_width / 100;
    graphics_context_set_fill_color(ctx, PBL_IF_COLOR_ELSE(settings.BackgroundStyle > BACKGROUND_OWN_COLOUR && !s_pattern_drawn ? prv_flat_text() : settings.BatteryLineColor,
                                                        settings.BWTextColor2));
    graphics_fill_rect(ctx, GRect(s_w / 2 - width / 2, prv_squish_y(s_line_y), width, L.battery_line_height), 1, GCornersBottom);
  }
}

// ---------------------------------------------------------------------------------------------
// Hands
// ---------------------------------------------------------------------------------------------

// How far each hand's shadow is moved down and right: further for the higher hands, as on a real watch.
// (Black & white watches get a thin gap instead.) HAND_SHADOWS in modifications.js must match
#define HOUR_SHADOW PBL_IF_BW_ELSE(1, prv_shadow_size(2))
#define MINUTE_SHADOW PBL_IF_BW_ELSE(1, prv_shadow_size(3))
#define HUB_SHADOW prv_shadow_size(3)                  // colour watches: what the hands turn on
#define SECOND_SHADOW PBL_IF_BW_ELSE(2, prv_shadow_size(4))
#define SECOND_SHADOW_WIDTH PBL_IF_BW_ELSE(1, 3)     // (at 100%)

// A point on a hand `width` wide, `distance` from the middle
static GPoint prv_hand_point(int angle, int distance, int width) {
#ifdef SQUISHES
  if (prv_squished()) {
    // it's where the hand's round end reaches that squishes, not the middle of that end: the hand is as thick
    // as ever, and would run into the ticks (all in 16ths of a pixel)
    int reach = distance * 16 + width * 8;
    int x = cos_lookup(DEG_TO_TRIGANGLE(angle)) * reach / TRIG_MAX_RATIO;
    int y = sin_lookup(DEG_TO_TRIGANGLE(angle)) * reach / TRIG_MAX_RATIO * s_view_h / s_h;
    int length = isqrt(x * x + y * y);
    if (length < 1) { length = 1; }
    int middle = length - width * 8 - 16;   // (and a pixel to spare: the ticks are as thick as ever too)
    if (middle < 0) { middle = 0; }
    x = x * middle / length;
    y = y * middle / length;
    GPoint centre = prv_squish_point(s_centre);
    return GPoint(centre.x + (x + (x < 0 ? -8 : 8)) / 16, centre.y + (y + (y < 0 ? -8 : 8)) / 16);
  }
#endif
  return polar_to_point_offset(s_centre, angle, distance);
}

// The shadow of a hand from `from` to `length` pixels from the middle, moved `by` pixels down and right.
// hub: the radius of the hub, whose shadow goes with it, or 0
static void prv_draw_shadow_line(GContext *ctx, GPoint from, int angle, int length, int by, int width, int hub) {
  if (!COLOUR(ShadowOn, BWShadowOn)) { return; }   // (in the dial's colour it would show on the text and the ticks)
#ifdef PBL_COLOR
  // it stops at most a pixel past the hand's tip, so it never falls on the ticks, the 12 or the 6
  int past = by * (cos_lookup(DEG_TO_TRIGANGLE(angle)) + sin_lookup(DEG_TO_TRIGANGLE(angle))) / TRIG_MAX_RATIO;
  if (past > 1) { length -= past - 1; }
#endif
  GPoint to = prv_hand_point(angle, length, width), middle = prv_squish_point(s_centre);
  middle.x += PBL_IF_COLOR_ELSE(HUB_SHADOW, 0); middle.y += PBL_IF_COLOR_ELSE(HUB_SHADOW, 0);
  from.x += by; from.y += by; to.x += by; to.y += by;
#ifdef PBL_COLOR
  if (s_pattern_drawn) {   // a flat shadow would look like a hole in a pattern, so darken it instead
    background_shade_line(ctx, from, to, width, middle, hub);
    return;
  }
#endif
  graphics_context_set_stroke_color(ctx, PBL_IF_COLOR_ELSE(prv_shadow(), prv_dial_colour()));
  graphics_context_set_stroke_width(ctx, width);
  graphics_draw_line(ctx, from, to);
#ifdef PBL_COLOR
  if (hub) {
    graphics_context_set_fill_color(ctx, prv_shadow());
    graphics_fill_circle(ctx, middle, hub);
  }
#endif
}

static void prv_draw_hand(GContext *ctx, int angle, int length, int width, int fill_width, int shadow, int hub, GColor border, GColor fill) {
  GPoint centre = prv_squish_point(s_centre);
  GPoint fill_start = prv_hand_point(angle, L.hand_fill_start, 0);
  GPoint tip = prv_hand_point(angle, length, width);
  prv_draw_shadow_line(ctx, centre, angle, length, shadow, width, hub);
  graphics_context_set_stroke_color(ctx, border);
  graphics_context_set_stroke_width(ctx, width);
  graphics_draw_line(ctx, centre, tip);
  graphics_context_set_stroke_color(ctx, fill);
  graphics_context_set_stroke_width(ctx, fill_width);
  graphics_draw_line(ctx, fill_start, tip);
}

// Where they point: the time, or aside (after a shake): at 8 and 9 or 3 and 4, whichever side the date isn't on,
// or at 3 and 9 with it at the bottom (the icons are just above it).
// Not at 12, which looks like a stopped watch and covers the text. (handPlaces in modifications.js must match)
static int prv_hour_angle(void) {
  if (s_aside_timer) {
    DatePlace place = settings.EnableDate ? prv_date_place() : DATE_RIGHT;
    return place == DATE_LEFT ? 30 : place == DATE_BOTTOM ? 0 : 150;
  }
  return s_time.tm_hour % 12 * 30 + s_time.tm_min / 2 - 90;
}
static int prv_minute_angle(void) {
  if (s_aside_timer) { return settings.EnableDate && prv_date_place() == DATE_LEFT ? 0 : 180; }
  return s_time.tm_min * 6 - 90;
}

// The two that move once a minute, and what they turn on. They're part of the saved face
OWN_STACK static void prv_draw_hour_and_minute(GContext *ctx) {
  graphics_context_set_antialiased(ctx, true);
  int hour_length = L.hour_length, minute_length = L.minute_length;
#ifdef PBL_RECT
  if (prv_rectangular()) {
    hour_length = L.rect_hour_length;
    minute_length = L.rect_minute_length;
  }
#endif
  GColor hub = COLOUR(HoursHandBorderColor, BWTextColor2);

  prv_draw_hand(ctx, prv_hour_angle(), hour_length, L.hour_width, L.hour_fill_width, HOUR_SHADOW, L.hub, hub,
                COLOUR(HoursHandColor, BWTextColor1));
  graphics_context_set_fill_color(ctx, hub);
  graphics_fill_circle(ctx, prv_squish_point(s_centre), L.hub);

  prv_draw_hand(ctx, prv_minute_angle(), minute_length, L.minute_width, L.minute_fill_width, MINUTE_SHADOW, 0,
                COLOUR(MinutesHandBorderColor, BWTextColor2), COLOUR(MinutesHandColor, BWTextColor1));
}

// All that's drawn every second: the second hand, and the dot in the middle, which is on top of it
static void prv_second_update_proc(Layer *layer, GContext *ctx) {
  graphics_context_set_antialiased(ctx, true);
  GPoint centre = prv_squish_point(s_centre);
  if ((s_seconds_shown || s_second_resting) && !s_aside_timer) {   // (its tail would be over the text or the date)
    int second_length = PBL_IF_RECT_ELSE(prv_rectangular() ? L.rect_second_length : L.second_length, L.second_length);
    // (odd: the watch rounds even widths up. A thicker one's rounder end goes no nearer the ticks. The preview's
    // secondWidth must match)
    int width = L.second_width * settings.SecondHandWidth / 100 / 2 * 2 + 1;
    int shadow_width = SECOND_SHADOW_WIDTH + width - L.second_width;
    if (width > L.second_width) { second_length -= (width - L.second_width) / 2; }
    GColor colour = COLOUR(SecondsHandColor, BWTextColor2);
    int angle = (s_seconds_shown ? s_time.tm_sec : s_second_rest) * 6 - 90;
    GPoint tail = prv_hand_point(angle + 180, L.second_tail, width);
    GPoint tip = prv_hand_point(angle, second_length, width);
    prv_draw_shadow_line(ctx, tail, angle, second_length, SECOND_SHADOW, shadow_width > 0 ? shadow_width : 1, 0);
    graphics_context_set_stroke_color(ctx, colour);
    graphics_context_set_stroke_width(ctx, width);
    graphics_draw_line(ctx, tail, tip);
    graphics_context_set_fill_color(ctx, colour);
    graphics_fill_circle(ctx, centre, L.second_hub);
  }
  graphics_context_set_fill_color(ctx, COLOUR(HandsCentreColor, BWHandsCentreColor));
  graphics_fill_circle(ctx, centre, L.hub_fill);
#ifdef SQUISHES
  if (prv_shifted_up()) { shift_screen(ctx, prv_shifted_up()); }   // (the last thing drawn)
#endif
}

// ---------------------------------------------------------------------------------------------
// The whole face
// ---------------------------------------------------------------------------------------------

// Everything but the second hand. With that showing, this is drawn once a minute, and copied back
// from the saved face the other 59 times (utils/face_cache.h).
static void prv_face_update_proc(Layer *layer, GContext *ctx) {
  uint32_t key = 0;                   // what the saved face is for
  bool save = s_seconds_shown;
#ifndef PBL_PLATFORM_APLITE
  GRect unobstructed = layer_get_unobstructed_bounds(layer);   // (keep this for round watches too: see utils/squish.h)
#ifdef SQUISHES
  s_view_h = unobstructed.size.h;
  key = prv_squished() ? s_view_h : prv_no_digits();
  save |= s_quick_view_moving && !prv_rectangular();   // (so a pattern isn't redrawn for each step)
#else
  (void)unobstructed;
#endif
#endif
  key |= (uint32_t)((s_time.tm_hour * 60 + s_time.tm_min) * 2 + (s_aside_timer != NULL)) << 16;   // (the hands are on it)
  if (face_cache_restore(ctx, layer, key)) { return; }
  DatePlace place = prv_date_place();
  BW_STATIC Line lines[2];   // (static to keep them off the stack: see OWN_STACK)
  prv_line_words(lines);
  BW_STATIC DateLayout date;
  prv_date_layout(&date, place, lines);   // (loads the text's font)
  prv_squish_date(&date);
  prv_place_lines(lines, PBL_IF_COLOR_ELSE(s_text_font != NULL, true));
  prv_draw_dial(ctx);
#ifdef SQUISHES
  if (prv_squished()) { squish_screen(ctx, s_view_h, prv_background()); }
#endif
  prv_draw_ticks(ctx);
  Icons icons = prv_place_icons(place, date.icons);
#ifdef PBL_BW
  prv_draw_icons(ctx, &icons);
#endif
  if (settings.EnableDate) { prv_draw_date_window(ctx, &date); }
  prv_draw_text(ctx, &date, lines, &icons);
#ifdef PBL_COLOR
  if (settings.EnableDate) { prv_shade_date_window(ctx, &date); }
#endif
  prv_draw_hour_and_minute(ctx);
  if (save) { face_cache_save(ctx, layer, key); }
}

static void prv_redraw_face(void) {
  prv_read_steps();
  face_cache_invalidate();
  if (s_face_layer) { layer_mark_dirty(s_face_layer); }
}

#ifdef SQUISHES
// Quick View sliding in or out (each step of it), and stopping
static void prv_quick_view_moving(AnimationProgress progress, void *context) {
  s_quick_view_moving = true;
  if (s_face_layer) { layer_mark_dirty(s_face_layer); }
}
static void prv_quick_view_moved(void *context) {
  s_quick_view_moving = false;
  if (!s_seconds_shown) { face_cache_deinit(); }
  if (s_face_layer) { layer_mark_dirty(s_face_layer); }
}
#endif

#ifdef HAS_WEATHER
// ---------------------------------------------------------------------------------------------
// Asking for the weather (as Monologue, Offset and Tangent)
// ---------------------------------------------------------------------------------------------

static void prv_refresh_shown(void *context) {
  s_refresh_min_timer = NULL;
  prv_redraw_face();
}

static void prv_refresh_give_up(void *context) {
  s_refresh_timeout_timer = NULL;
  s_awaiting_weather = false;
  prv_redraw_face();
}

static void prv_refresh_done(void) {   // an answer: the icon goes once it's had its second
  s_awaiting_weather = false;
  if (s_refresh_timeout_timer) { app_timer_cancel(s_refresh_timeout_timer); }
  s_refresh_timeout_timer = NULL;
}

static void prv_refresh_start(void) {
  if (sleep_mode_on() || !prv_any_line(prv_needs_weather)) { return; }
  prv_refresh_done();
  s_awaiting_weather = true;
  s_refresh_timeout_timer = app_timer_register(REFRESH_TIMEOUT_MS, prv_refresh_give_up, NULL);
  if (s_refresh_min_timer) { app_timer_cancel(s_refresh_min_timer); }
  s_refresh_min_timer = app_timer_register(REFRESH_MIN_MS, prv_refresh_shown, NULL);
  prv_redraw_face();
}

// Asks the phone for the weather, or for just the sun and moon if that's all a line shows. True if the request went
static bool prv_request_weather(void) {
  if (!connection_service_peek_pebble_app_connection() || !messages_request(0, 0)) { return false; }
  prv_refresh_start();
  return true;
}

// Once it's due, and not again for a while if there's no answer
#define ASK_AGAIN    (10 * SECONDS_PER_MINUTE)
#define SUN_INTERVAL (6 * SECONDS_PER_HOUR)
static void prv_ask_for_weather(void) {
  static time_t asked;
  if (sleep_mode_on()) { return; }
  bool weather = prv_any_line(prv_needs_weather);
  if (!weather && !prv_any_line(prv_needs_sun)) { return; }
  time_t now = time(NULL);
  int32_t age = now - (weather ? s_readings.weather_time : s_readings.sun_time);
  // (30 seconds early, or an answer that took a moment would put every update a minute later)
  if (age >= 0 && age < (weather ? settings.WeatherMinutes * SECONDS_PER_MINUTE : SUN_INTERVAL) - 30) { return; }
  if (asked && now >= asked && now - asked < ASK_AGAIN) { return; }
  if (prv_request_weather()) { asked = now; }
}

// Two shakes within two seconds ask for weather, at most once a minute. (Taps closer together than the
// minimum are one flick of the wrist registering twice.)
#define DOUBLE_SHAKE_MS  2000
#define SHAKE_MIN_GAP_MS 400
static bool prv_shake_refreshes(void) { return settings.ShakeWeather && prv_any_line(prv_needs_weather); }
static void prv_shake_for_weather(void) {
  static int64_t first;   // 0: no first shake waiting for its second
  static time_t asked;
  time_t now;
  uint16_t ms;
  time_ms(&now, &ms);
  int64_t at = (int64_t)now * 1000 + ms, gap = at - first;
  if (first && gap >= 0 && gap < SHAKE_MIN_GAP_MS) { return; }
  if (!first || gap < 0 || gap > DOUBLE_SHAKE_MS) {
    first = at;
    return;
  }
  first = 0;
  if (asked && now >= asked && now - asked < SECONDS_PER_MINUTE) { return; }
  if (prv_request_weather()) { asked = now; }
}
#endif

// ---------------------------------------------------------------------------------------------
// Time, and the second hand
// ---------------------------------------------------------------------------------------------

static void prv_apply_seconds_settings(void);
// Falls asleep or wakes, if it's time to
static void prv_check_sleep(void) {
  if (sleep_mode_check(settings.SleepMode, settings.SleepStart, settings.SleepEnd)) { prv_apply_seconds_settings(); }
}

static void prv_tick_handler(struct tm *tick_time, TimeUnits units_changed) {
  s_time = *tick_time;
  // Once a minute, the whole face: the date can move, and there's no event for Quiet Time starting or
  // ending, so its icon is checked here
  if (units_changed & MINUTE_UNIT) {
    prv_check_sleep();
    sleep_mode_tell_phone(MESSAGE_KEY_Asleep);
    prv_redraw_face();
#ifdef HAS_WEATHER
    prv_ask_for_weather();
#endif
    // (a second hand that stays on the dial stops where it is, then goes to its resting place at the next minute)
    if (settings.SecondsRest != REST_WHERE_IT_STOPPED) { s_second_rest = settings.SecondsRest == REST_AT_12 ? 0 : 30; }
  }
  layer_mark_dirty(s_second_layer);
}

static void prv_show_seconds(bool show) {
  s_seconds_shown = show;
  tick_timer_service_subscribe(show ? SECOND_UNIT : MINUTE_UNIT, prv_tick_handler);
  time_t now = time(NULL);
  s_time = *localtime(&now);
  if (!show) { face_cache_deinit(); }   // (nothing moves between minutes, so there's no use for it)
  prv_redraw_face();
}

static void prv_seconds_timeout(void *context) {
  s_seconds_timer = NULL;
  prv_show_seconds(false);            // (this sets s_time)
  s_second_resting = settings.SecondsSticky;
  s_second_rest = s_time.tm_sec;
}

// Starts the second hand, if the settings say so, for as long as they say
static void prv_start_seconds(void) {
  if (s_seconds_timer) {
    app_timer_cancel(s_seconds_timer);
    s_seconds_timer = NULL;
  }
  s_second_resting = false;
  if (sleep_mode_on()) {
    prv_show_seconds(false);
    return;
  }
  if (settings.SecondsMode == SECONDS_ON_SHAKE) {
    s_seconds_timer = app_timer_register(1000 * settings.SecondsDuration, prv_seconds_timeout, NULL);
  }
  if (!s_seconds_timer || !s_seconds_shown) { prv_show_seconds(settings.SecondsMode != SECONDS_OFF); }
}

// Moving the hands aside, and back
static void prv_stop_aside(void) {
  if (s_aside_timer) { app_timer_cancel(s_aside_timer); }
  s_aside_timer = NULL;
}
static void prv_aside_timeout(void *context) {
  s_aside_timer = NULL;
  if (settings.SecondsMode == SECONDS_ON_SHAKE) { prv_start_seconds(); }   // (its time starts now it can be seen)
  prv_redraw_face();
}
static void prv_move_aside(void) {
  prv_stop_aside();                   // (another shake starts the wait again)
  s_aside_timer = app_timer_register(1000 * settings.AsideSeconds, prv_aside_timeout, NULL);
  prv_redraw_face();
}

static void prv_shake_handler(AccelAxisType axis, int32_t direction) {
  if (time(NULL) < s_ignore_shake_until) { return; }
  if (settings.ShakeAside) {
    prv_move_aside();
  } else if (settings.SecondsMode == SECONDS_ON_SHAKE) {
    prv_start_seconds();
  }
#ifdef HAS_WEATHER
  if (prv_shake_refreshes()) { prv_shake_for_weather(); }
#endif
}

static void prv_apply_seconds_settings(void) {
  accel_tap_service_unsubscribe();
  prv_stop_aside();
  if (sleep_mode_on()) {
    // (nothing listens for a shake until morning)
  } else if (settings.SecondsMode == SECONDS_ON_SHAKE || settings.ShakeAside || PBL_IF_APLITE_ELSE(false, prv_shake_refreshes())) {   // (only listening while it'd do something)
    accel_tap_service_subscribe(prv_shake_handler);
  }
  prv_start_seconds();
}

// ---------------------------------------------------------------------------------------------
// Bluetooth
// ---------------------------------------------------------------------------------------------

static bool prv_vibe_allowed(void) {
  return settings.VibeMode == VIBE_ALWAYS || (settings.VibeMode != VIBE_NEVER && !quiet_time_is_active());
}

// Notes when the phone goes away. True when it comes back after being gone long enough to count
// (not after a blip). Kept in storage, so it works across the face closing and opening.
static bool prv_phone_back_after_outage(bool connected) {
  time_t lost = persist_exists(PHONE_LOST_KEY) ? (time_t)persist_read_int(PHONE_LOST_KEY) : 0;
  if (!connected) {
    if (!lost) { persist_write_int(PHONE_LOST_KEY, (int32_t)time(NULL)); }   // (the first drop only)
    return false;
  }
  if (!lost) { return false; }
  persist_delete(PHONE_LOST_KEY);
  return time(NULL) - lost >= PHONE_LOST_MIN_SECONDS;
}

static void prv_connection_handler(bool connected) {
  bool outage_over = prv_phone_back_after_outage(connected);
  prv_redraw_face();
  if (!prv_vibe_allowed()) { return; }
  s_ignore_shake_until = time(NULL) + IGNORE_SHAKE_SECONDS;
  if (!connected) {
#if defined(PBL_PLATFORM_DIORITE) || defined(PBL_PLATFORM_FLINT)
    vibes_short_pulse();
#else
    vibes_double_pulse();
#endif
  } else if (outage_over && settings.ReconnectBuzz) {
    vibes_short_pulse();
  }
}

// ---------------------------------------------------------------------------------------------
// Settings from the phone
// ---------------------------------------------------------------------------------------------

static void prv_get_bool(DictionaryIterator *iter, uint32_t key, bool *setting) {
  Tuple *t = dict_find(iter, key);
  if (t) { *setting = messages_tuple_int(t) != 0; }
}

static void prv_get_number(DictionaryIterator *iter, uint32_t key, uint8_t *setting, int most) {
  Tuple *t = dict_find(iter, key);
  int value = t ? messages_tuple_int(t) : -1;
  if (value >= 0 && value <= most) { *setting = value; }
}

static void prv_get_colour(DictionaryIterator *iter, uint32_t key, GColor *setting) {
  Tuple *t = dict_find(iter, key);
  if (t) { *setting = GColorFromHEX(messages_tuple_int(t)); }
}

// A message has only some of these when it's just a theme's colours that changed. The phone turns the
// chosen theme into colours (src/pkjs/index.js), so the watch knows nothing of themes.
// The weather, time zones and Pebble app's complications come in messages of their own. True if this was one
static bool prv_readings_received(DictionaryIterator *iter) {
  const uint32_t keys[APP_TEXT_COUNT] = { MESSAGE_KEY_AppText1, MESSAGE_KEY_AppText2, MESSAGE_KEY_AppText3,
                                          MESSAGE_KEY_AppText4, MESSAGE_KEY_AppText5 };
  bool any = false;
  for (int i = 0; i < APP_TEXT_COUNT; i++) {
    Tuple *t = dict_find(iter, keys[i]);
    if (!t || t->type != TUPLE_CSTRING) { continue; }
    messages_tuple_text(t, s_readings.app[i], sizeof(s_readings.app[i]));
    any = true;
  }
  const uint32_t zone_keys[2] = { MESSAGE_KEY_TopZoneOffset, MESSAGE_KEY_SecondZoneOffset };
  for (int i = 0; i < 2; i++) {
    Tuple *offset = dict_find(iter, zone_keys[i]);
    if (!offset) { continue; }
    s_readings.zone_offset[i] = messages_tuple_int(offset);
    any = true;
  }
#ifdef HAS_WEATHER
  Tuple *moon = dict_find(iter, MESSAGE_KEY_MoonPhase), *rise = dict_find(iter, MESSAGE_KEY_Sunrise), *set = dict_find(iter, MESSAGE_KEY_Sunset);
  if (moon && rise && set) {
    s_readings.moon = messages_tuple_int(moon);
    s_readings.sunrise = messages_tuple_int(rise);
    s_readings.sunset = messages_tuple_int(set);
    s_readings.sun_time = time(NULL);
    any = true;
  }
  Tuple *temp = dict_find(iter, MESSAGE_KEY_WeatherTemp), *high_low = dict_find(iter, MESSAGE_KEY_WeatherHighLow);
  if (temp && high_low) {
    messages_tuple_text(temp, s_readings.temp, sizeof(s_readings.temp));
    messages_tuple_text(high_low, s_readings.high_low, sizeof(s_readings.high_low));
    s_readings.icon = s_readings.forecast_icon = 0;   // (0: unknown)
    prv_get_number(iter, MESSAGE_KEY_WeatherIcon, &s_readings.icon, 255);
    prv_get_number(iter, MESSAGE_KEY_WeatherForecastIcon, &s_readings.forecast_icon, 255);
    s_readings.weather_time = time(NULL);
    prv_refresh_done();
    any = true;
  }
  Tuple *refreshing = dict_find(iter, MESSAGE_KEY_WeatherRefreshing);   // the phone is fetching it, or couldn't
  if (refreshing) {
    if (messages_tuple_int(refreshing)) { prv_refresh_start(); } else { prv_refresh_done(); }
    any = true;
  }
#endif
  if (!any) { return false; }
  sleep_mode_phone_sent();
  persist_write_data(READINGS_KEY, &s_readings, sizeof(s_readings));
  prv_redraw_face();
  return true;
}

static void prv_inbox_received_handler(DictionaryIterator *iter, void *context) {
  if (prv_readings_received(iter)) { return; }
  prv_get_bool(iter, MESSAGE_KEY_EnableDate, &settings.EnableDate);
  prv_get_number(iter, MESSAGE_KEY_DateFormat, &settings.DateFormat, DATE_MONTH);
  Tuple *language = dict_find(iter, MESSAGE_KEY_DateLanguage);
  if (language) { messages_tuple_text(language, settings.DateLanguage, sizeof(settings.DateLanguage)); }
  prv_get_number(iter, MESSAGE_KEY_TopLine, &settings.TopLine, LINE_LAST);
  prv_get_number(iter, MESSAGE_KEY_TopDateFormat, &settings.TopDateFormat, DATE_MONTH);
  prv_get_number(iter, MESSAGE_KEY_SecondLine, &settings.SecondLine, LINE_LAST);
  prv_get_number(iter, MESSAGE_KEY_SecondDateFormat, &settings.SecondDateFormat, DATE_MONTH);
  prv_get_bool(iter, MESSAGE_KEY_TopAmPm, &settings.AmPm[0]);
  prv_get_bool(iter, MESSAGE_KEY_SecondAmPm, &settings.AmPm[1]);
  const uint32_t label_keys[2] = { MESSAGE_KEY_TopZoneLabel, MESSAGE_KEY_SecondZoneLabel };
  for (int i = 0; i < 2; i++) {
    Tuple *label = dict_find(iter, label_keys[i]);
    if (label) { messages_tuple_text(label, settings.ZoneLabel[i], sizeof(settings.ZoneLabel[i])); }
  }
  prv_get_number(iter, MESSAGE_KEY_StepSeparator, &settings.StepSeparator, 3);
  prv_get_number(iter, MESSAGE_KEY_UpSlider, &settings.WeatherMinutes, 240);
  if (settings.WeatherMinutes < 15) { settings.WeatherMinutes = 15; }
  prv_get_bool(iter, MESSAGE_KEY_ShakeToRefreshWeather, &settings.ShakeWeather);
  prv_get_number(iter, MESSAGE_KEY_SecondHandWidth, &settings.SecondHandWidth, 200);
  prv_get_number(iter, MESSAGE_KEY_DatePosition, &settings.DatePosition, POSITION_BOTTOM);
  prv_get_bool(iter, MESSAGE_KEY_ShortSideDate, &settings.ShortSideDate);
  prv_get_number(iter, MESSAGE_KEY_ShadowOffset, &settings.ShadowOffset, 200);
  prv_get_number(iter, MESSAGE_KEY_TopSize, &settings.TopSize, 250);
  prv_get_number(iter, MESSAGE_KEY_SecondSize, &settings.SecondSize, 200);
  prv_get_number(iter, MESSAGE_KEY_DateSize, &settings.DateSize, 200);
  prv_get_bool(iter, MESSAGE_KEY_EnableBatteryLine, &settings.EnableBatteryLine);
  prv_get_bool(iter, MESSAGE_KEY_ReconnectBuzz, &settings.ReconnectBuzz);
  prv_get_bool(iter, MESSAGE_KEY_ShowBTQTIcons, &settings.ShowBTQTIcons);
  prv_get_number(iter, MESSAGE_KEY_VibeMode, &settings.VibeMode, VIBE_NEVER);
  prv_get_number(iter, MESSAGE_KEY_DialShape, &settings.DialShape, DIAL_RECTANGULAR);

  Tuple *logo = dict_find(iter, MESSAGE_KEY_LogoText);
  if (logo) {
    messages_tuple_text(logo, settings.CustomText, sizeof(settings.CustomText));
    if (!settings.CustomText[0]) { strcpy(settings.CustomText, "TITANIUM"); }
  }

  prv_get_number(iter, MESSAGE_KEY_BackgroundStyle, &settings.BackgroundStyle, PBL_IF_BW_ELSE(BACKGROUND_OWN_COLOUR, 9));
  prv_get_colour(iter, MESSAGE_KEY_PicColor1, &settings.PicColor[0]);
  Tuple *bezel = dict_find(iter, MESSAGE_KEY_BezelStyle);
  if (bezel && messages_tuple_int(bezel) == BEZEL_OWN_COLOUR) {
    settings.BezelStyle = BEZEL_OWN_COLOUR;
  } else {
    prv_get_number(iter, MESSAGE_KEY_BezelStyle, &settings.BezelStyle, PBL_IF_BW_ELSE(BEZEL_FLAT, 9));
  }
  prv_get_colour(iter, MESSAGE_KEY_BezelPicColor1, &settings.BezelPicColor[0]);
  prv_get_colour(iter, MESSAGE_KEY_DateWindowColor, &settings.DateWindowColor);
  prv_get_colour(iter, MESSAGE_KEY_DateTextColor, &settings.DateTextColor);
  prv_get_colour(iter, MESSAGE_KEY_DateWindowShadowColor, &settings.DateWindowShadowColor);
#ifdef PBL_COLOR
  prv_get_bool(iter, MESSAGE_KEY_ShadowOn, &settings.ShadowOn);
  prv_get_colour(iter, MESSAGE_KEY_BackgroundColor1, &settings.BackgroundColor1);
  prv_get_colour(iter, MESSAGE_KEY_BackgroundColor2, &settings.BackgroundColor2);
  prv_get_colour(iter, MESSAGE_KEY_TextColor2, &settings.TextColor2);
  prv_get_colour(iter, MESSAGE_KEY_TextColor3, &settings.TextColor3);
  prv_get_colour(iter, MESSAGE_KEY_DateColor, &settings.DateColor);
  prv_get_colour(iter, MESSAGE_KEY_HoursHandColor, &settings.HoursHandColor);
  prv_get_colour(iter, MESSAGE_KEY_HandsCentreColor, &settings.HandsCentreColor);
  prv_get_colour(iter, MESSAGE_KEY_HoursHandBorderColor, &settings.HoursHandBorderColor);
  prv_get_colour(iter, MESSAGE_KEY_MinutesHandColor, &settings.MinutesHandColor);
  prv_get_colour(iter, MESSAGE_KEY_MinutesHandBorderColor, &settings.MinutesHandBorderColor);
  prv_get_colour(iter, MESSAGE_KEY_SecondsHandColor, &settings.SecondsHandColor);
  prv_get_colour(iter, MESSAGE_KEY_BatteryLineColor, &settings.BatteryLineColor);
  prv_get_colour(iter, MESSAGE_KEY_BTQTColor, &settings.BTQTColor);
  prv_get_colour(iter, MESSAGE_KEY_MarkFillColor, &settings.MarkFillColor);
  prv_get_colour(iter, MESSAGE_KEY_BezelPicColor2, &settings.BezelPicColor[1]);
  prv_get_colour(iter, MESSAGE_KEY_BezelPicColor3, &settings.BezelPicColor[2]);
  prv_get_colour(iter, MESSAGE_KEY_BezelPicColor4, &settings.BezelPicColor[3]);
  prv_get_colour(iter, MESSAGE_KEY_PicColor2, &settings.PicColor[1]);
  prv_get_colour(iter, MESSAGE_KEY_PicColor3, &settings.PicColor[2]);
  prv_get_colour(iter, MESSAGE_KEY_PicColor4, &settings.PicColor[3]);
#else
  prv_get_bool(iter, MESSAGE_KEY_BWShadowOn, &settings.BWShadowOn);
  prv_get_colour(iter, MESSAGE_KEY_BWBackgroundColor1, &settings.BWBackgroundColor1);
  prv_get_colour(iter, MESSAGE_KEY_BWBackgroundColor2, &settings.BWBackgroundColor2);
  prv_get_colour(iter, MESSAGE_KEY_BWTextColor1, &settings.BWTextColor1);
  prv_get_colour(iter, MESSAGE_KEY_BWHandsCentreColor, &settings.BWHandsCentreColor);
  prv_get_colour(iter, MESSAGE_KEY_BWTextColor2, &settings.BWTextColor2);
  prv_get_colour(iter, MESSAGE_KEY_BWTextColor3, &settings.BWTextColor3);
  prv_get_colour(iter, MESSAGE_KEY_BWDateColor, &settings.BWDateColor);
  prv_get_colour(iter, MESSAGE_KEY_BWBTQTColor, &settings.BWBTQTColor);
#endif

  prv_get_number(iter, MESSAGE_KEY_SecondsMode, &settings.SecondsMode, SECONDS_ON_SHAKE);
  prv_get_number(iter, MESSAGE_KEY_SecondsDuration, &settings.SecondsDuration, 120);
  if (!settings.SecondsDuration) { settings.SecondsDuration = 15; }
  prv_get_bool(iter, MESSAGE_KEY_SecondsSticky, &settings.SecondsSticky);
  prv_get_number(iter, MESSAGE_KEY_SecondsRest, &settings.SecondsRest, REST_WHERE_IT_STOPPED);
  prv_get_bool(iter, MESSAGE_KEY_ShakeAside, &settings.ShakeAside);
  prv_get_number(iter, MESSAGE_KEY_AsideSeconds, &settings.AsideSeconds, 20);
  if (settings.AsideSeconds < 2) { settings.AsideSeconds = 2; }

  prv_get_number(iter, MESSAGE_KEY_SleepMode, &settings.SleepMode, SLEEP_AT_SET_HOURS);
  prv_get_number(iter, MESSAGE_KEY_SleepStart, &settings.SleepStart, 23);
  prv_get_number(iter, MESSAGE_KEY_SleepEnd, &settings.SleepEnd, 23);
  prv_get_bool(iter, MESSAGE_KEY_SleepHide, &settings.SleepHide);
  prv_get_number(iter, MESSAGE_KEY_IconSize, &settings.IconSize, 200);

  prv_save_settings();
  if (sleep_mode_check(settings.SleepMode, settings.SleepStart, settings.SleepEnd) || dict_find(iter, MESSAGE_KEY_SecondsMode)) { prv_apply_seconds_settings(); }
  prv_redraw_face();
}

// ---------------------------------------------------------------------------------------------
// Start and finish
// ---------------------------------------------------------------------------------------------

static void prv_window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  GRect bounds = layer_get_bounds(root);
  s_w = bounds.size.w;
  s_h = bounds.size.h;
  s_centre = GPoint(s_w / 2, s_h / 2);

  s_digits_font = ffont_create_from_resource(RESOURCE_ID_FONT_DIGITS_FCTX);
#ifdef PBL_COLOR
  s_digits_fill_font = ffont_create_from_resource(RESOURCE_ID_FONT_DIGITS_FILL_FCTX);
#else
#endif

  PBL_IF_COLOR_ELSE(face_cache_when_short(prv_free_text_font), (void)0);
  s_face_layer = layer_create(bounds);
  layer_set_update_proc(s_face_layer, prv_face_update_proc);
  layer_add_child(root, s_face_layer);
  s_second_layer = layer_create(bounds);
  layer_set_update_proc(s_second_layer, prv_second_update_proc);
  layer_add_child(root, s_second_layer);

#ifdef SQUISHES
  s_view_h = layer_get_unobstructed_bounds(root).size.h;
  unobstructed_area_service_subscribe((UnobstructedAreaHandlers) { .change = prv_quick_view_moving, .did_change = prv_quick_view_moved }, NULL);
#endif

  // (no buzz for how things are at launch, only for changes)
  prv_phone_back_after_outage(connection_service_peek_pebble_app_connection());
  connection_service_subscribe((ConnectionHandlers) { .pebble_app_connection_handler = prv_connection_handler });
  sleep_mode_check(settings.SleepMode, settings.SleepStart, settings.SleepEnd);
  prv_apply_seconds_settings();
}

_Static_assert(sizeof(ClaySettings) <= PERSIST_DATA_MAX_LENGTH && sizeof(Readings) <= PERSIST_DATA_MAX_LENGTH, "too big to save");

static void prv_window_unload(Window *window) {
  prv_stop_aside();
  if (s_seconds_timer) {
    app_timer_cancel(s_seconds_timer);
    s_seconds_timer = NULL;
  }
#ifdef SQUISHES
  unobstructed_area_service_unsubscribe();
#endif
#ifdef HAS_WEATHER
  prv_refresh_done();
  if (s_refresh_min_timer) { app_timer_cancel(s_refresh_min_timer); }
  s_refresh_min_timer = NULL;
#endif
  accel_tap_service_unsubscribe();
  connection_service_unsubscribe();
  tick_timer_service_unsubscribe();
  face_cache_deinit();
  layer_destroy(s_second_layer);
  layer_destroy(s_face_layer);
  s_second_layer = s_face_layer = NULL;
  ffont_destroy(s_digits_font);
#ifdef PBL_COLOR
  if (s_text_font) { ffont_destroy(s_text_font); }
  s_text_font = NULL;
  ffont_destroy(s_digits_fill_font);
#else
  if (s_icons_font) { fonts_unload_custom_font(s_icons_font); }
  s_icons_font = NULL;
  s_icons_size = 0;
  for (size_t i = 0; i < ARRAY_LENGTH(BITMAP_FONTS); i++) {
    if (s_bitmap_fonts[i]) { fonts_unload_custom_font(s_bitmap_fonts[i]); s_bitmap_fonts[i] = NULL; }
  }
#ifdef HAS_WEATHER
  for (size_t i = 0; i < ARRAY_LENGTH(s_weather_fonts); i++) {
    if (s_weather_fonts[i]) { fonts_unload_custom_font(s_weather_fonts[i]); s_weather_fonts[i] = NULL; }
  }
#endif
#endif
}

int main(void) {
  prv_load_settings();

  s_window = window_create();
  window_set_window_handlers(s_window, (WindowHandlers) { .load = prv_window_load, .unload = prv_window_unload });
  window_stack_push(s_window, true);

  // The biggest message is about 720 bytes on colour watches, 560 on black & white (every setting, and 17
  // accented letters of custom text). (Opened after the window has loaded: the settings go straight to it.)
  app_message_register_inbox_received(prv_inbox_received_handler);
  app_message_register_outbox_failed(sleep_mode_message_failed);
  messages_open(PBL_IF_COLOR_ELSE(768, 640), MESSAGES_OUTBOX_INT32S(1));

  app_event_loop();
  window_destroy(s_window);
}
