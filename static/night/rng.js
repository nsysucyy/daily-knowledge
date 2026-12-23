// 可重播的亂數：同一個種子 + 同一條「流」，抽出來的順序永遠一樣。
// 分流的用意：多問一次天氣，不會讓後面的地震時間整個位移。

export function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

export function makeR(seed) { return { seed: String(seed), n: Object.create(null) }; }

// 0 <= u < 1
export function draw(r, stream = "d") {
  const i = (r.n[stream] = (r.n[stream] || 0) + 1);
  let h = hash32(`${r.seed}/${stream}/${i}`);
  // 多轉一圈，避免相鄰種子抽出相近的值
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297a2d39) >>> 0; h ^= h >>> 15;
  return (h >>> 8) / 0x1000000;
}

export const chance = (r, p, stream = "d") => draw(r, stream) < p;
export const range = (r, lo, hi, stream = "d") => lo + (hi - lo) * draw(r, stream);
export const int = (r, lo, hi, stream = "d") => lo + Math.floor(draw(r, stream) * (hi - lo + 1));
export const pick = (r, arr, stream = "d") => arr[Math.min(arr.length - 1, Math.floor(draw(r, stream) * arr.length))];

export function shuffle(r, arr, stream = "d") {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(draw(r, stream) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// 常態分布（Box–Muller），用來做「大致準但會偏」的預報
export function gauss(r, mean = 0, sd = 1, stream = "d") {
  const u = Math.max(1e-9, draw(r, stream)), v = draw(r, stream);
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const clamp = (x, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
