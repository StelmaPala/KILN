import { createServerFn } from "@tanstack/react-start";
import { clampBars } from "@/lib/audio/dsp";
import {
  LOOP_STYLES,
  type LoopStyle,
  type LoopStyleSelection,
  type MelodyPlan,
} from "@/lib/audio/melody-plan";

export type ComposeResult = { ok: true; plans: MelodyPlan[] } | { ok: false; error: string };

export const composeMelody = createServerFn({ method: "POST" })
  .validator((input: { bars: number; style: LoopStyleSelection }) => ({
    bars: clampBars(input.bars),
    style: input.style,
  }))
  .handler(async ({ data }): Promise<ComposeResult> => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) {
      return { ok: false, error: "Agent AI jest teraz niedostępny." };
    }

    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "grok-4.5",
        temperature: 0.95,
        max_tokens: 1400,
        messages: [
          {
            role: "system",
            content:
              "You compose short electronic instrumental loops. Reply with JSON only. No markdown.",
          },
          {
            role: "user",
            content: [
              `Compose 3 distinct 2-bar motifs that will be looped to ${data.bars} bars of 4/4.`,
              "Each motif is 32 sixteenth-notes.",
              "Constraints:",
              "- mode is Major or Minor only",
              "- key is one of C C# D D# E F F# G G# A A# B",
              "- bpm integer 92-138",
              data.style === "random"
                ? `- style is one of ${LOOP_STYLES.join(", ")}; use a different style for each variation`
                : `- style is "${data.style}" for all three variations`,
              "- lead[i]: MIDI 58-81, or 0 for rest",
              "- bass[i]: MIDI 36-51, or 0 for rest",
              "- every non-zero MIDI must belong to the chosen scale",
              "- follow the selected style's groove: trap/drill sparse and syncopated, R&B smooth and sustained, pop catchy and repetitive, hip-hop laid-back and swung, reggaeton/afrobeats syncopated, house steady, lo-fi sparse, synthwave sustained",
              "- musical phrasing, rests, a cadence at the end of bar 2",
              "- consecutive equal MIDI values are held notes",
              "Return exactly:",
              '{"compositions":[{"title":"string","bpm":120,"key":"A","mode":"Minor","style":"melody","lead":[...32 numbers],"bass":[...32 numbers]}]}',
            ].join("\n"),
          },
        ],
      }),
    });

    if (!res.ok) {
      return { ok: false, error: "Agent AI nie odpowiedział. Spróbuj jeszcze raz." };
    }

    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = body.choices?.[0]?.message?.content ?? "";
    const plans = parsePlans(text, data.style);
    if (plans.length !== 3) {
      return { ok: false, error: "Agent zwrócił nieczytelny zapis. Spróbuj ponownie." };
    }
    return { ok: true, plans };
  });

function parsePlans(raw: string, requestedStyle: LoopStyleSelection): MelodyPlan[] {
  const json = extractJson(raw);
  if (!json || typeof json !== "object") return [];
  const list = (json as { compositions?: unknown }).compositions;
  if (!Array.isArray(list)) return [];
  const plans: MelodyPlan[] = [];
  for (const item of list) {
    const plan = coercePlan(item, requestedStyle);
    if (plan) plans.push(plan);
  }
  return plans.slice(0, 3);
}

function extractJson(raw: string): unknown {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
}

function coercePlan(item: unknown, requestedStyle: LoopStyleSelection): MelodyPlan | null {
  if (!item || typeof item !== "object") return null;
  const rec = item as Record<string, unknown>;
  const key = String(rec.key ?? "C")
    .toUpperCase()
    .replace("DB", "C#")
    .replace("EB", "D#")
    .replace("GB", "F#")
    .replace("AB", "G#")
    .replace("BB", "A#");
  const allowedKeys = new Set(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]);
  const mode = rec.mode === "Major" ? "Major" : "Minor";
  const style =
    requestedStyle !== "random"
      ? requestedStyle
      : LOOP_STYLES.includes(rec.style as LoopStyle)
        ? (rec.style as LoopStyle)
        : "melody";
  const bpm = Math.min(138, Math.max(92, Math.round(Number(rec.bpm) || 120)));
  const lead = coerceSeq(rec.lead, 58, 81);
  const bass = coerceSeq(rec.bass, 36, 51);
  if (lead.every((n) => n === 0) && bass.every((n) => n === 0)) return null;
  return {
    title: String(rec.title ?? "Melodia").slice(0, 32),
    bpm,
    key: allowedKeys.has(key) ? key : "C",
    mode,
    style,
    lead,
    bass,
  };
}

function coerceSeq(value: unknown, min: number, max: number): number[] {
  if (!Array.isArray(value)) return new Array<number>(32).fill(0);
  const seq = value.slice(0, 64).map((item) => {
    const n = Math.round(Number(item));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(max, Math.max(min, n));
  });
  while (seq.length < 32) seq.push(0);
  return seq.slice(0, 32);
}
