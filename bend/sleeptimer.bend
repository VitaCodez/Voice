import Base
import ./types.bend as T

# Voice Desktop — Formally Verified Sleep Timer & Fade-Out Engine

# Decrements remaining sleep timer milliseconds by dt_ms, saturating at 0.
def tick_ms(+remaining_ms: Nat, +dt_ms: Nat) -> Nat:
  Nat.sub(remaining_ms, dt_ms)

# Advances a SleepTimerState by dt_ms.
# Timed timers turn off once remaining_ms reaches 0.
def tick_state.timed(rem: Nat) -> T.SleepTimerState:
  match rem:
    case 0n:
      T.SleepOff{}
    case 1n+p:
      T.SleepTimed{1n+p}

def tick_state(state: T.SleepTimerState, +dt_ms: Nat) -> T.SleepTimerState:
  match state:
    case T.SleepOff{}:
      T.SleepOff{}
    case T.SleepEndOfChapter{}:
      T.SleepEndOfChapter{}
    case T.SleepTimed{+rem}:
      tick_state.timed(tick_ms(rem, dt_ms))

# Extends a timed sleep timer by extra_ms (or starts one at extra_ms if off).
def extend_timer(state: T.SleepTimerState, +extra_ms: Nat) -> T.SleepTimerState:
  match state:
    case T.SleepOff{}:
      T.SleepTimed{extra_ms}
    case T.SleepEndOfChapter{}:
      T.SleepEndOfChapter{}
    case T.SleepTimed{+rem}:
      T.SleepTimed{Nat.add(rem, extra_ms)}

# Returns whether any sleep timer mode is active (controls NightTheme + Aurora stars!).
def is_active(state: T.SleepTimerState) -> Bool:
  match state:
    case T.SleepOff{}:
      False{}
    case T.SleepTimed{_}:
      True{}
    case T.SleepEndOfChapter{}:
      True{}

# Smooth fade-out gain multiplier in permille [0, 1000] during the final 30,000ms.
# Above 30,000ms remaining -> 1000 (100% volume).
# Within final 30,000ms -> linearly ramps from 1000 down to 0.
def fade_gain_permille.go(in_fade: Bool, rem_ms: Nat) -> Nat:
  match in_fade:
    case False{}:
      1000n
    case True{}:
      Nat.min(Pair.fst(Nat, Nat, Nat.divmod(rem_ms, 30n)), 1000n)

def fade_gain_permille(+remaining_ms: Nat) -> Nat:
  fade_gain_permille.go(Nat.is_lt(remaining_ms, 30000n), remaining_ms)
