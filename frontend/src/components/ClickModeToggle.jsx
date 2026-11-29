import { CLICK_MODES, clickIndex } from "../utils/clickTrack.js";

// 0.5 / 1 / 2 buttons for the click track
export default function ClickModeToggle({ stems, mode, onChange }) {
  const available = CLICK_MODES.filter((m) => clickIndex(stems, m.name) !== -1);
  if (available.length < 2) return null;

  return (
    <div
      className="click-mode-toggle"
      role="radiogroup"
      aria-label="Click speed"
    >
      {available.map((m) => (
        <button
          key={m.name}
          role="radio"
          aria-checked={mode === m.name}
          className={mode === m.name ? "selected" : ""}
          title={m.title}
          onClick={() => onChange(m.name)}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}
