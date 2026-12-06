import {t} from '../../i18n/ui.mjs';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { useId, useState } from 'react';
import { Search } from 'lucide-react';

const searchText = value => (value ?? '').normalize('NFKD').replace(/\p{Mark}/gu, '').trim().toLowerCase();

export function CommuneSearch({ entries, selected, onSelect }) {
  const reduced = useReducedMotion();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const matches = entries.filter(({ code, name, arabicName }) =>
    [code, name, arabicName].some(value => searchText(value).includes(searchText(query))),
  );

  function choose(entry) {
    onSelect(entry);
    setOpen(false);
    setQuery('');
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
    }
    if (event.key === 'Enter' && open && matches[active]) {
      event.preventDefault();
      choose(matches[active]);
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      if (matches.length) setActive(open ? (active + step + matches.length) % matches.length : 0);
    }
  }

  return (
    <div className="commune-search">
      <div className="search-field">
        <Search size={17} aria-hidden="true" />
        <input
          aria-label="Find a commune in Tangier"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && matches[active] ? listId + '-' + active : undefined}
          value={open ? query : selected?.name ?? query}
          placeholder="Find a commune"
          onFocus={() => { setActive(0); setOpen(true); }}
          onBlur={() => setOpen(false)}
          onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true); }}
          onKeyDown={onKeyDown}
        />
      </div>
      <AnimatePresence>{open && <m.ul key={listId} className="search-results" role="listbox" id={listId}
          aria-label="Tangier communes" initial={reduced ? false : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .18 }}>
            {matches.map((entry, index) => (
              <li key={entry.code} id={listId + '-' + index} role="option" aria-selected={index === active}
                onPointerDown={event => event.preventDefault()} onClick={() => choose(entry)}>
                <span>{entry.name}</span>
                <small>{entry.arabicName || entry.code}</small>
              </li>
            ))}
        </m.ul>}</AnimatePresence>
      {open && !matches.length && <p className="search-empty" role="status">{t("No matching communes.")}</p>}
    </div>
  );
}
