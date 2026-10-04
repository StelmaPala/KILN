import { useMemo, useState } from "react";
import { Music2, Play, Plus, Search, Star, Waves } from "lucide-react";
import type { BeatLibraryProps } from "./types";
import "./timeline.css";

const filters = ["All", "Drums", "Loops", "One Shots", "MIDI", "Generated", "Favorites"] as const;
type Filter = (typeof filters)[number];

export function BeatLibrary({
  items,
  onAdd,
  onPreview,
  onFavorite,
  filterSourceId,
}: BeatLibraryProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const visible = useMemo(
    () =>
      items.filter((item) => {
        if (filterSourceId && item.id !== filterSourceId) return false;
        if (
          !`${item.title} ${item.category} ${item.bpm || ""}`
            .toLowerCase()
            .includes(query.toLowerCase().trim())
        )
          return false;
        const category = item.category.toLowerCase().replace(/[-_]/g, " ");
        switch (filter) {
          case "Drums":
            return /drum|kick|snare|hat|clap|perkusja|perc|tom|rim|cowbell|zap|cymbal|808/.test(
              category,
            );
          case "Loops":
            return /loop/.test(category);
          case "One Shots":
            return (
              /one\s?shot|single/.test(category) ||
              (item.kind === "audio" && !/loop/.test(category))
            );
          case "MIDI":
            return item.kind === "midi";
          case "Generated":
            return item.generated;
          case "Favorites":
            return !!item.favorite;
          default:
            return true;
        }
      }),
    [items, query, filter, filterSourceId],
  );
  return (
    <aside className="beat-library" aria-label="Sound library">
      <header className="beat-library-heading">
        <div>
          <span className="beat-library-eyebrow">YOUR MATERIAL</span>
          <h2>Sound library</h2>
        </div>
        <span className="beat-library-count" aria-live="polite">
          {visible.length}
        </span>
      </header>
      <label className="beat-library-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search sound library"
          placeholder="Search sounds, MIDI..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="beat-library-filters" role="group" aria-label="Filter sound library">
        {filters.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={filter === name}
            onClick={() => setFilter(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {filterSourceId && <p className="beat-library-context">Showing the selected clip's source</p>}
      <div className="beat-library-items" role="list" aria-label="Available sounds">
        {visible.map((item) => (
          <article
            className="beat-library-item"
            key={item.id}
            role="listitem"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "copy";
              e.dataTransfer.setData("application/x-kiln-material", item.id);
              e.dataTransfer.setData("text/plain", item.id);
            }}
            aria-label={`${item.title}, ${item.kind}, ${item.category}`}
          >
            <div className="beat-library-item-title">
              {item.kind === "midi" ? (
                <Music2 size={16} aria-hidden="true" />
              ) : (
                <Waves size={16} aria-hidden="true" />
              )}
              <strong title={item.title}>{item.title}</strong>
              <button
                type="button"
                className="beat-library-icon"
                aria-label={`${item.favorite ? "Unfavorite" : "Favorite"} ${item.title}`}
                aria-pressed={!!item.favorite}
                onClick={() => onFavorite(item.id)}
              >
                <Star size={15} fill={item.favorite ? "currentColor" : "none"} />
              </button>
            </div>
            <div className="beat-library-miniature" aria-hidden="true">
              {item.kind === "midi"
                ? (item.midi?.notes.slice(0, 80) || []).map((note, index) => (
                    <i
                      key={index}
                      className="beat-library-note"
                      style={{
                        left: `${(note.step / Math.max(16, (item.midi?.bars || 1) * 16)) * 100}%`,
                        top: `${((127 - note.pitch) / 127) * 85}%`,
                        width: `${Math.max(1, (note.durationSteps / Math.max(16, (item.midi?.bars || 1) * 16)) * 100)}%`,
                      }}
                    />
                  ))
                : Array.from({ length: Math.min(48, item.peaks.length) }, (_, index) => (
                    <i
                      key={index}
                      style={{
                        height: `${Math.max(4, Math.abs(item.peaks[Math.floor((index / Math.min(48, item.peaks.length)) * item.peaks.length)]) * 100)}%`,
                      }}
                    />
                  ))}
            </div>
            <div className="beat-library-item-footer">
              <span>
                {item.category} - {item.bpm ? `${item.bpm} BPM` : `${item.duration.toFixed(1)}s`}
                {item.generated ? " - Generated" : ""}
              </span>
              <button
                className="beat-library-icon"
                type="button"
                aria-label={`Preview ${item.title}`}
                onClick={() => onPreview(item.id)}
              >
                <Play size={15} />
              </button>
              <button
                className="beat-library-icon"
                type="button"
                aria-label={`Add ${item.title} to arrangement`}
                onClick={() => onAdd(item.id)}
              >
                <Plus size={17} />
              </button>
            </div>
          </article>
        ))}
        {!visible.length && (
          <div className="beat-library-empty">
            <Music2 size={24} aria-hidden="true" />
            <strong>No matching sounds</strong>
            <p>
              {items.length
                ? "Try another category or search."
                : "Your imported and generated sounds will appear here."}
            </p>
            {(query || filter !== "All") && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setFilter("All");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>
      <footer className="beat-library-hint">Drag a sound onto a track, or use + to add.</footer>
    </aside>
  );
}
