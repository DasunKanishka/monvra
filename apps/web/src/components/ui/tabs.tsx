import { type KeyboardEvent, type ReactNode, useId, useState } from 'react';
import { cn } from '../../lib/cn';

type Tab = { id: string; label: string; content: ReactNode };

// Every panel stays mounted, so a half-filled form survives a change of tab.
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const prefix = useId();
  const [selectedId, setSelectedId] = useState(tabs[0]?.id);
  // Falls back to the first tab when the selected one is no longer offered.
  const selected = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === selectedId),
  );

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Alt and an arrow is the browser's Back or Forward.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const next = {
      ArrowRight: (selected + 1) % tabs.length,
      ArrowLeft: (selected - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    const tab = next === undefined ? undefined : tabs[next];
    if (!tab) return;
    event.preventDefault();
    setSelectedId(tab.id);
    document.getElementById(`${prefix}-tab-${tab.id}`)?.focus();
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex flex-wrap gap-x-gutter-lg border-b border-outline-variant"
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${prefix}-tab-${tab.id}`}
            aria-selected={index === selected}
            aria-controls={`${prefix}-panel-${tab.id}`}
            tabIndex={index === selected ? 0 : -1}
            onClick={() => setSelectedId(tab.id)}
            className={cn(
              'min-h-11 min-w-11 cursor-pointer border-b-2 py-gutter-sm text-label-lg transition-colors',
              // `secondary`, because the design's light brass is below 3:1.
              index === selected
                ? 'border-secondary text-on-surface'
                : 'border-transparent text-on-surface-variant hover:text-on-surface',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${prefix}-panel-${tab.id}`}
          aria-labelledby={`${prefix}-tab-${tab.id}`}
          tabIndex={0}
          hidden={index !== selected}
          className="pt-gutter-md text-body-md"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
