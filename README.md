# AP ECET Trigonometry Quiz

A quiz app for diploma-level trigonometry. A background job generates 3 MCQs per minute from live web search, checks each one five ways, and stores only the questions that pass every check. The target is 700 questions, after which generation stops.

## Architecture

| Part | Where it runs | Folder |
|---|---|---|
| Quiz website (React) | Cloudflare Pages | `frontend/` |
| Quiz API and generator (JavaScript) | Cloudflare Worker (HTTP + cron every minute) | `worker/` |
| Live search (SearXNG) | Render (Docker web service) | `render-searxng/` |
| Question bank | Firebase Firestore | (no folder, created in the console) |
| Login | Cloudflare Zero Trust Access | (dashboard setting, no code) |

Note: Flask cannot run on Cloudflare Workers. Workers run JavaScript, so the backend is written in JavaScript. The frontend is React.

## 1. GitHub structure

Create a GitHub repository (for example `ecet-trig-quiz`) and push this folder so the top level looks like this:

```
ecet-trig-quiz/
  README.md
  .gitignore
  frontend/        React site (Cloudflare Pages)
  worker/          Quiz API + generator (Cloudflare Worker)
  render-searxng/  SearXNG Dockerfile (Render)
```

Commands from the folder:

```
git init
git add .
git commit -m "Initial quiz app"
git branch -M main
git remote add origin https://github.com/YOUR_USER/ecet-trig-quiz.git
git push -u origin main
```

Never commit secrets. The `.gitignore` already excludes `.dev.vars`, `.env`, and service account files.

## 2. Firebase

1. Go to the Firebase console, select your project, and open Firestore Database. Click Create database and choose Native mode.
2. Go to Project settings > Service accounts > Generate new private key. This downloads a JSON file. Keep it private.
3. You will paste the full contents of that JSON file into a Cloudflare secret in step 4. Do not commit it.

The Worker talks to Firestore through its REST API using this service account, so no Firestore security rules need to be opened for the public.

Storage: 700 questions with explanations is roughly 3 to 5 MB. This is well inside Firestore's free tier. Check current limits on Firebase's pricing page.

## 3. Cloudflare Pages (frontend)

1. Cloudflare dashboard > Workers & Pages > Create > Pages > Connect to Git. Select your repository.
2. Build settings:
   - Framework preset: Vite (or None)
   - Root directory: `frontend`
   - Build command: `npm run build`
   - Build output directory: `dist`
3. Deploy. Then open the project > Custom domains > Set up a custom domain, and enter `quiz.yourdomain.com`. Your domain must be on Cloudflare DNS.

## 4. Cloudflare Worker (backend)

Edit `worker/wrangler.toml`:
- Replace `example.com` and `quiz.example.com` with your domain and subdomain.
- Replace `FIREBASE_PROJECT_ID`, `SEARXNG_URL` (filled in after step 5), and the model names if you change them.

Add the secrets in the Cloudflare dashboard (Workers & Pages > your Worker > Settings > Variables and Secrets) or with Wrangler from the `worker` folder:

```
npx wrangler login
npx wrangler secret put NVIDIA_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT    (paste the full JSON file as one value)
```

Deploy:

```
cd worker
npm install
npx wrangler deploy
```

The deployment creates the route `quiz.yourdomain.com/api/*` and the cron trigger that runs every minute. The `workers_dev = false` setting stops the Worker from being reachable at a public `*.workers.dev` address, which matters for login protection (step 6).

Local testing (optional): put the same keys in `worker/.dev.vars` (one `KEY=value` per line) and run `npx wrangler dev`. Run the frontend with `npm run dev` in `frontend/`; it proxies `/api` to the Worker.

## 5. Render (SearXNG)

1. Create an account at render.com and connect your GitHub.
2. New > Web Service > connect `ecet-trig-quiz`.
3. Settings:
   - Root directory: `render-searxng`
   - Runtime: Docker
   - Instance type: Free (or a paid instance to avoid sleeping)
4. Environment variables:
   - `SEARXNG_SECRET` = a long random string (generate one, for example with `openssl rand -hex 32`)
   - `SEARXNG_PORT` = `8080`
5. Deploy. Render gives you a URL like `https://searxng-xxxx.onrender.com`.
6. Test in a browser or terminal:
   `https://searxng-xxxx.onrender.com/search?q=sine+rule&format=json`
   You should see JSON. If you get an error about the format, check that `render-searxng/settings.yml` includes `json` under `formats`.

Keep-alive: the Worker pings the Render URL every 10 minutes, so the free instance rarely sleeps. Render's free tier can change its terms, so check its limits if the quiz depends on it.

## 6. Connecting Cloudflare to Render

There is no direct link between them. The Worker calls Render over HTTPS:
1. Copy the Render URL (no trailing slash) into `SEARXNG_URL` in `worker/wrangler.toml`, then run `npx wrangler deploy` again.
2. The Worker runs `GET {SEARXNG_URL}/search?q=...&format=json` for each batch and uses the results as the source text.
3. Every 10 minutes the cron job sends a ping to `{SEARXNG_URL}/`.

Limitation: SearXNG has no built-in token check, so the Render URL is not private. Anyone who finds it can use it for searches. The risk is quota abuse only, since no user data is stored there. Keep the URL unshared, and watch Render's usage.

## 7. Zero Trust login (Cloudflare Access)

No code is needed. In the Cloudflare dashboard:

1. Zero Trust > Access > Applications > Add an application > Self-hosted.
2. Application domain: `quiz.yourdomain.com`. Leave the path empty so it covers the whole hostname, including `/api/*`.
3. Add a policy: Action Allow, Include: Emails, and list your email address. Save.
4. Open the site in a private window. You should see the Cloudflare login page before the quiz.

The Worker reads the signed-in email from the `Cf-Access-Authenticated-User-Email` header that Access adds. Requests without it are rejected with 401. Because `workers_dev` is off, that header cannot be faked from outside.

Cron jobs run inside Cloudflare, not through the website, so Access does not block them.

## 8. How generation works

Every minute the cron job runs `runBatch`:

1. Reads the progress counter. If 700 questions exist, it stops.
2. Picks a trig topic from the list in `worker/src/pipeline.js`, and searches SearXNG for it.
3. Asks Nemotron (NVIDIA API, reasoning on) to write 3 MCQs from the search snippets, in JSON.
4. Runs five checks on all 3 questions:
   - C1: Gemini solves each question without the answer key
   - C2: Nemotron solves each question without the answer key
   - C3: Gemini confirms the marked answer is correct
   - C4: Gemini checks that exactly one option is correct and the wording is clear
   - C5: Gemini checks each solution step's arithmetic
5. Saves a question only if all five checks pass. The counter goes up by the number accepted.

Gemini gets 4 calls per run and Nemotron gets 2. These fit a 15 requests-per-minute limit, but confirm your actual limits in AI Studio. Free-tier quotas can be much lower, and calls will fail with 429 errors if you exceed them.

Edit the `TOPICS` list in `pipeline.js` to match your syllabus. Change `TARGET_QUESTIONS` in `wrangler.toml` to change the stop point.

## 9. Using the quiz

Students open `quiz.yourdomain.com`, log in, and click Start. Each quiz gives 5 questions the user has not seen before. After submitting, they see the score, correct answers, formulas, step-by-step solutions, and why each option is right or wrong. "Download as PDF" uses the browser's Print dialog, so choose Save as PDF.

Check progress at `https://quiz.yourdomain.com/api/status` (after logging in).

## Things to verify before going live

- Model IDs and endpoints in `worker/src/llm.js` and `wrangler.toml`. Confirm them in NVIDIA's and Google's current docs.
- How NVIDIA's API turns reasoning on or off. The code sends `chat_template_kwargs: { enable_thinking: true }`.
- Your real request limits and billing setup.
- Cloudflare dashboard labels. These can change, so follow the current wording.
- Quality: spot-check a sample of questions by hand, especially the first 50.
