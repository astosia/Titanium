#pragma once
#include <pebble.h>

// Where everything goes on each screen, in pixels. The settings page's preview has the same numbers
// (LAYOUTS in src/pkjs/modifications.js): change both.
//
// Round 2's bezel, digits and text are Time Round's x 13/9. Time 2's are the small watches' x 1.2.

typedef struct {
  // ---- The round dial (distances from the screen's centre)
  int16_t dial_radius;            // the bezel's inner edge
  int16_t dial_lit_radius;        // the part of the dial out of the bezel's shadow...
  int16_t dial_lit_offset;        // ...which is moved this far down and right
  int16_t bezel_radius, bezel_width;   // the ring that covers everything outside the dial
  int16_t tick_inner, tick_shadow_outer, tick_outer;
  int16_t minor_inner, minor_outer;

  // ---- The rectangular dial (rectangular watches). Insets are from the screen's edge, in 16ths of a pixel
  int16_t band;                   // the bezel's width
  int16_t corner;                 // corner radius of the bezel's outside; the inside's is corner - band
  int16_t tick_inner_inset, tick_outer_inset, minor_inner_inset, minor_outer_inset;
  int16_t rect_hour_length, rect_minute_length, rect_second_length;   // shorter: clear of the 3 and 9 markers

  // ---- Both dials
  int16_t tick_width, tick_fill_width, minor_width;   // (odd: the watch rounds even line widths up)
  int16_t tick_shadow;            // how far the ticks' shadows are moved
  int16_t shadow;                 // how far the shadow of the 12 and 6 is, and the rectangular bezel's
  GRect around_12, around_6;      // the bezel behind the 12 and the 6, a little beyond the digits
  int16_t corner_12, corner_6;    // the surrounds' corner radius
  int16_t digits_size;
  int16_t twelve_x, twelve_y;     // from the middle and the top of the screen
  int16_t six_x, six_y;           // from the middle and the bottom
  // The rectangular dial: how much further out the 12 and 6 are, in 16ths of a pixel, so that the 12's top is
  // level with the tips of the ticks either side, and the 6's bottom with its own
  int16_t rect_12_out, rect_6_out;

  // ---- Hands
  int16_t hour_length, hour_width, hour_fill_width;
  int16_t minute_length, minute_width, minute_fill_width;
  int16_t second_length, second_tail, second_width;
  int16_t hand_fill_start;        // where the coloured part of the hour and minute hands begins
  int16_t hub, hub_fill, second_hub;

  // ---- Battery and logo
  int16_t battery_size, battery_y, battery_y_no_line;
  int16_t battery_line_y, battery_line_width, battery_line_height;
  int16_t logo_size, logo_y;

  // ---- Date window: its left edge when it's on the right, on the left, or at the bottom
  int16_t date_right_x, date_left_x, date_bottom_x, date_bottom_y;
  int16_t date_width, date_height, date_shadow, date_size;
  int16_t date_text_y;                       // the text's top, in the window (date_width: the longest it gets)

  // ---- Bluetooth and Quiet Time icons: above the window at the bottom, or below it at the sides
  // (at 100%: icon_size is the icons' own height, and icon_height the space they're given)
  int16_t icon_above, icon_below, icon_height, icon_size;
} Layout;

// The date window beside the 3 or 9 marker of the rectangular dial, where there's less room
typedef struct {
  int16_t right_middle, left_middle;         // the middle of the window
  int16_t width, height, size;
  int16_t text_y, second_line;               // second_line: 0 = the day beside the weekday, else that far below
  int16_t weekday_16ths, day_16ths;          // each text's middle from the window's, in 16ths of a pixel
} SideDate;

#if defined(PBL_PLATFORM_EMERY)      // Time 2
static const Layout L = {
  .dial_radius = 92, .dial_lit_radius = 87, .dial_lit_offset = 2, .bezel_radius = 106, .bezel_width = 29,
  .tick_inner = 89, .tick_shadow_outer = 108, .tick_outer = 110, .minor_inner = 96, .minor_outer = 102,
  .band = 17, .corner = 32,
  .tick_inner_inset = 344, .tick_outer_inset = 56, .minor_inner_inset = 216, .minor_outer_inset = 112,
  .rect_hour_length = 53, .rect_minute_length = 68, .rect_second_length = 71,
  .tick_width = 7, .tick_fill_width = 3, .minor_width = 1, .tick_shadow = 4, .shadow = 6,
  .around_12 = {{78, -20}, {45, 53}}, .around_6 = {{83, 196}, {36, 52}}, .corner_12 = 2, .corner_6 = 8,
  .digits_size = 41, .twelve_x = -1, .twelve_y = -2, .six_x = 2, .six_y = -35, .rect_12_out = 43, .rect_6_out = 37,
  .hour_length = 59, .hour_width = 11, .hour_fill_width = 5,
  .minute_length = 75, .minute_width = 9, .minute_fill_width = 3,
  .second_length = 76, .second_tail = 26, .second_width = 3,
  .hand_fill_start = 22, .hub = 7, .hub_fill = 4, .second_hub = 6,
  .battery_size = 12, .battery_y = 45, .battery_y_no_line = 51,
  .battery_line_y = 59, .battery_line_width = 61, .battery_line_height = 2, .logo_size = 10, .logo_y = 64,
  .date_right_x = 112, .date_left_x = 34, .date_bottom_x = 71, .date_bottom_y = 166,
  .date_width = 58, .date_height = 18, .date_shadow = 5, .date_size = 11,
  .date_text_y = 4,
  .icon_above = 24, .icon_below = 4, .icon_height = 24, .icon_size = 19,
};
static const SideDate SIDE_DATE = {
  .right_middle = 141, .left_middle = 57, .width = 58, .height = 18, .size = 11,
  .text_y = 4, .second_line = 0, .weekday_16ths = -176, .day_16ths = 304,
};
#elif defined(PBL_PLATFORM_GABBRO)   // Round 2
static const Layout L = {
  .dial_radius = 105, .dial_lit_radius = 99, .dial_lit_offset = 3, .bezel_radius = 122, .bezel_width = 35,
  .tick_inner = 99, .tick_shadow_outer = 123, .tick_outer = 126, .minor_inner = 108, .minor_outer = 116,
  .tick_width = 7, .tick_fill_width = 3, .minor_width = 1, .tick_shadow = 4, .shadow = 7,
  .around_12 = {{105, -20}, {53, 58}}, .around_6 = {{110, 223}, {43, 58}}, .corner_12 = 2, .corner_6 = 10,
  .digits_size = 49, .twelve_x = -1, .twelve_y = -3, .six_x = 3, .six_y = -42,
  .hour_length = 63, .hour_width = 11, .hour_fill_width = 5,
  .minute_length = 85, .minute_width = 9, .minute_fill_width = 3,
  .second_length = 83, .second_tail = 27, .second_width = 3,
  .hand_fill_start = 22, .hub = 8, .hub_fill = 4, .second_hub = 6,
  .battery_size = 14, .battery_y = 55, .battery_y_no_line = 61,
  .battery_line_y = 71, .battery_line_width = 74, .battery_line_height = 3, .logo_size = 12, .logo_y = 77,
  .date_right_x = 150, .date_left_x = 43, .date_bottom_x = 95, .date_bottom_y = 181,
  .date_width = 69, .date_height = 22, .date_shadow = 6, .date_size = 13,
  .date_text_y = 5,
  .icon_above = 29, .icon_below = 4, .icon_height = 29, .icon_size = 23,
};
#elif defined(PBL_ROUND)             // Time Round
static const Layout L = {
  .dial_radius = 73, .dial_lit_radius = 69, .dial_lit_offset = 2, .bezel_radius = 85, .bezel_width = 24,
  .tick_inner = 70, .tick_shadow_outer = 85, .tick_outer = 86, .minor_inner = 75, .minor_outer = 80,
  .tick_width = 7, .tick_fill_width = 3, .minor_width = 1, .tick_shadow = 3, .shadow = 5,
  .around_12 = {{72, -21}, {38, 48}}, .around_6 = {{76, 153}, {30, 48}}, .corner_12 = 2, .corner_6 = 7,
  .digits_size = 34, .twelve_x = -1, .twelve_y = -2, .six_x = 2, .six_y = -29,
  .hour_length = 40, .hour_width = 11, .hour_fill_width = 5,
  .minute_length = 56, .minute_width = 9, .minute_fill_width = 3,
  .second_length = 55, .second_tail = 22, .second_width = 3,
  .hand_fill_start = 18, .hub = 7, .hub_fill = 3, .second_hub = 5,
  .battery_size = 10, .battery_y = 38, .battery_y_no_line = 42,
  .battery_line_y = 49, .battery_line_width = 51, .battery_line_height = 2, .logo_size = 8, .logo_y = 53,
  .date_right_x = 104, .date_left_x = 30, .date_bottom_x = 66, .date_bottom_y = 125,
  .date_width = 48, .date_height = 15, .date_shadow = 4, .date_size = 9,
  .date_text_y = 3,
  .icon_above = 20, .icon_below = 3, .icon_height = 20, .icon_size = 16,
};
#else                                // Pebble, Steel, Time, Time Steel, Pebble 2, 2 Duo
static const Layout L = {
  .dial_radius = 66, .dial_lit_radius = 62, .dial_lit_offset = 2, .bezel_radius = 78, .bezel_width = 24,
  .tick_inner = 64, .tick_shadow_outer = 79, .tick_outer = 80, .minor_inner = 69, .minor_outer = 74,
  .band = 14, .corner = 24,
  .tick_inner_inset = 272, .tick_outer_inset = 64, .minor_inner_inset = 176, .minor_outer_inset = 96,
  .rect_hour_length = 34, .rect_minute_length = 45, .rect_second_length = 48,
  .tick_width = 7, .tick_fill_width = 3, .minor_width = 1, .tick_shadow = 3, .shadow = 5,
  .around_12 = {{54, -21}, {38, 48}}, .around_6 = {{58, 141}, {30, 48}}, .corner_12 = 2, .corner_6 = 7,
  .digits_size = 34, .twelve_x = -1, .twelve_y = -2, .six_x = 2, .six_y = -29, .rect_12_out = PBL_IF_BW_ELSE(16, 11), .rect_6_out = 16,
  .hour_length = 37, .hour_width = 11, .hour_fill_width = 5,
  .minute_length = 50, .minute_width = 9, .minute_fill_width = 3,
  .second_length = 52, .second_tail = 22, .second_width = 3,
  .hand_fill_start = 18, .hub = 7, .hub_fill = 3, .second_hub = 5,
  .battery_size = 10, .battery_y = 38, .battery_y_no_line = 42,
  .battery_line_y = 49, .battery_line_width = 51, .battery_line_height = 2, .logo_size = 8, .logo_y = 53,
  .date_right_x = 82, .date_left_x = PBL_IF_BW_ELSE(16, 17), .date_bottom_x = 48, .date_bottom_y = 116,
  .date_width = 48, .date_height = 15, .date_shadow = PBL_IF_BW_ELSE(3, 4), .date_size = 9,
  .date_text_y = PBL_IF_BW_ELSE(4, 3),
  .icon_above = 20, .icon_below = 3, .icon_height = 20, .icon_size = 16,
};
static const SideDate SIDE_DATE = {
  .right_middle = 102, .left_middle = 42, .width = 32, .height = 26, .size = 9,
  .text_y = 3, .second_line = 11, .weekday_16ths = 0, .day_16ths = 0,
};
#endif
