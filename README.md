# CineTech

CineTech is a movie review app where visitors can browse movies and read reviews. Members can post star ratings and written reviews. With an OpenAI API key, CineTech can moderate new submissions and answer questions about published reviews.

## Run locally on Windows

1. Install **Node.js 24 or newer**.
2. On GitHub, click **Code → Download ZIP** and extract the download.
3. In VS Code, select **File → Open Folder** and open the folder containing `package.json`.
4. Select **Terminal → New Terminal**. Run:

   ```powershell
   npm.cmd ci
   npm.cmd start
   ```

5. Open [http://localhost:3000](http://localhost:3000) in your browser. Keep the terminal open while using the app. Press `Ctrl+C` to stop it.

On the first run, CineTech creates a local SQLite database and loads its demo catalog and reviews. Browsing works without an API key. New reviews stay pending for manual moderation when AI is disabled.

## Enable AI features (optional)

If the server is running, stop it with `Ctrl+C`. In the folder containing `package.json`, copy `.env.example` to a new file named `.env`:

```powershell
Copy-Item .env.example .env
```

If `.env.example` is missing, create `.env` in VS Code and paste this template:

```dotenv
HOST=127.0.0.1
PORT=3000
OPENAI_API_KEY=
OPENAI_MODEL=gpt-6-luna
PUBLIC_ORIGIN=
AI_DAILY_REQUESTS=200
```

In your local `.env`, put your OpenAI API key after `OPENAI_API_KEY=`. Save the file and restart:

```powershell
npm.cmd start
```

Keep `.env` local. The repository only needs `.env.example` with the key left blank.

## Load the Titanic critic excerpts (optional)

Place `CineTech-Titanic-50-critic-excerpts.json` next to `package.json`. Start the app at least once to initialize the database, then stop it with `Ctrl+C` and run:

```powershell
node --env-file-if-exists=.env .\scripts\import-critic-reviews.js .\CineTech-Titanic-50-critic-excerpts.json
npm.cmd start
```

This replaces the synthetic demo reviews with 50 critic excerpts for *Titanic* (1997) and preserves existing non-demo reviews. Open *Titanic* in the catalog to see the excerpts.

## Run the moderation evaluation (optional)

These commands require a configured OpenAI key and make paid API calls. Run the baseline with:

```powershell
npm.cmd run evaluate -- moderation
```

To run the 70-case evaluation, place `moderation-cases.json` next to `package.json` and run:

```powershell
npm.cmd run evaluate -- moderation .\moderation-cases.json
```

Open `data/evaluation/moderation-report.html` to view the results. Each run overwrites the previous moderation report, so save a copy of the baseline report before running the second evaluation if you want to keep both.
