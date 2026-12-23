"use client";

import { useState } from "react";
import { FieldError } from "@/components/action-form";

export function StarPicker({ value }: { value: number }) {
  const [v, setV] = useState(value);
  return (
    <fieldset>
      <legend className="tl-label">Stars</legend>
      <div className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name="rating" value={n} checked={v === n} onChange={() => setV(n)} className="peer sr-only" />
            <svg width="44" height="44" viewBox="0 0 44 44" className="rounded peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-brand-600" aria-hidden="true"><path d="M22 9l4 8.4 9 1.2-6.6 6.3 1.7 9.1L22 29.6 13.9 34l1.7-9.1L9 18.6l9-1.2z" fill={n <= v ? "#e5a50a" : "none"} stroke={n <= v ? "#e5a50a" : "currentColor"} strokeWidth="1.6" strokeLinejoin="round" /></svg>
            <span className="sr-only">{n} {n === 1 ? "star" : "stars"}</span>
          </label>
        ))}
      </div>
      <FieldError name="rating" />
    </fieldset>
  );
}
