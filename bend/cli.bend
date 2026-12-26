import Base
import ./types.bend as T
import ./parallel.bend as Par
import ./playback.bend as Playback

# Standalone parallel Bend CLI entrypoint for multi-core CPU / GPU (`!`) builds:
#   bend bend/cli.bend -o build/voice-engine.c

def build_demo_pixels(+depth: Nat, +seed: U32) -> T.ColorTree:
  match depth:
    case 0n:
      +r = (seed % 256 : U32)
      +g = (((seed * 3) + 40) % 256 : U32)
      +b = (((seed * 7) + 90) % 256 : U32)
      T.CLeaf{T.Rgb{r, g, b}}
    case 1n+p:
      +s1 = ((seed * 2) + 1 : U32)
      +s2 = ((seed * 2) + 2 : U32)
      l r = build_demo_pixels(p, s1) build_demo_pixels(p, s2)
      T.CNode{l, r}

def run_cover_extract(+depth: Nat) -> T.Rgb:
  Par.extract_cover_seed_par(build_demo_pixels(depth, 42))

def show_rgb(c: T.Rgb) -> String:
  match c:
    case T.Rgb{r, g, b}:
      "rgb(" ++ U32.show(r) ++ ", " ++ U32.show(g) ++ ", " ++ U32.show(b) ++ ")"

def main() -> IO(Unit):
  do IO<Unit>:
    seed : T.Rgb = run_cover_extract!(10n)
    stars : List<&2, T.Star> = Par.gen_stars_par(6n, 0)
    IO.print("Voice Bend 2 Parallel Engine Ready")
    IO.print("Extracted cover seed (1024px parallel tree): " ++ show_rgb(seed))
    IO.print("Generated Aurora stars: " ++ Nat.show(List.length(&2, T.Star, stars)))
    IO.print("Clamped speed 420 -> " ++ Nat.show(Playback.clamp_speed(420n)))
