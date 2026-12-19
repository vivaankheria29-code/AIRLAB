# AIRLAB immersive website

The web application now includes the sky landing page, a live science gallery, redesigned model tools, a persistent hand cursor, optional hand/body overlays and shared-stream Sky/Passthrough mode.

Published site: https://airlab-science-gallery.vivaankheria.chatgpt.site

Run locally using the Vercel CLI as described in the repository README. Camera access requires HTTPS or localhost and starts only after an explicit Enable hands action. Hand and pose inference use MediaPipe on the device; footage is not recorded or uploaded. Pose tracking is optional and disabled until enabled in Settings. Pointer, touch and keyboard remain accessible fallbacks.

Sketchfab downloads need the server-side SKETCHFAB_API_TOKEN; it must never be placed in browser code. NIH downloads use the existing /nih proxy. The optional AI tutor still connects to Ollama on the visitor's own computer. Notes and downloaded models stay in each browser's local storage/cache.

Validation performed: browser checks for gesture navigation, selection safety during grabs, mirrored/cropped coordinates, shared-stream mode changes, pose on/off, camera cleanup, permission denial, gesture text entry, search, notes and workspace transitions. Real MediaPipe hand and pose tasks initialized successfully with a simulated camera. Live human tracking accuracy has not been verified.
