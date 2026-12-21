import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';

/**
 * Searchable wrapper for a native select.
 * Keeps the native select's value/required behaviour while making long stock
 * lists practical to search on desktop and mobile.
 */
export default function SearchableSelect({
  value = '',
  onChange,
  options = [],
  placeholder = 'Search by code, size or specification…',
  selectPlaceholder = 'Select an option',
  selectClassName = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm',
  required = false,
  disabled = false,
  resultLabel = 'matching options'
}) {
  const [query, setQuery] = useState('');
  const filteredOptions = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return options;
    return options.filter(option => {
      const text = `${option.label || ''} ${option.searchText || ''}`.toLowerCase();
      return tokens.every(token => text.includes(token));
    });
  }, [options, query]);

  const selectedOption = options.find(option => String(option.value) === String(value));
  const visibleOptions = selectedOption && !filteredOptions.some(option => String(option.value) === String(value))
    ? [selectedOption, ...filteredOptions]
    : filteredOptions;

  return (
    <div className="w-full min-w-0 space-y-1.5">
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={placeholder}
          className="block min-w-0 w-full max-w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-9 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={13} />
          </button>
        )}
      </div>
      <select
        required={required}
        disabled={disabled}
        value={value}
        onChange={event => onChange?.(event.target.value)}
        className={`${selectClassName} block min-w-0 w-full max-w-full` }
      >
        <option value="">{selectPlaceholder}</option>
        {visibleOptions.map(option => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <p className="break-words text-[11px] leading-4 text-slate-400">
        {filteredOptions.length} {resultLabel}{query ? ' found' : ' available'}
        {query && filteredOptions.length === 0 ? ' — try a different code or specification' : ''}
      </p>
    </div>
  );
}
