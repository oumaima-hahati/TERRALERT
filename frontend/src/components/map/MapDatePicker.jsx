import {t} from '../../i18n/ui.mjs';
import { useState } from 'react';
import { CalendarDays } from 'lucide-react';

const MONTHS = [
  'January', 'February', 'March', 'April',
  'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'
];

const pad = value => String(value).padStart(2, '0');

export function MapDatePicker({ name, defaultValue }) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);

  const [day, month, year] = value.split('-');

  const [y, setY] = useState(Number(year) || 2025);
  const [m, setM] = useState(Number(month) || 1);

  const days = new Date(y, m, 0).getDate();
  const offset =
    (new Date(y, m - 1, 1).getDay() + 6) % 7;

  function chooseDay(d) {
    setValue(`${pad(d)}-${pad(m)}-${y}`);
    setOpen(false);
  }

  return (
    <div className="map-date-picker"
      onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false);
      }}>
      <div className="map-date-field">
        <input
          type="text"
          name={name}
          className="map-date-input"
          value={value}
          maxLength={10}
          placeholder="DD-MM-YYYY"
          required
          onChange={event => {
            setValue(event.target.value);
            event.target.setCustomValidity('');
          }}
        />

        <button
          type="button"
          className="map-calendar-toggle"
          aria-label={`Choose ${name} date`}
          aria-expanded={open}
          onClick={() => {
            if (!open) {
              setY(Number(year) || 2025);
              setM(Math.min(12, Math.max(1, Number(month) || 1)));
            }
            setOpen(!open);
          }}
        >
          <CalendarDays size={16} />
        </button>
      </div>

      {open && (
        <div className="map-calendar-popup">
          <div className="map-calendar-selectors">
            <select
              aria-label={t("Year")}
              value={y}
              onChange={event => setY(Number(event.target.value))}
            >
              {Array.from({ length: 25 }, (_, i) => 2025 - i)
                .map(yr => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
            </select>

            <select
              aria-label={t("Month")}
              value={m}
              onChange={event => setM(Number(event.target.value))}
            >
              {MONTHS.map((label, i) => (
                <option key={label} value={i + 1}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="map-calendar-grid">
            {['Mo','Tu','We','Th','Fr','Sa','Su'].map(d => (
              <small key={d}>{d}</small>
            ))}

            {Array.from({ length: offset }, (_, i) => (
              <span key={`empty-${i}`} />
            ))}

            {Array.from({ length: days }, (_, i) => i + 1)
              .map(d => (
                <button
                  type="button"
                  key={d}
                  aria-pressed={
                    Number(day) === d &&
                    Number(month) === m &&
                    Number(year) === y
                  }
                  onClick={() => chooseDay(d)}
                >
                  {d}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
