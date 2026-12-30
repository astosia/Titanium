#include "MathUtils.h"

uint32_t isqrt(uint32_t n) {
  uint32_t root = 0;
  uint32_t bit = 1 << 30;
  while (bit > n) { bit >>= 2; }
  while (bit != 0) {
    if (n >= root + bit) {
      n -= root + bit;
      root += 2 * bit;
    }
    root >>= 1;
    bit >>= 2;
  }
  return root;
}

GPoint polar_to_point_offset(GPoint centre, int angle, int distance) {
  return GPoint(centre.x + cos_lookup(DEG_TO_TRIGANGLE(angle)) * distance / TRIG_MAX_ANGLE,
                centre.y + sin_lookup(DEG_TO_TRIGANGLE(angle)) * distance / TRIG_MAX_ANGLE);
}

GPoint rounded_rect_point(int w, int h, int angle, int inset_16ths, int corner) {
  int32_t dx = cos_lookup(DEG_TO_TRIGANGLE(angle)), dy = sin_lookup(DEG_TO_TRIGANGLE(angle));
  int32_t radius = corner * 16 - inset_16ths;
  if (radius < 32) { radius = 32; }
  // the middle of the corner's circle, from the middle of the screen (all in 16ths of a pixel)
  int32_t corner_x = w * 8 - 8 - inset_16ths - radius, corner_y = h * 8 - 8 - inset_16ths - radius;
  // how far along the line: halve the range until it's down to a 16th of a pixel
  int32_t inside = 0, outside = 4096;
  while (outside - inside > 1) {
    int32_t t = (inside + outside) / 2;
    int32_t x = abs(dx * t / TRIG_MAX_RATIO) - corner_x, y = abs(dy * t / TRIG_MAX_RATIO) - corner_y;
    bool in = (x > 0 && y > 0) ? x * x + y * y < radius * radius : (x > y ? x : y) < radius;
    if (in) { inside = t; } else { outside = t; }
  }
  // (rounded to the nearest pixel, the same way on both sides of the middle)
  int32_t x = abs(dx * inside / TRIG_MAX_RATIO), y = abs(dy * inside / TRIG_MAX_RATIO);
  x = (x + 8) / 16;
  y = (y + 8) / 16;
  return GPoint(w / 2 + (dx < 0 ? -x : x), h / 2 + (dy < 0 ? -y : y));
}
