/**
 * Changing the theme re-renders the whole app from the root, which resets
 * navigation. The tab that asked for the change is remembered here and the tab
 * bar opens on it again.
 */
let pending: string | null = null;
export const setReturnTab = (tab: string) => { pending = tab; };
export const takeReturnTab = (): string | undefined => { const t = pending; pending = null; return t ?? undefined; };
