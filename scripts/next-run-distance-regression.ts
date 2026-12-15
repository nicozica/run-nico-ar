import * as assert from "node:assert/strict";

import { toNextRun, type PacerCmsNextRun } from "../src/lib/data/pacer-cms.ts";

const baseSnapshot: PacerCmsNextRun = {
  fromSessionId: 1,
  sessionDate: "2026-11-17",
  title: "Planned workout",
  summary: "A current planned workout.",
  durationMin: 46,
  durationMax: 46,
  distanceKm: null,
  paceMinSecPerKm: 385,
  paceMaxSecPerKm: 400,
  workout: { title: "Planned workout", type: "Tempo Session", blocks: ["work: 6:00"] },
  updatedAt: "2026-11-17T12:00:00.000Z"
};

const unavailable = toNextRun(baseSnapshot);
assert.equal(unavailable.estimatedDistanceKm, null, "an unavailable source estimate must remain unavailable");

const measured = toNextRun({ ...baseSnapshot, distanceKm: 7.26 });
assert.equal(measured.estimatedDistanceKm, 7.3, "a valid source estimate must reach the public Next Run model");

console.log("Next Run distance mapping regression checks passed.");

import { summarizeWorkout } from "../src/lib/data/workout-summary.ts";

const tempo = [
  "warmup: 12:00 @ unrestricted effort — Warm up · Start relaxed",
  "work: 6:00 @ 6:25 /km–6:40 /km — Controlled tempo · Smooth and controlled",
  "recovery: 3:00 @ unrestricted effort — Easy recovery · Relax your breathing",
  "work: 6:00 @ 6:25 /km–6:40 /km — Controlled tempo · Keep the rhythm",
  "recovery: 3:00 @ unrestricted effort — Easy recovery · Recover fully",
  "work: 6:00 @ 6:25 /km–6:40 /km — Controlled tempo · Finish with control",
  "cooldown: 10:00 @ unrestricted effort — Cool down · Ease back to easy"
];
assert.deepEqual(summarizeWorkout(tempo), [
  "Warm-up: 12 min",
  "3 × 6 min at 6:25–6:40 /km, 2 × 3 min recovery",
  "Cool-down: 10 min"
]);

assert.deepEqual(summarizeWorkout(["work: 40:00 @ 7:00 /km–7:30 /km — Easy run"]), ["40 min at 7:00–7:30 /km"]);
assert.deepEqual(summarizeWorkout(["work: 90:00 @ unrestricted effort"]), ["90 min"]);

// Non-identical reps must not be merged.
assert.deepEqual(
  summarizeWorkout(["work: 4:00 @ 5:00 /km", "recovery: 2:00", "work: 3:00 @ 5:00 /km"]),
  ["4 min at 5:00 /km", "Recovery: 2 min", "3 min at 5:00 /km"]
);

// Unparseable input falls back to cleaned text with no raw prefixes or serialization noise.
const fallback = summarizeWorkout(["Do some strides @ unrestricted effort", "Do some strides @ unrestricted effort"]);
assert.deepEqual(fallback, ["Do some strides"]);
for (const line of summarizeWorkout(tempo)) assert.ok(!/work:|recovery:|unrestricted/.test(line));

console.log("Workout summary regression checks passed.");

// Structured (repeat) view
import { formatSeconds, structureWorkout } from "../src/lib/data/workout-summary.ts";
const repeated = [
  "warmup: 12:00 @ unrestricted effort — Relaxed warmup · Start easy",
  "Repeat 3× — Controlled tempo repetitions",
  "  work: 5:00 @ 5:00 /km–5:10 /km — Controlled tempo · Smooth",
  "  recovery: 3:00 @ unrestricted effort — Easy recovery",
  "cooldown: 9:00 @ unrestricted effort — Relaxed cooldown",
];
const structuredRepeated = structureWorkout(repeated)!;
assert.equal(structuredRepeated.rows.length, 3);
assert.equal(structuredRepeated.totalSeconds, 45 * 60);
const block = structuredRepeated.rows[1] as { repetitions: number; steps: unknown[]; seconds: number };
assert.equal(block.repetitions, 3);
assert.equal(block.steps.length, 2);
assert.equal(block.seconds, 24 * 60);
assert.equal(formatSeconds(45 * 60), "45 min");
assert.equal(structureWorkout(["work: 40:00 @ 7:00 /km–7:30 /km — Easy run"]), null);
assert.equal(structureWorkout(["Repeat 2× — x", "  work: 400 m @ 4:00 /km"])!.totalSeconds, null);
assert.equal(structureWorkout(["Repeat 2×", "  Repeat 2×", "    work: 1:00"]), null);
const first = structuredRepeated.rows[0] as { name: string; note: string | null };
assert.equal(first.name, "Warm-up");
assert.equal(first.note, "Start easy"); // "Relaxed warmup" only restates the heading
const inner = block.steps as Array<{ name: string; note: string | null; target: string | null }>;
assert.equal(inner[0].name, "Controlled tempo");
assert.equal(inner[0].target, "5:00–5:10 /km");
assert.equal(inner[0].note, "Smooth");
assert.equal(inner[1].name, "Recovery");
assert.equal((block as unknown as { label: string | null }).label, null); // restates child step
console.log("structured workout checks passed");
