// keeps the decoded stems of the last opened song in memory - switching between Studio and Practice doesn't download and decode them again.
// one song is kept at a time, A page refresh clears it.

import { getCompressedPlayback } from "./settings.js";

let cached = null; // { key, promise }
let decodeContext = null; // only used for decoding, never plays anything

export function loadStems(jobId, fileNames) {
  const compressed = getCompressedPlayback();
  // includes the setting, so flipping it loads the other version
  const key = `${jobId}:${compressed}:${fileNames.join(",")}`;

  // same song as last time? reuse it
  if (cached?.key === key) return cached.promise;

  if (!decodeContext) decodeContext = new AudioContext();

  // different song? download + decode, replacing the old one
  const promise = Promise.all(
    fileNames.map(async (fileName) => {
      const response = await fetch(
        `/api/jobs/${jobId}/stem/${fileName}?compressed=${compressed}`,
      );
      if (!response.ok) throw new Error(`Couldn't load ${fileName}`);
      const arrayBuffer = await response.arrayBuffer();
      return decodeContext.decodeAudioData(arrayBuffer);
    }),
  );
  cached = { key, promise };

  // if loading fails, forget it so the next visit tries again
  promise.catch(() => {
    if (cached?.promise === promise) cached = null;
  });

  return promise;
}

// downloads click tracks again after they changed on the server from an edit
// the ?v= makes a new URL, so the browser can't hand back its old copy
export function reloadStems(jobId, fileNames) {
  const compressed = getCompressedPlayback();
  const version = Date.now();
  if (!decodeContext) decodeContext = new AudioContext();
  return Promise.all(
    fileNames.map(async (fileName) => {
      const response = await fetch(
        `/api/jobs/${jobId}/stem/${fileName}?compressed=${compressed}&v=${version}`,
      );
      if (!response.ok) throw new Error(`Couldn't load ${fileName}`);
      return decodeContext.decodeAudioData(await response.arrayBuffer());
    }),
  );
}
