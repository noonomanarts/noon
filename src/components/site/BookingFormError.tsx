'use client';

import { useEffect, useRef } from 'react';

export default function BookingFormError({ message }: { message: string | null }) {
  const ref = useRef<HTMLDivElement>(null);

  // The button is at the bottom of a long form; bring the reason into view.
  useEffect(() => {
    if (message) ref.current?.scrollIntoView({ block: 'center' });
  }, [message]);

  if (!message) return null;

  return (
    <div
      ref={ref}
      role="alert"
      className="mb-6 border border-rose-200 bg-rose-50 px-4 py-3 text-base font-semibold text-rose-800 dark:border-rose-900/40 dark:bg-rose-900/20 dark:text-rose-300"
    >
      {message}
    </div>
  );
}
