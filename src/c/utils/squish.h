#pragma once
#include <pebble.h>

// Making room for Quick View, on the rectangular watches that have it: the rectangular dial squishes up above
// it, and the round one moves up. (Round watches' faces stay where they are, with Quick View over the bottom of
// the dial. Pebble and Pebble Steel don't have it.)
//
// The watch's own setting for this (Settings > Timeline > Unsupported Faces) does nothing for this face, on
// any watch: asking for the unobstructed bounds, which prv_face_update_proc does, tells it the face sees to it.
#if defined(PBL_RECT) && !defined(PBL_PLATFORM_APLITE)
#define SQUISHES

// Squishes what's on the screen into its top `height` rows, and fills the rest with `below`
void squish_screen(GContext *ctx, int height, GColor below);
// Moves what's on the screen up by `rows`. (What was at the bottom stays there too, under Quick View)
void shift_screen(GContext *ctx, int rows);
#endif
