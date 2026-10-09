// Readiness colour scale — green good, yellow mid, red bad. Thresholds mirror the backend readiness
// bands (pr-readiness.service: ≥91 Highly Recommended, ≥76 Placement Ready, ≥61 Job Ready,
// ≥41 Developing, else Beginner), so a bar's colour always agrees with the band it would earn.

const GREEN_DARK = "hsl(142 60% 32%)";
const GREEN = "hsl(142 55% 42%)";
const YELLOW = "hsl(43 92% 50%)";
const ORANGE = "hsl(25 90% 52%)";
const RED = "hsl(0 70% 50%)";

/** Bar colour for a 0–100 score: green ≥76, yellow 61–75, red ≤60. */
export function scoreColor(score: number): string {
  if (score >= 76) return GREEN;
  if (score >= 61) return YELLOW;
  return RED;
}

const BAND_COLORS: Record<string, string> = {
  "Highly Recommended": GREEN_DARK,
  "Placement Ready": GREEN,
  "Job Ready": YELLOW,
  Developing: ORANGE,
  Beginner: RED,
};

/** Colour for a readiness band label (donut segments / legends). */
export function bandColor(band: string): string {
  return BAND_COLORS[band] ?? "hsl(var(--muted-foreground))";
}
