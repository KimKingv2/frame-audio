import assert from "node:assert/strict";
import { createAudioVolumeTransitionController } from "../../pages/assets/js/player-effects.js";

function createFakeScheduler() {
  let timestamp = 0;
  let nextId = 1;
  const callbacks = new Map();
  return {
    now: () => timestamp,
    requestAnimationFrame(callback) {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      callbacks.delete(id);
    },
    async step(milliseconds) {
      timestamp += milliseconds;
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const callback of pending) callback(timestamp);
      await Promise.resolve();
    },
    get pendingCount() {
      return callbacks.size;
    }
  };
}

{
  const audio = { volume: 1, paused: false };
  const scheduler = createFakeScheduler();
  const transitions = createAudioVolumeTransitionController(audio, scheduler);
  const fadeOut = transitions.fadeOut(40, () => true);
  await scheduler.step(20);
  assert.ok(Math.abs(audio.volume - 0.5) < 0.001, "fade-out attenuates the playing source");
  await scheduler.step(20);
  assert.equal(await fadeOut, 1, "fade-out preserves the original volume for restoration");
  assert.equal(audio.volume, 0, "fade-out reaches silence");
  const fadeIn = transitions.fadeIn(60, () => true);
  await scheduler.step(30);
  assert.ok(Math.abs(audio.volume - 0.5) < 0.001, "fade-in restores volume gradually");
  await scheduler.step(30);
  assert.equal(await fadeIn, true);
  assert.equal(audio.volume, 1, "fade-in restores the original level");
}

{
  const audio = { volume: 0.8, paused: false };
  const scheduler = createFakeScheduler();
  const transitions = createAudioVolumeTransitionController(audio, scheduler);
  const fadeOut = transitions.fadeOut(40, () => true);
  await scheduler.step(10);
  assert.ok(audio.volume < 0.8, "fade has begun before cancellation");
  transitions.cancel();
  assert.equal(audio.volume, 0.8, "a superseding request restores the audible level");
  assert.equal(await fadeOut, null);
}

{
  const audio = { volume: 1, paused: false };
  const scheduler = createFakeScheduler();
  const transitions = createAudioVolumeTransitionController(audio, scheduler);
  let current = true;
  const fadeOut = transitions.fadeOut(40, () => current);
  await scheduler.step(10);
  current = false;
  await scheduler.step(10);
  assert.equal(await fadeOut, null, "stale play requests cancel their fade");
  assert.equal(audio.volume, 1, "cancelling a stale fade never leaves playback attenuated");
}

{
  let volume = 1;
  const audio = {
    paused: false,
    get volume() { return volume; },
    set volume(_value) { /* Simulate engines where media volume writes are ignored. */ }
  };
  const scheduler = createFakeScheduler();
  const transitions = createAudioVolumeTransitionController(audio, scheduler);
  const fadeOut = transitions.fadeOut(40, () => true);
  await scheduler.step(20);
  assert.equal(await fadeOut, null, "unsupported volume control falls back without claiming a fade");
  assert.equal(audio.volume, 1, "unsupported volume control does not leave media muted");
}

{
  const audio = { volume: 0, paused: true };
  const transitions = createAudioVolumeTransitionController(audio, createFakeScheduler());
  assert.equal(await transitions.fadeOut(40, () => true), null, "paused audio does not need a fade-out");
}

console.log("FRAME Audio manual track-switch fade tests passed.");
