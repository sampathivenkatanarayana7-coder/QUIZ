import { getDoc, setDoc, listDocs } from "./firestore.js";

const userKey = (email) => email.toLowerCase().replace(/[^a-z0-9@._-]/g, "_");

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export async function newQuiz(env, email) {
  const user = (await getDoc(env, `users/${userKey(email)}`)) || { seen: [] };
  const seen = new Set(user.seen || []);
  const questions = await listDocs(env, "questions");
  const unseen = questions.filter((q) => !seen.has(q.id));
  if (unseen.length === 0) return { error: "no_new_questions", status: 409 };

  const picked = shuffle(unseen).slice(0, 5);
  const quizId = crypto.randomUUID();
  await setDoc(env, `quizzes/${quizId}`, {
    email,
    questionIds: picked.map((q) => q.id),
    submitted: false,
    created_at: new Date().toISOString(),
  });
  await setDoc(env, `users/${userKey(email)}`, { seen: [...seen, ...picked.map((q) => q.id)] });

  return {
    quizId,
    questions: picked.map((q) => ({ id: q.id, question: q.question, options: q.options })),
  };
}

export async function submitQuiz(env, email, quizId, answers) {
  const quiz = quizId ? await getDoc(env, `quizzes/${quizId}`) : null;
  if (!quiz || quiz.email !== email) return { error: "not_found", status: 404 };
  if (quiz.submitted) return { error: "already_submitted", status: 409 };

  let score = 0;
  const results = [];
  for (const qid of quiz.questionIds) {
    const q = await getDoc(env, `questions/${qid}`);
    if (!q) continue;
    const chosen = answers[qid] ?? null;
    const correct = chosen === q.answer;
    if (correct) score++;
    results.push({
      id: qid,
      question: q.question,
      options: q.options,
      chosen,
      correct_answer: q.answer,
      correct,
      formulas: q.formulas || [],
      solution_steps: q.solution_steps || [],
      option_explanations: q.option_explanations || {},
    });
  }

  await setDoc(env, `quizzes/${quizId}`, {
    email,
    questionIds: quiz.questionIds,
    submitted: true,
    created_at: quiz.created_at,
  });

  return { score, total: results.length, results };
}
