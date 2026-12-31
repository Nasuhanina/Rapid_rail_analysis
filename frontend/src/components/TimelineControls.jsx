import { formatClock } from '../simulation';

const SPEEDS = [
  { value: 1, hint: 'Real time' },
  { value: 10, hint: '10x speed' },
  { value: 60, hint: 'Full day in 24 minutes' },
  { value: 144, hint: 'Full day in 10 minutes' },
  { value: 300, hint: 'Full day in 4.8 minutes' },
];
const DAY_OPTIONS = [
  { value: 'MonFri', label: 'Weekday', short: 'Wkday' },
  { value: 'Sat', label: 'Saturday', short: 'Sat' },
  { value: 'Sun', label: 'Sunday', short: 'Sun' },
];

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M8 5v14l11-7z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />
    </svg>
  );
}

export default function TimelineControls({
  playing,
  onTogglePlay,
  speed,
  onChangeSpeed,
  service,
  onChangeService,
  displayTime,
  onSetTime,
  stepMode,
  onToggleStepMode,
  onStep,
  compact = false,
}) {
  if (compact) {
    return (
      <div className="timeline compact">
        <button
          type="button"
          className="play-btn small"
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause simulation' : 'Play simulation'}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <span className="compact-clock">{formatClock(displayTime)}</span>
        <button
          type="button"
          title="Advance in 10-minute snapshot steps"
          className={`step-toggle ${stepMode ? 'active' : ''}`}
          aria-pressed={stepMode}
          onClick={onToggleStepMode}
        >
          10-min steps
        </button>
        <button
          type="button"
          title="Advance 10 minutes"
          className="step-toggle"
          onClick={onStep}
          disabled={stepMode && playing}
        >
          Step +10m
        </button>
        <input
          type="range"
          className="time-slider compact"
          min="0"
          max="86399"
          step="60"
          value={Math.floor(displayTime)}
          onChange={(event) => onSetTime(Number(event.target.value))}
          aria-label="Time of day"
        />
        <div className="speed-group compact">
          {SPEEDS.map((option) => (
            <button
              key={option.value}
              type="button"
              title={option.hint}
              className={speed === option.value ? 'active' : ''}
              aria-pressed={speed === option.value}
              onClick={() => onChangeSpeed(option.value)}
            >
              ×{option.value}
            </button>
          ))}
        </div>
        <div className="segmented compact">
          {DAY_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={service === option.value ? 'active' : ''}
              aria-pressed={service === option.value}
              aria-label={`${option.label} service`}
              onClick={() => onChangeService(option.value)}
            >
              {option.short}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="timeline">
      <div className="timeline-head">
        <div>
          <span className="eyebrow">Simulation time</span>
          <div className="clock">{formatClock(displayTime)}</div>
        </div>
        <button
          type="button"
          className="play-btn"
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause simulation' : 'Play simulation'}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      </div>

      <input
        type="range"
        className="time-slider"
        min="0"
        max="86399"
        step="60"
        value={Math.floor(displayTime)}
        onChange={(event) => onSetTime(Number(event.target.value))}
        aria-label="Time of day"
      />
      <div className="slider-labels">
        <span>00:00</span>
        <span>12:00</span>
        <span>24:00</span>
      </div>

      <div className="timeline-row">
        <span className="eyebrow">Speed</span>
        <div className="speed-group">
          {SPEEDS.map((option) => (
            <button
              key={option.value}
              type="button"
              title={option.hint}
              className={speed === option.value ? 'active' : ''}
              aria-pressed={speed === option.value}
              onClick={() => onChangeSpeed(option.value)}
            >
              ×{option.value}
            </button>
          ))}
        </div>
      </div>

      <div className="timeline-row">
        <span className="eyebrow">Service day</span>
        <div className="segmented">
          {DAY_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={service === option.value ? 'active' : ''}
              aria-pressed={service === option.value}
              onClick={() => onChangeService(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="timeline-row">
        <span className="eyebrow">Snapshots</span>
        <div className="speed-group">
          <button
            type="button"
            title="Advance the simulation in 10-minute jumps"
            className={stepMode ? 'active' : ''}
            aria-pressed={stepMode}
            onClick={onToggleStepMode}
          >
            10-min steps
          </button>
          <button
            type="button"
            onClick={onStep}
            title="Advance 10 minutes"
            disabled={stepMode && playing}
          >
            Step +10m
          </button>
        </div>
      </div>
    </div>
  );
}
