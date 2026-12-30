#pragma once
#include <pebble.h>

#define SETTINGS_KEY 1
#define READINGS_KEY 3                // the Pebble app's complications (not a setting either)
#define PHONE_LOST_KEY 2              // when the phone went away (its own key: not a setting)
#define SECONDS_ALWAYS 135            // SecondsVisibleTime, until 2.5: the second hand never hides
enum { SECONDS_ON, SECONDS_OFF, SECONDS_ON_SHAKE };           // SecondsMode
enum { REST_AT_6, REST_AT_12, REST_WHERE_IT_STOPPED };        // SecondsRest

enum { DIAL_ROUND = 0, DIAL_RECTANGULAR = 1 };             // rectangular watches only
enum { BACKGROUND_FLAT = 0, BACKGROUND_OWN_COLOUR = 1 };    // BackgroundStyle: 2 up are patterns (backgrounds.c)
// BezelStyle: the theme's colour, the dial's pattern (if it has one), or a flat colour of its own. 2 up are patterns
enum { BEZEL_FLAT = 0, BEZEL_AS_DIAL = 1, BEZEL_OWN_COLOUR = 100 };
enum { VIBE_NOT_IN_QUIET_TIME = 0, VIBE_ALWAYS = 1, VIBE_NEVER = 2 };

// New settings go at the END, and prv_load_settings fills them in for settings saved by older versions.
// The part up to ShadowOn is as versions 1.5 to 2.5 saved it: don't move, remove or resize anything in it.
enum {                                                       // DateFormat, as Tangent's and Monologue's
  DATE_WEEKDAY_DAY = 0, DATE_MONTH_DAY = 1, DATE_DAY_MONTH = 2, DATE_DAY = 3, DATE_DAY2 = 4, DATE_WEEK = 5,
  DATE_WEEKDAY = 6, DATE_MONTH = 7
};
#define CUSTOM_TEXT_SIZE 36                                  // 17 letters of two bytes, or 35 plain ones
enum { LINE_EMPTY = 0, LINE_BATTERY = 1, LINE_TEXT = 2, LINE_APP = 3 };   // TopLine, SecondLine: 3 - 7 are the Pebble app's five
enum { LINE_DATE = 8 };                                       // and the date, in the line's own format (DATE_...)
// Weather now, its icon alone, the temperature alone, today's forecast icon, high and low, both, the next sunrise
// or sunset, both, the moon, steps and another time zone. (9 was used by test builds)
enum { LINE_WEATHER = 10, LINE_WEATHER_ICON, LINE_TEMPERATURE, LINE_FORECAST_ICON, LINE_HIGH_LOW, LINE_FORECAST,
       LINE_SUN_NEXT, LINE_SUN_BOTH, LINE_MOON, LINE_STEPS, LINE_ZONE, LINE_LAST = LINE_ZONE };
enum { POSITION_RIGHT = 0, POSITION_LEFT = 1, POSITION_BOTTOM = 2 };   // DatePosition

typedef struct ClaySettings {
  bool EnableSecondsHand;             // until 2.5: this and the next are SecondsMode and SecondsDuration now
  int32_t SecondsVisibleTime;
  bool EnableDate;
  bool EnableBattery;                 // until 2.5: now TopLine
  bool EnableBatteryLine;
  bool EnableLogo;                    // until 2.5: now SecondLine
  char LogoText[12];                  // until 2.5: now CustomText
  bool VibeOn;                        // until 2.5: now VibeMode
  int32_t Font;                       // not used
  uint32_t Unused[2];                 // (were the themes, which the phone keeps now)
  GColor BackgroundColor1;            // bezel, dial, and inside the ticks
  GColor BackgroundColor2;            // shadows
  GColor TextColor1;                  // not used
  GColor TextColor2;                  // ticks
  GColor TextColor3;                  // 12 and 6
  GColor DateColor;                   // battery value and logo
  GColor BWDateColor;
  GColor HoursHandColor;
  GColor HoursHandBorderColor;
  GColor MinutesHandColor;
  GColor MinutesHandBorderColor;
  GColor SecondsHandColor;
  GColor BatteryLineColor;
  GColor BWBackgroundColor1;
  GColor BWBackgroundColor2;
  GColor BWTextColor1;                // inside the hands
  GColor BWTextColor2;                // hands and battery line
  GColor BWTextColor3;                // ticks, 12 and 6
  GColor BTQTColor;
  GColor BWBTQTColor;
  bool BWShadowOn;
  bool ShadowOn;
  // ---- added in 3.0.0
  uint8_t DialShape;
  uint8_t BackgroundStyle;            // above: the theme's colour, its own, or a pattern (colour watches)
  GColor PicColor[4];                 // the pattern's colours. BACKGROUND_OWN_COLOUR: the first is the dial's
  GColor DateWindowColor;             // the date window. The phone works out all three, from the theme or
  GColor DateTextColor;               // from "Date window colours", so they're always the ones to use
  GColor DateWindowShadowColor;
  uint8_t VibeMode;
  bool ReconnectBuzz;
  bool ShowBTQTIcons;
  uint8_t BezelStyle;                 // flat, a colour of its own, or (colour watches) the dial's pattern or its own
  GColor MarkFillColor;               // inside the ticks, and inside the 12 and 6 on a patterned bezel
  GColor BezelPicColor[4];            // the colours of the bezel's own pattern. BEZEL_OWN_COLOUR: the first is the bezel's
  uint8_t DateFormat;
  char DateLanguage[6];               // "auto" (the watch's), or a locale
  uint8_t TopLine, SecondLine;        // the two lines above the hands
  char CustomText[CUSTOM_TEXT_SIZE];
  bool TimesAmPm;                     // for a time from the Pebble app, on a 12-hour clock
  uint8_t DatePosition;               // where the date window is when the hands aren't in the way
  bool ShortSideDate;                 // only the day's number in the window on the left or right
  uint8_t ShadowOffset;               // how far every shadow is moved, in % of the sizes in layout.h
  uint8_t TopDateFormat, SecondDateFormat;   // for a line that shows the date (DATE_...)
  uint8_t TopSize, SecondSize, DateSize;     // the two lines and the window's date, in % of the sizes in layout.h
  GColor HandsCentreColor, BWHandsCentreColor;   // the dot in the middle of the hands
  uint8_t SecondsMode;
  uint8_t SecondsDuration;            // on a shake: how many seconds the second hand moves for
  bool SecondsSticky;                 // and then it stays on the dial,
  uint8_t SecondsRest;                // resting here
  uint8_t SecondHandWidth;            // in % of layout.h's
  char ZoneLabel[2][10];              // up to 6 letters before each line's other time zone
  bool AmPm[2];                       // after any time each line shows, on a 12-hour clock (until 3.0.0's tests: TimesAmPm)
  uint8_t StepSeparator;              // steps' thousands: 0 by the date language, 1 ",", 2 ".", 3 none
  uint8_t WeatherMinutes;             // between updates
  bool ShakeWeather;                  // a double shake asks for new weather
  bool ShakeAside;                    // a shake moves the hands off the text and date,
  uint8_t AsideSeconds;               // for this long
  uint8_t SleepMode;                  // when the second hand and updates stop: SLEEP_... in utils/sleep_mode.h
  uint8_t SleepStart, SleepEnd;       // hours, for "at set hours"
  bool SleepHide;                     // the battery, weather, steps and so on are left out then, not just stopped
  uint8_t IconSize;                   // the Bluetooth and Quiet Time icons, in % of layout.h's
} __attribute__((__packed__)) ClaySettings;

#define APP_TEXT_COUNT 5
typedef struct {
  char app[APP_TEXT_COUNT][16];       // the five as text, "" for nothing. A time is \x01 and its seconds
  int32_t zone_offset[2];             // each line's other time zone: seconds from UTC, or ZONE_UNKNOWN
  int32_t weather_time, sun_time;     // when each last came, 0 never
  int16_t sunrise, sunset;            // minutes after midnight, or -1
  uint8_t icon, forecast_icon;        // now's and today's, in Weather.c's table
  uint8_t moon;                       // 0 - 27, 0 the new moon
  char temp[6];                       // now, in the unit chosen (no degree sign)
  char high_low[20];                  // today's: "16° / 9°"
} Readings;                           // (saved: only add to the end)
#define ZONE_UNKNOWN 99999

_Static_assert(sizeof(ClaySettings) <= PERSIST_DATA_MAX_LENGTH, "settings must fit one storage key");
