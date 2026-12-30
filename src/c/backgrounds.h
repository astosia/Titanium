#pragma once
#include <pebble.h>

#define BACKGROUND_COLOURS 4

// The part of row y inside the dial, from *x0 to *x1, or false if there's none. `grow` makes the dial
// that many pixels bigger all round.
typedef bool (*BackgroundSpan)(int y, int grow, int *x0, int *x1);

// A part of the bezel that reaches over the dial: what's behind the 12 or 6
typedef struct {
  GRect rect;
  int corner;
} BackgroundRaised;

typedef enum {
  BACKGROUND_DIAL,            // the dial, inside a flat bezel
  BACKGROUND_DIAL_ONLY,       // the dial, inside a bezel that already has its pattern
  BACKGROUND_BEZEL,           // the bezel, and its two raised parts, round a dial that will have a pattern too
  BACKGROUND_BEZEL_ALONE      // the same, round a flat dial: whatever's there already, it isn't in shadow
} BackgroundPart;

// Fills the dial or bezel with pattern `style` in these colours, once the dial's shadows have been drawn on
// `flat`: the flat colour becomes the pattern, and shadows become a darker pattern. For both, the bezel goes
// first. The bezel's pattern is a little bigger, as if it were nearer, so that the same one on both breaks at the
// edge of the dial. False if it couldn't (that part stays flat). Colour watches only.
bool background_draw(GContext *ctx, BackgroundPart part, int style, const GColor *colours, GColor flat,
                     BackgroundSpan span, const BackgroundRaised raised[2]);

// How much bigger the bezel's pattern is, in %. BEZEL_PATTERN_SIZE in modifications.js must match
#define BEZEL_PATTERN_SIZE 115

// Makes what's on the screen a step darker along a line `width` pixels wide, and within `hub_radius` of `hub`: a
// hand's shadow on a pattern (in one go, or it would be two steps darker where they overlap)
void background_shade_line(GContext *ctx, GPoint from, GPoint to, int width, GPoint hub, int hub_radius);
