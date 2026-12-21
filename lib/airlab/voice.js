// Voice for the AI tutor: speech-to-text for questions, text-to-speech for answers.
// Both use the browser's built-in Web Speech API. Recognition asks for on-device processing
// where the browser offers it; otherwise the browser's own speech service is used.

const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
const SILENCE_MS = 1500;   // stop after this long without new words
const NO_SPEECH_MS = 8000; // give up if nothing is said at all
const MAX_MS = 30000;      // hard cap on one question

const lang = () => navigator.language || 'en-US';

/** Listens for one spoken question. Ends by itself after a pause, or when stop() is called. */
export class Listener {
  static get supported() { return !!Recognition; }

  constructor({ onState, onText, onDone, onError }) {
    Object.assign(this, { onState, onText, onDone, onError });
    this.rec = null; this.text = ''; this.timers = [];
  }

  get listening() { return !!this.rec; }

  async start() {
    if (!Recognition || this.rec) return;
    const rec = new Recognition();
    rec.lang = lang(); rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
    await preferOnDevice(rec);
    this.rec = rec; this.text = ''; this.cancelled = false;
    rec.onresult = e => {
      this.text = [...e.results].map(r => r[0].transcript).join('').replace(/\s+/g, ' ').trim();
      this.onText(this.text);
      this.arm(SILENCE_MS);
    };
    rec.onerror = e => {
      if (e.error === 'aborted' || e.error === 'no-speech') return;
      this.failed = e.error; this.onError(e.error);
    };
    rec.onend = () => {
      this.clear(); this.rec = null; this.onState(false);
      if (!this.cancelled && !this.failed) this.onDone(this.text);
      this.failed = null;
    };
    try { rec.start(); } catch (err) { this.rec = null; this.onError('start'); return; }
    this.onState(true);
    this.arm(NO_SPEECH_MS);
    this.timers.push(setTimeout(() => this.stop(), MAX_MS));
  }

  /** Finish now and send what was heard. */
  stop() { this.clear(); this.rec?.stop(); }
  /** Stop without sending. */
  cancel() { this.cancelled = true; this.clear(); this.rec?.abort(); }

  arm(ms) { clearTimeout(this.silence); this.silence = setTimeout(() => this.stop(), ms); }
  clear() { clearTimeout(this.silence); for (const t of this.timers) clearTimeout(t); this.timers = []; }
}

/** Use on-device recognition when the browser has (or can install) the language pack. */
async function preferOnDevice(rec) {
  if (!('processLocally' in rec) || !Recognition.available) return;
  try {
    const options = { langs: [rec.lang], processLocally: true };
    let status = await Recognition.available(options);
    if (status === 'downloadable' && Recognition.install) status = (await Recognition.install(options)) ? 'available' : status;
    if (status === 'available') rec.processLocally = true;
  } catch { /* fall back to the browser's default recogniser */ }
}

const SPEAK_KEY = 'airlab-tutor-speak';
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;

// macOS ships joke and robotic voices under English; never read answers with them.
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Ralph|Fred|Kathy|Princess|Deranged|Hysterical|Grandma|Grandpa|Rocko|Shelley|Flo|Eddy|Reed|Sandy)\b/i;
const HIGH_QUALITY = /\b(Natural|Neural|Premium|Enhanced|Online)\b/i;
// Clear voices that most systems have, best first.
const PREFERRED = ['Google US English', 'Google UK English Female', 'Microsoft Aria', 'Microsoft Jenny', 'Microsoft Zira', 'Ava', 'Samantha', 'Allison', 'Zoe', 'Serena', 'Karen', 'Moira', 'Daniel', 'Tessa', 'Rishi', 'Google UK English Male'];

/** Reads tutor answers aloud, a sentence at a time while they stream in. */
export class Speaker {
  static get supported() { return !!synth; }

  constructor(onState) {
    this.onState = onState; this.spoken = 0; this.queue = 0; this.gen = 0; this.voice = null;
    this.enabled = localStorage.getItem(SPEAK_KEY) !== 'off';
    if (synth) { this.pickVoice(); synth.addEventListener?.('voiceschanged', () => this.pickVoice()); }
  }

  get speaking() { return this.queue > 0; }

  setEnabled(on) { this.enabled = on; localStorage.setItem(SPEAK_KEY, on ? 'on' : 'off'); if (!on) this.stop(); }

  pickVoice() {
    const voices = synth.getVoices().filter(v => /^en\b/i.test(v.lang) && !NOVELTY.test(v.name));
    const region = lang().toLowerCase();
    const score = v => {
      const name = v.name;
      let s = 0;
      if (HIGH_QUALITY.test(name)) s += 100;           // neural / premium voices (Edge, macOS, Windows)
      const i = PREFERRED.findIndex(p => name.startsWith(p));
      if (i >= 0) s += 60 - i;                         // known clear, natural voices
      if (v.lang.toLowerCase() === region) s += 3;     // the student's own accent breaks ties
      if (v.default) s += 1;
      return s;
    };
    this.voice = voices.sort((a, b) => score(b) - score(a))[0] || null;
  }

  /** A new answer is starting. */
  begin() { this.stop(); this.spoken = 0; }

  /** The answer so far: speak any sentences that are now complete. */
  feed(text) {
    if (!this.enabled || !synth) return;
    const rest = text.slice(this.spoken), m = rest.match(/^[\s\S]*[.!?:;](?=\s)/);
    if (!m) return;
    this.say(m[0]); this.spoken += m[0].length;
  }

  /** The whole answer: speak what is left. */
  end(text) { if (this.enabled && synth) this.say(text.slice(this.spoken)); this.spoken = text.length; }

  say(text) {
    text = text.replace(/\s+/g, ' ').trim(); if (!text) return;
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) { u.voice = this.voice; u.lang = this.voice.lang; } else u.lang = lang();
    u.rate = 0.95; u.pitch = 1;
    const gen = this.gen, done = () => { if (gen !== this.gen) return; this.queue = Math.max(0, this.queue - 1); if (!this.queue) this.onState(false); };
    u.onend = done; u.onerror = done;
    this.queue++; this.onState(true);
    synth.speak(u);
  }

  stop() { if (!synth) return; this.gen++; this.queue = 0; synth.cancel(); this.onState(false); }
}
