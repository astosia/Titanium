#pragma once
#include <pebble.h>

#define DATE_NAME_SIZE 10   // (the longest, "MARRAS.", and three letters of up to three bytes, fit)

// Weekdays, months and "week" in eleven languages. language: "en", or a whole locale ("es_ES")
void date_weekday(const char *language, int weekday, char out[DATE_NAME_SIZE]);   // 0 = Sunday
void date_month(const char *language, int month, char out[DATE_NAME_SIZE]);       // 0 = January
void date_month_long(const char *language, int month, char out[DATE_NAME_SIZE]);  // "MARRAS.", for the text lines
void date_week_word(const char *language, char out[DATE_NAME_SIZE]);
int date_iso_week(const struct tm *t);
