// main.js: Mute Key game loop. One silent rack letter is a wildcard that scores 0 and moves after each banked word.
import { WORDS, WORD_SET } from "./wordlist.js";
import { LETTER_VALUE, rankFor, nextRankAt, scoreWord } from "./scoring.js";
import { makeRng, shuffle } from "./rng.js";

const RACK_POOLS = [
  "aeinrst", "aeilnop", "aeirstu", "aeilnrs", "aeioprt", "aeinors", "aeilrst",
  "aeimnrt", "aeilnpt", "aeinost", "aeilors", "aeimprs", "aeinrty", "aeilnst",
];
const GAME_SECONDS = 90;

const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed") || 1) || 1;
const shot = params.get("shot") || "";
let rng = makeRng(seed);

const state = {
  rack: [], silentIdx: 0, current: [], silentPosInWord: -1,
  score: 0, streak: 0, bestStreak: 0, found: [], foundSet: new Set(),
  timeLeft: GAME_SECONDS, running: false, paused: false, over: false,
  hintsUsed: 0, attempts: 0, correct: 0, bestWord: "", bestWordScore: 0,
  hintWord: "",
};

const el = (id) => document.getElementById(id);
const els = {
  score: el("hud-score"), time: el("hud-time"), streak: el("hud-streak"), words: el("hud-words"), rank: el("hud-rank"),
  fill: el("timerfill"), tray: el("tray"), feedback: el("feedback"), rack: el("rack"), silentLetter: el("silent-letter"),
  found: el("found"), foundCount: el("found-count"), bestWord: el("best-word"), dictCount: el("dict-count"),
  overlay: el("overlay"), overlayStats: el("overlay-stats"), overlayTitle: el("overlay-title"), pauseNote: el("pause-note"),
  btnHint: el("btn-hint"), btnPause: el("btn-pause"),
};

function newRack() {
  const pool = RACK_POOLS[Math.floor(rng() * RACK_POOLS.length)];
  state.rack = shuffle(rng, pool.split(""));
  state.silentIdx = Math.floor(rng() * state.rack.length);
}

function moveSilent() {
  if (state.rack.length < 2) return;
  let n = state.silentIdx;
  while (n === state.silentIdx) n = Math.floor(rng() * state.rack.length);
  state.silentIdx = n;
}

function rackLetters() { return new Set(state.rack); }

// Validate current word. Silent tile may cover exactly one letter not in rack (or any letter, scoring 0).
function validate(word) {
  if (word.length < 4) return { ok: false, reason: "Too short. Words need 4+ letters." };
  if (state.foundSet.has(word)) return { ok: false, reason: "Already found. Try a new word." };
  if (!WORD_SET.has(word)) return { ok: false, reason: "Not in the dictionary. Check the spelling." };
  const rack = rackLetters();
  let silentPos = -1; let silentUsed = 0;
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (rack.has(ch)) continue;
    silentUsed++; silentPos = i;
    if (silentUsed > 1) return { ok: false, reason: "Only the one silent tile can stand in. Other letters must be in the rack." };
  }
  // If player explicitly marked a silent position, honor it for scoring.
  if (state.silentPosInWord >= 0 && state.silentPosInWord < word.length) silentPos = state.silentPosInWord;
  else if (silentUsed === 0) silentPos = -1;
  return { ok: true, silentPos };
}

function usesAllRack(word, silentPos) {
  const need = new Set(state.rack);
  const have = new Set();
  for (let i = 0; i < word.length; i++) {
    if (i === silentPos) have.add(state.rack[state.silentIdx]);
    else have.add(word[i]);
  }
  for (const c of need) if (!have.has(c)) return false;
  return true;
}

function setFeedback(text, cls) {
  els.feedback.textContent = text;
  els.feedback.className = cls || "";
}

function render() {
  els.score.textContent = String(state.score);
  els.time.textContent = String(Math.max(0, Math.ceil(state.timeLeft)));
  els.time.className = "stat-value" + (state.timeLeft <= 10 && state.running ? " low" : "");
  els.streak.textContent = "x" + state.streak;
  els.words.textContent = String(state.found.length);
  els.rank.textContent = rankFor(state.score);
  els.fill.style.width = Math.max(0, (state.timeLeft / GAME_SECONDS) * 100) + "%";
  els.silentLetter.textContent = (state.rack[state.silentIdx] || "?").toUpperCase() + " (any letter, 0 pts)";
  els.dictCount.textContent = WORDS.length.toLocaleString("en-US");
  // tray
  els.tray.innerHTML = "";
  if (state.current.length === 0) {
    const d = document.createElement("span"); d.className = "tray-empty";
    d.textContent = "Type a word..."; els.tray.appendChild(d);
  } else {
    state.current.forEach((ch, i) => {
      const d = document.createElement("div");
      d.className = "tray-tile" + (i === state.silentPosInWord ? " silent-used" : "");
      d.innerHTML = ch.toUpperCase() + '<span class="val">' + (i === state.silentPosInWord ? "0" : (LETTER_VALUE[ch] || 1)) + "</span>";
      els.tray.appendChild(d);
    });
  }
  // rack
  els.rack.innerHTML = "";
  state.rack.forEach((ch, i) => {
    const b = document.createElement("button");
    b.className = "rack-tile" + (i === state.silentIdx ? " silent" : "") + (state.hintWord && state.hintWord.includes(ch) ? " hint-glow" : "");
    b.setAttribute("aria-label", "rack letter " + ch.toUpperCase() + (i === state.silentIdx ? ", silent wildcard" : ""));
    b.innerHTML = (i === state.silentIdx ? '<span class="mute-tag">MUTE</span>' : "") + ch.toUpperCase() + '<span class="val">' + (i === state.silentIdx ? "0" : (LETTER_VALUE[ch] || 1)) + "</span>";
    b.addEventListener("click", () => onRackTap(i));
    els.rack.appendChild(b);
  });
  // found
  els.found.innerHTML = "";
  for (const f of state.found) {
    const li = document.createElement("li");
    li.innerHTML = f.word.toUpperCase() + " <b>+" + f.points + "</b>";
    els.found.appendChild(li);
  }
  els.foundCount.textContent = "(" + state.found.length + ")";
  els.bestWord.textContent = state.bestWord ? state.bestWord.toUpperCase() + " (+" + state.bestWordScore + ")" : "none yet";
  els.btnHint.textContent = "Hint (-10) " + (3 - state.hintsUsed) + " left";
  els.btnHint.disabled = state.hintsUsed >= 3 || !state.running;
  els.btnPause.textContent = state.paused ? "Resume" : "Pause";
  els.pauseNote.hidden = !state.paused;
  els.overlay.hidden = !state.over;
}

function addLetter(ch) {
  if (!state.running || state.paused || state.over) return;
  if (state.current.length >= 12) return;
  state.current.push(ch.toLowerCase());
  state.hintWord = "";
  render();
}

function onRackTap(i) {
  if (!state.running || state.paused || state.over) return;
  if (i === state.silentIdx) {
    // Mark next typed letter as silent: set flag by reserving position.
    state.silentPosInWord = state.current.length;
    setFeedback("Silent tile armed: the next letter you type can be anything and scores 0.", "");
    render(); return;
  }
  addLetter(state.rack[i]);
}

function bankWord() {
  if (!state.running || state.paused || state.over) return;
  const word = state.current.join("");
  state.attempts++;
  const v = validate(word);
  if (!v.ok) {
    state.streak = 0;
    setFeedback(v.reason, "bad");
    els.tray.classList.remove("shake"); void els.tray.offsetWidth; els.tray.classList.add("shake");
    render(); return;
  }
  state.correct++;
  state.streak++;
  state.bestStreak = Math.max(state.bestStreak, state.streak);
  const full = usesAllRack(word, v.silentPos);
  const sc = scoreWord(word, v.silentPos, state.streak, full);
  state.score += sc.total;
  state.found.push({ word, points: sc.total });
  state.foundSet.add(word);
  if (sc.total > state.bestWordScore) { state.bestWordScore = sc.total; state.bestWord = word; }
  const parts = ["+" + sc.total + " pts"];
  if (sc.bonus) parts.push("bonus +" + sc.bonus);
  if (sc.mult > 1) parts.push("streak x" + sc.mult);
  if (full) parts.push("FULL RACK");
  if (v.silentPos >= 0) parts.push("silent letter scored 0");
  setFeedback(word.toUpperCase() + " banked. " + parts.join(", ") + ". Silent tile moved.", "good");
  state.current = []; state.silentPosInWord = -1; state.hintWord = "";
  moveSilent();
  els.tray.classList.remove("pop"); void els.tray.offsetWidth; els.tray.classList.add("pop");
  render();
}

function doHint() {
  if (!state.running || state.paused || state.over || state.hintsUsed >= 3) return;
  const rack = rackLetters();
  const silent = state.rack[state.silentIdx];
  let best = "";
  for (const w of WORDS) {
    if (w.length < 4 || state.foundSet.has(w)) continue;
    let outside = 0;
    for (const c of w) if (!rack.has(c)) outside++;
    if (outside <= 1 && w.length > best.length) best = w;
    if (best.length >= 8) break;
  }
  if (!best) { setFeedback("No hint available for this rack. Try Shuffle or Restart for a new rack.", "bad"); return; }
  state.hintsUsed++;
  state.score = Math.max(0, state.score - 10);
  state.hintWord = best;
  setFeedback("Hint: try a " + best.length + " letter word starting with " + best[0].toUpperCase() + ". (-10 pts)", "");
  render();
}

function endGame() {
  state.over = true; state.running = false;
  const acc = state.attempts ? Math.round((state.correct / state.attempts) * 100) : 0;
  const nxt = nextRankAt(state.score);
  els.overlayTitle.textContent = "Time up: " + rankFor(state.score);
  els.overlayStats.innerHTML =
    "Final score <b>" + state.score + "</b><br>" +
    "Words found <b>" + state.found.length + "</b> &nbsp; Best streak <b>x" + state.bestStreak + "</b><br>" +
    "Best word <b>" + (state.bestWord ? state.bestWord.toUpperCase() : "none") + "</b> &nbsp; Accuracy <b>" + acc + "%</b><br>" +
    (nxt ? "Next rank at " + nxt + " pts. " : "Top rank reached. ") + "Silent tile moved " + state.correct + " times.";
  render();
}

function startGame() {
  rng = makeRng(seed + Math.floor(Math.random() * 0) + state.found.length * 0 + (shot ? 0 : Date.now() % 100000));
  if (shot) rng = makeRng(seed);
  state.score = 0; state.streak = 0; state.bestStreak = 0; state.found = []; state.foundSet = new Set();
  state.timeLeft = GAME_SECONDS; state.running = true; state.paused = false; state.over = false;
  state.hintsUsed = 0; state.attempts = 0; state.correct = 0; state.bestWord = ""; state.bestWordScore = 0;
  state.current = []; state.silentPosInWord = -1; state.hintWord = "";
  newRack();
  setFeedback("Build a word of 4+ letters from the rack. The slashed tile is silent.", "");
  render();
}

let lastTick = performance.now();
function tick(now) {
  const dt = (now - lastTick) / 1000; lastTick = now;
  if (state.running && !state.paused && !state.over && !shot) {
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) { state.timeLeft = 0; endGame(); }
    render();
  }
  requestAnimationFrame(tick);
}

function bankForShot(word, silentPos) {
  state.current = word.split("");
  state.silentPosInWord = silentPos;
  bankWord();
}

function setupShot() {
  startGame();
  if (shot === "play" || shot === "feedback") {
    // Deterministic mid-game: fixed rack, two banked words, third word in progress.
    state.rack = "aeinrst".split("");
    state.silentIdx = 6; // T silent
    bankForShot("strain", -1);
    bankForShot("retains", -1);
    bankForShot("artist", -1);
    bankForShot("trains", -1);
    state.timeLeft = 47;
    state.current = "trai".split(""); state.silentPosInWord = 3;
    setFeedback(shot === "feedback" ? "RETAINS banked. +22 pts, bonus +10, streak x1.5. Silent tile moved." : "Build a word of 4+ letters. Silent tile is armed on the last letter (scores 0).", shot === "feedback" ? "good" : "");
    render();
  } else if (shot === "help") {
    state.rack = "aeinrst".split(""); state.silentIdx = 2; state.timeLeft = 90;
    setFeedback("How to play is on the right. The slashed tile can be any letter and scores 0.", "");
    render();
    document.getElementById("howto").scrollIntoView();
  } else if (shot === "end") {
    state.rack = "aeinrst".split(""); state.silentIdx = 6;
    bankForShot("strain", -1); bankForShot("retains", -1); bankForShot("artist", -1); bankForShot("trains", -1);
    state.timeLeft = 0; state.attempts = 6;
    endGame();
  } else if (shot === "start") {
    render();
  }
}

el("btn-enter").addEventListener("click", bankWord);
el("btn-delete").addEventListener("click", () => { state.current.pop(); if (state.silentPosInWord >= state.current.length) state.silentPosInWord = -1; render(); });
el("btn-clear").addEventListener("click", () => { state.current = []; state.silentPosInWord = -1; render(); });
el("btn-shuffle").addEventListener("click", () => { const s = state.rack[state.silentIdx]; state.rack = shuffle(rng, state.rack); state.silentIdx = state.rack.indexOf(s); render(); });
el("btn-hint").addEventListener("click", doHint);
el("btn-pause").addEventListener("click", () => { if (state.running) { state.paused = !state.paused; render(); } });
el("btn-restart").addEventListener("click", startGame);
el("btn-again").addEventListener("click", startGame);

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { bankWord(); return; }
  if (e.key === "Backspace") { e.preventDefault(); state.current.pop(); if (state.silentPosInWord >= state.current.length) state.silentPosInWord = -1; render(); return; }
  if (e.key === "Escape") { state.current = []; state.silentPosInWord = -1; render(); return; }
  if (e.key.toLowerCase() === "h") { doHint(); return; }
  if (e.key.toLowerCase() === "p") { if (state.running) { state.paused = !state.paused; render(); } return; }
  if (e.key.toLowerCase() === "r" && state.over) { startGame(); return; }
  if (/^[a-zA-Z]$/.test(e.key)) addLetter(e.key);
});

// Test hooks for automated playtest.
window.render_game_to_text = () => JSON.stringify({
  mode: state.over ? "over" : state.paused ? "paused" : "playing",
  score: state.score, timeLeft: Math.round(state.timeLeft), streak: state.streak,
  rack: state.rack.join(""), silent: state.rack[state.silentIdx],
  current: state.current.join(""), found: state.found.map((f) => f.word),
  rank: rankFor(state.score), hintsUsed: state.hintsUsed, dict: WORDS.length,
});
window.advanceTime = (ms) => { if (state.running && !state.paused) { state.timeLeft -= ms / 1000; if (state.timeLeft <= 0) { state.timeLeft = 0; endGame(); } render(); } };
window.__muteKey = { state, bankWord, addLetter, startGame, doHint };

if (shot) setupShot(); else startGame();
requestAnimationFrame(tick);
