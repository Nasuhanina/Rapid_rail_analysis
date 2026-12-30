export function formatDate(value) {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateRange(start, end) {
  if (!start || !end) return '';
  return `${formatDate(start)} – ${formatDate(end)}`;
}

export const STATION_CAPACITY = 50000;

export function capacityColor(value) {
  if (value >= 0.7) return '#ef4444';
  if (value >= 0.45) return '#f97316';
  if (value >= 0.25) return '#eab308';
  return '#22c55e';
}

export function formatMonth(value) {
  if (!value) return '';
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return value;
  return new Date(year, month - 1, 1).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });
}
