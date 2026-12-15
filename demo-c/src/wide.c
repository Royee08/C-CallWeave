#include "../include/demo.h"

/* Many callers with different label widths and one common parent. */
static void log_event(void) {}
static void init_clock(void) { log_event(); }
static void sample_temperature(void) { log_event(); }
static void check_supply_voltage(void) { log_event(); }
static void process_can_frame(void) { log_event(); }
static void update_instrument_cluster(void) { log_event(); }
static void run_motor_control(void) { log_event(); }
static void store_diagnostic_snapshot(void) { log_event(); }
static void service_watchdog(void) { log_event(); }
static void publish_status(void) { log_event(); }
static void enter_idle(void) { log_event(); }

void fan_out(void)
{
    init_clock();
    sample_temperature();
    check_supply_voltage();
    process_can_frame();
    update_instrument_cluster();
    run_motor_control();
    store_diagnostic_snapshot();
    service_watchdog();
    publish_status();
    enter_idle();
}
