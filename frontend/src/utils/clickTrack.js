// the server makes 3 click tracks per job. Only one plays at a time, the others sit at 0 volume
import { removeExtension } from "./fileName.js";

export const CLICK_MODES = [
  { name: "click_half", label: "½", title: "Half time" },
  { name: "click", label: "1", title: "Normal" },
  { name: "click_double", label: "2", title: "Double time" },
];

export function isClickStem(stem) {
  return CLICK_MODES.some((mode) => removeExtension(stem) === mode.name);
}

// click tracks start muted so they aren't in mixes unless you turn one up
export function defaultGain(stem) {
  return isClickStem(stem) ? 0 : 1;
}

// index of a click track ("click", "click_half", ...) in the stem list, -1 if the job doesn't have it
export function clickIndex(stems, name) {
  return stems.findIndex((stem) => removeExtension(stem) === name);
}

// switching modes moves the click volume from the old track to the new one
// returns the new gains array, or null if there's nothing to switch to
export function switchClickGains(stems, gains, fromName, toName) {
  const from = clickIndex(stems, fromName);
  const to = clickIndex(stems, toName);
  if (from === -1 || to === -1 || from === to) return null;
  const next = [...gains];
  next[to] = next[from];
  next[from] = 0;
  return { next, from, to };
}
