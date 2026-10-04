import { useCallback, useEffect, useRef, useState } from "react";
import type { BeatAsset, BeatProject } from "@/lib/beatmaker/types";
import { BeatHistory, createBeatProject } from "@/lib/beatmaker/project";
import {
  loadBeatProject,
  saveBeatProject,
  loadBeatAsset,
  deleteBeatProject,
} from "@/lib/beatmaker/persistence";
import { ensureNoteIds } from "@/lib/audio/midi-editing";

const LAST = "kiln.beatmaker.lastProject";
function normalize(project: BeatProject): BeatProject {
  return {
    ...project,
    patterns: Object.fromEntries(
      Object.entries(project.patterns).map(([id, pattern]) => [
        id,
        { ...pattern, midi: ensureNoteIds(pattern.midi) },
      ]),
    ),
  };
}
export function useBeatProject() {
  const history = useRef(new BeatHistory(createBeatProject()));
  const current = useRef(history.current.current);
  const [project, setProject] = useState(current.current);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<"Saving" | "Saved" | "Unsaved">("Unsaved");
  const [error, setError] = useState("");
  const assets = useRef(new Map<string, BeatAsset>());
  const revision = useRef(0);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const deleted = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialized = useRef<Promise<void> | null>(null);
  const resolveReady = useRef<(() => void) | null>(null);
  if (!initialized.current)
    initialized.current = new Promise<void>((resolve) => {
      resolveReady.current = resolve;
    });
  const publish = useCallback((next: BeatProject) => {
    current.current = next;
    revision.current++;
    setProject(next);
    setStatus("Unsaved");
  }, []);
  const commit = useCallback(
    (next: BeatProject | ((old: BeatProject) => BeatProject)) => {
      const candidate = typeof next === "function" ? next(current.current) : next;
      if (candidate === current.current) return;
      const value = normalize({
        ...candidate,
        updatedAt: Date.now(),
      });
      history.current.commit(value);
      publish(history.current.current);
    },
    [publish],
  );
  const reset = useCallback(
    (next: BeatProject) => {
      history.current.reset(normalize(next));
      publish(history.current.current);
      try {
        localStorage.setItem(LAST, next.id);
      } catch {
        /* Storage can be unavailable. */
      }
    },
    [publish],
  );
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const id = localStorage.getItem(LAST);
        const restored = id ? await loadBeatProject(id) : null;
        if (live && restored) {
          history.current.reset(normalize(restored));
          current.current = history.current.current;
          setProject(current.current);
          setStatus("Saved");
        }
      } catch (cause) {
        if (live) setError(`Could not restore project: ${String(cause)}`);
      } finally {
        if (live) {
          setReady(true);
          resolveReady.current?.();
        }
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  const save = useCallback(async () => {
    await initialized.current;
    const snapshot = current.current,
      version = revision.current;
    if (deleted.current.has(snapshot.id)) return;
    const pending = [...assets.current.values()].filter((asset) =>
      Object.hasOwn(snapshot.assets, asset.id),
    );
    setStatus("Saving");
    const write = writes.current
      .catch(() => {})
      .then(async () => {
        if (deleted.current.has(snapshot.id)) return;
        await saveBeatProject(snapshot, pending);
        try {
          if (current.current.id === snapshot.id) localStorage.setItem(LAST, snapshot.id);
        } catch {
          /* optional preference */
        }
        if (revision.current === version) {
          setStatus("Saved");
          setError("");
        }
      });
    writes.current = write;
    try {
      await write;
    } catch (cause) {
      if (revision.current === version) {
        setStatus("Unsaved");
        setError(`Save failed: ${String(cause)}`);
      }
      throw cause;
    }
  }, []);
  useEffect(() => {
    if (!ready) return;
    timer.current = setTimeout(() => {
      void save().catch(() => {});
    }, 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [project, ready, save]);
  const deleteCurrent = useCallback(async () => {
    await initialized.current;
    const id = current.current.id;
    if (timer.current) clearTimeout(timer.current);
    deleted.current.add(id);
    // Switch synchronously before awaiting storage; no later debounce can capture the deleted ID.
    reset(createBeatProject());
    const removal = writes.current.catch(() => {}).then(() => deleteBeatProject(id));
    writes.current = removal;
    await removal;
  }, [reset]);
  const resolveAsset = useCallback(async (id: string) => {
    const cached = assets.current.get(id);
    if (cached) return cached;
    const loaded = await loadBeatAsset(id);
    if (!loaded) throw new Error(`Missing audio asset ${id}`);
    assets.current.set(id, loaded);
    return loaded;
  }, []);
  return {
    project,
    current,
    ready,
    initialized,
    history,
    commit,
    reset,
    save,
    status,
    error,
    setError,
    assets,
    resolveAsset,
    deleteCurrent,
    undo: () => publish(history.current.undo()),
    redo: () => publish(history.current.redo()),
    flush: () => writes.current,
  };
}
