export type MidiDecodedMessage =
  | { type: "noteon"; channel: number; note: number; velocity: number }
  | { type: "noteoff"; channel: number; note: number; velocity: number }
  | { type: "pitchbend"; channel: number; value: number }
  | { type: "cc"; channel: number; controller: number; value: number };

export type MidiInputSummary = {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
  connection: string;
};

export function isWebMidiAvailable(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function";
}

export async function requestWebMidiAccess(): Promise<MIDIAccess> {
  if (!isWebMidiAvailable()) {
    throw new Error("Ta przeglądarka nie udostępnia Web MIDI.");
  }
  return navigator.requestMIDIAccess({ sysex: false });
}

export function listMidiInputs(access: MIDIAccess): MidiInputSummary[] {
  return Array.from(access.inputs.values())
    .map((input) => ({
      id: input.id,
      name: input.name || "Bez nazwy",
      manufacturer: input.manufacturer || "Nieznany producent",
      state: input.state,
      connection: input.connection,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
}

export function decodeMidiMessage(data: ArrayLike<number>): MidiDecodedMessage | null {
  if (data.length < 2) return null;
  const status = Number(data[0]) || 0;
  const command = status & 0xf0;
  const channel = status & 0x0f;
  const first = Math.min(127, Math.max(0, Number(data[1]) || 0));
  const second = Math.min(127, Math.max(0, Number(data[2]) || 0));

  if (command === 0x90) {
    return second === 0
      ? { type: "noteoff", channel, note: first, velocity: 0 }
      : { type: "noteon", channel, note: first, velocity: second };
  }
  if (command === 0x80) {
    return { type: "noteoff", channel, note: first, velocity: second };
  }
  if (command === 0xe0 && data.length >= 3) {
    const bend = (second * 128 + first - 8192) / 8192;
    return { type: "pitchbend", channel, value: Math.min(1, Math.max(-1, bend)) };
  }
  if (command === 0xb0 && data.length >= 3) {
    return { type: "cc", channel, controller: first, value: second };
  }
  return null;
}
