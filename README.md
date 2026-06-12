# Alex Speaking Journal

A free, private, mobile-first speaking journal built with React and Vite.

## What it does

- Records audio in the browser or accepts an audio upload
- Uses the browser Web Speech API to create a live English transcript while recording
- Plays the recording back and keeps the transcript editable
- Provides editable fields for:
  - Original transcript
  - Natural American English version
  - Useful expressions
  - Error notes
  - Shadowing script
- Copies a ready-to-use coaching prompt for ChatGPT
- Saves text and original audio blobs in browser IndexedDB
- Keeps a searchable local history
- Includes a focused Review / Shadowing Mode
- Copies scripts and expressions, and exports entries as `.txt`
- Installs as a PWA from the iPhone home screen
- Caches the app shell for offline opening after the first visit

The app has no backend, API key, login, external database, or paid API usage.

## Setup

You need Node.js 20 or newer.

1. Open a terminal and enter the project directory:

   ```bash
   cd /Users/Zhuanz/Documents/Codex/2026-06-11/build-a-simple-mobile-friendly-web
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open [http://localhost:5173](http://localhost:5173).

No `.env` file or `OPENAI_API_KEY` is needed.

## How to use it

1. Click **Start recording**. Audio recording and live speech recognition begin together.
2. Click **Stop recording**. The audio becomes playable and the recognized text appears in **Original Transcript**.
3. Optionally click **Copy Prompt for ChatGPT** and paste the prompt into ChatGPT.
4. Paste or type the results into the other editable fields.
5. Click **Save Entry**.
6. Search or open saved entries from **History**.
7. Use **Review / Shadow** for a clean practice view.
8. Copy practice text or export an entry as a `.txt` file.

IndexedDB gives audio substantially more room than `localStorage`, but browser
storage still belongs to the current device and browser. Clearing site data
deletes the library.

## Browser support

- Desktop Chrome uses `SpeechRecognition` or `webkitSpeechRecognition`.
- iPhone Safari and Chrome both support audio recording when microphone
  permission is granted. Speech recognition availability varies by iOS and
  browser version.
- Browser speech recognition availability and permission behavior vary by
  browser, device, language settings, and network connection.
- If speech recognition is unavailable, audio recording, manual transcript
  editing, saving, history, search, review, and export continue to work.
- The app shows this fallback message when needed:
  `Speech recognition is not supported in this browser. You can still record audio and type the transcript manually.`

Speech recognition may require an internet connection even though this app
does not use a paid API. Recording, editing, IndexedDB storage, and review are
all handled locally in the browser.

## Install on iPhone

1. Deploy the app to Vercel using the steps below.
2. Open the Vercel URL in **Safari** on your iPhone.
3. Tap the **Share** button.
4. Tap **Add to Home Screen**, then tap **Add**.
5. Open **Alex Speaking Journal** from the new home-screen icon.

Safari is the most reliable way to add a web app to the iPhone home screen.
The deployed Vercel URL uses HTTPS, which is required for microphone and PWA
features outside `localhost`.

## Production build

```bash
npm run build
npm run preview
```

## Deploy to Vercel for free

The simplest route is Vercel's Git integration:

1. Put this project in a GitHub repository and push it to GitHub.
2. Go to [vercel.com](https://vercel.com) and create a free account.
3. In the Vercel dashboard, click **Add New...** and then **Project**.
4. Import the GitHub repository containing this app.
5. Confirm these project settings:
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
6. Do not add any environment variables. This app needs no API key.
7. Click **Deploy**.
8. Open the generated `https://...vercel.app` URL on your iPhone.

Future pushes to the connected GitHub branch will automatically create new
Vercel deployments.

## Local data and backups

Entries and audio are stored in IndexedDB in the current browser. They are not
uploaded to Vercel and do not automatically sync between your iPhone and
computer. Clearing Safari website data, deleting the PWA and its data, or
using a different browser can remove or hide the local library. Export
important entries as `.txt` and keep the original audio when you need a
separate backup.
