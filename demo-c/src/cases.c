#include "../include/demo.h"

/* Two call sites in the same caller. */
static void pulse(void) {}
void repeated_call(void)
{
    pulse();
    pulse();
}

/* Mutual recursion with a terminating condition. */
static void cycle_b(int n) { if (n > 0) cycle_a(n - 1); }
void cycle_a(int n) { if (n > 0) cycle_b(n - 1); }

/* One common caller at unequal depths. */
static void key_event(void) {}
static void dispatch_key(void) { key_event(); }
void handle_input(void) { key_event(); dispatch_key(); }
