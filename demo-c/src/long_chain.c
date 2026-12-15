#include "../include/demo.h"

/* Start at chain_end; keep expanding until main. */
static void chain_end(void) {}
static void stage_01(void) { chain_end(); }
static void stage_02(void) { stage_01(); }
static void stage_03(void) { stage_02(); }
static void stage_04(void) { stage_03(); }
static void stage_05(void) { stage_04(); }
static void stage_06(void) { stage_05(); }
static void stage_07(void) { stage_06(); }
static void stage_08(void) { stage_07(); }
static void stage_09(void) { stage_08(); }
static void stage_10(void) { stage_09(); }
static void stage_11(void) { stage_10(); }
void stage_12(void) { stage_11(); }
