// Shared app state. Views register a refresh() so background polling can update them in place.
export const S = {
  user: null,
  config: { categories: [], conditions: [], orgTypes: [], demo: false, moderation: true, requireOrgDocument: true },
  refresh: null,        // set by the active view; called when new activity arrives
  cleanup: [],          // functions run when the view changes
  hooks: {},            // filled by main.js: render, openAuth, updateHeader
};

export function onLeave(fn) { S.cleanup.push(fn); }
export function runCleanup() {
  S.refresh = null;
  const fns = S.cleanup.splice(0);
  fns.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
}
export const isRole = (...roles) => !!S.user && roles.includes(S.user.role);
export const firstName = (n) => String(n || '').split(' ')[0];
