// Lets MinGW compile Microsoft's DirectShow base classes. Included before
// everything else with -include.
#pragma once

// These use __in and __out as names, so they have to come before the macros.
#include <algorithm>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>

#include <windows.h>

// Notes for Microsoft's code analysis that MinGW does not define.
#define __in
#define __out
#define __deref_in
#define __deref_inout_opt
#define __deref_out_range(low, high)
#define __out_range(low, high)
#define __in_bcount_opt(size)
#define __field_ecount_opt(size)
#define __format_string
#define __control_entrypoint(category)
#define __success(expression)

// The base classes only define this for the Microsoft compiler.
#define AM_NOVTABLE

#define min(a, b) ((a) < (b) ? (a) : (b))
#define max(a, b) ((a) > (b) ? (a) : (b))
