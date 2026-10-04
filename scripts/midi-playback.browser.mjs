// Run against a dev or production preview: node scripts/midi-playback.browser.mjs [url]
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { parseMidiClip } from "../src/lib/audio/midi-import.ts";

const url = process.argv[2] ?? "http://127.0.0.1:8080/";
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ??
  (process.platform === "win32" && existsSync(edge) ? edge : undefined);
const browser = await chromium.launch({ headless: true, executablePath });
const errors = [];
const checks = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`);
});
await page.addInitScript(() => {
  window.midiPlaybackProbe = [];
  const original = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
    if (this.context instanceof AudioContext) {
      window.midiPlaybackProbe.push({
        offset: offset ?? 0,
        duration: this.buffer?.duration,
        rate: this.playbackRate.value,
      });
    }
    return original.call(this, when ?? 0, offset ?? 0, duration);
  };
});

const lastPlayback = () => page.evaluate(() => window.midiPlaybackProbe.at(-1));
const playbackCount = () => page.evaluate(() => window.midiPlaybackProbe.length);
const waitForPlayback = (count) =>
  page.waitForFunction((previous) => window.midiPlaybackProbe.length > previous, count);
const editor = () => page.getByRole("dialog", { name: "Edytor MIDI", exact: true });
const noteFingerprint = async (card) => {
  await card.getByRole("button", { name: /^Otwórz edytor MIDI/ }).click();
  const pending = page.waitForEvent("download");
  await editor().getByRole("button", { name: "Pobierz MIDI", exact: true }).click();
  const bytes = await readFile(await (await pending).path());
  const notes = parseMidiClip(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  ).notes.map(({ id: _id, ...note }) => note);
  await editor().getByRole("button", { name: "Zamknij edytor MIDI" }).click();
  return notes;
};
const chooseInstrument = async (trigger, name) => {
  await trigger.click();
  const picker = page.getByRole("dialog", { name: "Wybierz instrument", exact: true });
  await picker.getByRole("searchbox", { name: "Szukaj instrumentu" }).fill(name);
  await picker.getByRole("button", { name: new RegExp(`^${name} `) }).click();
  await picker.getByRole("button", { name: "Wybierz instrument", exact: true }).click();
};

try {
  const instrumentCatalog = await readFile(resolve("src/lib/audio/loop-instruments.ts"), "utf8");
  const filenames = [...instrumentCatalog.matchAll(/filename: "([^"]+)"/g)].map(
    (match) => match[1],
  );
  await Promise.all(
    filenames.map(async (filename) => {
      const response = await page.request.head(
        new URL(`/instruments/${encodeURIComponent(filename)}`, url).href,
        {
          headers: { "Accept-Encoding": "identity" },
        },
      );
      assert.equal(response.status(), 200, `Instrument is unavailable: ${filename}`);
      assert.ok(
        Number(response.headers()["content-length"]) > 44,
        `Instrument file is empty: ${filename}`,
      );
    }),
  );
  checks.push(`all ${filenames.length} bundled instruments are available`);
  assert.equal((await page.goto(url))?.status(), 200);
  await page.waitForFunction(() =>
    document.querySelector('button[aria-label="Odtwórz"]:not(:disabled)'),
  );
  await page.getByRole("tab", { name: "MIDI", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "MIDI", exact: true });
  const cards = panel.locator("div.rounded-xl.bg-card").filter({
    has: page.getByRole("button", { name: /^Otwórz edytor MIDI/ }),
  });
  const card = cards.first();
  await card.getByRole("spinbutton", { name: "Tempo BPM" }).waitFor();
  const notes = await noteFingerprint(card);
  assert.ok(notes.length > 0);
  const bars = Number(
    await panel.getByRole("slider", { name: "Długość klipu MIDI w taktach" }).inputValue(),
  );

  await chooseInstrument(
    card.getByRole("button", { name: "Zmień instrument tego MIDI" }),
    "Deep Piano",
  );
  const otherTempo = await cards.nth(1).getByRole("spinbutton", { name: "Tempo BPM" }).inputValue();
  await card.getByRole("spinbutton", { name: "Tempo BPM" }).fill("90");
  assert.equal(
    await cards.nth(1).getByRole("spinbutton", { name: "Tempo BPM" }).inputValue(),
    otherTempo,
  );
  assert.deepEqual(await noteFingerprint(card), notes);
  checks.push("per-clip instrument and tempo preserve notes and other clips");

  let count = await playbackCount();
  await card.getByRole("button", { name: "Odsłuchaj MIDI", exact: true }).click();
  await waitForPlayback(count);
  assert.ok(Math.abs((await lastPlayback()).duration - (bars * 4 * 60) / 90) < 0.01);
  await page.waitForTimeout(600);
  count = await playbackCount();
  await card.getByRole("spinbutton", { name: "Tempo BPM" }).fill("140");
  await card.getByRole("spinbutton", { name: "Tempo BPM" }).fill("100");
  await waitForPlayback(count);
  let playback = await lastPlayback();
  assert.ok(Math.abs(playback.duration - (bars * 4 * 60) / 100) < 0.01);
  assert.ok(playback.offset > 0, "tempo changes must resume, not restart the phrase");
  assert.equal(playback.rate, 1, "tempo must not pitch-shift the audio buffer");
  checks.push("live BPM changes retain position and pitch; newest edit wins");

  count = await playbackCount();
  await chooseInstrument(
    card.getByRole("button", { name: "Zmień instrument tego MIDI" }),
    "Bell Box",
  );
  await waitForPlayback(count);
  playback = await lastPlayback();
  assert.ok(playback.offset > 0);
  assert.match(
    await card.getByRole("button", { name: "Zmień instrument tego MIDI" }).innerText(),
    /Bell Box/,
  );
  await card.getByRole("button", { name: "Wstrzymaj MIDI", exact: true }).click();
  assert.deepEqual(await noteFingerprint(card), notes);
  checks.push("live instrument change resumes unchanged phrase");

  // Changing the global controls updates existing generated clips too.
  await panel.getByRole("checkbox", { name: "Losowe tempo MIDI" }).check();
  await panel.getByRole("slider", { name: "Tempo MIDI w BPM" }).fill("132");
  assert.equal(await panel.getByRole("checkbox", { name: "Losowe tempo MIDI" }).isChecked(), false);
  for (const item of await cards.all()) {
    assert.equal(await item.getByRole("spinbutton", { name: "Tempo BPM" }).inputValue(), "132");
  }
  await chooseInstrument(
    panel.getByRole("button", { name: /^Wybierz instrument MIDI/ }),
    "Clean Keys",
  );
  for (const item of await cards.all()) {
    assert.match(
      await item.getByRole("button", { name: "Zmień instrument tego MIDI" }).innerText(),
      /Clean Keys/,
    );
  }
  assert.deepEqual(await noteFingerprint(card), notes);
  checks.push("global tempo and instrument update ready clips without regeneration");

  await card.getByRole("button", { name: /^Otwórz edytor MIDI/ }).click();
  await editor().getByRole("spinbutton", { name: "Tempo BPM" }).fill("123");
  await chooseInstrument(
    editor().getByRole("button", { name: "Zmień instrument tego MIDI" }),
    "Deep Piano",
  );
  const downloading = page.waitForEvent("download");
  await editor().getByRole("button", { name: "Pobierz MIDI", exact: true }).click();
  const bytes = await readFile(await (await downloading).path());
  const tempoOffset = bytes.indexOf(Buffer.from([0xff, 0x51, 0x03]));
  assert.ok(tempoOffset > 0);
  assert.equal(bytes.readUIntBE(tempoOffset + 3, 3), Math.round(60_000_000 / 123));
  await editor().getByRole("button", { name: "Zamknij edytor MIDI" }).click();
  checks.push("editor instrument picker works; export contains updated BPM");

  await card.getByRole("button", { name: /^Zapisz .+ w bibliotece$/ }).click();
  await card.getByRole("button", { name: /^Zapisano / }).waitFor();
  await page.getByRole("tab", { name: /^Biblioteka/ }).click();
  const library = page.getByRole("tabpanel", { name: /^Biblioteka/ });
  await library.getByRole("spinbutton", { name: "Tempo BPM" }).fill("87");
  await chooseInstrument(
    library.getByRole("button", { name: "Zmień instrument tego MIDI" }),
    "Kalimba",
  );
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForFunction(() =>
    document.querySelector('button[aria-label="Odtwórz"]:not(:disabled)'),
  );
  await page.getByRole("tab", { name: /^Biblioteka/ }).click();
  await library.getByRole("spinbutton", { name: "Tempo BPM" }).waitFor();
  assert.equal(await library.getByRole("spinbutton", { name: "Tempo BPM" }).inputValue(), "87");
  assert.match(
    await library.getByRole("button", { name: "Zmień instrument tego MIDI" }).innerText(),
    /Kalimba/,
  );
  checks.push("library retains edited instrument and BPM after reload");

  await mkdir(resolve("screenshots"), { recursive: true });
  const prefix = new URL(url).port === "8081" ? "midi-controls-built" : "midi-controls-dev";
  await library
    .getByRole("button", { name: "Zmień instrument tego MIDI" })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve("screenshots", `${prefix}-desktop.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
  await library
    .getByRole("button", { name: "Zmień instrument tego MIDI" })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve("screenshots", `${prefix}-mobile.png`) });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, url, checks, errors }, null, 2));
} catch (error) {
  console.error(
    JSON.stringify(
      { completed: checks, errors, text: (await page.locator("body").innerText()).slice(0, 5000) },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await browser.close();
}
