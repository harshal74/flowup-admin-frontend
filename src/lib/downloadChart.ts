/**
 * Capture a DOM element as a PNG and trigger a browser download.
 * Uses html2canvas loaded on demand — zero impact on page load.
 *
 * Dark-mode fix: in the onclone callback we force every element to use
 * light-mode colours by injecting a style sheet that overrides all
 * Tailwind dark-mode classes and CSS variables to their light equivalents.
 * The live page is NEVER visually affected — only the off-screen clone.
 */
export async function downloadChartAsPng(
  element: HTMLElement | null,
  filename: string
): Promise<void> {
  if (!element) return;

  const html2canvas = (await import('html2canvas')).default;

  const canvas = await html2canvas(element, {
    backgroundColor: '#ffffff',
    scale: 2,           // 2× resolution — sharp on retina and when printed
    useCORS: true,
    logging: false,
    onclone: (_doc, el) => {
      // ── Force light-mode on the entire cloned subtree ───────────
      // 1. Override Tailwind CSS custom properties to their light values.
      el.style.setProperty('--tw-bg-opacity', '1');
      el.style.background = '#ffffff';
      el.style.padding    = '20px';
      el.style.borderRadius = '12px';

      // 2. Inject a stylesheet that strips every dark: variant class from
      //    the clone and replaces key colour tokens with light values.
      const style = el.ownerDocument.createElement('style');
      style.textContent = `
        /* Reset dark-mode Tailwind CSS variable overrides */
        *, *::before, *::after {
          --tw-text-opacity: 1 !important;
          --tw-bg-opacity: 1 !important;
          --tw-border-opacity: 1 !important;
        }

        /* Background overrides — dark slate shades → white / near-white */
        .dark\\:bg-secondary-800, .dark\\:bg-secondary-700\\/50,
        .dark\\:bg-secondary-700, .dark\\:bg-secondary-900,
        [class*="dark:bg-"] { background-color: #ffffff !important; }

        /* Text overrides — dark mode text (near-white) → dark */
        .dark\\:text-white,
        .dark\\:text-secondary-100,
        .dark\\:text-secondary-200,
        .dark\\:text-secondary-300,
        [class*="dark:text-white"],
        [class*="dark:text-secondary-1"],
        [class*="dark:text-secondary-2"],
        [class*="dark:text-secondary-3"] { color: #111827 !important; }

        /* Muted text */
        .dark\\:text-secondary-400,
        .dark\\:text-secondary-500,
        [class*="dark:text-secondary-4"],
        [class*="dark:text-secondary-5"] { color: #6b7280 !important; }

        /* Border overrides */
        .dark\\:border-secondary-700,
        .dark\\:border-secondary-600,
        [class*="dark:border-secondary-"] { border-color: #e5e7eb !important; }

        /* Recharts axis / grid text — always readable */
        text, tspan { fill: #374151 !important; }
        .recharts-cartesian-grid line { stroke: #e5e7eb !important; }

        /* Card backgrounds */
        .card { background: #ffffff !important; }
      `;
      el.ownerDocument.head.appendChild(style);

      // 3. Also force body background white so no bleed-through
      el.ownerDocument.body.style.background = '#ffffff';
    },
  });

  const url = canvas.toDataURL('image/png');
  const a   = document.createElement('a');
  a.href     = url;
  // Sanitise filename: keep alphanumerics, spaces, hyphens, underscores
  a.download = `${filename.replace(/[^a-zA-Z0-9\s\-_]/g, '').replace(/\s+/g, '-')}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
