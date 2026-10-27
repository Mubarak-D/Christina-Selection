// Job card rules, kept pure so they can be tested and shared by the pages and the AI fill.
import type { Tables } from "./database.types";

export const SOURCES = ["whatsapp", "website", "walk_in", "phone"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<Source, string> = { whatsapp: "WhatsApp", website: "Website", walk_in: "Walk-in", phone: "Phone" };

export const FIELDS = [
  ["item", "Item"], ["metal", "Metal"], ["purity", "Purity"], ["size", "Size"], ["weight", "Weight"],
  ["stones", "Stones"], ["engraving", "Engraving"], ["finish", "Finish"], ["design", "Design"],
] as const;
export const REQUIRED = ["item", "metal", "purity", "size"];
const label = (key: string) => FIELDS.find(([k]) => k === key)?.[1] ?? key;

export type Question = {
  id: string;
  field?: string;           // the field an answer fills, if any
  text: string;
  level: "must" | "check";  // must = card stays DRAFT until answered
  answer?: string;
  prev?: string;            // field value before the answer, restored if the answer is cleared
};
export type Change = { field: string; old: string; new: string; at: string; rev: number };
export type JobCard = {
  fields: Record<string, string>;
  edited: string[];
  questions: Question[];
  revision: number;
  printed_at: string | null;
  changes: Change[];
  instructions_en?: string[];
  instructions_si?: string[];
};
export type Fill = {
  fields: Record<string, string>;
  questions: Omit<Question, "id" | "answer" | "prev">[];
  instructions_en: string[];
  instructions_si: string[];
};

export const toCard = (row: Tables<"job_cards">): JobCard => ({
  fields: row.fields as Record<string, string>,
  edited: row.edited,
  questions: row.questions as unknown as Question[],
  revision: row.revision,
  printed_at: row.printed_at,
  changes: row.changes as unknown as Change[],
  instructions_en: row.instructions_en,
  instructions_si: row.instructions_si,
});

export const isOpen = (q: Question) => !q.answer;

// Open must questions, plus one for each required field that is empty and not already asked about.
export function openMust(card: JobCard): Question[] {
  const open = card.questions.filter((q) => q.level === "must" && isOpen(q));
  const missing = REQUIRED
    .filter((f) => !card.fields[f]?.trim() && !open.some((q) => q.field === f))
    .map((f): Question => ({ id: `missing:${f}`, field: f, text: `${label(f)} not given`, level: "must" }));
  return [...open, ...missing];
}
export const isDraft = (card: JobCard) => openMust(card).length > 0;

// Set a field. After the card has been printed, the first edit since that print bumps the revision
// and every edit is kept in changes. Callers stamp printed_at on each print.
export function recordChange(card: JobCard, field: string, value: string, at: string, byPerson = true): JobCard {
  const old = card.fields[field] ?? "";
  const edited = byPerson && !card.edited.includes(field) ? [...card.edited, field] : card.edited;
  if (old === value) return { ...card, edited };
  const next = { ...card, edited, fields: { ...card.fields, [field]: value } };
  if (!card.printed_at) return next;
  const printed = card.printed_at;
  const revision = card.revision + (card.changes.some((c) => c.at > printed) ? 0 : 1);
  return { ...next, revision, changes: [...card.changes, { field, old, new: value, at, rev: revision }] };
}

export function applyAnswer(card: JobCard, questionId: string, answer: string, at: string): JobCard {
  const q = card.questions.find((x) => x.id === questionId);
  // A "missing:<field>" question (from openMust) isn't stored: answering it just sets the field.
  if (!q) return questionId.startsWith("missing:") && answer.trim()
    ? recordChange(card, questionId.slice(8), answer.trim(), at) : card;
  const value = answer.trim();
  const updated: Question = value
    ? { ...q, answer: value, prev: q.prev ?? card.fields[q.field ?? ""] ?? "" }
    : { ...q, answer: undefined, prev: undefined };
  const next = { ...card, questions: card.questions.map((x) => (x.id === questionId ? updated : x)) };
  return q.field ? recordChange(next, q.field, value || (q.prev ?? ""), at) : next;
}

// Apply an AI fill: never touches fields a person edited, keeps answered questions,
// and replaces open ones with the fill's (except questions about fields a person already set).
export function mergeFill(card: JobCard, fill: Fill, at: string): JobCard {
  let next = card;
  for (const [field, value] of Object.entries(fill.fields)) {
    if (value?.trim() && !card.edited.includes(field)) next = recordChange(next, field, value.trim(), at, false);
  }
  const fresh = fill.questions
    .filter((q) => !(q.field && card.edited.includes(q.field)))
    .map((q): Question => ({ ...q, id: crypto.randomUUID() }));
  const keep = card.edited.includes("instructions"); // a person wrote them; the AI doesn't replace them
  return {
    ...next,
    questions: [...card.questions.filter((q) => !isOpen(q)), ...fresh],
    instructions_en: keep ? card.instructions_en : fill.instructions_en,
    instructions_si: keep ? card.instructions_si : fill.instructions_si,
  };
}

// WhatsApp read-back: what we have confirmed, then what is still open.
export function readBackMessage(card: JobCard, firstName: string): string {
  const details = FIELDS.filter(([k]) => card.fields[k]?.trim()).map(([k, l]) => `• ${l}: ${card.fields[k]}`);
  // The app's own checks (Sinhala mismatch, stale instructions) are for staff, not the customer.
  const forCustomer = (q: Question) => isOpen(q) && !SYSTEM_QUESTIONS.includes(q.id);
  const open = [...card.questions.filter(forCustomer), ...openMust(card).filter((q) => q.id.startsWith("missing:"))];
  const lines = [`Hi ${firstName}, here are the details of your order with Christina Jewellers:`, ...details];
  if (open.length) lines.push("", "Please confirm:", ...open.map((q, i) => `${i + 1}. ${q.text}`));
  lines.push("", "Reply here if anything needs changing.");
  return lines.join("\n");
}

// Numbers (purity, sizes, weights) and the engraving must appear unchanged in the Sinhala lines.
// The engraving is only checked when the English mentions it (a hand-filled card may have no
// instructions at all).
export function numbersPreserved(en: string[], si: string[], engraving?: string): boolean {
  const nums = (lines: string[]) => (lines.join(" ").match(/\d+(?:[.,]\d+)?/g) ?? []).sort().join("|");
  if (nums(en) !== nums(si)) return false;
  const e = engraving?.trim();
  return !e || !en.join(" ").includes(e) || si.join(" ").includes(e);
}

// The AI reply tidied into a Fill. The model's schema isn't strictly enforced, so anything
// unexpected (unknown field, odd level, missing list) is dropped or defaulted here.
export function toFill(raw: {
  fields?: Record<string, unknown>;
  questions?: { field?: string; text?: string; level?: string }[];
  instructions_en?: unknown[];
  instructions_si?: unknown[];
}): Fill {
  const keys: string[] = FIELDS.map(([k]) => k);
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const clean = (lines: unknown[] = []) => lines.map(str).filter(Boolean);
  // The AI sometimes writes a filler instead of leaving a field blank; that would make a card look ready.
  const filler = /^(n\/?a|none|unknown|not (specified|given|mentioned|provided)|tbc|tbd|-+|\?+)$/i;
  return {
    fields: Object.fromEntries(Object.entries(raw.fields ?? {})
      .filter(([k, v]) => keys.includes(k) && typeof v === "string")
      .map(([k, v]) => [k, filler.test(str(v)) ? "" : str(v)])),
    questions: (raw.questions ?? []).filter((q) => str(q?.text)).map((q) => ({
      text: str(q.text),
      // A doubt about a required field (e.g. two sizes) must block, even if the AI called it a check.
      level: q.level === "must" || REQUIRED.includes(q.field ?? "") ? "must" as const : "check" as const,
      ...(q.field && keys.includes(q.field) ? { field: q.field } : {}),
    })),
    instructions_en: clean(raw.instructions_en),
    instructions_si: clean(raw.instructions_si),
  };
}

// Questions the app raises itself. They clear when the cause is fixed, so they get no answer box.
export const SYSTEM_QUESTIONS = ["sinhala-check", "instructions-stale"];

// After a change, blocks the card if a field changed to a new value while the (unchanged)
// instructions still mention its old value, e.g. "size 14" after Size became 16. The question stays
// until the instructions themselves change (edited, or rewritten by a fill).
export function flagStale(before: JobCard, after: JobCard): JobCard {
  const rest = after.questions.filter((q) => q.id !== "instructions-stale");
  if (JSON.stringify(before.instructions_en ?? []) !== JSON.stringify(after.instructions_en ?? [])) return { ...after, questions: rest };
  const text = (after.instructions_en ?? []).join(" ");
  const mentions = (value: string) => new RegExp(
    `(?<![\\p{L}\\p{N}])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text);
  const field = Object.keys(after.fields).find((f) => {
    const old = (before.fields[f] ?? "").trim();
    return old && old !== (after.fields[f] ?? "").trim() && mentions(old);
  });
  if (!field) return after;
  return { ...after, questions: [...rest, {
    id: "instructions-stale", level: "must",
    text: `The instructions still say "${before.fields[field]}", but ${label(field)} is now "${after.fields[field] || "blank"}". Update them in Details, or press Fill with AI.`,
  }] };
}

// Keeps one blocking question while the Sinhala instructions don't carry the same numbers and
// engraving as the English. Run after every change to the instructions.
export function flagSinhala(card: JobCard): JobCard {
  const questions = card.questions.filter((q) => q.id !== "sinhala-check");
  const ok = numbersPreserved(card.instructions_en ?? [], card.instructions_si ?? [], card.fields.engraving);
  return {
    ...card,
    questions: ok ? questions : [...questions, {
      id: "sinhala-check", level: "must",
      text: "The Sinhala instructions don't show the same numbers or engraving as the English. Fix them in Details and save; this clears once they match.",
    }],
  };
}

// Fields changed in the current revision, with the value they had before it (shown crossed out).
export function revisionChanges(card: JobCard): Record<string, string> {
  const before: Record<string, string> = {};
  for (const c of card.changes) if (c.rev === card.revision && !(c.field in before)) before[c.field] = c.old;
  return Object.fromEntries(Object.entries(before).filter(([f, old]) => old !== (card.fields[f] ?? "")));
}
