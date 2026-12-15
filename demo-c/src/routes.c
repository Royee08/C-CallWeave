#include "../include/demo.h"

/* Start at record_event (callers) or run_cycle (callees). */
static void record_event(void) {}
static void read_sensor(void) { record_event(); }
static void validate_temperature(void) { record_event(); }
static void notify(void) { record_event(); }

void run_cycle(void)
{
    read_sensor();
    validate_temperature();
    notify();
}
