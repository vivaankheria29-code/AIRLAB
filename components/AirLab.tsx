"use client";

import { useEffect, useState } from "react";

// The page shell. Its element ids are the contract with lib/airlab/*: the lab
// finds these nodes by id and drives them directly, as the static site did.
// React renders this markup once and leaves it alone after that.

type Startup = { state: "loading" | "ready" | "failed"; message: string };

export default function AirLab() {
  const [startup, setStartup] = useState<Startup>({ state: "loading", message: "Loading the 3D lab…" });

  useEffect(() => {
    let settled = false;
    const slow = setTimeout(() => {
      if (!settled) setStartup({ state: "failed", message: "Still loading. Check your connection or try again." });
    }, 12000);
    // Imported here so three.js, MediaPipe and the camera code never run on the server.
    import("@/lib/airlab/main.js")
      .then(({ bootAirLab }) => bootAirLab())
      .then(() => {
        settled = true;
        setStartup({ state: "ready", message: "" });
      })
      .catch((error: unknown) => {
        settled = true;
        console.error(error);
        const text = error instanceof Error && /WebGL/.test(error.message)
          ? error.message
          : "The 3D lab could not start. Check your connection and reload.";
        setStartup({ state: "failed", message: text });
      })
      .finally(() => clearTimeout(slow));
    return () => clearTimeout(slow);
  }, []);

  return (
    <>
      <div id="spatial-hand-cursor" className="inactive" aria-hidden="true">
        <svg viewBox="0 0 40 44">
          <path d="M14 25V7c0-5 7-5 7 0v13-6c0-4 6-4 6 0v7-4c0-4 6-4 6 0v7-2c0-4 6-4 6 0v9c0 9-5 13-13 13-7 0-11-4-14-9l-7-10c-3-4 2-8 5-5l4 5Z" />
        </svg>
        <span>Enable hands</span>
      </div>
      <div id="stage">
        <canvas id="gl" />
        <canvas id="overlay" />

        <header>
          <h1>AIRLAB</h1>
          <span className="tag">SCIENCE, WITH YOUR HANDS</span>
          <span id="mode" className="corner">01 / EXPLORE</span>
          <span className="corner second">REAL 3D  /  LOCAL CAMERA</span>
          <span id="ws-title" />
          <span id="ws-hint">B: library  /  N: labels  /  wheel over structures: scroll</span>
        </header>

        <section className="panel left">
          <h3>STRUCTURES</h3>
        </section>
        <section className="panel right">
          <h3>PART INSPECTOR</h3>
          <div id="inspector" />
          {/* AI tutor: talks only to Ollama on this computer (http://127.0.0.1:11434). */}
          <div id="tutor" hidden>
            <div className="tutor-model">
              <i id="tutor-dot" />
              <select id="tutor-select" title="Ollama model on this computer" disabled>
                <option>Ollama not connected</option>
              </select>
              <button id="tutor-speak" type="button" className="tutor-icon" aria-pressed="true" aria-label="Read answers aloud" title="Read answers aloud" hidden>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
                  <path className="wave" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
                  <path className="mute" d="M16 9.5l5 5M21 9.5l-5 5" />
                </svg>
              </button>
            </div>
            <p id="tutor-about" />
            <div id="tutor-log" />
            <form id="tutor-form" autoComplete="off">
              <input id="tutor-input" maxLength={300} placeholder="Type or tap the mic..." enterKeyHint="send" />
              <button id="tutor-mic" type="button" className="tutor-icon" aria-pressed="false" aria-label="Ask by voice" title="Ask by voice" hidden>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
                </svg>
              </button>
              <button type="submit">Send</button>
            </form>
          </div>
        </section>

        <div id="model-name" className="model-name" />
        <div id="subtitle" className="subtitle" />
        <div id="attribution" hidden />
        <div id="disclaimer" className="disclaimer">SIMPLIFIED TEACHING MODEL / NOT TO SCALE</div>
        <div id="challenge" hidden />
        <div id="buttons" />

        <footer>
          <p id="message" />
          <div id="legend" />
          <p id="status" />
        </footer>

        <section id="library" hidden>
          <h1>AIRLAB</h1>
          <span className="tag">SCIENCE MODEL LIBRARY</span>
          <span className="subjects">SUBJECTS</span>
          <div id="lib-detail" />
          <div id="lib-buttons" />
          <input id="lib-search" type="search" maxLength={100} placeholder="Type a topic, then press Enter" hidden />
          <p id="lib-count" />
          <p id="lib-message" />
          <div className="lib-hints">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/point.png" alt="" style={{ left: 26 }} />
            <span style={{ left: 54 }}>Point + hold: choose</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/pinch.png" alt="" style={{ left: 259 }} />
            <span style={{ left: 287 }}>Drag list: scroll</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/palm.png" alt="" style={{ left: 395 }} />
            <span style={{ left: 423 }}>Swipe: back / forward</span>
            <span className="muted" style={{ left: 565 }}>Mouse wheel: scroll  /  B: library  /  /: search</span>
          </div>
        </section>

        <div id="camera" hidden aria-hidden="true" />
        <video id="video" playsInline muted />

        <canvas id="cursor" />
      </div>
      <noscript>AirLab needs JavaScript and WebGL.</noscript>
      {startup.state !== "ready" && (
        <div
          id="startup"
          role="status"
          style={{
            position: "fixed",
            inset: 0,
            display: "grid",
            placeContent: "center",
            textAlign: "center",
            background: "#145783",
            color: "white",
            zIndex: 310,
            padding: 24,
          }}
        >
          <strong style={{ font: "900 42px Arial" }}>AIRLAB</strong>
          <p>{startup.message}</p>
          <button
            type="button"
            hidden={startup.state !== "failed"}
            onClick={() => location.reload()}
            style={{ font: "inherit", padding: 12, borderRadius: 24, border: "none", cursor: "pointer" }}
          >
            Retry
          </button>
        </div>
      )}
    </>
  );
}
