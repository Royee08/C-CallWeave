#include "../include/demo.h"

/* Select a and run C CallWeave: Show Callers. Expand b and c, then toggle merge. */
void a(void) {}

static void b(void) { a(); }
static void c(void) { a(); }

void d(void)
{
    b();
    c();
}
