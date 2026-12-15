/**
 * Turns serialized workout steps (e.g. "work: 6:00 @ 6:25 /km–6:40 /km — Controlled tempo · Cue")
 * into short, human-readable lines. Pure and name-agnostic: it only relies on step kind,
 * duration/distance and target. Anything it cannot parse safely is passed through cleaned,
 * never reinterpreted.
 */

type Kind = "warmup" | "work" | "recovery" | "cooldown" | "other";

interface Step {
  kind: Kind;
  amount: string;
  target: string | null;
}

const KIND_ALIASES: Record<string, Kind> = {
  warmup: "warmup",
  "warm-up": "warmup",
  "warm up": "warmup",
  work: "work",
  interval: "work",
  recovery: "recovery",
  rest: "recovery",
  cooldown: "cooldown",
  "cool-down": "cooldown",
  "cool down": "cooldown",
};

const STEP_PATTERN = /^\s*([A-Za-z][A-Za-z -]*?)\s*:\s*(\d+(?::\d{2}){0,2}|\d+(?:\.\d+)?\s*(?:km|m))\s*(?:@\s*([^—]+?))?\s*(?:—.*)?$/;
const NO_TARGET = /^(unrestricted|easy|free|none|by feel)\b/i;

function formatAmount(raw: string): string | null {
  const text = raw.trim();
  const clock = text.match(/^(\d+)(?::(\d{2}))?(?::(\d{2}))?$/);
  if (clock && text.includes(":")) {
    const parts = text.split(":").map(Number);
    const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
    if (seconds <= 0) return null;
    if (seconds % 60 === 0) return `${seconds / 60} min`;
    return seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`;
  }
  const distance = text.match(/^(\d+(?:\.\d+)?)\s*(km|m)$/);
  if (distance) return `${distance[1]} ${distance[2]}`;
  return null;
}

function formatTarget(raw: string | undefined): string | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text || NO_TARGET.test(text)) return null;
  return text.replace(/\s*\/km/g, "").replace(/\s*[–-]\s*/g, "–").trim() + " /km";
}

function parseStep(block: string): Step | null {
  const match = block.match(STEP_PATTERN);
  if (!match) return null;
  const amount = formatAmount(match[2]);
  if (!amount) return null;
  const kind = KIND_ALIASES[match[1].trim().toLowerCase()] ?? "other";
  return { kind, amount, target: formatTarget(match[3]) };
}

function fallbackLine(block: string): string {
  return block
    .replace(/^\s*[A-Za-z][A-Za-z -]*?:\s*/, "")
    .replace(/\s*@\s*unrestricted effort/gi, "")
    .replace(/\s*[—·]\s*/g, " · ")
    .replace(/\s+/g, " ")
    .trim();
}

function fallbackLines(blocks: string[]): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const block of blocks) {
    const line = fallbackLine(block);
    if (line && !seen.has(line)) {
      seen.add(line);
      lines.push(line);
    }
  }
  return lines;
}

const key = (step: Step) => `${step.amount}|${step.target ?? ""}`;
const withTarget = (text: string, target: string | null) => (target ? `${text} at ${target}` : text);

/** Returns display lines for the card's WORKOUT section. */
export function summarizeWorkout(blocks: string[]): string[] {
  const steps = blocks.map(parseStep);
  if (blocks.length === 0) return [];
  if (steps.some((step) => step === null)) return fallbackLines(blocks);
  const parsed = steps as Step[];

  const lines: string[] = [];
  let index = 0;

  // Leading warm-up(s) and trailing cool-down(s) are summarised separately.
  const warmups: Step[] = [];
  while (parsed[index]?.kind === "warmup") warmups.push(parsed[index++]);
  const cooldowns: Step[] = [];
  let end = parsed.length;
  while (end > index && parsed[end - 1].kind === "cooldown") cooldowns.unshift(parsed[--end]);

  for (const step of warmups) lines.push(`Warm-up: ${withTarget(step.amount, step.target)}`);

  // Main set: group consecutive identical work blocks, with the recovery that separates them.
  const main = parsed.slice(index, end);
  let i = 0;
  while (i < main.length) {
    const step = main[i];
    if (step.kind !== "work") {
      const label = step.kind === "recovery" ? "Recovery" : step.kind === "warmup" ? "Warm-up" : step.kind === "cooldown" ? "Cool-down" : "Steady";
      lines.push(`${label}: ${withTarget(step.amount, step.target)}`);
      i++;
      continue;
    }
    let reps = 1;
    let recovery: Step | null = null;
    let j = i + 1;
    while (j < main.length) {
      const next = main[j];
      if (next.kind === "work" && !recovery && key(next) === key(step)) {
        reps++;
        j++;
      } else if (next.kind === "recovery" && main[j + 1]?.kind === "work" && key(main[j + 1]) === key(step) && (!recovery || key(recovery) === key(next))) {
        recovery = next;
        reps++;
        j += 2;
      } else {
        break;
      }
    }
    if (reps === 1) {
      lines.push(withTarget(step.amount, step.target));
    } else {
      const gaps = recovery ? `, ${reps - 1} × ${recovery.amount} recovery` : "";
      lines.push(`${withTarget(`${reps} × ${step.amount}`, step.target)}${gaps}`);
    }
    i = j;
  }

  for (const step of cooldowns) lines.push(`Cool-down: ${withTarget(step.amount, step.target)}`);
  return lines;
}

/* ---- Structured view (repeat blocks) -------------------------------------------------------
 * Pacer serializes a repeat as a "Repeat 3× — label" line followed by two-space-indented child
 * steps. This reads that existing shape back into rows so the card can group and indent them.
 * It returns null for anything else (no repeat, nested repeats, unparseable lines) and the
 * caller keeps using summarizeWorkout, so existing workouts render exactly as before.
 */

export interface WorkoutStepRow {
  type: "step";
  name: string;
  amount: string;
  target: string | null;
  note: string | null;
  seconds: number | null;
}

export interface WorkoutRepeatRow {
  type: "repeat";
  repetitions: number;
  label: string | null;
  steps: WorkoutStepRow[];
  /** Whole repeat block (repetitions × steps), only when every step is timed. */
  seconds: number | null;
}

export type WorkoutRow = WorkoutStepRow | WorkoutRepeatRow;

export interface StructuredWorkout {
  rows: WorkoutRow[];
  totalSeconds: number | null;
}

const STEP_NAMES: Record<Kind, string> = {
  warmup: "Warm-up",
  work: "Run",
  recovery: "Recovery",
  cooldown: "Cool-down",
  other: "Steady",
};
const REPEAT_PATTERN = /^(\s*)Repeat\s+(\d+)\s*[×x]\s*(?:—\s*(.*))?$/i;
const DETAIL_PATTERN = /^(\s*)([A-Za-z][A-Za-z -]*?)\s*:\s*(\d+(?::\d{2}){0,2}|\d+(?:\.\d+)?\s*(?:km|m))\s*(?:@\s*([^—·]+?))?\s*(?:—\s*([^·]*?))?\s*(?:·\s*(.*))?$/;

function clockSeconds(raw: string): number | null {
  if (!raw.includes(":")) return null;
  const parts = raw.split(":").map(Number);
  const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
  return seconds > 0 ? seconds : null;
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
/** True when `text` adds nothing over `other` (equal, or one contains the other). */
function restates(text: string, other: string): boolean {
  const a = squash(text);
  const b = squash(other);
  return a === b || a.includes(b) || b.includes(a);
}

function parseStepRow(line: string): { indent: number; row: WorkoutStepRow } | null {
  const match = line.match(DETAIL_PATTERN);
  if (!match) return null;
  const amount = formatAmount(match[3]);
  if (!amount) return null;
  const kind = KIND_ALIASES[match[2].trim().toLowerCase()] ?? "other";
  const label = match[5]?.trim() || "";
  const cue = match[6]?.trim() || "";
  // The main effort is headed by its own label; other steps by their kind. A label that merely
  // restates the heading ("Relaxed warmup" under "Warm-up") is dropped; the cue always stays.
  const name = kind === "work" && label ? label : STEP_NAMES[kind];
  const note = [label && !restates(label, name) ? label : "", cue].filter(Boolean).join(" · ");
  return {
    indent: match[1].length,
    row: { type: "step", name, amount, target: formatTarget(match[4]), note: note || null, seconds: clockSeconds(match[3]) },
  };
}

function sumSeconds(items: Array<{ seconds: number | null }>): number | null {
  let total = 0;
  for (const item of items) {
    if (item.seconds === null) return null;
    total += item.seconds;
  }
  return total;
}

export function structureWorkout(blocks: string[]): StructuredWorkout | null {
  if (!blocks.some((line) => REPEAT_PATTERN.test(line))) return null;
  const rows: WorkoutRow[] = [];
  let open: WorkoutRepeatRow | null = null;
  for (const line of blocks) {
    const repeat = line.match(REPEAT_PATTERN);
    if (repeat) {
      if (repeat[1].length > 0) return null;
      const repetitions = Number(repeat[2]);
      if (!(repetitions > 0)) return null;
      open = { type: "repeat", repetitions, label: repeat[3]?.trim() || null, steps: [], seconds: null };
      rows.push(open);
      continue;
    }
    const parsed = parseStepRow(line);
    if (!parsed) return null;
    if (parsed.indent > 0) {
      if (!open) return null;
      open.steps.push(parsed.row);
    } else {
      open = null;
      rows.push(parsed.row);
    }
  }
  for (const row of rows) {
    if (row.type !== "repeat") continue;
    if (row.steps.length === 0) return null;
    const once = sumSeconds(row.steps);
    row.seconds = once === null ? null : once * row.repetitions;
    if (row.label && row.steps.some((step) => restates(row.label!, step.name) || (step.note ? restates(row.label!, step.note.split(" · ")[0]) : false))) row.label = null;
  }
  return { rows, totalSeconds: sumSeconds(rows) };
}

/** "45 min", "1 h 5 min", "8:30 min" — same wording as the rest of the card. */
export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} sec`;
  if (seconds % 60 !== 0) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`;
  const minutes = seconds / 60;
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
}
