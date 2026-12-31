import { useEffect, useMemo, useRef, useState } from 'react';

const listboxId = 'station-search-listbox';

function optionId(index) {
  return `station-search-option-${index}`;
}

export default function StationSelect({ stations, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const selected = stations.find((station) => station.id === value) ?? null;
  const selectedLabel = selected
    ? `${selected.name} · ${selected.routeName}`
    : 'Select a station';

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return stations;
    return stations.filter((station) =>
      `${station.name} ${station.routeName} ${station.id}`.toLowerCase().includes(needle)
    );
  }, [stations, query]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  useEffect(() => {
    setHighlight(0);
  }, [query, open]);

  const choose = (station) => {
    onChange(station.id);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const handleKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setHighlight((index) => Math.min(filtered.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setHighlight((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      if (open && filtered[highlight]) {
        event.preventDefault();
        choose(filtered[highlight]);
      }
    } else if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
      inputRef.current?.blur();
    }
  };

  const activeIndex = Math.min(highlight, Math.max(0, filtered.length - 1));

  return (
    <div
      className={`station-select ${open ? 'open' : ''}`}
      ref={containerRef}
    >
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered.length > 0 ? optionId(activeIndex) : undefined}
        aria-label="Search and select a station"
        placeholder={selectedLabel}
        value={open ? query : selectedLabel}
        onFocus={() => {
          setOpen(true);
          setQuery('');
        }}
        onChange={(event) => {
          setOpen(true);
          setQuery(event.target.value);
        }}
        onKeyDown={handleKeyDown}
      />
      <svg
        className="station-select-search"
        viewBox="0 0 24 24"
        width="15"
        height="15"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      {open && (
        <div className="station-select-menu" role="listbox" id={listboxId}>
          {filtered.length === 0 ? (
            <div className="station-select-empty">No stations match “{query}”.</div>
          ) : (
            filtered.map((station, index) => (
              <button
                key={station.id}
                id={optionId(index)}
                type="button"
                role="option"
                aria-selected={station.id === value}
                className={`station-select-option ${
                  station.id === value ? 'selected' : ''
                } ${index === activeIndex ? 'highlighted' : ''}`}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => choose(station)}
              >
                <span
                  className="dot"
                  style={{ background: station.color }}
                />
                <span className="station-select-name">
                  <strong>{station.name}</strong>
                  <span className="muted">{station.routeName}</span>
                </span>
                <span className="station-select-value">
                  {station.total.toLocaleString('en-US')}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
