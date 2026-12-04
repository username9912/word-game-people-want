// scoring.js: letter values, word score, ranks for Mute Key.
export const LETTER_VALUE = {
  a: 1, e: 1, i: 1, o: 1, u: 1, l: 1, n: 1, s: 1, t: 1, r: 1,
  d: 2, g: 2, b: 3, c: 3, m: 3, p: 3, f: 4, h: 4, v: 4, w: 4, y: 4,
  k: 5, j: 8, x: 8, q: 10, z: 10,
};
export const RANKS = [
  { at: 0, name: "Beginner" },
  { at: 40, name: "Warming Up" },
  { at: 90, name: "Sharp" },
  { at: 150, name: "Wordsmith" },
  { at: 220, name: "Master" },
  { at: 300, name: "Legend" },
];
export function rankFor(score) {
  let r = RANKS[0];
  for (const x of RANKS) if (score >= x.at) r = x;
  return r.name;
}
export function nextRankAt(score) {
  for (const x of RANKS) if (score < x.at) return x.at;
  return null;
}
// silentIndex: position in word that came from the silent tile (-1 none). silent letter scores 0.
export function scoreWord(word, silentPos, streak, usesAllRack) {
  let base = 0;
  for (let i = 0; i < word.length; i++) {
    if (i === silentPos) continue;
    base += LETTER_VALUE[word[i]] || 1;
  }
  let bonus = 0;
  if (word.length >= 7) bonus += 10;
  else if (word.length >= 6) bonus += 5;
  if (usesAllRack) bonus += 15;
  const mult = streak >= 5 ? 2 : streak >= 3 ? 1.5 : 1;
  const total = Math.round((base + bonus) * mult);
  return { base, bonus, mult, total };
}
