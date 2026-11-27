# SimCoach AI — TrackMan Golf Coach PWA (Nothing Phone 2)

A local-first, installable Android PWA that acts as a hands-free **AI Golf Coach & Virtual Course Caddie** alongside your work TrackMan simulator — without installing anything on the work simulator PC.

## What's Included

- **1-Click TrackMan PC Window Capture (`Bay` tab — Desktop/Side Monitor)**
  - Run SimCoach AI directly in Chrome/Edge on the TrackMan PC, click **Capture TrackMan Window**, and pick TrackMan Performance Studio (or your projector monitor) for lossless digital capture — zero camera blur, zero tripod, zero projector glare.
  - Expands automatically into a 2-column bay cockpit layout on desktop monitors (`≥ 960px`) with the live animated **Ball-Flight & D-Plane Visualizer** beside the TrackMan feed.
- **Live Phone Camera + ROI Auto-Capture (`Bay` tab — Nothing Phone 2)**
  - Point your Nothing Phone (2) rear camera at the TrackMan bay screen and drag the one-time **ROI Box** over the TrackMan data tiles.
  - On-device pixel-diff watches only those tiles and auto-captures ~1.5s after a new shot settles (ignores ball-flight animation & people walking past the upper screen).
  - Keeps your screen awake (`WakeLock`) and sends a single full frame + high-res ROI crop to **Google Gemini** (`gemini-2.5-flash`) per shot.
  - Supports **Practice Range** (feel-first / technical / beginner D-plane tips + multi-shot pattern detection) and **Virtual Course** (hole/wind/elevation/lie caddie recommendations using your personal club bag).
  - **1-tap Audio Cadence**: `Smart Audio` (speaks up on misses, patterns, or new holes) → `Speak All` → `Silent Bay` (for shared bays).
  - **Voice Q&A (`Ask Coach`)**: push-to-talk microphone + text drawer.
  - **Built-in Test Screen**: realistic rendered TrackMan Range & Virtual Course screens so you can test auto-capture, ROI calibration, voice, and Gemini Vision at home before heading to the simulator bay.
- **TrackMan Importer (`Import` tab)**
  - Import TrackMan Golf app screenshots (supports Android **Share → SimCoach** once installed as a PWA) or TrackMan Performance Studio `.csv` exports.
- **History & Multi-Session Trends (`History` tab)**
  - Local IndexedDB storage of every session & shot, one-tap AI Post-Session Debriefs, and per-club carry/path/face-to-path averages vs. your stock club bag.
- **100% Private BYOK (`Coach` tab)**
  - Your Gemini API key, profile, club bag, and shot history live solely on your Nothing Phone (2).

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser to test right away (using **Test Screen** mode).

## Deploy for Your Nothing Phone (2) (Free HTTPS)

Android Chrome requires **HTTPS** for live camera access and PWA home-screen installation.

1. Build the static bundle:
   ```bash
   npm run build
   ```
2. Deploy the `dist/` folder to any free static HTTPS host:
   - **Cloudflare Pages**: drag & drop `dist/` or connect a Git repo (`npm run build`, output `dist`).
   - **Vercel**: `npx vercel --prod` (output `dist`).
   - **GitHub Pages**: publish `dist/` (the Vite config already uses `base: './'`).
3. Open the HTTPS URL in **Chrome on your Nothing Phone (2)** → tap **⋮ → Install app**.
4. Open the **Coach** tab and paste your free Google AI Studio Gemini API key, then tap **Test**.
