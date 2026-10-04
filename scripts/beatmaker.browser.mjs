import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://127.0.0.1:8080/";
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const browser = await chromium.launch({ headless: true, executablePath:
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? (existsSync(edge) ? edge : undefined) });
const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
page.setDefaultTimeout(15000);
const checks = [], defects = [], errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
await page.addInitScript(() => {
  window.beatAudioProbe = [];
  const original = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.context instanceof AudioContext) window.beatAudioProbe.push({
      duration: this.buffer?.duration, offset: args[1] ?? 0, time: this.context.currentTime,
      rate: this.playbackRate.value, state: this.context.state,
    });
    return original.apply(this, args);
  };
});
const workspace = () => page.getByRole("region", { name: "Beatmaker", exact: true });
const button = name => workspace().getByRole("button", { name, exact: true });
const timeline = () => page.getByTestId("beat-timeline-canvas");
const editor = () => page.getByRole("dialog", { name: "Edytor MIDI", exact: true });
const run = async (name, test) => {
  try { await test(); checks.push(name); console.log(`PASS ${name}`); }
  catch (error) { defects.push({ name, error: String(error) }); console.error(`FAIL ${name}: ${error}`); }
};
const number = async (label, value) => {
  await workspace().getByLabel(label, { exact: true }).fill(String(value));
  await workspace().getByLabel(label, { exact: true }).press("Enter");
};
const project = async () => {
  await button("Beat save").click();
  await page.waitForFunction(() => document.querySelector('.beat-title [role="status"]')?.textContent === "Saved");
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("kiln-beatmaker", 1);
    request.onerror = () => reject(String(request.error));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("projects", "readonly");
      const get = tx.objectStore("projects").get(localStorage.getItem("kiln.beatmaker.lastProject"));
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(String(get.error));
      tx.oncomplete = () => db.close();
    };
  }));
};
const clipCount = async count => {
  await page.waitForFunction(n => document.querySelector('.beat-sr-only')?.textContent.includes(`${n} clips.`), count);
};
const clipPoint = async (p, clip) => {
  await timeline().scrollIntoViewIfNeeded();
  const row = p.tracks.findIndex(t => t.id === clip.trackId);
  await page.getByTestId("beat-timeline-viewport").evaluate((el, row) => {
    el.scrollTop = Math.max(0, row * 68 - 136); el.scrollLeft = 0;
  }, row);
  const scroll = await page.getByTestId("beat-timeline-viewport").evaluate(el => ({ x: el.scrollLeft, y: el.scrollTop }));
  return { x: 150 + (clip.start + Math.min(0.3, clip.duration / 2)) * 32 - scroll.x,
    y: 56 + row * 68 + 34 - scroll.y };
};
try {
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('button[aria-label="Odtwórz"]:not(:disabled)'));
  await page.getByRole("tab", { name: "BEATMAKER", exact: true }).click();
  await button("Beat save").waitFor();
  await page.waitForFunction(() => !document.querySelector('.beat-workspace')?.inert);
  await run("library audio add and preview", async () => {
    const item = workspace().getByRole("listitem").filter({ has: page.locator('[aria-label*="to arrangement"]') }).filter({ hasText: /./ }).first();
    await item.waitFor();
    assert.match(await item.getAttribute("aria-label"), /, audio,/);
    await item.getByRole("button", { name: /^Preview / }).click();
    await page.waitForFunction(() => window.beatAudioProbe.length > 0);
    await item.getByRole("button", { name: /^Add .* to arrangement$/ }).click();
    await clipCount(1);
    const p = await project();
    assert.equal(p.clips[0].type, "audio");
    assert.ok(Object.keys(p.assets).length > 0);
  });
  await run("native library drag/drop audio at beat four", async () => {
    const before = await project();
    const item = workspace().getByRole("listitem").filter({ has: page.locator('[aria-label*="to arrangement"]') }).first();
    await item.dragTo(timeline(), { targetPosition: { x: 150 + 4 * 32, y: 90 } });
    await clipCount(before.clips.length + 1);
    const after = await project();
    const added = after.clips.find(c => !before.clips.some(b => b.id === c.id));
    assert.equal(added.type, "audio"); assert.equal(added.start, 4);
    assert.equal(added.trackId, after.tracks[0].id);
  });
  await run("generator Add to Beatmaker preserves MIDI notes", async () => {
    const before = await project();
    await page.getByRole("tab", { name: "MIDI", exact: true }).click();
    await page.getByRole("button", { name: /^Add to Beatmaker:/ }).first().click();
    await workspace().waitFor();
    await clipCount(before.clips.length + 1);
    const after = await project();
    const midi = after.clips.find(c => c.type === "midi");
    assert.ok(midi); assert.ok(after.patterns[midi.sourceId].midi.notes.length > 0);
  });
  await run("MIDI double-click opens shared piano roll; edits and undo persist", async () => {
    const before = await project();
    const midi = before.clips.find(c => c.type === "midi");
    assert.ok(midi, "generator must provide MIDI clip");
    await timeline().dblclick({ position: await clipPoint(before, midi) });
    await editor().getByTestId("piano-roll-canvas").waitFor();
    await editor().getByTestId("piano-roll-viewport").focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("ArrowUp");
    await editor().getByRole("button", { name: "Zamknij edytor MIDI", exact: true }).click();
    const after = await project();
    const oldNotes = before.patterns[midi.sourceId].midi.notes;
    const newNotes = after.patterns[midi.sourceId].midi.notes;
    assert.deepEqual(newNotes.map(n => n.pitch), oldNotes.map(n => Math.min(127, n.pitch + 1)));
    await button("Beat undo").click();
    assert.deepEqual((await project()).patterns[midi.sourceId].midi.notes, oldNotes);
    await button("Beat redo").click();
    assert.deepEqual((await project()).patterns[midi.sourceId].midi.notes, newNotes);
  });
  await run("selected clip duplicate, undo and redo", async () => {
    const before = await project();
    await timeline().click({ position: await clipPoint(before, before.clips[0]) });
    await timeline().press("Control+d");
    await clipCount(before.clips.length + 1);
    await button("Beat undo").click(); await clipCount(before.clips.length);
    await button("Beat redo").click(); await clipCount(before.clips.length + 1);
  });
  await run("mixer volume/pan, mute/solo and undo commit", async () => {
    const strip = workspace().locator('.beat-strip').nth(1);
    for (const label of ["Mute", "Solo"]) {
      const toggle = strip.getByRole("button", { name: label, exact: true });
      await toggle.click(); assert.equal(await toggle.getAttribute("aria-pressed"), "true");
      assert.equal((await project()).tracks[0][label.toLowerCase()], true);
      await toggle.click();
    }
    const volume = strip.getByRole("slider").first();
    await volume.fill("0.42"); await volume.blur();
    assert.equal((await project()).tracks[0].volume, 0.42);
    const pan = strip.getByRole("slider").nth(1);
    await pan.fill("-0.35"); await pan.blur();
    assert.equal((await project()).tracks[0].pan, -0.35);
    await button("Beat undo").click();
    assert.equal((await project()).tracks[0].pan, 0);
    await button("Beat redo").click();
  });
  await run("loop boundaries, live BPM, playback/pause/resume/stop", async () => {
    await number("Loop start bar", 1); await number("Loop end bar", 2);
    if (await button("Loop").getAttribute("aria-pressed") !== "true") await button("Loop").click();
    await number("Beat BPM", 240);
    await button("Beat stop").click();
    const before = await page.evaluate(() => window.beatAudioProbe.length);
    await button("Beat play").click(); await button("Beat pause").waitFor();
    await page.waitForFunction(n => window.beatAudioProbe.length > n, before);
    await page.waitForTimeout(1350);
    assert.match(await workspace().getByLabel("Beat position", { exact: true }).innerText(), /^1:/);
    await number("Beat BPM", 120);
    assert.equal((await project()).bpm, 120);
    await button("Beat pause").click();
    const paused = await workspace().getByLabel("Beat position", { exact: true }).innerText();
    await page.waitForTimeout(180);
    assert.equal(await workspace().getByLabel("Beat position", { exact: true }).innerText(), paused);
    await button("Beat play").click(); await button("Beat pause").waitFor();
    await button("Beat stop").click();
    await page.waitForFunction(() => document.querySelector('.beat-position')?.textContent === "1:1:00");
    assert.ok((await page.evaluate(() => window.beatAudioProbe)).some(s => s.state === "running"));
  });
  await run("save/reload preserves clips, MIDI edits, mixer, BPM and audio assets", async () => {
    await workspace().getByLabel("Beat project name", { exact: true }).fill("Beatmaker browser QA");
    await workspace().getByLabel("Beat project name", { exact: true }).blur();
    const before = await project();
    await page.reload();
    await page.waitForFunction(() => document.querySelector('button[aria-label="Odtwórz"]:not(:disabled)'));
    await page.getByRole("tab", { name: "BEATMAKER", exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.beat-workspace')?.inert);
    const after = await project();
    for (const key of ["id", "name", "bpm", "clips", "patterns", "assets", "tracks", "loopRegion"]) assert.deepEqual(after[key], before[key], key);
    await button("Beat play").click(); await button("Beat pause").waitFor();
    await page.waitForFunction(() => window.beatAudioProbe.length > 0);
    await button("Beat stop").click();
  });
  await run("WAV export has valid PCM header, duration and non-silent samples", async () => {
    const waiting = page.waitForEvent("download");
    await button("Export WAV").click();
    const download = await waiting;
    assert.match(download.suggestedFilename(), /\.wav$/i);
    const bytes = await readFile(await download.path());
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WAVE");
    assert.equal(bytes.readUInt16LE(20), 1);
    const sampleRate = bytes.readUInt32LE(24), channels = bytes.readUInt16LE(22), bits = bytes.readUInt16LE(34);
    assert.equal(bits, 16); assert.ok(sampleRate >= 22050); assert.ok(channels >= 1);
    const dataSize = bytes.readUInt32LE(40);
    assert.equal(bytes.length, 44 + dataSize);
    const duration = dataSize / (sampleRate * channels * bits / 8);
    const p = await project();
    assert.ok(duration >= p.bars * 4 * 60 / p.bpm - 0.02, `duration ${duration}`);
    let peak = 0;
    for (let i = 44; i + 1 < bytes.length; i += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)));
    assert.ok(peak > 100, `WAV peak ${peak}`);
    console.log(JSON.stringify({ wav: { duration, sampleRate, channels, peak, bytes: bytes.length } }));
  });
  await mkdir(resolve("screenshots"), { recursive: true });
  const tag = url.includes("8081") ? "built" : "dev";
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: resolve(`screenshots/beatmaker-${tag}-desktop.png`), fullPage: true });
  await run("mobile renders without horizontal overflow and transport works", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: resolve(`screenshots/beatmaker-${tag}-mobile.png`), fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await button("Beat play").click(); await button("Beat pause").waitFor();
    await button("Beat stop").click();
  });
  await run("no uncaught errors, console errors or Beatmaker alerts", async () => {
    assert.deepEqual(errors, []);
    assert.equal(await workspace().getByRole("alert").count(), 0);
  });
  console.log(JSON.stringify({ url, checks, defects, errors }, null, 2));
  if (defects.length) process.exitCode = 1;
} finally { await browser.close(); }
