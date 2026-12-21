# AirLab

A 3D science lab in the browser that you control with your hands through the webcam: point at a part to inspect it, pinch to rotate, spread two pinches to zoom, open both hands to pull a model apart, and write notes in the air that stick to the part you wrote on.

It ships with four teaching models (plant cell, animal cell, human heart, human lungs) with every part labelled, plus a library of 119 catalogue entries from Sketchfab, Smithsonian and NIH that you can download and explore, and online search of Sketchfab and the Smithsonian.

Hand tracking runs on your device with MediaPipe and no video is recorded or uploaded. Downloaded models and notes are saved in the browser.

**Live site:** [airlab-iota.vercel.app](https://airlab-iota.vercel.app)

## Tech stack

- [Next.js](https://nextjs.org) 16 (App Router) with React 19. The page shell is a React component (`components/AirLab.tsx`); the lab itself is still the original JavaScript modules in `lib/airlab/`, started once on the client.
- [Three.js](https://threejs.org) 0.160 for 3D, from npm.
- [MediaPipe](https://ai.google.dev/edge/mediapipe) hand and pose tracking from npm, running in the browser. Its WASM files and models are still fetched from jsDelivr and Google Storage.
- One route handler (`app/api/download/route.ts`) plus a proxy rewrite and security headers in `next.config.ts`, hosted on [Vercel](https://vercel.com).
- Optional AI tutor through [Ollama](https://ollama.com) on the visitor's own computer.

## Run it locally

The camera needs `https://` or `localhost`.

```bash
npm install
npm run dev
```

Open http://localhost:3000. To try hand tracking from a phone on your network, use `npm run dev:https`, which serves over a self-signed certificate.

For Sketchfab downloads, put your token in `.env.local` as `SKETCHFAB_API_TOKEN=...` first (it is gitignored). Get a free token from your Sketchfab account settings.

## Deploy

Import this repo in Vercel, leave **Root Directory** as the repo root, set the framework to **Next.js**, and add the `SKETCHFAB_API_TOKEN` environment variable. Or from the command line:

```bash
vercel env add SKETCHFAB_API_TOKEN production
vercel deploy --prod
```

The server pieces:

- **`app/api/download/route.ts`** swaps a Sketchfab model id for a short-lived download link, so the token never reaches the browser.
- **`/nih/` rewrite in `next.config.ts`** proxies NIH 3D, which sends no CORS headers.
- **`/public/` rewrite** keeps the existing `/public/models/...` paths in `catalogue.json` working, since Next serves `public/` at the site root.

## Controls

Choose **Enable hands** to turn on the camera. Pointer, touch and keyboard work without it.

| Gesture | What it does |
|---|---|
| ☝️ Point at a button and hold | Press it (a ring fills around the cursor) |
| 🤏 Pinch over a button | Press it straight away |
| ☝️ Point at a part of the model and hold | Select that part |
| 🤏 Pinch and move | Rotate the model |
| 🤏 🤏 Two pinches, spread / close | Zoom in / out |
| 🖐️ 🖐️ Two open hands, spread / close | Separate / reassemble the parts |
| **Write**, then ☝️ index finger | Write a note on the selected part |
| Open your hand or curl your finger | Lift the pen |

With the mouse: drag to rotate, scroll to zoom, click to select, and drag to write after choosing **Write**.

**Swipe to go back or forward.** Sweep one open hand quickly to the left to go back to the last page (a library list or a model), and to the right to go forward again, like a web browser. Slow movements, pointing and pinching never trigger it, it is off in Write mode, and the hand swinging back after a swipe is ignored. Keyboard: `[` back, `]` forward, or Alt + Left / Right.

**Keyboard:** **1–4** models · **B** library · **/** search · **J / K** scroll the library · **E** explore · **W** write · **X** cutaway · **O** separate · **N** labels on/off · **L** pin label · **Z** undo · **R** reset view · **S** save · **A** auto-rotate · **H** hands on/off.

**Settings** (top toolbar) turn the hand and body skeletons on or off, change detection rates, reach, smoothing and graphics quality. **Sky / Passthrough** switches between the sky background and your live camera behind the models.

### A first lesson

1. Choose **Plant cell**. It opens in cutaway view, with every part labelled.
2. Point at the nucleus, or pick it from the Structures list.
3. Pinch-drag to rotate it. Spread two pinches to enlarge it.
4. Choose **Write** and write an observation next to it.
5. Choose **Explore**, then **Separate**: your note moves with the nucleus.
6. Choose **Try a challenge**. Labels hide until you find the answer.

## The model library

| Subject | Topics |
|---|---|
| Plants | Plant cells, leaves, flowers, roots |
| Human Body | Cells, organs, heart, lungs, brain, bones |
| Animals | Animal cells, anatomy, insects, marine life |
| Environment | Water cycle, volcanoes, ecosystems, rocks and fossils |
| Chemistry | Atoms, protons/electrons, molecules, crystals |
| Physics & Space | Solar system, spacecraft, electricity, mechanics |

- **Built-in models** work offline straight away.
- **Smithsonian and NIH** models download without an account.
- **Sketchfab** models need the server-side token (see above).

Downloaded models are cached in the browser and open offline afterwards. Imported models are labelled with the mesh names their author used. Limits: 60 MB per download.

## AI tutor

In the right-hand panel, choose **AI tutor**. It talks to [Ollama](https://ollama.com) running on your own computer through Ollama's official API (`http://127.0.0.1:11434`), so questions never go to a server. It lists the models you have installed (`/api/tags`); pick one, select a part of the model, then hold **Explain**, **Simpler** or **Quiz me**, or type a question. The tutor is given the part's checked AirLab label and description, so it knows what it is explaining. To set it up:

1. Install Ollama and get a small model: `ollama pull llama3.2`
2. If you use the hosted site (not `localhost`), allow it, then fully quit Ollama and open it again:
   - Windows (PowerShell): `setx OLLAMA_ORIGINS "https://airlab-iota.vercel.app"`
   - Mac: `launchctl setenv OLLAMA_ORIGINS "https://airlab-iota.vercel.app"`
3. If the browser asks to allow access to devices on your local network, choose Allow. Chrome, Edge and Firefox are the safest choice; Safari may refuse to let a website reach `localhost`.

## Part labels

Model creators name their pieces things like `hartZBrush_defualt_group_Heart_Tex_0` or `Sphere.005`. AirLab matches those names, and the material and group names around them, against a science glossary (in English, Spanish, Turkish and Russian), so the label reads "Human heart" or "Mitochondrion" with a short explanation. A model that is one solid piece gets one label for the whole model. A piece that can't be identified is listed as "Unnamed piece" instead of being given a guess, and it gets no floating label. To add or fix a label, edit `scripts/build-part-labels.mjs` and run `npm run labels`.

## How the code is organised

```
AIRLAB/
├── app/
│   ├── layout.tsx               root layout, loads the stylesheets
│   ├── page.tsx                 renders <AirLab />
│   └── api/download/route.ts    Sketchfab download link (server, keeps the token private)
├── components/AirLab.tsx        page shell; starts the lab once on the client
├── lib/airlab/                  the lab itself (plain JS modules)
│   ├── main.js                  fits the 1280 x 720 stage to the window, runs the frame loop
│   ├── models.js                the four built-in models, built in code
│   ├── scene.js                 rendering, cutaway, picking and projection
│   ├── tracking.js              camera, MediaPipe, reach box, smoothing, pointer and dwell selection
│   ├── app.js                   workspace: buttons, part labels, notes, gesture handling
│   ├── library.js, libraryui.js catalogue, online search, downloads, glTF import, library screen
│   ├── labels.js                science labels for downloaded models' parts
│   ├── tutor.js, voice.js       Ollama tutor tab, voice
│   ├── immersive.js             hand cursor, Sky / Passthrough, pose overlay, settings
│   ├── landing.js, gallery.js, featured.js, modern-ui.js, app-sky.js, clouds.js, glass-motion.js
│   └── liquid.js, pour-stream.js, tube-shape.js   test-tube liquid demo
├── styles/                      global CSS
├── public/
│   ├── catalogue.json           the 119 starter library entries (source, author, licence)
│   ├── part_labels.json         label glossary, generated by scripts/build-part-labels.mjs
│   ├── icons/, models/
├── scripts/build-part-labels.mjs   regenerates public/part_labels.json (npm run labels)
├── next.config.ts               NIH proxy rewrite and security headers
└── THIRD_PARTY_MODELS.md        credits and licences for third-party models
```

## Troubleshooting

- **Camera doesn't start:** use `localhost` or `https://`, allow camera access, and close other apps using the camera.
- **Hands not recognised well:** use even lighting, keep your whole hand in view, and don't overlap your hands.
- **Cursor can't reach an edge, or moves too fast:** change the reach in **Settings**, or `REACH_X` / `REACH_Y` in `lib/airlab/tracking.js`.
- **Model too big:** bring two pinches together, or press **R** to reset the view.
- **Sketchfab download fails:** check `SKETCHFAB_API_TOKEN` is set where the site runs.

## About the models

The four built-in models are original, simplified teaching models built in code. They are not anatomical scans. Colours, sizes and counts are illustrative: the alveoli are greatly enlarged, and the heart leaves out some structures such as the semilunar valves. In the heart and lungs, the patient's right is on the screen's left. Part descriptions were checked against OpenStax:

- [OpenStax Biology 2e — Eukaryotic Cells](https://openstax.org/books/biology-2e/pages/4-3-eukaryotic-cells)
- [OpenStax Anatomy and Physiology 2e — Heart Anatomy](https://openstax.org/books/anatomy-and-physiology-2e/pages/19-1-heart-anatomy)
- [OpenStax Anatomy and Physiology 2e — Respiratory Structures](https://openstax.org/books/anatomy-and-physiology-2e/pages/22-1-organs-and-structures-of-the-respiratory-system)

Library models keep their author, source and licence, which are shown in the app. Noncommercial and ShareAlike conditions still apply to models with those licences. See `THIRD_PARTY_MODELS.md`.

## Credits

- Hand and body tracking: [Google MediaPipe Gesture Recognizer](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer) and Pose Landmarker, loaded in the browser.
- Hand icons: [Twemoji](https://github.com/jdecked/twemoji) by Twitter, Inc. and contributors, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Model sources: [Sketchfab Download API](https://sketchfab.com/developers/download-api), [Smithsonian 3D API](https://3d-api.si.edu/api-docs/), [NIH 3D](https://3d.nih.gov).
