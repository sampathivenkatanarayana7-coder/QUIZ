import { useEffect, useState } from "react";

const LETTERS = ["A", "B", "C", "D"];

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export default function App() {
  const [status, setStatus] = useState(null);
  const [quiz, setQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/status").then(setStatus).catch(() => {});
  }, []);

  async function startQuiz() {
    setBusy(true);
    setError("");
    setResult(null);
    setAnswers({});
    try {
      setQuiz(await api("/api/quiz/new", {}));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitQuiz() {
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/quiz/submit", { quizId: quiz.quizId, answers });
      setResult(data);
      setQuiz(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const allAnswered = quiz && quiz.questions.every((q) => answers[q.id]);

  return (
    <main>
      <header className="no-print">
        <h1>AP ECET Trigonometry Practice</h1>
        {status && <p>Question bank: {status.count} of {status.target}</p>}
      </header>

      {error && <p className="error">{error}</p>}

      {!quiz && !result && (
        <button className="no-print" onClick={startQuiz} disabled={busy}>
          {busy ? "Loading..." : "Start new quiz (5 questions)"}
        </button>
      )}

      {quiz && (
        <section>
          {quiz.questions.map((q, n) => (
            <div className="card" key={q.id}>
              <p><strong>{n + 1}. {q.question}</strong></p>
              {LETTERS.map((k) => (
                <label key={k} className="option">
                  <input
                    type="radio"
                    name={q.id}
                    value={k}
                    checked={answers[q.id] === k}
                    onChange={() => setAnswers({ ...answers, [q.id]: k })}
                  />
                  {k}) {q.options[k]}
                </label>
              ))}
            </div>
          ))}
          <button className="no-print" onClick={submitQuiz} disabled={!allAnswered || busy}>
            Submit answers
          </button>
        </section>
      )}

      {result && (
        <section>
          <h2>Score: {result.score} / {result.total}</h2>
          <div className="actions no-print">
            <button onClick={() => window.print()}>Download as PDF (choose Save as PDF)</button>
            <button onClick={startQuiz} disabled={busy}>New quiz</button>
          </div>
          {result.results.map((r, n) => (
            <div className="card" key={r.id}>
              <p><strong>{n + 1}. {r.question}</strong></p>
              {LETTERS.map((k) => (
                <p key={k} className={k === r.correct_answer ? "correct" : ""}>
                  {k}) {r.options[k]}
                  {k === r.correct_answer ? "  (correct)" : ""}
                  {k === r.chosen && k !== r.correct_answer ? "  (your answer)" : ""}
                </p>
              ))}
              <h4>Formulas</h4>
              <ul>{r.formulas.map((f, i) => <li key={i}>{f}</li>)}</ul>
              <h4>Step-by-step solution</h4>
              <ol>{r.solution_steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              <h4>Why each option is right or wrong</h4>
              {LETTERS.map((k) => (
                <p key={k}><strong>{k}:</strong> {r.option_explanations?.[k] || ""}</p>
              ))}
            </div>
          ))}
        </section>
      )}
    </main>
  );
}
