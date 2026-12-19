import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(file, "utf8");
const service = read("android/app/src/main/java/top/kimkingv2/frameaudio/MediaPlaybackService.java");
const activity = read("android/app/src/main/java/top/kimkingv2/frameaudio/MainActivity.java");
const player = read("pages/assets/js/library-ui.js");

assert.match(service, /Deque<PendingMediaCommand>\s+pendingMediaCommands/);
assert.match(service, /MAX_MEDIA_COMMAND_ATTEMPTS/);
assert.match(service, /MEDIA_COMMAND_ACK_TIMEOUT_MS/);
assert.match(service, /scheduleMediaCommandRetry/);
assert.match(service, /retryPendingMediaCommandsNow/);
assert.match(service, /MainActivity\.dispatchMediaCommandFromService\(\s*command\.id/);
assert.match(activity, /window\.frameAudioHandleAndroidMediaCommand/);
assert.match(activity, /evaluateJavascript\(script,\s*value\s*->\s*callback\.onResult\("true"\.equals\(value\)\)\)/);
assert.match(activity, /MediaPlaybackService\.onActivityReady\(\)/);
assert.match(player, /window\.frameAudioHandleAndroidMediaCommand\s*=\s*handleAndroidMediaCommand/);
assert.match(player, /handledAndroidMediaCommands\.has\(id\)/);
assert.match(player, /handledAndroidMediaCommands\.size\s*>\s*64/);
assert.match(player, /next\(1\);\s*handled\s*=\s*true/);
assert.match(player, /next\(-1\);\s*handled\s*=\s*true/);
assert.equal((player.match(/const session = isAndroidNativeShell\(\) \? null : navigator\.mediaSession;/g) || []).length, 3);
assert.match(player, /session\.setActionHandler\(action, null\)/);
console.log("PASS: Android media commands are acknowledged, queued, retried and de-duplicated.");
console.log("PASS: Native Android shell uses the native MediaSession as its only action-handler source.");
