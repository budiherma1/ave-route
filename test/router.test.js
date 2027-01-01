const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const Router = require('..');

const base = path.join(__dirname, 'fixtures');

const servers = [];
after(() => servers.forEach((s) => s.close()));
const expressMajor = Number(require('express/package.json').version.split('.')[0]);

async function serve(router) {
	const app = express();
	app.use(await router.init());
	app.use((err, req, res, next) => res.status(500).send('error: ' + err.message));
	const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
	servers.push(server);
	const url = `http://127.0.0.1:${server.address().port}`;
	const call = async (p, method = 'GET') => {
		const res = await fetch(url + p, { method, redirect: 'manual' });
		return { status: res.status, body: await res.text(), location: res.headers.get('location'), headers: res.headers };
	};
	return { call, close: () => server.close() };
}

function make() {
	return Router().config({ basePath: base });
}

test('Controller@method keeps `this` and resolves params', async () => {
	const r = make();
	r.get('/', 'HomeController@index');
	r.get('user/:id', 'HomeController@show');
	const s = await serve(r);
	assert.equal((await s.call('/')).body, 'hello');
	assert.equal((await s.call('/user/7')).body, 'user 7');
	s.close();
});

test('async errors are forwarded to express error handler', async () => {
	const r = make();
	r.get('/fail', 'HomeController@fail');
	const s = await serve(r);
	const res = await s.call('/fail');
	assert.equal(res.status, 500);
	assert.equal(res.body, 'error: boom');
	s.close();
});

test('nested prefixes that share text do not corrupt each other', async () => {
	const r = make();
	r.prefix('api', () => {
		r.prefix('a', () => r.get('x', 'HomeController@index'));
		r.get('y', 'HomeController@index');
	});
	r.get('z', 'HomeController@index');
	assert.deepEqual(r.routes().map((x) => x.path), ['/api/a/x', '/api/y', '/z']);
});

test('group and route middleware are combined in order, outer first', async () => {
	const r = make();
	r.middleware(['MidA'], () => {
		r.group({ middleware: ['MidA', 'MidB'], prefix: 'g' }, () => {
			r.get('who', 'HomeController@who', ['MidC:60,1']);
		});
		r.get('after', 'HomeController@who');
	});
	r.get('none', 'HomeController@who');
	const s = await serve(r);
	assert.deepEqual(JSON.parse((await s.call('/g/who')).body), ['MidA', 'MidA', 'MidB', 'MidC:60,1']);
	assert.deepEqual(JSON.parse((await s.call('/after')).body), ['MidA']);
	assert.deepEqual(JSON.parse((await s.call('/none')).body), []);
	s.close();
});

test('closures, arrays and function middleware', async () => {
	const r = make();
	const ctrl = { msg: 'arr', hi(req, res) { res.send(this.msg); } };
	r.get('/fn', (req, res) => res.send('fn'), [(req, res, next) => { res.set('x-mid', '1'); next(); }]);
	r.get('/arr', [ctrl, 'hi']);
	const s = await serve(r);
	assert.equal((await s.call('/fn')).body, 'fn');
	assert.equal((await s.call('/arr')).body, 'arr');
	s.close();
});

test('match, any and redirect', async () => {
	const r = make();
	r.match(['GET', 'post'], '/m', 'HomeController@index');
	r.any('/any', 'HomeController@index');
	r.redirect('/old', '/new', 301);
	const s = await serve(r);
	assert.equal((await s.call('/m', 'POST')).body, 'hello');
	assert.equal((await s.call('/m', 'PUT')).status, 404);
	assert.equal((await s.call('/any', 'PATCH')).body, 'hello');
	const red = await s.call('/old');
	assert.equal(red.status, 301);
	assert.equal(red.location, '/new');
	s.close();
});

test('resource routes with nested controller folder and class export', async () => {
	const r = make();
	r.prefix('admin', () => {
		r.resource('photos', 'Admin/PhotoController', { param: 'photo', except: ['create'] });
	});
	const s = await serve(r);
	assert.equal((await s.call('/admin/photos')).body, 'index');
	assert.equal((await s.call('/admin/photos', 'POST')).body, 'store');
	assert.equal((await s.call('/admin/photos/3')).body, 'show 3');
	assert.equal((await s.call('/admin/photos/3/edit')).body, 'edit 3');
	assert.equal((await s.call('/admin/photos/3', 'PATCH')).body, 'update 3');
	assert.equal((await s.call('/admin/photos/3', 'DELETE')).body, 'destroy 3');
	assert.equal((await s.call('/admin/photos/create')).body, 'show create');
	assert.equal(r.url('photos.show', { photo: 9 }), '/admin/photos/9');
	assert.equal(r.has('photos.create'), false);
	s.close();
});

test('apiResource skips create and edit', () => {
	const r = make();
	r.apiResource('posts', 'HomeController');
	assert.deepEqual(r.routes().map((x) => x.name), ['posts.index', 'posts.store', 'posts.show', 'posts.update', 'posts.destroy']);
});

test('named routes, group name prefix and url generation', () => {
	const r = make();
	r.group({ prefix: 'admin', as: 'admin.' }, () => {
		r.get('user/:id/:tab?', 'HomeController@show').name('user');
	});
	assert.equal(r.url('admin.user', { id: 5 }), '/admin/user/5');
	assert.equal(r.url('admin.user', { id: 5, tab: 'a b' }, { page: 2 }), '/admin/user/5/a%20b?page=2');
	assert.throws(() => r.url('admin.user'), /missing parameter "id"/);
	assert.throws(() => r.url('nope'), /no route named/);
	assert.throws(() => r.get('x', 'HomeController@index').name('admin.user'), /already used/);
});

test('helpful errors', async () => {
	assert.throws(() => make().get('/', 'HomeController'), /invalid handler/);
	const r = make();
	r.get('/', 'HomeController@missing');
	await assert.rejects(r.init(), /controller method "HomeController@missing" not found/);
	const r2 = make();
	r2.get('/', 'NoSuchController@index');
	await assert.rejects(r2.init(), /cannot load/);
});

test('init is idempotent and config accepts partial input', async () => {
	const r = Router().config({ middleware: { method: 'handle' } }).config({ basePath: base });
	r.get('/', 'HomeController@index');
	const a = await r.init();
	const b = await r.init();
	assert.equal(a, b);
	assert.equal(a.stack.length, 1);
	assert.throws(() => r.get('/late', 'HomeController@index'), /before init/);
});

test('custom controller / middleware folders and method', async () => {
	const r = Router().config({
		basePath: base,
		controller: { path: 'app/Controllers/Admin' },
		middleware: { path: '/app/Middleware/', method: 'handle' },
	});
	r.get('/p', 'PhotoController@index', ['MidA']);
	const s = await serve(r);
	assert.equal((await s.call('/p')).body, 'index');
	s.close();
});

test('url() supports Express 5 optional groups and they route on Express 5', { skip: expressMajor < 5 && 'Express 4 has no {} groups' }, async () => {
	const r = make();
	r.get('/users/:id{/:tab}', 'HomeController@show').name('users.show');
	r.get('/files{/:dir{/:file}}', 'HomeController@index').name('files');
	assert.equal(r.url('users.show', { id: 7 }), '/users/7');
	assert.equal(r.url('users.show', { id: 7, tab: 'posts' }), '/users/7/posts');
	assert.equal(r.url('files'), '/files');
	assert.equal(r.url('files', { dir: 'a' }), '/files/a');
	assert.equal(r.url('files', { dir: 'a', file: 'b' }), '/files/a/b');
	const s = await serve(r);
	assert.equal((await s.call('/users/7')).body, 'user 7');
	assert.equal((await s.call('/users/7/posts')).body, 'user 7');
	s.close();
});

test('ES module controllers with export default', async () => {
	const r = Router().config({ basePath: base, controller: { path: 'esm' } });
	r.get('/esm', 'EsmController@index');
	const s = await serve(r);
	assert.equal((await s.call('/esm')).body, 'esm');
	s.close();
});

test('a middleware that fails without an error never lets the request through', async () => {
	const r = make();
	const secret = (req, res) => res.send('secret');
	r.get('/reject', secret, [() => Promise.reject()]);
	r.get('/throw', secret, [() => { throw undefined; }]);
	const s = await serve(r);
	for (const p of ['/reject', '/throw']) {
		const res = await s.call(p);
		assert.equal(res.status, 500, p);
		assert.match(res.body, /failed without an error/);
	}
	s.close();
});

test('init() called twice at the same time registers the routes once', async () => {
	const r = make();
	r.get('/', 'HomeController@index');
	const [a, b] = await Promise.all([r.init(), r.init()]);
	assert.equal(a, b);
	assert.equal(a.stack.length, 1);
});

test('a failed init() can be tried again', async () => {
	const r = Router().config({ basePath: base, controller: { path: 'nowhere' } });
	r.get('/', 'HomeController@index');
	await assert.rejects(r.init(), /cannot load/);
	r.config({ controller: { path: 'app/Controllers' } });
	assert.equal((await r.init()).stack.length, 1);
});

test('route names may match built-in object properties', () => {
	const r = make();
	assert.equal(r.has('constructor'), false);
	assert.throws(() => r.url('toString'), /no route named "toString"/);
	r.get('/build', 'HomeController@index').name('constructor');
	assert.equal(r.url('constructor'), '/build');
});

test('default basePath is the project root, also with pnpm style stores', () => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ave-route-')));
	try {
		const real = JSON.stringify(require.resolve('express'));
		fs.mkdirSync(path.join(root, 'node_modules/express'), { recursive: true });
		fs.writeFileSync(path.join(root, 'node_modules/express/index.js'), `module.exports = require(${real});`);
		const installs = {
			'node_modules/@averoa/ave-route': '',
			'node_modules/.pnpm/@averoa+ave-route@3.0.1/node_modules/@averoa/ave-route': '',
			'node_modules/.store/@averoa/ave-route@3.0.1-x/node_modules/@averoa/ave-route': '',
			'node_modules/parent/node_modules/@averoa/ave-route': 'node_modules/parent',
		};
		for (const [dir, expected] of Object.entries(installs)) {
			fs.mkdirSync(path.join(root, dir), { recursive: true });
			fs.copyFileSync(path.join(__dirname, '../index.js'), path.join(root, dir, 'index.js'));
			assert.equal(require(path.join(root, dir, 'index.js'))().basePath, path.join(root, expected), dir);
		}
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('files compiled by TypeScript to CommonJS (exports.default)', async () => {
	const r = Router().config({ basePath: base, controller: { path: 'compiled' }, middleware: { path: 'compiled' } });
	r.get('/ts', 'TsController@index', ['TsMiddleware:on']);
	r.get('/named', 'NamedController@index');
	r.get('/other', 'NamedController@other');
	const s = await serve(r);
	const res = await s.call('/ts');
	assert.equal(res.body, 'ts');
	assert.equal(res.headers.get('x-ts'), 'on');
	assert.equal((await s.call('/named')).body, 'named');
	assert.equal((await s.call('/other')).body, 'other');
	s.close();
});

test('a controller file that throws a non-Error still gives a clear message', async () => {
	const r = Router().config({ basePath: base, controller: { path: 'compiled' } });
	r.get('/', 'ThrowsString@index');
	await assert.rejects(r.init(), /cannot load ".*ThrowsString\.js": not an Error object/);
});

test('middleware can be an imported class or instance', async () => {
	class Tag {
		constructor(tag = 'class') { this.tag = tag; }
		handle(req, res, next) { req.seen = (req.seen || []).concat(this.tag); next(); }
	}
	const r = make();
	r.middleware([Tag], () => r.get('/who', 'HomeController@who', [new Tag('instance'), 'MidA']));
	assert.deepEqual(r.routes()[0].middleware, ['Tag', 'Tag', 'MidA']);
	const s = await serve(r);
	assert.deepEqual(JSON.parse((await s.call('/who')).body), ['class', 'instance', 'MidA']);
	s.close();
});

test('invalid middleware fails init() and names the route', async () => {
	const r = make();
	r.get('/a', 'HomeController@index', [undefined]);
	await assert.rejects(r.init(), /invalid middleware "undefined" on "GET \/a"/);
	const r2 = make();
	r2.match(['get', 'post'], '/b', 'HomeController@index', [{}]);
	await assert.rejects(r2.init(), /middleware "Object" has no "handle" method/);
});

test('a missing method on an imported controller names the controller', async () => {
	class UserController {}
	const r = make();
	r.get('/a', [UserController, 'shwo']);
	await assert.rejects(r.init(), /controller method "UserController@shwo" not found/);
});

test('resource() accepts an imported controller class or instance', async () => {
	class Posts {
		index(req, res) { res.send('posts'); }
		show(req, res) { res.send('post ' + req.params.id); }
	}
	const r = make();
	r.resource('a', Posts, { only: ['index', 'show'] });
	r.resource('b', new Posts(), { only: 'show' });
	assert.equal(r.routes()[0].handler, 'Posts@index');
	const s = await serve(r);
	assert.equal((await s.call('/a')).body, 'posts');
	assert.equal((await s.call('/b/4')).body, 'post 4');
	s.close();
});

test('an array of paths registers every path, with the group prefix', async () => {
	const r = make();
	r.prefix('blog', () => r.get(['posts', '/articles/'], 'HomeController@index').name('posts'));
	assert.equal(r.routes()[0].path, '/blog/posts, /blog/articles');
	assert.equal(r.url('posts'), '/blog/posts');
	const s = await serve(r);
	assert.equal((await s.call('/blog/posts')).body, 'hello');
	assert.equal((await s.call('/blog/articles')).body, 'hello');
	s.close();
	assert.throws(() => make().prefix('x', (g) => g.get(['a', /b/], 'HomeController@index')), /RegExp paths/);
});

test('url() fills Express 5 wildcards and encodes each segment', () => {
	const r = make();
	r.get('/files/*path', 'HomeController@index').name('files');
	r.get('/docs{/*page}', 'HomeController@index').name('docs');
	assert.equal(r.url('files', { path: 'a/b c' }), '/files/a/b%20c');
	assert.equal(r.url('files', { path: ['a', 'b/c'] }), '/files/a/b%2Fc');
	assert.equal(r.url('docs'), '/docs');
	assert.equal(r.url('docs', { page: ['x', 'y'] }), '/docs/x/y');
	assert.throws(() => r.url('files'), /missing parameter "path"/);
});

test('url() drops the pattern of Express 4 params', () => {
	const r = make();
	r.get('/users/:id(\\d+)', 'HomeController@show').name('user');
	r.get('/posts/:id(\\d+)?', 'HomeController@show').name('post');
	r.get('/:kind((?:a|b))/:rest*', 'HomeController@show').name('rest');
	assert.equal(r.url('user', { id: 5 }), '/users/5');
	assert.equal(r.url('post', { id: 5 }), '/posts/5');
	assert.equal(r.url('post'), '/posts');
	assert.equal(r.url('rest', { kind: 'a', rest: 'x/y' }), '/a/x/y');
	r.get('/:year(\\d{4})/:slug', 'HomeController@show').name('dated');
	assert.equal(r.url('dated', { year: 2026, slug: 'a' }), '/2026/a');
	assert.throws(() => r.url('user'), /missing parameter "id"/);
});

test('url() leaves undefined and null out of the query string', () => {
	const r = make();
	r.get('/search', 'HomeController@index').name('search');
	assert.equal(r.url('search', {}, { q: 'a b', page: undefined, tag: null, empty: '', zero: 0 }), '/search?q=a+b&empty=&zero=0');
	assert.equal(r.url('search', {}, { page: undefined }), '/search');
	assert.equal(r.url('search', {}, 'a=1'), '/search?a=1');
	assert.equal(r.url('search', {}, [['a', '1'], ['a', '2']]), '/search?a=1&a=2');
	assert.equal(r.url('search', {}, new URLSearchParams({ a: '1' })), '/search?a=1');
});

test('optional Express 5 groups at the start of a path or prefix', { skip: expressMajor < 5 && 'Express 4 has no {} groups' }, async () => {
	const r = make();
	r.prefix('{/:locale}', () => {
		r.get('/', 'HomeController@index').name('home');
		r.get('about', 'HomeController@index').name('about');
	});
	r.prefix('users/', () => r.get('{/:id}', 'HomeController@show').name('users'));
	assert.deepEqual(r.routes().map((x) => x.path), ['{/:locale}', '{/:locale}/about', '/users{/:id}']);
	assert.equal(r.url('home'), '/');
	assert.equal(r.url('home', { locale: 'id' }), '/id');
	assert.equal(r.url('about'), '/about');
	assert.equal(r.url('about', { locale: 'id' }), '/id/about');
	const s = await serve(r);
	assert.equal((await s.call('/')).body, 'hello');
	assert.equal((await s.call('/about')).body, 'hello');
	assert.equal((await s.call('/id/about')).body, 'hello');
	assert.equal((await s.call('/users/7')).body, 'user 7');
	s.close();
});

test('Express 4 optional and pattern params route on Express 4', { skip: expressMajor > 4 && 'Express 5 changed this syntax' }, async () => {
	const r = make();
	r.get('/users/:id(\\d+)/:tab?', 'HomeController@show').name('users.show');
	const s = await serve(r);
	assert.equal((await s.call(r.url('users.show', { id: 7 }))).body, 'user 7');
	assert.equal((await s.call(r.url('users.show', { id: 7, tab: 'posts' }))).body, 'user 7');
	assert.equal((await s.call('/users/abc')).status, 404);
	s.close();
});
