// The site's pages and their tab titles. The server answers these addresses with the app, and the browser
// picks what to show by the same list, so a new page is added here once.
const titles = {
  '/': 'Quillfish Harbour Grill',
  '/menu': 'Menu | Quillfish Harbour Grill',
  '/harbour': 'By the water | Quillfish Harbour Grill',
  '/hours': 'Hours | Quillfish Harbour Grill',
  '/book': 'Book a table | Quillfish Harbour Grill',
} as const;

export type PagePath = keyof typeof titles;
export const pagePaths = Object.keys(titles) as PagePath[];

// Input: an address path. Output: the page it names, or nothing. "/menu/" is the same page as "/menu".
export function pageAt(path: string): PagePath | undefined {
  const trimmed = path.replace(/(.)\/$/, '$1');
  return pagePaths.find((page) => page === trimmed);
}

// Input: an address path. Output: the title for the browser tab.
export function pageTitle(path: string): string {
  const page = pageAt(path);
  return page ? titles[page] : 'Page not found | Quillfish Harbour Grill';
}
