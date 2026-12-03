// the server makes 3 click tracks per job. Only one plays at a time, the others sit at 0 volume
import { removeExtension } from "./fileName.js";

// in tap order: 1x -> 2x -> 0.5x -> back to 1x
const CLICK_MODES = [
  { name: "click", label: "1x" },
  { name: "click_double", label: "2x" },
  { name: "click_half", label: "0.5x" },
];

export function clickModeLabel(name) {
  return CLICK_MODES.find((mode) => mode.name === name)?.label ?? "";
}

// the mode after this one that the job has, or null if there's nothing to switch to (older jobs only have 1x)
export function nextClickMode(stems, current) {
  const available = CLICK_MODES.filter(
    (mode) => clickIndex(stems, mode.name) !== -1,
  );
  if (available.length < 2) return null;
  const i = available.findIndex((mode) => mode.name === current);
  return available[(i + 1) % available.length].name;
}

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
