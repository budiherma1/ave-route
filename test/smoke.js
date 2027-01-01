// A short check without node:test or fetch, for Node.js versions that the test suite cannot run on.
// Usage: node test/smoke.js
'use strict';
const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');
const Router = require('..');

const router = Router().config({ basePath: path.join(__dirname, 'fixtures') });
router.get('/user/:id', 'HomeController@show').name('user');
router.get('/fail', 'HomeController@fail');
router.middleware(['MidA'], () => router.get('/who', 'HomeController@who', ['MidC:60,1']));
router.prefix('admin', () => router.resource('photos', 'Admin/PhotoController', { param: 'photo' }));

function get(port, url) {
	return new Promise((resolve, reject) => {
		http.get({ port, path: url, agent: false }, (res) => {
			let body = '';
			res.on('data', (chunk) => { body += chunk; });
			res.on('end', () => resolve(`${res.statusCode} ${body}`));
		}).on('error', reject);
	});
}

async function main() {
	const app = express();
	app.use(await router.init());
	app.use((err, req, res, next) => res.status(500).send(err.message));
	const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
	try {
		const { port } = server.address();
		assert.strictEqual(await get(port, router.url('user', { id: 7 })), '200 user 7');
		assert.strictEqual(await get(port, '/fail'), '500 boom');
		assert.strictEqual(await get(port, '/who'), '200 ["MidA","MidC:60,1"]');
		assert.strictEqual(await get(port, router.url('photos.edit', { photo: 3 })), '200 edit 3');
		assert.strictEqual(router.url('user', { id: 7 }, { page: 2, q: undefined }), '/user/7?page=2');
	} finally {
		server.close();
	}
	console.log(`ok: Node.js ${process.version}, Express ${require('express/package.json').version}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
