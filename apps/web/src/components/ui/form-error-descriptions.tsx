import { useEffect } from 'react';

let nextId = 0;

export function FormErrorDescriptions() {
  useEffect(() => {
    const linked = new Map<Element, Set<string>>();
    let submitted: HTMLFormElement | null = null;

    function onSubmit(event: Event) {
      if (event.target instanceof HTMLFormElement) submitted = event.target;
    }

    function update() {
      const desired = new Map<Element, Set<string>>();
      for (const alert of document.querySelectorAll<HTMLElement>(
        'main [role="alert"]',
      )) {
        if (!alert.textContent?.trim()) continue;
        let form = alert.closest('form');
        if (!form) {
          const container = alert.closest('section');
          if (!container) continue;
          if (submitted && container.contains(submitted)) {
            form = submitted;
          } else {
            const forms = container.querySelectorAll('form');
            if (forms.length === 1) form = forms[0]!;
          }
        }
        if (!form) continue;
        if (!alert.id) alert.id = `monvra-form-error-${++nextId}`;
        for (const control of form.querySelectorAll(
          'input:not([type="hidden"]), select, textarea',
        )) {
          const ids = desired.get(control) ?? new Set<string>();
          ids.add(alert.id);
          desired.set(control, ids);
        }
      }

      for (const control of new Set([...linked.keys(), ...desired.keys()])) {
        const previous = linked.get(control) ?? new Set<string>();
        const current = (control.getAttribute('aria-describedby') ?? '')
          .split(/\s+/)
          .filter((id) => id && !previous.has(id));
        const next = [
          ...new Set([...current, ...(desired.get(control) ?? [])]),
        ];
        const value = next.join(' ');
        if (value !== (control.getAttribute('aria-describedby') ?? '')) {
          if (value) control.setAttribute('aria-describedby', value);
          else control.removeAttribute('aria-describedby');
        }
      }
      linked.clear();
      for (const [control, ids] of desired) linked.set(control, ids);
    }

    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    document.addEventListener('submit', onSubmit, true);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener('submit', onSubmit, true);
    };
  }, []);

  return null;
}
