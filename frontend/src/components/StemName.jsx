import {
  Drum,
  Guitar,
  Metronome,
  MicVocal,
  Music,
  Piano,
  Volume2,
} from "lucide-react";

const STEM_ICONS = {
  vocals: MicVocal,
  drums: Drum,
  bass: Guitar, // lucide icon library has no bass guitar - guitar gets a "B" instead (below)
  guitar: Guitar,
  piano: Piano,
  other: Music,
  click: Metronome,
  master: Volume2,
};

const BADGES = { bass: "B" };

// a stem's icon (name shows on hover), or its name if there's no icon for it
export default function StemName({ name }) {
  const StemIcon = STEM_ICONS[name];
  if (!StemIcon) return name;
  return (
    <span className="stem-icon" title={name}>
      <StemIcon size={20} strokeWidth={1.5} />
      {BADGES[name] && <span className="stem-badge">{BADGES[name]}</span>}
    </span>
  );
}
