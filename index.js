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

// Join path segments into one clean express path: "/a//b/" + "c" -> "/a/b/c"
function joinPath(...parts) {
	const joined = parts
		.filter((p) => p !== undefined && p !== null && p !== '')
		.map(String)
		.join('/')
		.replace(/\/{2,}/g, '/');
	const withLead = joined.charAt(0) === '/' ? joined : '/' + joined;
	return withLead.length > 1 ? withLead.replace(/\/+$/, '') : withLead;
}

function toArray(value) {
	if (value === undefined || value === null) return [];
	return Array.isArray(value) ? value : [value];
}

// Run a handler and forward sync throws / rejected promises to next(err).
function wrap(fn) {
	return function aveRouteHandler(req, res, next) {
		try {
			const result = fn(req, res, next);
			if (result && typeof result.then === 'function') {
				result.then(undefined, next);
			}
		} catch (err) {
			next(err);
		}
	};
}

async function loadModule(file) {
	let mod;
	try {
		mod = await import(pathToFileURL(file).href);
	} catch (err) {
		err.message = `ave-route: cannot load "${file}": ${err.message}`;
		throw err;
	}
	let value = mod && mod.default !== undefined ? mod.default : mod;
	// A class export is instantiated once and reused.
	if (typeof value === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(value))) {
		value = new value();
	}
	return value;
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
		this.basePath = path.resolve(__dirname, '../../..');
		this.c_path = '/app/Controllers/';
		this.m_path = '/app/Middleware/';
		this.m_met = 'handle';
		this.router = express.Router();
		this.express = this.router;
		this.allRoutes = [];
		this.namedRoutes = {};
		this.stack = [];
		this.initialized = false;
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
		const param = ':' + (options.param || 'id');
		const baseName = options.name || String(name).replace(/^\/+|\/+$/g, '').replace(/\//g, '.');

		const routes = [];
		for (const a of actions) {
			const handler = Array.isArray(ct) ? [ct[0], a.action] : `${ct}@${a.action}`;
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
		const route = {
			methods,
			path: pt instanceof RegExp ? pt : joinPath(...prefixes, pt),
			handler: ct,
			middleware: [].concat(...this.stack.map((g) => g.middleware), toArray(mid)),
			namePrefix: this.stack.map((g) => g.as).join(''),
			name: null,
		};
		if (pt instanceof RegExp && prefixes.some(Boolean)) {
			throw new Error('ave-route: RegExp paths cannot be used inside a prefix group');
		}
		this.allRoutes.push(route);
		return new RouteHandle(this, [route]);
	}

	// Build the URL of a named route: url('user.show', { id: 5 }, { tab: 'info' }) -> /user/5?tab=info
	url(name, params = {}, query) {
		const route = this.namedRoutes[name];
		if (!route) throw new Error(`ave-route: no route named "${name}"`);
		if (route.path instanceof RegExp) throw new Error(`ave-route: route "${name}" has a RegExp path`);

		const has = (key) => params[key] !== undefined && params[key] !== null;

		// Express 5 optional groups: "/users{/:tab}" keeps the group only when its params are given.
		let url = route.path;
		let previous;
		do {
			previous = url;
			url = url.replace(/\{([^{}]*)\}/g, (match, inner) => {
				const keys = (inner.match(/[:*](\w+)/g) || []).map((k) => k.slice(1));
				return keys.every(has) ? inner : '';
			});
		} while (url !== previous);

		url = url.replace(/:(\w+)(\?)?/g, (match, key, optional) => {
			if (has(key)) {
				return encodeURIComponent(params[key]);
			}
			if (optional) return '';
			throw new Error(`ave-route: missing parameter "${key}" for route "${name}"`);
		});
		url = url.replace(/\/{2,}/g, '/').replace(/(.)\/+$/, '$1');

		if (query && Object.keys(query).length) {
			url += '?' + new URLSearchParams(query).toString();
		}
		return url;
	}

	has(name) {
		return Boolean(this.namedRoutes[name]);
	}

	// List the defined routes, e.g. for a "route:list" command.
	routes() {
		return this.allRoutes.map((r) => ({
			methods: r.methods.map((m) => m.toUpperCase()),
			path: r.path instanceof RegExp ? r.path.toString() : r.path,
			name: r.name,
			handler: typeof r.handler === 'function'
				? (r.handler.name || 'Closure')
				: Array.isArray(r.handler)
					? `${(r.handler[0] && (r.handler[0].name || (r.handler[0].constructor && r.handler[0].constructor.name))) || 'Controller'}@${r.handler[1]}`
					: r.handler,
			middleware: r.middleware.map((m) => (typeof m === 'function' ? (m.name || 'Closure') : m)),
		}));
	}

	async resolveController(spec, cache) {
		if (typeof spec === 'function') return spec;

		let target;
		let method;
		if (Array.isArray(spec)) {
			target = spec[0];
			method = spec[1];
			if (typeof target === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(target))) {
				if (!cache.classes.has(target)) cache.classes.set(target, new target());
				target = cache.classes.get(target);
			}
		} else {
			const at = spec.lastIndexOf('@');
			const name = spec.slice(0, at);
			method = spec.slice(at + 1);
			const file = path.resolve(this.basePath, '.' + path.sep + this.c_path, name + '.js');
			if (!cache.files[file]) cache.files[file] = loadModule(file);
			target = await cache.files[file];
		}

		if (!target || typeof target[method] !== 'function') {
			throw new Error(`ave-route: controller method "${Array.isArray(spec) ? method : spec}" not found`);
		}
		return target[method].bind(target);
	}

	async resolveMiddleware(spec, cache) {
		if (typeof spec === 'function') return spec;

		const colon = spec.indexOf(':');
		const name = colon === -1 ? spec : spec.slice(0, colon);
		const args = colon === -1 ? [] : spec.slice(colon + 1).split(',').map((s) => s.trim());
		const file = path.resolve(this.basePath, '.' + path.sep + this.m_path, name + '.js');
		if (!cache.files[file]) cache.files[file] = loadModule(file);
		const mod = await cache.files[file];

		const fn = typeof mod === 'function' ? mod : mod && mod[this.m_met];
		if (typeof fn !== 'function') {
			throw new Error(`ave-route: middleware "${name}" has no "${this.m_met}" method`);
		}
		const bound = typeof mod === 'function' ? fn : fn.bind(mod);
		return args.length
			? (req, res, next) => bound(req, res, next, ...args)
			: (req, res, next) => bound(req, res, next);
	}

	async init() {
		if (this.initialized) return this.router;

		const cache = { files: {}, classes: new Map() };
		const resolved = [];
		for (const route of this.allRoutes) {
			const middleware = [];
			for (const m of route.middleware) {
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
