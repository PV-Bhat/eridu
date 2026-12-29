// A day is a research sample, not the physical duration of a journey.
// Integrate the visual clock instead of multiplying its accumulated time.
export function actorCadence(speed: number) {
  return 1 + .26 * Math.log2(Math.max(1, Math.min(8, speed)));
}

export function continuesJourney(previous: number, next: number) {
  return next >= previous && next - previous <= 3;
}
