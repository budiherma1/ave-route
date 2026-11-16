const { test, after } = require('node:test');
const assert = require('node:assert');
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
		return { status: res.status, body: await res.text(), location: res.headers.get('location') };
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
