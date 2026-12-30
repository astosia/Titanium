#pragma once
#include <pebble.h>

// Saved face: a battery saver for faces with a seconds hand (or anything else that moves often).
// From Tangent's FACE_CACHE (see references/framebuffer.md).
//
// Pebble redraws every layer whenever any one of them changes, so with a seconds hand the whole
// face (background picture, ticks, anti-aliased text, weather) is redrawn every second. Instead,
// after a full redraw the screen is saved just below the moving layers, and each following
// frame where only they changed copies it back and draws just them on top.
//
// Layer order:  [bottom face layer] ... [face layers] [capture layer] [moving layers: hands]
//
//   bottom face layer's update proc, first thing:
//       if (face_cache_restore(ctx, layer, key)) return;
//   every other face layer's update proc, first thing:
//       if (face_cache_fast_frame()) return;
//   capture layer's update proc (a full-screen layer with only this):
//       face_cache_save(ctx, layer, key);
//   anything that changes the face (not just the moving layers) calls face_cache_invalidate():
//       wrap layer_mark_dirty / layer_set_hidden as Tangent does (see framebuffer.md).
//   window unload: face_cache_deinit();
//
// `key` is anything the saved face depends on besides its layers (e.g. whether the seconds
// sub-dial shows): a different key means a full redraw. Quick View changes are handled here.
// A copy of the whole screen is 3KB on 1-bit watches, 24KB on basalt, 25KB on chalk, 45KB on emery and 53KB on
// gabbro. Where a colour watch hasn't that much (plus FACE_CACHE_HEAP_MARGIN), it's kept as runs of a colour
// instead (from Titanium): about 5KB for a flat dial, 9 to 20KB with a pattern. If even that doesn't fit,
// face_cache_when_short()'s function is asked to free something the full redraw loads again, such as a font.
// Failing that, the face just draws everything every frame, as before.
// Aplite keeps only what isn't background, 0.5 to 1.5KB for ticks and text (from Offset). A face with a
// pattern or picture behind it saves nothing that way, and then also draws everything.

// Define FACE_CACHE_OWN_QUICK_VIEW (in wscript or above the include in face_cache.c) for a face whose `key` says
// all that Quick View changes: then a move of the bar isn't in itself a full redraw (Titanium's round dial).

#ifndef FACE_CACHE_HEAP_MARGIN
#define FACE_CACHE_HEAP_MARGIN 2048   // leave at least this much heap free when keeping the saved face
#endif

// Copies the saved face back if it's still good: true means the frame is done but for the moving
// layers. Otherwise frees the old one (so the full redraw, fctx's text especially, has its memory).
bool face_cache_restore(GContext *ctx, Layer *layer, uint32_t key);

// True while a restored frame is drawing: face layers return straight away
bool face_cache_fast_frame(void);

// Saves the screen as drawn so far (after a full redraw only)
void face_cache_save(GContext *ctx, Layer *layer, uint32_t key);

// Something other than a moving layer changed: the next frame is a full redraw
void face_cache_invalidate(void);

// `free_some` is called when there's no room to save the face. It frees what only a full redraw needs (an fctx
// font: 10 to 15KB), which that has to load again if it's gone, and returns false if there was nothing to free.
// It isn't asked again after a time when it didn't help, or every frame would load the font.
void face_cache_when_short(bool (*free_some)(void));

// Frees the saved face (window unload, or when memory is wanted elsewhere)
void face_cache_deinit(void);
