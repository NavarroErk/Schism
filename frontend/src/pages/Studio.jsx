import { useState, useRef, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Eraser, Undo2 } from "lucide-react";
import {
  Back10Icon,
  DownloadIcon,
  EditIcon,
  Forward10Icon,
  PauseIcon,
  PlayIcon,
  SpinnerIcon,
} from "../components/Icons.jsx";
import NoSongLoaded from "../components/NoSongLoaded.jsx";
import StemName from "../components/StemName.jsx";
import { useToast } from "../components/toast-context.js";
import { loadStems, reloadStems } from "../utils/stemCache.js";
import { formatTime } from "../utils/formatTime.js";
import { removeExtension } from "../utils/fileName.js";
import {
  clickIndex,
  clickModeLabel,
  defaultGain,
  isClickStem,
  nextClickMode,
  switchClickGains,
} from "../utils/clickTrack.js";
import "../css/Studio.css";
import Waveform from "../components/Waveform.jsx";
import { getPeaks } from "../utils/waveform.js";

export default function Studio() {
  const location = useLocation();
  const showToast = useToast();

  const audioContextRef = useRef(null);
  const audioBuffersRef = useRef();
  const nodesRef = useRef([]);
  const masterGainRef = useRef(null);

  const [stemsData] = useState(
    location.state || JSON.parse(sessionStorage.getItem("songData")),
  );
  const [isPlaying, setIsPlaying] = useState(false);

  const [trackProgress, setTrackProgress] = useState(0);
  const trackProgressIntervalRef = useRef(null);
  const playbackStartRef = useRef(0);

  const [isLoaded, setIsLoaded] = useState(false);
  const [duration, setDuration] = useState(0); // seconds, set once stems load
  const [peaks, setPeaks] = useState([]); // one waveform per stem, same order as the stems

  // mixer starts where it was left (in Studio or Practice), or at the defaults for a newly opened song
  const [stemGains, setStemGains] = useState(
    stemsData?.stemGains ?? (stemsData ? stemsData.json.map(defaultGain) : []),
  );
  const [masterGain, setMasterGain] = useState(stemsData?.masterGain ?? 1);
  const [clickMode, setClickMode] = useState(stemsData?.clickMode ?? "click"); // which click track plays: click / click_half / click_double
  const clickStem = stemsData ? clickIndex(stemsData.json, clickMode) : -1;

  // export popup
  const [showExport, setShowExport] = useState(false);
  const [exportFormat, setExportFormat] = useState(null); // "wav" / "flac" / "mp3"
  const [exportDevice, setExportDevice] = useState(false);
  const [exportServer, setExportServer] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const allDestinations = exportDevice && exportServer;

  // click track edit mode - drag on a click track to select a range
  const [isEditing, setIsEditing] = useState(false);
  const [selection, setSelection] = useState(null); // { start, end } in seconds
  const [clickEdits, setClickEdits] = useState([]); // removed ranges saved on the server, oldest first
  const [isRebuilding, setIsRebuilding] = useState(false);
  const rebuildingRef = useRef(false); // same as isRebuilding, for the audio code
  const dragRef = useRef(null); // the drag in progress on the click track

  const hasStartedRef = useRef(false);
  const seekOffsetRef = useRef(0);

  // scrubbing - while the pointer is down only the playhead moves, seek once on release
  const isScrubbingRef = useRef(false);
  const scrubPctRef = useRef(0);
  const scrubMovedRef = useRef(false);
  const finishScrubRef = useRef(null); // always the latest finishScrub
  // finish on the next tick: the browser fires a trailing "change" event after release,
  // which must still count as part of the scrub or it causes a second seek
  const onWindowPointerUpRef = useRef(() =>
    setTimeout(() => finishScrubRef.current?.(), 0),
  );

  // runs once on open - load stems, and stop audio on leaving
  useEffect(() => {
    if (stemsData !== null) {
      // eslint-disable-next-line react-hooks/immutability
      getStemFiles();
    }
    // eslint-disable-next-line react-hooks/immutability
    return () => stopAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the mixer saved with the song, so switching to Practice (and back) keeps the levels
  useEffect(() => {
    const song = JSON.parse(sessionStorage.getItem("songData"));
    if (song?.jobId !== stemsData?.jobId) return;
    const mix = { stemGains, masterGain, clickMode };
    sessionStorage.setItem("songData", JSON.stringify({ ...song, ...mix }));
  }, [stemsData?.jobId, stemGains, masterGain, clickMode]);

  async function getStemFiles() {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioContext();
      }
      // stems feed into master gain before the speakers
      masterGainRef.current = audioContextRef.current.createGain();
      masterGainRef.current.gain.value = masterGain;
      masterGainRef.current.connect(audioContextRef.current.destination);
      // the click edits made so far, so Undo knows if there's anything to undo
      fetch(`/api/jobs/${stemsData.jobId}/click-edits`)
        .then((response) => (response.ok ? response.json() : { edits: [] }))
        .then((data) => setClickEdits(data.edits))
        .catch(() => {});

      const buffers = await loadStems(stemsData.jobId, stemsData.json);
      audioBuffersRef.current = buffers;
      setDuration(buffers[0]?.duration ?? 0);
      setPeaks(buffers.map((buffer) => getPeaks(buffer)));
      setIsLoaded(true);
      createNodes();
    } catch (error) {
      if (error.name === "AbortError") return;
      else showToast("Unable to load the stems for this audio", "error");
    }
  }

  function createNodes() {
    const nodes = audioBuffersRef.current.map((buffer) => {
      const source = audioContextRef.current.createBufferSource();
      source.buffer = buffer;
      const gainNode = audioContextRef.current.createGain();
      source.connect(gainNode);
      gainNode.connect(masterGainRef.current);
      return { source, gainNode };
    });
    nodesRef.current = nodes;
  }
  function startProgressInterval() {
    trackProgressIntervalRef.current = setInterval(() => {
      const duration = audioBuffersRef.current[0].duration;
      const position =
        audioContextRef.current.currentTime - playbackStartRef.current;
      if (position >= duration) {
        handleEnded();
        return;
      }
      if (!isScrubbingRef.current) {
        setTrackProgress((position / duration) * 100);
      }
    }, 50); // fast enough for the tenths in the timestamp to look smooth
  }

  function handleEnded() {
    clearInterval(trackProgressIntervalRef.current);
    setTrackProgress(100);
    setIsPlaying(false);
    hasStartedRef.current = false;
    seekOffsetRef.current = 0;
  }

  // play / skip / seek before the stems are ready -> small popup instead of an alert
  function ensureLoaded() {
    if (isLoaded) return true;
    showToast(
      stemsData
        ? "Loading media. Please wait."
        : "No song loaded. Open one from the queue.",
    );
    return false;
  }

  function handlePlay() {
    if (!ensureLoaded()) return;
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }

    if (!isPlaying) {
      if (
        hasStartedRef.current &&
        audioContextRef.current.state === "suspended"
      ) {
        // resume from pause; sources still live inside the suspended context
        audioContextRef.current.resume();
      } else {
        // Fresh start (first play, or play after a seek while paused)
        createNodes();
        applyGains();
        const offset = seekOffsetRef.current;
        const startTime = audioContextRef.current.currentTime;
        playbackStartRef.current = startTime - offset;
        nodesRef.current.forEach(({ source }) =>
          source.start(startTime, offset),
        );
        audioContextRef.current.resume();
        hasStartedRef.current = true;
        seekOffsetRef.current = 0;
      }
      startProgressInterval();
      setIsPlaying(true);
    } else {
      clearInterval(trackProgressIntervalRef.current);
      audioContextRef.current.suspend();
      setIsPlaying(false);
    }
  }

  function handleSeekPointerDown() {
    if (!ensureLoaded()) return;
    isScrubbingRef.current = true;
    scrubMovedRef.current = false;
    // listen on window so letting go anywhere (even off the slider) ends the scrub
    window.addEventListener("pointerup", onWindowPointerUpRef.current);
    window.addEventListener("pointercancel", onWindowPointerUpRef.current);
  }

  function handleSeek(e) {
    const pct = parseFloat(e.target.value);
    if (isScrubbingRef.current) {
      // just move the playhead, no audio seek yet
      scrubPctRef.current = pct;
      scrubMovedRef.current = true;
      setTrackProgress(pct);
      return;
    }
    // keyboard (arrow keys) - seek right away
    if (!ensureLoaded()) return;
    seekTo((pct / 100) * audioBuffersRef.current[0].duration);
  }

  function finishScrub() {
    window.removeEventListener("pointerup", onWindowPointerUpRef.current);
    window.removeEventListener("pointercancel", onWindowPointerUpRef.current);
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    if (scrubMovedRef.current) {
      seekTo((scrubPctRef.current / 100) * audioBuffersRef.current[0].duration);
    }
  }
  // the window pointerup listener reads this, so it always calls the latest finishScrub
  // eslint-disable-next-line react-hooks/refs
  finishScrubRef.current = finishScrub;

  // skip forward/back by seconds
  function handleSkip(seconds) {
    if (!ensureLoaded()) return;
    const duration = audioBuffersRef.current[0].duration;
    const current = (trackProgress / 100) * duration;
    seekTo(Math.min(Math.max(current + seconds, 0), duration));
  }

  // jump to a position (seconds)
  function seekTo(offset) {
    const duration = audioBuffersRef.current[0].duration;
    setTrackProgress((offset / duration) * 100);

    if (isPlaying) {
      clearInterval(trackProgressIntervalRef.current);
      nodesRef.current.forEach(({ source }) => source.stop());
      createNodes();
      applyGains();
      const startTime = audioContextRef.current.currentTime;
      nodesRef.current.forEach(({ source }) => source.start(startTime, offset));
      playbackStartRef.current = audioContextRef.current.currentTime - offset;
      startProgressInterval();
    } else {
      nodesRef.current.forEach(({ source }) => {
        try {
          source.stop();
        } catch {
          // stop() throws if the source never started - nothing to stop, so ignore it
        }
      });
      seekOffsetRef.current = offset;
      hasStartedRef.current = false;
      playbackStartRef.current = audioContextRef.current.currentTime - offset;
    }
  }

  // fader levels onto the audio. click tracks stay silent while they're being rebuilt
  function applyGains() {
    stemGains.forEach((gain, i) => {
      const muted = rebuildingRef.current && isClickStem(stemsData.json[i]);
      nodesRef.current[i].gainNode.gain.value = muted ? 0 : gain;
    });
  }

  // the click's fader and speed are locked while its tracks are rebuilt
  function isClickLocked() {
    if (rebuildingRef.current) showToast("The click tracks are being rebuilt");
    return rebuildingRef.current;
  }

  function handleStemGain(e, i) {
    if (isClickStem(stemsData.json[i]) && isClickLocked()) return;
    setStemGains((prev) => {
      const next = [...prev];
      next[i] = parseFloat(e.target.value);
      return next;
    });

    nodesRef.current[i].gainNode.gain.value = parseFloat(e.target.value);
  }

  function handleMasterGain(e) {
    const val = parseFloat(e.target.value);
    setMasterGain(val);
    masterGainRef.current.gain.value = val;
  }

  // tapping the metronome: 1x -> 2x -> 0.5x -> back to 1x
  // all 3 click tracks play in sync, this just moves the volume to the chosen click track
  function handleClickMode() {
    if (isClickLocked()) return;
    const name = nextClickMode(stemsData.json, clickMode);
    if (!name) return;
    const result = switchClickGains(stemsData.json, stemGains, clickMode, name);
    if (!result) return;
    setStemGains(result.next);
    setClickMode(name);
    // quick fade instead of an instant jump, so switching mid-song doesn't pop
    const now = audioContextRef.current?.currentTime ?? 0;
    nodesRef.current[result.from]?.gainNode.gain.setTargetAtTime(0, now, 0.01);
    nodesRef.current[result.to]?.gainNode.gain.setTargetAtTime(
      result.next[result.to],
      now,
      0.01,
    );
  }

  // click track editing

  function toggleEditMode() {
    setIsEditing(!isEditing);
    setSelection(null);
  }

  // where on the click track (in seconds) the pointer is
  function timeAt(x, rect) {
    const pct = Math.min(Math.max((x - rect.left) / rect.width, 0), 1);
    return pct * duration;
  }

  function handleSelectDown(e) {
    if (!ensureLoaded()) return;
    e.currentTarget.setPointerCapture(e.pointerId); // keep getting moves even off the track
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = { x: e.clientX, rect, selecting: false };
  }

  function handleSelectMove(e) {
    const drag = dragRef.current;
    if (!drag || rebuildingRef.current) return;
    if (!drag.selecting && Math.abs(e.clientX - drag.x) < 6) return; // tiny drags ignored
    drag.selecting = true;
    // works dragging either way - the range is always stored start -> end
    const a = timeAt(drag.x, drag.rect);
    const b = timeAt(e.clientX, drag.rect);
    setSelection({ start: Math.min(a, b), end: Math.max(a, b) });
  }

  function handleSelectUp(e) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && !drag.selecting) seekTo(timeAt(e.clientX, drag.rect)); // a tap still seeks
  }

  // a timestamp typed in the header: "1:23.4", "83.4" or "1:23". Validity checked when you leave the box or press Enter
  function handleTimeInput(e, which) {
    const text = e.target.value.trim();
    const current = selection ?? { start: 0, end: duration };
    const shown = selection ? formatTime(current[which]) : "";
    const reject = (message) => {
      if (message) showToast(message);
      e.target.value = shown; // put back what it was
    };

    if (text === shown) return; // unchanged
    if (!text) return reject();
    if (!/^(\d+:)?\d+(\.\d+)?$/.test(text)) {
      return reject("Timestamps can only be numbers, like 1:23.4");
    }
    const [minutes, seconds] = text.includes(":") ? text.split(":") : [0, text];
    const time = Number(minutes) * 60 + Number(seconds);
    if (time > duration) return reject("That's past the end of the song");

    const next = { ...current, [which]: time };
    if (next.start >= next.end)
      return reject("The start has to be before the end");
    setSelection(next); // moves the highlight too
  }

  // one timestamp box. key remounts it when the selection changes, so it shows the new time
  const timeInput = (which) => (
    <input
      key={`${which}${selection?.[which]}`}
      defaultValue={selection ? formatTime(selection[which]) : ""}
      placeholder="0:00.0"
      inputMode="decimal"
      disabled={isRebuilding}
      onBlur={(e) => handleTimeInput(e, which)}
      onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
      title={which === "start" ? "Start of the range" : "End of the range"}
    />
  );

  // saves the edits on the server, which rebuilds the 3 click tracks, then swaps the new ones in
  async function saveClickEdits(edits, doneMessage) {
    const clickNames = stemsData.json.filter(isClickStem);
    const setClicksMuted = (muted) =>
      stemsData.json.forEach((stem, i) => {
        if (!isClickStem(stem) || !nodesRef.current[i]) return;
        nodesRef.current[i].gainNode.gain.value = muted ? 0 : stemGains[i];
      });

    rebuildingRef.current = true;
    setIsRebuilding(true);
    setClicksMuted(true); // everything else keeps playing
    showToast("Rebuilding the click tracks…");
    try {
      const response = await fetch(`/api/jobs/${stemsData.jobId}/click-edits`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edits }),
      });
      if (!response.ok) throw new Error();
      setClickEdits(edits);
      swapClickBuffers(
        clickNames,
        await reloadStems(stemsData.jobId, clickNames),
      );
      showToast(doneMessage, "success");
      return true;
    } catch {
      showToast(
        "Couldn't rebuild the click tracks. The old ones are still in place.",
        "error",
      );
      return false;
    } finally {
      rebuildingRef.current = false;
      setIsRebuilding(false);
      setClicksMuted(false); // return to prior fader level
    }
  }

  // puts the rebuilt click tracks in, mid song if it's playing
  function swapClickBuffers(names, buffers) {
    const ctx = audioContextRef.current;
    names.forEach((name, n) => {
      const i = stemsData.json.indexOf(name);
      // same array the stem cache holds, so Practice gets the new clicks too
      audioBuffersRef.current[i] = buffers[n];
      const node = nodesRef.current[i];
      // audio not started yet - the next play builds its sources from audioBuffersRef
      if (!hasStartedRef.current || !node) return;
      try {
        node.source.stop();
      } catch {
        // never started - nothing to stop
      }
      const source = ctx.createBufferSource();
      source.buffer = buffers[n];
      source.connect(node.gainNode);
      // scheduled a moment ahead on the same audio clock as the other stems, at the exact matching
      // position, so it lines up sample for sample
      const when = ctx.currentTime + 0.05;
      source.start(when, Math.max(0, when - playbackStartRef.current));
      node.source = source;
    });
    setPeaks((prev) => {
      const next = [...prev];
      names.forEach((name, n) => {
        next[stemsData.json.indexOf(name)] = getPeaks(buffers[n]);
      });
      return next;
    });
  }

  async function handleRemoveClicks() {
    if (!selection || rebuildingRef.current) return;
    const edits = [...clickEdits, [selection.start, selection.end]];
    // if it fails the selection stays, so it can be tried again
    if (await saveClickEdits(edits, "Click tracks ready")) setSelection(null);
  }

  function handleUndoClickEdit() {
    if (!clickEdits.length || rebuildingRef.current) return;
    saveClickEdits(clickEdits.slice(0, -1), "Undid the last click edit");
  }

  function stopAudio() {
    clearInterval(trackProgressIntervalRef.current);
    if (audioContextRef.current) audioContextRef.current.close();
    setIsPlaying(false);
  }

  function handleSelectAllDestinations() {
    setExportDevice(!allDestinations);
    setExportServer(!allDestinations);
  }

  // server mixes the stems with their fader gains (master not included)
  async function handleExport() {
    setIsExporting(true);
    try {
      const gains = {};
      stemsData.json.forEach((stem, i) => {
        gains[stem] = stemGains[i];
      });

      const response = await fetch(`api/jobs/${stemsData.jobId}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          output_format: exportFormat,
          gains,
          save_to_server: exportServer,
          download: exportDevice,
        }),
      });
      if (!response.ok) throw new Error(await response.text());

      // download to device
      if (exportDevice) {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${removeExtension(stemsData.fileName)} - MIX.${exportFormat}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        showToast("Mix saved to server.", "success");
      }
      setShowExport(false);
    } catch (error) {
      // server errors come back as {"detail": "..."}, show just the readable part
      let message = error.message;
      try {
        message = JSON.parse(message).detail ?? message;
      } catch {
        // not JSON, use as is
      }
      showToast(`Export failed: ${message || "unknown error"}`, "error");
    } finally {
      setIsExporting(false);
    }
  }

  // opened with nothing from the queue and nothing saved in this tab
  if (!stemsData) {
    return (
      <div className="studio-page">
        <NoSongLoaded />
      </div>
    );
  }

  // waveform with the seek bar on top, one per track row
  const progressBar = (i) => (
    <div className="stem-lane">
      {peaks[i] && <Waveform peaks={peaks[i]} />}
      <input
        className="stem-progress"
        type="range"
        min={0}
        max={100}
        step="any"
        value={trackProgress}
        onPointerDown={handleSeekPointerDown}
        onChange={handleSeek}
      />
      {/* edit mode - drag on the click track to select a range, tap to seek */}
      {isEditing && i === clickStem && (
        <div
          className="click-select"
          onPointerDown={handleSelectDown}
          onPointerMove={handleSelectMove}
          onPointerUp={handleSelectUp}
          onPointerCancel={() => (dragRef.current = null)}
        >
          {selection && duration > 0 && (
            <div
              className="click-selection"
              style={{
                left: `${(selection.start / duration) * 100}%`,
                width: `${((selection.end - selection.start) / duration) * 100}%`,
              }}
            />
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="studio-page">
      <div className="studio-header">
        <div className="studio-header-info">
          <strong>
            {stemsData?.fileName
              ? removeExtension(stemsData.fileName)
              : "No Filename Found"}
          </strong>
          <span className="studio-time">
            {formatTime((trackProgress / 100) * duration)}
            <span className="studio-time-total"> / {formatTime(duration)}</span>
          </span>
        </div>

        <div className="studio-header-btns">
          {isEditing && (
            <>
              <button
                onClick={handleUndoClickEdit}
                disabled={!clickEdits.length || isRebuilding}
                title="Undo the last click edit"
              >
                <Undo2 size="1em" />
              </button>
              <button
                onClick={handleRemoveClicks}
                disabled={!selection || isRebuilding}
                title="Remove the clicks in the selected range"
              >
                <Eraser size="1em" />
              </button>
              {/* drag on the click track, or type the times here. Fixed width, so nothing moves */}
              <span className="click-edit-range">
                {timeInput("start")}–{timeInput("end")}
              </span>
            </>
          )}
          {clickStem !== -1 && (
            <button
              className={isEditing ? "is-open" : ""}
              onClick={toggleEditMode}
              title="Edit the click track"
            >
              <EditIcon />
            </button>
          )}
          <button
            className={showExport ? "is-open" : ""}
            onClick={() => setShowExport(!showExport)}
            title="Export mix"
          >
            <DownloadIcon />
          </button>

          {showExport && (
            <>
              {/* clicking anywhere outside the popup closes it */}
              <div
                className="export-backdrop"
                onClick={() => setShowExport(false)}
              />
              <div className="export-popup">
                <div className="export-section">
                  <span className="export-label">Format</span>
                  <div className="format-options">
                    {["wav", "flac", "mp3"].map((format) => (
                      <button
                        key={format}
                        className={exportFormat === format ? "selected" : ""}
                        onClick={() => setExportFormat(format)}
                      >
                        {format.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="export-section">
                  <span className="export-label">Save To</span>
                  <button
                    className={allDestinations ? "selected" : ""}
                    onClick={handleSelectAllDestinations}
                  >
                    Select All
                  </button>
                  <div className="destination-options">
                    <button
                      className={exportDevice ? "selected" : ""}
                      onClick={() => setExportDevice(!exportDevice)}
                    >
                      Device
                    </button>
                    <button
                      className={exportServer ? "selected" : ""}
                      onClick={() => setExportServer(!exportServer)}
                    >
                      Server
                    </button>
                  </div>
                </div>

                <div className="export-section">
                  <button
                    onClick={handleExport}
                    disabled={
                      !exportFormat ||
                      (!exportDevice && !exportServer) ||
                      isExporting
                    }
                  >
                    {isExporting ? <SpinnerIcon /> : "Export Mix"}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="stems-panel">
        {stemsData?.json.map(
          (stem, i) =>
            !isClickStem(stem) && (
              // grayed out in edit mode, but still seekable
              <div
                className={`stem-row ${isEditing ? "is-dimmed" : ""}`}
                key={i}
              >
                <span className="stem-name">
                  <StemName name={removeExtension(stem)} />
                </span>
                {progressBar(i)}
              </div>
            ),
        )}
        {/* one row for the click, at the bottom, whichever of its 3 tracks is selected */}
        {clickStem !== -1 && (
          <div className={`stem-row ${isRebuilding ? "is-dimmed" : ""}`}>
            <div className="stem-name">
              {nextClickMode(stemsData.json, clickMode) ? (
                // the click's label is its speed - tap it to go 1x -> 2x -> 0.5x
                <button
                  className="click-speed"
                  onClick={handleClickMode}
                  title="Click speed - tap to change"
                >
                  {clickModeLabel(clickMode)}
                </button>
              ) : (
                // older jobs only have the 1x click track
                <span className="click-speed" title="Click">
                  1x
                </span>
              )}
            </div>
            {progressBar(clickStem)}
          </div>
        )}
      </div>

      <div className="controls-section">
        <div className="fader-panel">
          {stemsData?.json.map(
            (stem, i) =>
              !isClickStem(stem) && (
                <div className="fader-channel" key={i}>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={stemGains[i]}
                    onChange={(e) => handleStemGain(e, i)}
                  />
                  <span className="fader-label">
                    <StemName name={removeExtension(stem)} />
                  </span>
                </div>
              ),
          )}
          {/* divider, then click and master on its right */}
          <div className="fader-divider" />
          {clickStem !== -1 && (
            <div className={`fader-channel ${isRebuilding ? "is-dimmed" : ""}`}>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={stemGains[clickStem]}
                onChange={(e) => handleStemGain(e, clickStem)}
              />
              <span className="fader-label">
                <StemName name="click" />
              </span>
            </div>
          )}
          <div className="fader-channel master-channel">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={masterGain}
              onChange={handleMasterGain}
            />
            <span className="fader-label">
              <StemName name="master" />
            </span>
          </div>
        </div>
        <div className="transport-bar">
          <button onClick={() => handleSkip(-10)} title="Back 10 seconds">
            <Back10Icon />
          </button>
          {!isLoaded ? (
            <button onClick={handlePlay}>
              <SpinnerIcon />
            </button>
          ) : !isPlaying ? (
            <button onClick={handlePlay}>
              <PlayIcon />
            </button>
          ) : (
            <button onClick={handlePlay}>
              <PauseIcon />
            </button>
          )}
          <button onClick={() => handleSkip(10)} title="Forward 10 seconds">
            <Forward10Icon />
          </button>
        </div>
      </div>
    </div>
  );
}
