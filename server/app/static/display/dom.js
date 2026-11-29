export const $ = (id) => document.getElementById(id);
export const design = getComputedStyle(document.documentElement);
export const numbers = (name) => design.getPropertyValue(name).trim().split(/\s+/).map(Number);
export const pct = (x) => `${Math.round(100 * x)}%`;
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
