#pragma once
#include <pebble.h>

// Quick integer square root (rounded down)
uint32_t isqrt(uint32_t n);

// The point `distance` from `centre` at `angle` degrees (0 is 3 o'clock, clockwise)
GPoint polar_to_point_offset(GPoint centre, int angle, int distance);

// Where the line from the middle of a w x h screen at `angle` degrees meets a rounded rectangle that's
// `inset_16ths` (16ths of a pixel) inside the screen's edge. `corner` is the corner radius, in pixels, of
// the one at the edge: ones further in have smaller corners, so they all stay the same distance apart.
GPoint rounded_rect_point(int w, int h, int angle, int inset_16ths, int corner);
