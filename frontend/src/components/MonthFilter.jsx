import { useEffect, useRef, useState } from 'react';
import { formatMonth } from '../utils';

export default function MonthFilter({ value, months, onChange }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointer = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const label = value === 'all' ? 'All months' : formatMonth(value);

  const choose = (next) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <div
      className={`month-filter ${value !== 'all' ? 'active' : ''} ${open ? 'open' : ''}`}
      ref={containerRef}
    >
      <button
        type="button"
        className="month-filter-trigger"
        onClick={() => setOpen((previous) => !previous)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Filter data by month: ${label}`}
      >
        <svg
          className="month-filter-icon"
          viewBox="0 0 24 24"
          width="17"
          height="17"
          aria-hidden="true"
        >
          <path
            d="M7 2v2M17 2v2M4 9h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="month-filter-value">{label}</span>
        <svg
          className="month-filter-chevron"
          viewBox="0 0 24 24"
          width="14"
          height="14"
          aria-hidden="true"
        >
          <path
            d="M6 9l6 6 6-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <div className="month-filter-menu" role="listbox" aria-label="Month filter">
          <button
            type="button"
            role="option"
            aria-selected={value === 'all'}
            className={`month-option ${value === 'all' ? 'selected' : ''}`}
            onClick={() => choose('all')}
          >
            <span>All months</span>
            {value === 'all' && <span className="month-check">✓</span>}
          </button>
          {months.map((monthValue) => (
            <button
              key={monthValue}
              type="button"
              role="option"
              aria-selected={value === monthValue}
              className={`month-option ${value === monthValue ? 'selected' : ''}`}
              onClick={() => choose(monthValue)}
            >
              <span>{formatMonth(monthValue)}</span>
              {value === monthValue && <span className="month-check">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
