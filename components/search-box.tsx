"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { displayName } from "@/lib/format";

interface Result {
  cik: string;
  ticker: string;
  name: string;
  exchange?: string;
}

export function SearchBox({
  autoFocus = false,
  inputId,
}: {
  autoFocus?: boolean;
  inputId?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (query.trim().length < 1) {
      setResults([]);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        });
        const data = (await res.json()) as { results?: Result[]; error?: string };
        if (data.error) setError(data.error);
        else setError(null);
        setResults(data.results ?? []);
        setHighlight(0);
        setOpen(true);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Search is unavailable. Check the server log for the SEC response.");
        }
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    function onClickAway(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickAway);
    return () => document.removeEventListener("mousedown", onClickAway);
  }, []);

  function choose(r: Result) {
    setOpen(false);
    setQuery("");
    router.push(`/company/${r.cik}`);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => (h + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => (h - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[highlight]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={boxRef} className="relative w-full">
      <input
        id={inputId}
        type="text"
        value={query}
        autoFocus={autoFocus}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Search a borrower by name or ticker"
        aria-label="Search a borrower by name or ticker"
        aria-expanded={open}
        aria-controls="search-results"
        role="combobox"
        aria-autocomplete="list"
        className="border-line bg-surface text-ink placeholder:text-muted w-full rounded-md border px-3.5 py-2.5 text-[15px] outline-none"
      />

      {loading && (
        <span className="text-muted absolute right-3 top-1/2 -translate-y-1/2 text-xs">
          searching
        </span>
      )}

      {open && (results.length > 0 || error) && (
        <ul
          id="search-results"
          role="listbox"
          className="border-line bg-surface absolute z-20 mt-1.5 max-h-80 w-full overflow-auto rounded-md border py-1 shadow-lg"
        >
          {error && <li className="text-critical px-3 py-2 text-sm">{error}</li>}
          {results.map((r, i) => (
            <li key={r.cik + r.ticker} role="option" aria-selected={i === highlight}>
              <button
                type="button"
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(r)}
                className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left"
                style={{
                  background:
                    i === highlight
                      ? "color-mix(in oklab, var(--s1) 10%, var(--surface))"
                      : "transparent",
                }}
              >
                <span className="text-ink truncate text-sm">{displayName(r.name)}</span>
                <span className="shrink-0 whitespace-nowrap">
                  <span className="ident text-ink-2">{r.ticker}</span>
                  {r.exchange && (
                    <span className="text-muted ml-2 text-xs">{r.exchange}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
