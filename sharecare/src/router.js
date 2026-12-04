'use strict';
// A very small router: add('GET', '/api/items/:id', { auth: true, roles: ['donor'] }, handler)

class Router {
  constructor() { this.routes = []; }

  add(method, pattern, opts, handler) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, re, keys, opts, handler });
  }

  match(method, pathname) {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const m = route.re.exec(pathname);
      if (!m) continue;
      const params = {};
      route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route, params };
    }
    return null;
  }
}

// Handy option presets
const PUBLIC = { auth: false };
const LOGGED_IN = { auth: true };
const role = (...roles) => ({ auth: true, roles });

module.exports = { Router, PUBLIC, LOGGED_IN, role };
