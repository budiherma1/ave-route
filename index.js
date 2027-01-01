'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const express = require('express');

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];
const ANY_METHODS = ['get', 'post', 'put', 'delete', 'patch'];

const RESOURCE_ACTIONS = [
	{ action: 'index', methods: ['get'], suffix: '' },
	{ action: 'create', methods: ['get'], suffix: '/create' },
	{ action: 'store', methods: ['post'], suffix: '' },
	{ action: 'show', methods: ['get'], suffix: '/:param' },
	{ action: 'edit', methods: ['get'], suffix: '/:param/edit' },
	{ action: 'update', methods: ['put', 'patch'], suffix: '/:param' },
	{ action: 'destroy', methods: ['delete'], suffix: '/:param' },
];

// A URL or Express path without double slashes and without a slash at the end.
function cleanPath(value) {
	return value.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1') || '/';
}

// Join path segments into one clean express path: "/a//b/" + "c" -> "/a/b/c"
// An Express 5 optional group brings its own slash: "/users/" + "{/:tab}" -> "/users{/:tab}"
function joinPath(...parts) {
	const joined = parts
		.filter((p) => p !== undefined && p !== null && p !== '')
		.map(String)
		.reduce((all, p) => (p.startsWith('{/') ? all.replace(/\/+$/, '') + p : `${all}/${p}`), '');
	return cleanPath(joined);
}

function toArray(value) {
	if (value === undefined || value === null) return [];
	return Array.isArray(value) ? value : [value];
}

function isClass(value) {
	return typeof value === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(value));
}

// "Name" of an imported controller or middleware, for messages and routes().
function nameOf(value, fallback) {
	return (value && (value.name || (value.constructor && value.constructor.name))) || fallback;
}

function handlerName(handler) {
	if (typeof handler === 'function') return handler.name || 'Closure';
	return Array.isArray(handler) ? `${nameOf(handler[0], 'Controller')}@${handler[1]}` : handler;
}

function middlewareName(mid) {
	if (typeof mid === 'function') return mid.name || 'Closure';
	return mid && typeof mid === 'object' ? nameOf(mid, 'Object') : String(mid);
}

// A path can be a string, a RegExp or an array of both.
function pathName(value) {
	return toArray(value).map(String).join(', ');
}

// Run a handler and forward sync throws / rejected promises to next(err).
function wrap(fn) {
	return function aveRouteHandler(req, res, next) {
		// next(undefined) would continue to the next handler, past a middleware that just failed.
		const fail = (err) => next(err || new Error('ave-route: a handler or middleware failed without an error'));
		try {
			const result = fn(req, res, next);
			if (result && typeof result.then === 'function') {
				result.then(undefined, fail);
			}
		} catch (err) {
			fail(err);
		}
	};
}

// The folder that holds node_modules. pnpm and other linked installs keep the real files in
// a hidden store, "<root>/node_modules/.pnpm/<package>/node_modules/...", so look for that first.
function projectRoot(dir) {
	const store = /^(.*?)[\\/]node_modules[\\/]\.[^\\/]+[\\/]/.exec(dir);
	return store ? path.resolve(store[1] + path.sep) : path.resolve(dir, '../../..');
}

// Load a controller or middleware file. Returns the objects to look for the method on, in order.
async function loadModule(file) {
	let mod;
	try {
		mod = await import(pathToFileURL(file).href);
	} catch (cause) {
		const err = cause && typeof cause === 'object' ? cause : new Error(String(cause));
		err.message = `ave-route: cannot load "${file}": ${err.message}`;
		throw err;
	}
	const value = mod && mod.default !== undefined ? mod.default : mod;
	const found = [value];
	// TypeScript compiles `export default X` to CommonJS as { __esModule: true, default: X }.
	if (value && value.__esModule && value.default !== undefined) found.push(value.default);
	// A class export is instantiated once and reused.
	return found.map((v) => (isClass(v) ? new v() : v));
}

function loadOnce(file, cache) {
	if (!cache.files[file]) cache.files[file] = loadModule(file);
	return cache.files[file];
}

// An imported class is instantiated once per router, an instance is used as is.
function instanceOf(value, cache) {
	if (!isClass(value)) return value;
	if (!cache.classes.has(value)) cache.classes.set(value, new value());
	return cache.classes.get(value);
}

// Query string from an object, without its undefined and null values. Also takes what
// URLSearchParams takes: a string, a list of pairs or another URLSearchParams.
function toQuery(query) {
	if (!query) return '';
	const pairs = typeof query[Symbol.iterator] === 'function'
		? query
		: Object.entries(query).filter(([, value]) => value !== undefined && value !== null);
	return new URLSearchParams(pairs).toString();
}

class RouteHandle {
	constructor(router, routes) {
		this._router = router;
		this._routes = routes;
	}

	// Give the route a name, usable with router.url(name, params).
	name(name) {
		if (this._routes.length !== 1) {
			throw new Error('ave-route: name() can only be used on a single route');
		}
		const route = this._routes[0];
		const fullName = route.namePrefix + name;
		if (this._router.namedRoutes[fullName]) {
			throw new Error(`ave-route: route name "${fullName}" is already used`);
		}
		route.name = fullName;
		this._router.namedRoutes[fullName] = route;
		return this;
	}

	// Add middleware to the route(s), after any group middleware.
	middleware(mid) {
		for (const route of this._routes) {
			route.middleware = route.middleware.concat(toArray(mid));
		}
		return this;
	}
}

class aveRoute {

	constructor() {
		this.basePath = projectRoot(__dirname);
		this.c_path = '/app/Controllers/';
		this.m_path = '/app/Middleware/';
		this.m_met = 'handle';
		this.router = express.Router();
		this.express = this.router;
		this.allRoutes = [];
		this.namedRoutes = Object.create(null);
		this.stack = [];
		this.initialized = false;
		this.pending = null;
	}

	static Router() {
		return new this();
	}

	config({ basePath, controller, middleware } = {}) {
		if (basePath) this.basePath = path.resolve(basePath);
		if (controller && controller.path) this.c_path = controller.path;
		if (middleware && middleware.path) this.m_path = middleware.path;
		if (middleware && middleware.method) this.m_met = middleware.method;
		return this;
	}

	get(pt, ct, mid) { return this.proceed('get', pt, ct, mid); }
	post(pt, ct, mid) { return this.proceed('post', pt, ct, mid); }
	put(pt, ct, mid) { return this.proceed('put', pt, ct, mid); }
	delete(pt, ct, mid) { return this.proceed('delete', pt, ct, mid); }
	patch(pt, ct, mid) { return this.proceed('patch', pt, ct, mid); }
	options(pt, ct, mid) { return this.proceed('options', pt, ct, mid); }
	head(pt, ct, mid) { return this.proceed('head', pt, ct, mid); }

	match(rt, pt, ct, mid) {
		return this.proceed(toArray(rt).map((m) => String(m).toLowerCase()), pt, ct, mid);
	}

	any(pt, ct, mid) {
		return this.proceed(ANY_METHODS, pt, ct, mid);
	}

	all(pt, ct, mid) {
		return this.proceed('all', pt, ct, mid);
	}

	redirect(from, to, status = 302) {
		return this.proceed('all', from, (req, res) => res.redirect(status, to));
	}

	middleware(mid = [], cb) {
		return this.group({ middleware: mid }, cb);
	}

	prefix(pref, cb) {
		return this.group({ prefix: pref }, cb);
	}

	// group({ prefix, middleware, as }, cb) — nestable; `as` prefixes route names.
	group({ middleware, prefix, as } = {}, cb) {
		this.stack.push({
			prefix: prefix || '',
			middleware: toArray(middleware),
			as: as || '',
		});
		try {
			cb(this);
		} finally {
			this.stack.pop();
		}
		return this;
	}

	// Laravel style resource routes: index, create, store, show, edit, update, destroy.
	resource(name, ct, options = {}) {
		let actions = RESOURCE_ACTIONS;
		if (options.api) {
			actions = actions.filter((a) => a.action !== 'create' && a.action !== 'edit');
		}
		if (options.only) {
			const only = toArray(options.only);
			actions = actions.filter((a) => only.includes(a.action));
		}
		if (options.except) {
			const except = toArray(options.except);
			actions = actions.filter((a) => !except.includes(a.action));
		}
		const controller = Array.isArray(ct) ? ct[0] : ct;
		const param = ':' + (options.param || 'id');
		const baseName = options.name || String(name).replace(/^\/+|\/+$/g, '').replace(/\//g, '.');

		const routes = [];
		for (const a of actions) {
			const handler = typeof controller === 'string' ? `${controller}@${a.action}` : [controller, a.action];
			const handle = this.proceed(a.methods, joinPath(name, a.suffix.replace(':param', param)), handler, options.middleware);
			handle.name(`${baseName}.${a.action}`);
			routes.push(handle._routes[0]);
		}
		return new RouteHandle(this, routes);
	}

	apiResource(name, ct, options = {}) {
		return this.resource(name, ct, Object.assign({}, options, { api: true }));
	}

	proceed(ty, pt, ct, mid) {
		if (this.initialized) {
			throw new Error('ave-route: routes must be defined before init()');
		}
		const methods = toArray(ty);
		for (const m of methods) {
			if (m !== 'all' && !HTTP_METHODS.includes(m)) {
				throw new Error(`ave-route: unsupported HTTP method "${m}"`);
			}
		}
		if (typeof ct !== 'function' && !Array.isArray(ct) && !(typeof ct === 'string' && ct.includes('@'))) {
			throw new Error(`ave-route: invalid handler for "${pt}", use "Controller@method", [Controller, "method"] or a function`);
		}

		const prefixes = this.stack.map((g) => g.prefix);
		const fullPath = (p) => {
			if (!(p instanceof RegExp)) return joinPath(...prefixes, p);
			if (prefixes.some(Boolean)) {
				throw new Error('ave-route: RegExp paths cannot be used inside a prefix group');
			}
			return p;
		};
		const route = {
			methods,
			path: Array.isArray(pt) ? pt.map(fullPath) : fullPath(pt),
			handler: ct,
			middleware: [].concat(...this.stack.map((g) => g.middleware), toArray(mid)),
			namePrefix: this.stack.map((g) => g.as).join(''),
			name: null,
		};
		this.allRoutes.push(route);
		return new RouteHandle(this, [route]);
	}

	// Build the URL of a named route: url('user.show', { id: 5 }, { tab: 'info' }) -> /user/5?tab=info
	url(name, params = {}, query) {
		const route = this.namedRoutes[name];
		if (!route) throw new Error(`ave-route: no route named "${name}"`);
		// A route with several paths uses the first one.
		const template = toArray(route.path)[0];
		if (template instanceof RegExp) throw new Error(`ave-route: route "${name}" has a RegExp path`);

		const has = (key) => params[key] !== undefined && params[key] !== null;

		// Express 5 optional groups: "/users{/:tab}" keeps the group only when its params are given.
		let url = template;
		let previous;
		do {
			previous = url;
			url = url.replace(/\{([^{}]*)\}/g, (match, inner) => {
				const keys = (inner.match(/[:*](\w+)/g) || []).map((k) => k.slice(1));
				return keys.every(has) ? inner : '';
			});
		} while (url !== previous);

		// Params: ":id", and in Express 4 also ":id?", ":id(\\d+)" and ":path*".
		// Wildcards: "*path" in Express 5. These keep their slashes.
		url = url.replace(/([:*])(\w+)(?:\((?:[^()]|\([^()]*\))*\))?(\*)?(\?)?/g, (match, type, key, star, optional) => {
			if (has(key)) {
				if (type === ':' && !star) return encodeURIComponent(params[key]);
				const segments = Array.isArray(params[key]) ? params[key] : String(params[key]).split('/');
				return segments.map(encodeURIComponent).join('/');
			}
			if (optional) return '';
			throw new Error(`ave-route: missing parameter "${key}" for route "${name}"`);
		});
		url = cleanPath(url);

		const search = toQuery(query);
		return search ? `${url}?${search}` : url;
	}

	has(name) {
		return Boolean(this.namedRoutes[name]);
	}

	// List the defined routes, e.g. for a "route:list" command.
	routes() {
		return this.allRoutes.map((r) => ({
			methods: r.methods.map((m) => m.toUpperCase()),
			path: pathName(r.path),
			name: r.name,
			handler: handlerName(r.handler),
			middleware: r.middleware.map(middlewareName),
		}));
	}

	async resolveController(spec, cache) {
		if (typeof spec === 'function') return spec;

		let targets;
		let method;
		if (Array.isArray(spec)) {
			targets = [instanceOf(spec[0], cache)];
			method = spec[1];
		} else {
			const at = spec.lastIndexOf('@');
			method = spec.slice(at + 1);
			targets = await loadOnce(path.resolve(this.basePath, '.' + path.sep + this.c_path, spec.slice(0, at) + '.js'), cache);
		}

		const target = targets.find((t) => t && typeof t[method] === 'function');
		if (!target) {
			throw new Error(`ave-route: controller method "${handlerName(spec)}" not found`);
		}
		return target[method].bind(target);
	}

	async resolveMiddleware(spec, cache) {
		if (typeof spec === 'function' && !isClass(spec)) return spec;

		let targets;
		let name;
		let args = [];
		if (typeof spec === 'string') {
			const colon = spec.indexOf(':');
			name = colon === -1 ? spec : spec.slice(0, colon);
			if (colon !== -1) args = spec.slice(colon + 1).split(',').map((s) => s.trim());
			targets = await loadOnce(path.resolve(this.basePath, '.' + path.sep + this.m_path, name + '.js'), cache);
		} else {
			name = middlewareName(spec);
			targets = [instanceOf(spec, cache)];
		}

		const target = targets.find((t) => typeof t === 'function' || (t && typeof t[this.m_met] === 'function'));
		if (!target) {
			throw new Error(`ave-route: middleware "${name}" has no "${this.m_met}" method`);
		}
		const bound = typeof target === 'function' ? target : target[this.m_met].bind(target);
		return (req, res, next) => bound(req, res, next, ...args);
	}

	init() {
		// Calls made while the first one is still loading share its result. A failed init() can be retried.
		if (!this.pending) {
			this.pending = this.build().catch((err) => {
				this.pending = null;
				throw err;
			});
		}
		return this.pending;
	}

	async build() {
		const cache = { files: {}, classes: new Map() };
		const resolved = [];
		for (const route of this.allRoutes) {
			const middleware = [];
			for (const m of route.middleware) {
				if (!m || !['string', 'function', 'object'].includes(typeof m)) {
					const on = `${route.methods.join('|').toUpperCase()} ${pathName(route.path)}`;
					throw new Error(`ave-route: invalid middleware "${m}" on "${on}", use a name, a function, a class or an instance`);
				}
				middleware.push(wrap(await this.resolveMiddleware(m, cache)));
			}
			const handler = wrap(await this.resolveController(route.handler, cache));
			resolved.push({ route, middleware, handler });
		}

		for (const { route, middleware, handler } of resolved) {
			for (const method of route.methods) {
				this.router[method](route.path, ...middleware, handler);
			}
		}

		this.initialized = true;
		return this.router;
	}
}

module.exports = aveRoute.Router.bind(aveRoute);
module.exports.aveRoute = aveRoute;
module.exports.joinPath = joinPath;
