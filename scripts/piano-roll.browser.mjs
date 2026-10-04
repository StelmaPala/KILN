import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { serializeMidiClip } from "../src/lib/audio/midi-file.ts";
import { parseMidiClip } from "../src/lib/audio/midi-import.ts";

const url = process.argv[2] ?? "http://127.0.0.1:8080/";
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? (existsSync(edge) ? edge : undefined),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
page.setDefaultTimeout(20000);
const errors = [],
  checks = [];
checks.push = function (...items) {
  console.log(...items);
  return Array.prototype.push.apply(this, items);
};
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
await page.addInitScript(() => {
  window.playbackProbe = [];
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.context instanceof AudioContext)
      window.playbackProbe.push({
        duration: this.buffer?.duration,
        offset: args[1] ?? 0,
        loop: this.loop,
        rate: this.playbackRate.value,
      });
    return start.apply(this, args);
  };
});
const dialog = () => page.getByRole("dialog", { name: "Edytor MIDI", exact: true });
const viewport = () => dialog().getByTestId("piano-roll-viewport");
const canvas = () => dialog().getByTestId("piano-roll-canvas");
const fixture = {
  bpm: 120,
  bars: 4,
  swing: 0,
  notes: [
    { pitch: 60, step: 0, durationSteps: 2, velocity: 0.8, track: "melody" },
    { pitch: 64, step: 4.25, durationSteps: 2, velocity: 0.6, track: "melody" },
    { pitch: 67, step: 8, durationSteps: 3, velocity: 0.7, track: "melody" },
  ],
};
const importClip = async (clip) => {
  await dialog()
    .getByLabel("Plik MIDI do importu", { exact: true })
    .setInputFiles({
      name: "test.mid",
      mimeType: "audio/midi",
      buffer: Buffer.from(serializeMidiClip(clip)),
    });
  await page.waitForTimeout(80);
};
const exported = async () => {
  const waiting = page.waitForEvent("download");
  await dialog().getByRole("button", { name: "Pobierz MIDI", exact: true }).click();
  const download = await waiting;
  const bytes = await readFile(await download.path());
  return parseMidiClip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};
const shortcut = async (key) => {
  await viewport().focus();
  await page.keyboard.press(key);
};
const count = async (n) => assert.equal((await exported()).notes.length, n);
const coordinate = async (step, pitch) => {
  await canvas().scrollIntoViewIfNeeded();
  const box = await canvas().boundingBox();
  const scroll = await dialog()
    .locator(".piano-roll-scroll")
    .evaluate((e) => ({ x: e.scrollLeft, y: e.scrollTop }));
  return {
    x: box.x + 60 + step * 12 - scroll.x,
    y: box.y + 30 + (127 - pitch) * 18 + 9 - scroll.y,
  };
};
const center = async () => {
  await dialog()
    .locator(".piano-roll-scroll")
    .evaluate((e) => {
      e.scrollTop = (127 - 72) * 18;
      e.scrollLeft = 0;
    });
};
const drag = async (from, to, alt = false) => {
  if (alt) await page.keyboard.down("Alt");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  if (alt) await page.keyboard.up("Alt");
};
try {
  await page.goto(url);
  await page.waitForFunction(() =>
    document.querySelector('button[aria-label="Odtwórz"]:not(:disabled)'),
  );
  await page.getByRole("tab", { name: "MIDI", exact: true }).click();
  await page
    .getByRole("button", { name: /^Otwórz edytor MIDI/ })
    .first()
    .click();
  await canvas().waitFor();
  assert.ok((await exported()).notes.length > 0);
  checks.push("generated MIDI appears in shared editor");
  await importClip(fixture);
  await count(3);
  await center();
  await shortcut("p");
  await drag(await coordinate(12, 65), await coordinate(16, 65));
  let clip = await exported();
  assert.equal(clip.notes.length, 4);
  assert.ok(clip.notes.some((n) => n.pitch === 65 && n.step === 12 && n.durationSteps === 4));
  await drag(await coordinate(15.9, 65), await coordinate(17.9, 65));
  clip = await exported();
  assert.equal(clip.notes.find((n) => n.pitch === 65).durationSteps, 6);
  await drag(await coordinate(12.1, 65), await coordinate(13.1, 65));
  clip = await exported();
  assert.equal(clip.notes.find((n) => n.pitch === 65).step, 13);
  await drag(await coordinate(15, 65), await coordinate(20, 66), true);
  await count(5);
  await shortcut("Control+z");
  await count(4);
  await shortcut("Control+y");
  await count(5);
  checks.push("draw, left/right resize, Alt-drag duplicate and one-gesture undo/redo");
  await shortcut("Control+a");
  await shortcut("Control+c");
  await shortcut("Control+d");
  await count(10);
  await shortcut("Control+z");
  await shortcut("Control+a");
  await shortcut("Control+x");
  await count(0);
  await shortcut("Control+v");
  await count(5);
  await shortcut("Control+z");
  await shortcut("Control+z");
  await count(5);
  checks.push("multi-select, copy/cut/paste, duplicate preserve notes");
  await importClip(fixture);
  await center();
  await shortcut("s");
  const note = await coordinate(4.8, 64);
  await page.mouse.click(note.x, note.y);
  await dialog().getByLabel("Velocity (1–127)", { exact: true }).fill("50");
  await page.keyboard.press("Tab");
  clip = await exported();
  assert.equal(Math.round(clip.notes.find((n) => n.pitch === 64).velocity * 127), 50);
  const lane = dialog().getByTestId("velocity-canvas");
  await lane.scrollIntoViewIfNeeded();
  const lb = await lane.boundingBox();
  await page.mouse.click(lb.x + 60 + 4.25 * 12, lb.y + 25);
  clip = await exported();
  assert.ok(clip.notes.find((n) => n.pitch === 64).velocity > 0.7);
  checks.push("note properties and velocity event lane affect exported velocities");
  await importClip(fixture);
  await shortcut("Control+a");
  await dialog().getByRole("button", { name: "Przekształcenia", exact: true }).click();
  await dialog().getByLabel("Siła (0–1)", { exact: true }).fill("0.5");
  await dialog().getByRole("button", { name: "Zastosuj", exact: true }).click();
  clip = await exported();
  assert.ok(Math.abs(clip.notes.find((n) => n.pitch === 64).step - 4.125) < 0.01);
  checks.push("50% quantize is partial, not hard snap");
  await shortcut("Control+z");
  await dialog().getByRole("button", { name: "Nowy rytm", exact: true }).click();
  clip = await exported();
  assert.deepEqual(
    clip.notes.map((n) => n.pitch),
    fixture.notes.map((n) => n.pitch),
  );
  await shortcut("Control+z");
  clip = await exported();
  assert.equal(clip.notes[1].step, 4.25);
  checks.push("generator actions use same model and are undoable");
  await importClip(fixture);
  await center();
  await shortcut("c");
  let target = await coordinate(1, 60);
  await page.mouse.click(target.x, target.y);
  await count(4);
  await shortcut("m");
  target = await coordinate(0.5, 60);
  await page.mouse.click(target.x, target.y);
  await count(3);
  await shortcut("Control+z");
  await count(4);
  await shortcut("Control+z");
  await count(3);
  await shortcut("b");
  await drag(await coordinate(12, 70), await coordinate(15, 70));
  assert.ok((await exported()).notes.length >= 7);
  await shortcut("Control+z");
  await count(3);
  await shortcut("s");
  await drag(await coordinate(0, 69), await coordinate(11.5, 59));
  await shortcut("ArrowRight");
  clip = await exported();
  assert.equal(clip.notes[0].step, 1);
  await shortcut("Control+z");
  await shortcut("p");
  const from = await coordinate(12, 65),
    to = await coordinate(15, 65);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await count(3);
  checks.push("slice, mute, paint, rectangle selection, group movement and gesture cancellation");
  await dialog().locator("summary").click();
  await dialog().getByLabel("Akord rysowania", { exact: true }).selectOption("Major");
  await center();
  await shortcut("p");
  target = await coordinate(12, 60);
  await page.mouse.click(target.x, target.y);
  clip = await exported();
  assert.equal(clip.notes.length, 6);
  assert.deepEqual(
    clip.notes.filter((n) => n.step === 12).map((n) => n.pitch),
    [60, 64, 67],
  );
  await dialog().getByLabel("Skala", { exact: true }).selectOption("Major");
  const height = await dialog()
    .locator(".piano-roll-scroll")
    .evaluate((e) => e.scrollHeight);
  await dialog().getByRole("button", { name: "Zwiń klawiaturę", exact: true }).click();
  assert.ok(
    await dialog()
      .locator(".piano-roll-scroll")
      .evaluate((e, h) => e.scrollHeight < h, height),
  );
  await dialog().getByRole("button", { name: "Zwiń klawiaturę", exact: true }).click();
  await dialog().getByLabel("Akord rysowania", { exact: true }).selectOption("Single");
  await dialog().locator("summary").click();
  checks.push("chord insertion and fold to scale");
  await importClip(fixture);
  await center();
  await shortcut("s");
  target = await coordinate(4.8, 64);
  await page.mouse.click(target.x, target.y);
  await shortcut("Control+d");
  clip = await exported();
  assert.ok(
    clip.notes.some((n) => n.pitch === 64 && n.step === 7),
    "duplicate anchor must snap forward to grid",
  );
  checks.push("duplication snaps without overlapping the original note");
  await importClip({ ...fixture, bars: 1, bpm: 240 });
  await dialog().getByRole("button", { name: "Odsłuchaj MIDI", exact: true }).click();
  await page.waitForFunction(() =>
    window.playbackProbe.some((p) => p.loop && Math.abs(p.duration - 1) < 0.01),
  );
  await page.waitForTimeout(1300);
  assert.ok(
    await dialog().getByRole("button", { name: "Wstrzymaj MIDI", exact: true }).isVisible(),
  );
  await dialog().getByRole("button", { name: "Wstrzymaj MIDI", exact: true }).click();
  const before = await page.evaluate(() => window.playbackProbe.length);
  await dialog().getByRole("button", { name: "Odsłuchaj MIDI", exact: true }).click();
  await page.waitForFunction((n) => window.playbackProbe.length > n, before);
  assert.ok((await page.evaluate(() => window.playbackProbe.at(-1))).offset > 0);
  await dialog()
    .getByRole("spinbutton", { name: /Tempo.*BPM/ })
    .fill("120");
  await page.waitForFunction(() => Math.abs(window.playbackProbe.at(-1).duration - 2) < 0.01);
  await dialog().getByRole("button", { name: "Stop MIDI", exact: true }).click();
  checks.push("loop, pause/resume and live tempo share audio clock");
  const dense = {
    ...fixture,
    bars: 64,
    notes: Array.from({ length: 5000 }, (_, i) => ({
      pitch: 48 + (i % 36),
      step: i / 5,
      durationSteps: 0.15,
      velocity: 0.7,
      track: "melody",
    })),
  };
  await importClip(dense);
  await count(5000);
  assert.ok(
    (await page.locator("span").count()) < 4000,
    "large editor must not render a DOM element for every note",
  );
  checks.push("5000-note import/export with bounded preview DOM and Canvas editing");
  await importClip(fixture);
  await center();
  await mkdir(resolve("screenshots"), { recursive: true });
  await canvas().scrollIntoViewIfNeeded();
  const tag = url.includes("8081") ? "built" : "dev";
  await page.screenshot({ path: resolve(`screenshots/piano-roll-${tag}-desktop.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: resolve(`screenshots/piano-roll-${tag}-mobile.png`) });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ url, checks, errors }, null, 2));
} finally {
  await browser.close();
}
