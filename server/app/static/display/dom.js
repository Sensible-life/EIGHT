export const $ = (id) => document.getElementById(id);
export const design = getComputedStyle(document.documentElement);
export const numbers = (name) => design.getPropertyValue(name).trim().split(/\s+/).map(Number);
export const pct = (x) => `${Math.round(100 * x)}%`;
// A box with a quiet scroll bar (class "scroll-quiet" in display.css): the bar shows only while the box scrolls
// and for a moment after
export const quietScrollbar = (el, ms = 800) => {
  let timer;
  el.addEventListener(
    'scroll',
    () => {
      el.classList.add('scrolling');
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove('scrolling'), ms);
    },
    { passive: true },
  );
};
export const fill = (dl, rows) => {
  dl.textContent = '';
  for (const [k, v] of rows) {
    const dt = document.createElement('dt'),
      dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = v;
    dl.append(dt, dd);
  }
};
