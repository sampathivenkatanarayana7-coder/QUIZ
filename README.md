# AP ECET Trigonometry Quiz

One Cloudflare Worker serves the React quiz site and the API. A cron job generates 3 trig MCQs per minute from SearXNG search results, checks each one five ways, and saves only questions that pass every check. Generation stops at 700 questions.

## Repository layout

Upload this so the top level of the GitHub repo looks like this:

```
README.md
.gitignore
frontend/          React site (built by the Worker's build command)
worker/            Worker: site + API + cron generator
render-searxng/    SearXNG Dockerfile (Render)
```

Never upload the Firebase JSON file or any file containing API keys.

## 1. Firebase

1. Firebase console > your project (`my-app-e14cb`) > Firestore Database > Create database > Native mode.
2. Project settings > Service accounts > Generate new private key. Keep the JSON file private. You will paste it into a Cloudflare secret.

## 2. Render (SearXNG)

1. Create an account at render.com and connect GitHub. Grant access to this repo.
2. New > Web Service > select the repo.
3. Root directory: `render-searxng`. Runtime: Docker. Instance type: Free.
4. Environment variables:
   - `SEARXNG_SECRET` = a long random string
   - `SEARXNG_PORT` = `8080`
5. Deploy, then test in a browser:
   `https://YOUR-RENDER-URL/search?q=sine+rule&format=json` should return JSON.

Put the Render URL (no trailing slash) into `SEARXNG_URL` in `worker/wrangler.toml`, then commit.

## 3. Cloudflare Worker (site + API + cron), deployed from GitHub

1. Cloudflare dashboard > Workers & Pages > Create > Import a repository > select this repo.
2. Settings:
   - Project name: `quiz` (must match `name` in `worker/wrangler.toml`)
   - Root directory: `worker`
   - Build command: `npm --prefix ../frontend install && npm --prefix ../frontend run build`
   - Deploy command: `npx wrangler deploy`
3. Click Deploy.
4. After it deploys, open the Worker > Settings > Variables and Secrets and add these as **Secret** type:
   - `NVIDIA_API_KEY`
   - `GEMINI_API_KEY`
   - `FIREBASE_SERVICE_ACCOUNT` (paste the whole JSON file as one value)
5. Deployments > redeploy the latest version so the secrets apply.

Cron triggers are set in `wrangler.toml` and start automatically after deploy. Check Settings > Triggers to confirm.

## 4. Login (Cloudflare Access)

1. Zero Trust > Access > Applications > Add an application > Self-hosted.
2. Application domain: `quiz.vns65071.workers.dev` (the Worker's address). Leave the path empty.
3. Add a policy: Action Allow, Include Emails, and your email address.
4. Test in a private window: you should see the Cloudflare login before the quiz.

The site and API both sit behind this login. The Worker also rejects any `/api` request without the login header.

## 5. Testing

- Open `https://quiz.vns65071.workers.dev`, log in, and check "Question bank: X of 700".
- Click Start. It says "no new questions" until the generator has saved some.
- Wait a few minutes and refresh. The count rises slowly, since only questions passing all five checks are saved.
- Errors appear in the Worker's Logs tab in Cloudflare. Each cron run prints a status line.

## Keys and privacy

- API keys and the Firebase JSON live only in Cloudflare secrets, never in the repo.
- Keep the repo private if you can. Also keep the Render URL private, since SearXNG has no built-in login.

## Things to verify

- Model IDs and API endpoints in `worker/src/llm.js` and `worker/wrangler.toml`. Check them against NVIDIA's and Google's current docs.
- Your Gemini and NVIDIA quotas. Free-tier limits may be lower than 15 requests per minute.
- Spot-check the first 50 questions by hand before trusting the bank.
