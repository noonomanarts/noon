'use client';

import { useEffect } from 'react';

/**
 * On phones the panel shows each table row as a card (see globals.css), and
 * every value needs its column name next to it. This copies the headings into
 * `data-label`, so tables stay plain markup and new ones work without changes.
 */
function labelTables() {
  for (const table of document.querySelectorAll<HTMLTableElement>('.admin-panel table:not(.table-plain)')) {
    const headings = Array.from(table.tHead?.rows[0]?.cells ?? [], (cell) => cell.textContent?.trim() ?? '');
    if (headings.length === 0) continue;

    for (const body of table.tBodies) {
      for (const row of body.rows) {
        Array.from(row.cells).forEach((cell, index) => {
          const label = cell.colSpan > 1 ? '' : headings[index];
          if (label && cell.dataset.label !== label) cell.dataset.label = label;
        });
      }
    }
  }
}

export default function AdminTableLabels() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(labelTables);
    };

    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return null;
}
