#pragma once
#include <pebble.h>

// Sleep mode: whether the face should be resting (no second hand, no weather, steps or other updates).
// The time and date carry on. Nothing wakes it early: see references/sleep-mode.md in the skill.
//
//   sleep_mode_check(settings.SleepMode, settings.SleepStart, settings.SleepEnd);
//       // before the face is first set up, once a minute, and after new settings. True if it changed: start or
//       // stop the second hand, the shake and so on
//   if (sleep_mode_on()) { ... }
//   sleep_mode_tell_phone(MESSAGE_KEY_Asleep);   // once a minute, so the phone stops sending or starts again
//   app_message_register_outbox_failed(sleep_mode_message_failed);
//   sleep_mode_phone_sent();                     // when readings arrive: a phone that sends them in the night has
//                                                // missed the message (its app restarted), so it's told again

enum { SLEEP_NEVER = 0, SLEEP_WHEN_ASLEEP = 1, SLEEP_IN_QUIET_TIME = 2, SLEEP_AT_SET_HOURS = 3 };   // the setting

// `start` and `end`: hours, 0 to 23, for SLEEP_AT_SET_HOURS (the same twice: never)
bool sleep_mode_check(int mode, int start, int end);
bool sleep_mode_on(void);
time_t sleep_mode_since(void);        // when it came on (or the face opened): readings are as old as they were then

void sleep_mode_tell_phone(uint32_t key);
void sleep_mode_phone_sent(void);
void sleep_mode_message_failed(DictionaryIterator *iter, AppMessageResult reason, void *context);
