import { getDoc, setDoc } from "./firestore.js";
import { callGemini, callNemotron, parseJsonArray } from "./llm.js";
import { webSearch } from "./search.js";

// Edit to match your syllabus. Topics rotate in order.
const TOPICS = [
  "trigonometric ratios of standard angles 0, 30, 45, 60, 90 degrees",
  "trigonometric identities sin^2 A + cos^2 A = 1 and related identities",
  "heights and distances with angle of elevation and depression",
  "trigonometric ratios of complementary and allied angles",
  "compound angle formulas for sin(A+B), cos(A+B), tan(A+B)",
  "double and multiple angle formulas",
  "sine rule and cosine rule in triangles",
  "area of a triangle using trigonometry",
  "inverse trigonometric functions and principal values",
  "graphs of sine and cosine: period and amplitude",
  "solving trigonometric equations and general solutions",
  "sum and product transformation formulas",
  "half angle formulas and properties of triangles",
];

const LETTERS = ["A", "B", "C", "D"];

function genPrompt(topic, sources) {
  return `You write multiple choice questions for AP ECET diploma-level mathematics. TRIGONOMETRY ONLY.
Topic: ${topic}.
Reference snippets (may be partial):
${sources.map((s, i) => `[S${i + 1}] ${s.title} (${s.url}): ${s.snippet}`).join("\n")}

Write exactly 3 questions. Each has four options A, B, C, D with exactly one correct option.
Return ONLY a JSON array, no other text. Each item must have these keys:
"question": string
"options": {"A": string, "B": string, "C": string, "D": string}
"answer": one of "A", "B", "C", "D"
"solution_steps": array of strings, one step each, with the arithmetic shown
"formulas": array of strings with the formulas used
"option_explanations": {"A": string, "B": string, "C": string, "D": string} explaining why each option is right or wrong
"source_url": URL of the snippet used, or ""
Use plain text math (sin, cos, sqrt, degrees). No LaTeX.`;
}

function renderQuestions(qs) {
  return qs
    .map((q, i) => `Q${i}: ${q.question}\nA) ${q.options.A}\nB) ${q.options.B}\nC) ${q.options.C}\nD) ${q.options.D}`)
    .join("\n\n");
}

// Blind solve: the answer key and explanations are never shown.
function blindPrompt(qs) {
  return `Solve each multiple choice question. Return ONLY a JSON array like [{"i":0,"answer":"B"}], one item per question, in order.\n\n${renderQuestions(qs)}`;
}

function reviewPrompt(instruction, qs) {
  const body = qs
    .map(
      (q, i) =>
        `Q${i}: ${q.question}\nA) ${q.options.A}\nB) ${q.options.B}\nC) ${q.options.C}\nD) ${q.options.D}\nMarked answer: ${q.answer}\nFormulas: ${q.formulas.join("; ")}\nSteps: ${q.solution_steps.join(" | ")}`
    )
    .join("\n\n");
  return `${instruction}\nReturn ONLY a JSON array like [{"i":0,"ok":true,"reason":"..."}], one item per question, in order.\n\n${body}`;
}

const KEY_CHECK =
  "Recompute each question yourself using the formulas given. Set ok to true only if the marked answer is mathematically correct.";
const QUALITY_CHECK =
  "Check each question: exactly one option is correct, the other options are clearly wrong, the wording is unambiguous, and it is about trigonometry only. Set ok to true only if all of these hold.";
const STEP_CHECK =
  "Check every solution step's arithmetic and every formula. Set ok to true only if all steps are correct and the final result matches the marked answer.";

function validate(q, fallbackUrl) {
  if (!q || typeof q.question !== "string" || !q.options) return null;
  if (!LETTERS.every((k) => typeof q.options[k] === "string")) return null;
  if (!LETTERS.includes(q.answer)) return null;
  return {
    question: q.question,
    options: { A: q.options.A, B: q.options.B, C: q.options.C, D: q.options.D },
    answer: q.answer,
    solution_steps: Array.isArray(q.solution_steps) ? q.solution_steps.map(String) : [],
    formulas: Array.isArray(q.formulas) ? q.formulas.map(String) : [],
    option_explanations: q.option_explanations && typeof q.option_explanations === "object" ? q.option_explanations : {},
    source_url: q.source_url || fallbackUrl,
  };
}

const byIndex = (arr, i) => (arr || []).find((x) => Number(x.i) === i);

export async function runBatch(env) {
  const progress = (await getDoc(env, "meta/progress")) || { count: 0 };
  const target = Number(env.TARGET_QUESTIONS);
  if (progress.count >= target) return { status: "done", count: progress.count };

  const topic = TOPICS[progress.count % TOPICS.length];
  const sources = await webSearch(env, `${topic} formulas examples`);
  if (sources.length === 0) return { status: "no-sources" };

  const batch = parseJsonArray(await callNemotron(env, genPrompt(topic, sources)))
    .slice(0, 3)
    .map((q) => validate(q, sources[0].url))
    .filter(Boolean);
  if (batch.length === 0) return { status: "bad-generation" };

  // Five checks. Gemini calls: 4. Nemotron calls: 1 (plus the generation call above).
  const [c1, c2, c3, c4, c5] = await Promise.all([
    callGemini(env, blindPrompt(batch)).then(parseJsonArray),
    callNemotron(env, blindPrompt(batch)).then(parseJsonArray),
    callGemini(env, reviewPrompt(KEY_CHECK, batch)).then(parseJsonArray),
    callGemini(env, reviewPrompt(QUALITY_CHECK, batch)).then(parseJsonArray),
    callGemini(env, reviewPrompt(STEP_CHECK, batch)).then(parseJsonArray),
  ]);

  const passed = batch.filter(
    (q, i) =>
      byIndex(c1, i)?.answer === q.answer &&
      byIndex(c2, i)?.answer === q.answer &&
      byIndex(c3, i)?.ok === true &&
      byIndex(c4, i)?.ok === true &&
      byIndex(c5, i)?.ok === true
  );

  const room = target - progress.count;
  const accepted = passed.slice(0, room);
  const now = new Date().toISOString();

  for (const q of accepted) {
    await setDoc(env, `questions/${crypto.randomUUID()}`, { ...q, checks_passed: 5, created_at: now });
  }
  if (accepted.length) {
    await setDoc(env, "meta/progress", { count: progress.count + accepted.length, updated_at: now });
  }

  return {
    status: "ok",
    generated: batch.length,
    accepted: accepted.length,
    count: progress.count + accepted.length,
  };
}
