import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { LoaderCircle, Music2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n, type Language } from "@/lib/i18n";
import {
  deleteMidiTrainingSource,
  getMidiTrainingSources,
  importMidiSource,
  type MidiTrainingPattern,
  type MidiTrainingSource,
} from "@/lib/audio/midi-training";

function localizedCount(
  count: number,
  language: Language,
  one: string,
  few: string,
  many: string,
  englishOne: string,
  englishMany: string,
): string {
  if (language === "en") return `${count} ${count === 1 ? englishOne : englishMany}`;
  const lastTwo = count % 100;
  const last = count % 10;
  if (count === 1 || (last === 1 && lastTwo !== 11)) return `${count} ${one}`;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return `${count} ${few}`;
  return `${count} ${many}`;
}

const MIDI_ERROR_TRANSLATIONS: Record<string, string> = {
  "Plik MIDI jest niekompletny.": "The MIDI file is incomplete.",
  "Plik MIDI zawiera nieprawidłową długość zdarzenia.":
    "The MIDI file contains an invalid event length.",
  "Plik MIDI zawiera nieprawidłowy running status.":
    "The MIDI file contains an invalid running status.",
  "Plik MIDI zawiera niekompletne zdarzenie.": "The MIDI file contains an incomplete event.",
  "Plik MIDI zawiera nieobsługiwane zdarzenie systemowe.":
    "The MIDI file contains an unsupported system event.",
  "To nie jest prawidłowy plik Standard MIDI (.mid / .midi).":
    "This is not a valid Standard MIDI file (.mid / .midi).",
  "Nagłówek pliku MIDI jest niekompletny.": "The MIDI file header is incomplete.",
  "Format MIDI 2 nie jest obsługiwany; użyj pliku MIDI typu 0 lub 1.":
    "MIDI 2 format is not supported; use a type 0 or type 1 MIDI file.",
  "Plik MIDI musi używać standardowego podziału na uderzenia (PPQ).":
    "The MIDI file must use standard pulses per quarter note (PPQ).",
  "Plik MIDI zawiera uszkodzoną ścieżkę.": "The MIDI file contains a corrupted track.",
  "Ścieżka MIDI jest niekompletna.": "The MIDI track is incomplete.",
  "Nie znaleziono wystarczającej liczby nut melodycznych w pliku MIDI.":
    "Not enough melody notes were found in the MIDI file.",
  "Wybierz plik z rozszerzeniem .mid lub .midi.": "Choose a file with a .mid or .midi extension.",
  "Plik MIDI przekracza limit 10 MB.": "The MIDI file exceeds the 10 MB limit.",
};

function displayError(
  error: unknown,
  t: (polish: string, english: string) => string,
  fallbackPolish: string,
  fallbackEnglish: string,
) {
  if (!(error instanceof Error)) return t(fallbackPolish, fallbackEnglish);
  const translation = MIDI_ERROR_TRANSLATIONS[error.message];
  return translation ? t(error.message, translation) : error.message;
}

export function MidiTrainingPanel({
  onPatternsChange,
}: {
  onPatternsChange: (patterns: MidiTrainingPattern[]) => void;
}) {
  const { t, language } = useI18n();
  const [sources, setSources] = useState<MidiTrainingSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const applySources = useCallback(
    (next: MidiTrainingSource[]) => {
      setSources(next);
      onPatternsChange(next.flatMap((source) => source.patterns));
    },
    [onPatternsChange],
  );

  useEffect(() => {
    let active = true;
    void getMidiTrainingSources()
      .then((stored) => {
        if (active) applySources(stored);
      })
      .catch((error: unknown) => {
        if (!active) return;
        toast.error(
          displayError(
            error,
            t,
            "Nie udało się wczytać wzorców MIDI.",
            "Could not load MIDI patterns.",
          ),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applySources, t]);

  const importFiles = async (files: File[]) => {
    if (files.length === 0 || importing || loading) return;
    setImporting(true);
    const imported: MidiTrainingSource[] = [];
    const failures: string[] = [];
    try {
      for (const file of files) {
        try {
          imported.push(await importMidiSource(file));
        } catch (error) {
          failures.push(
            `${file.name}: ${displayError(error, t, "Nieznany błąd importu.", "Unknown import error.")}`,
          );
        }
      }

      if (imported.length > 0) {
        const next = [...imported, ...sources];
        applySources(next);
        toast.success(
          t(
            `Dodano ${localizedCount(imported.length, language, "plik", "pliki", "plików", "file", "files")} MIDI do lokalnego uczenia.`,
            `Added ${imported.length} MIDI ${imported.length === 1 ? "file" : "files"} for local training.`,
          ),
        );
      }
      if (failures.length > 0) {
        toast.error(failures.join("\n"), { duration: 8000 });
      }
    } finally {
      setImporting(false);
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    void importFiles(files);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void importFiles(Array.from(event.dataTransfer.files));
  };

  const removeSource = async (source: MidiTrainingSource) => {
    if (
      !window.confirm(
        t(
          `Usunąć wzorzec „${source.name}” z lokalnej biblioteki?`,
          `Delete “${source.name}” from the local library?`,
        ),
      )
    )
      return;
    try {
      await deleteMidiTrainingSource(source.id);
      applySources(sources.filter((item) => item.id !== source.id));
      toast.success(t(`Usunięto wzorzec „${source.name}”.`, `Deleted “${source.name}”.`));
    } catch (error) {
      toast.error(
        displayError(
          error,
          t,
          "Nie udało się usunąć wzorca MIDI.",
          "Could not delete the MIDI pattern.",
        ),
      );
      console.error(error);
    }
  };

  const patternCount = sources.reduce((total, source) => total + source.patterns.length, 0);
  const noteCount = sources.reduce(
    (total, source) =>
      total +
      source.patterns.reduce((patternTotal, pattern) => patternTotal + pattern.events.length, 0),
    0,
  );

  return (
    <section
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
      aria-labelledby="midi-training-title"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Music2 aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h3 id="midi-training-title" className="font-display text-base font-semibold">
              {t("Ucz melodie na swoich MIDI", "Train melodies with your MIDI")}
            </h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {t(
                "Dodaj pliki .mid lub .midi. Generator wyciągnie z nich rytm, kontur nut i długości dźwięków, a potem wykorzysta te wzorce w nowych klipach MIDI.",
                "Add .mid or .midi files. The generator will extract their rhythm, note contours, and durations, then use these patterns in new MIDI clips.",
              )}
            </p>
          </div>
        </div>
        <div className="shrink-0 rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
          {loading ? (
            <span className="inline-flex items-center gap-2">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              {t("Wczytywanie", "Loading")}
            </span>
          ) : (
            <>
              {localizedCount(sources.length, language, "plik", "pliki", "plików", "file", "files")}{" "}
              ·{" "}
              {localizedCount(
                patternCount,
                language,
                "fraza",
                "frazy",
                "fraz",
                "pattern",
                "patterns",
              )}{" "}
              · {localizedCount(noteCount, language, "nuta", "nuty", "nut", "note", "notes")}
            </>
          )}
        </div>
      </div>

      <div
        className={`mt-4 rounded-lg border border-dashed p-4 transition-colors ${
          dragging ? "border-primary bg-primary/5" : "border-border bg-background/60"
        }`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={handleDrop}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {t(
              "Upuść tu swoje MIDI albo wybierz kilka plików naraz. Analiza i zapis odbywają się lokalnie w tej przeglądarce.",
              "Drop your MIDI files here or select several at once. Analysis and storage happen locally in this browser.",
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => inputRef.current?.click()}
            disabled={importing || loading}
            className="shrink-0"
          >
            {importing ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Upload aria-hidden="true" />
            )}
            {importing
              ? t("Analizowanie MIDI", "Analyzing MIDI")
              : t("Dodaj pliki MIDI", "Add MIDI files")}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".mid,.midi,audio/midi,audio/x-midi"
            multiple
            className="sr-only"
            onChange={handleFileChange}
            aria-label={t(
              "Wybierz pliki MIDI do lokalnego uczenia",
              "Choose MIDI files for local training",
            )}
          />
        </div>
      </div>

      {sources.length > 0 && (
        <ul
          className="mt-3 divide-y divide-border"
          aria-label={t("Zaimportowane wzorce MIDI", "Imported MIDI patterns")}
        >
          {sources.map((source) => (
            <li
              key={source.id}
              className="flex items-center justify-between gap-3 py-2.5 first:pt-1"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{source.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {localizedCount(
                    source.patterns.length,
                    language,
                    "fraza",
                    "frazy",
                    "fraz",
                    "pattern",
                    "patterns",
                  )}{" "}
                  ·{" "}
                  {localizedCount(
                    source.patterns.reduce((count, pattern) => count + pattern.events.length, 0),
                    language,
                    "nuta",
                    "nuty",
                    "nut",
                    "note",
                    "notes",
                  )}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-10 shrink-0 text-muted-foreground hover:text-destructive"
                aria-label={t(`Usuń wzorzec ${source.name}`, `Delete pattern ${source.name}`)}
                onClick={() => void removeSource(source)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted-foreground" aria-live="polite">
        {t(
          "To lokalne uczenie przykładów, nie zewnętrzny model AI. Twoje przykłady pomagają kształtować generowane pętle.",
          "This is local example-based training, not an external AI model. Your examples help shape the generated loops.",
        )}
      </p>
    </section>
  );
}
