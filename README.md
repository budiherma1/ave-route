# ave-route

Laravel style routing for [Express](https://expressjs.com): `Controller@method` handlers, nested groups, prefixes, middleware with parameters, resource routes and named routes with URL generation.

Works with Express 4 and Express 5, on Node.js 12 and later.

```bash
npm install @averoa/ave-route express
```

## Quick start

`routes/index.js`

```js
const Router = require('@averoa/ave-route');
const router = Router();

router.get('/', 'HomeController@index').name('home');
router.get('/user/:id', 'UserController@show', ['AuthMiddleware']);

module.exports = router;
```

`index.js`

```js
const express = require('express');
const router = require('./routes/index.js');

const app = express();

const start = async () => {
	// init() loads the controllers and middleware and returns an express.Router
	app.use('/', await router.init());
	app.listen(3000, () => console.log('Listening on http://localhost:3000'));
};

start();
```

`app/Controllers/HomeController.js`

```js
class HomeController {
	async index(req, res) {
		res.send('hello world');
	}
}

module.exports = new HomeController();
```

`app/Middleware/AuthMiddleware.js`

```js
class AuthMiddleware {
	handle(req, res, next) {
		if (!req.headers.authorization) return res.status(401).send('Unauthorized');
		next();
	}
}

module.exports = new AuthMiddleware();
```

Controllers and middleware can export an instance, a class (it is created once and reused) or, for middleware, a plain function. Methods are bound to their controller, so `this` works inside them.

## Configuration

By default controllers live in `app/Controllers/`, middleware in `app/Middleware/`, and middleware run their `handle` method. Folders are resolved from your project root (the folder that holds `node_modules`).

```js
router.config({
	basePath: __dirname + '/..',                 // optional, project root
	controller: { path: 'src/Http/Controllers' },
	middleware: { path: 'src/Http/Middleware', method: 'handle' },
});
```

Every key is optional, and `config()` returns the router so it can be chained: `const router = Router().config({ ... })`.

## Routes

```js
router.get('/users', 'UserController@index');
router.post('/users', 'UserController@store');
router.put('/users/:id', 'UserController@update');
router.patch('/users/:id', 'UserController@update');
router.delete('/users/:id', 'UserController@destroy');
router.options('/users', 'UserController@options');
router.head('/users', 'UserController@head');

router.match(['get', 'post'], '/search', 'SearchController@handle');
router.any('/webhook', 'WebhookController@handle');   // GET, POST, PUT, DELETE, PATCH
router.all('/everything', 'HomeController@index');     // express .all()

router.redirect('/old', '/new');                       // 302
router.redirect('/older', '/new', 301);
```

Controllers in subfolders use a path: `'Admin/UserController@index'` loads `app/Controllers/Admin/UserController.js`.

A handler can also be:

```js
router.get('/ping', (req, res) => res.send('pong'));     // a closure
router.get('/me', [UserController, 'me']);               // [instance or class, method]
```

Path syntax follows Express. See the [Express routing guide](https://expressjs.com/en/guide/routing.html); Express 5 changed wildcard and optional syntax.

## Middleware

Pass middleware as the third argument, or chain `.middleware()`:

```js
router.get('/dashboard', 'DashboardController@index', ['AuthMiddleware']);
router.get('/reports', 'ReportController@index').middleware(['AuthMiddleware', 'AdminMiddleware']);
```

**Parameters.** Add them after a colon. They are passed to the middleware after `next`:

```js
router.post('/login', 'AuthController@login', ['ThrottleMiddleware:5,1']);

class ThrottleMiddleware {
	handle(req, res, next, maxAttempts, minutes) { /* '5', '1' */ next(); }
}
```

**Functions** work too: `router.get('/x', 'HomeController@index', [(req, res, next) => next()])`.

Async handlers and middleware that throw or reject are passed to `next(err)`, so your Express error handler receives the error.

## Groups and prefixes

Groups can be nested. Middleware runs outer first, then the route's own middleware.

```js
router.prefix('api', () => {
	router.get('status', 'StatusController@index');            // /api/status

	router.middleware(['AuthMiddleware'], () => {
		router.get('me', 'UserController@me');                  // /api/me (auth)
	});
});

router.group({ prefix: 'admin', middleware: ['AuthMiddleware', 'AdminMiddleware'], as: 'admin.' }, () => {
	router.get('users', 'Admin/UserController@index').name('users');   // name: admin.users
	router.get('users/:id', 'Admin/UserController@show', ['AuditMiddleware']);
});
```

`group()` options: `prefix`, `middleware` and `as` (a prefix for route names).

## Resource routes

```js
router.resource('photos', 'PhotoController');
```

| Method      | Path               | Action  | Name           |
| ----------- | ------------------ | ------- | -------------- |
| GET         | `/photos`          | index   | photos.index   |
| GET         | `/photos/create`   | create  | photos.create  |
| POST        | `/photos`          | store   | photos.store   |
| GET         | `/photos/:id`      | show    | photos.show    |
| GET         | `/photos/:id/edit` | edit    | photos.edit    |
| PUT / PATCH | `/photos/:id`      | update  | photos.update  |
| DELETE      | `/photos/:id`      | destroy | photos.destroy |

Options:

```js
router.resource('photos', 'PhotoController', {
	only: ['index', 'show'],          // or except: ['destroy']
	param: 'photo',                   // /photos/:photo instead of /photos/:id
	name: 'gallery',                  // gallery.index ... instead of photos.index
	middleware: ['AuthMiddleware'],
});

router.apiResource('posts', 'PostController');  // no create / edit
```

## Named routes and URLs

```js
router.get('/user/:id/:tab?', 'UserController@show').name('user.show');

router.url('user.show', { id: 5 });                          // /user/5
router.url('user.show', { id: 5, tab: 'posts' }, { page: 2 }); // /user/5/posts?page=2
router.has('user.show');                                     // true
```

`url()` throws if the name is unknown or a required parameter is missing. Names must be unique.

## Listing routes

```js
console.table(router.routes());
// [{ methods: ['GET'], path: '/user/:id/:tab?', name: 'user.show',
//    handler: 'UserController@show', middleware: [] }, ...]
```

## Plain Express routes

`router.express` is the underlying `express.Router()`, for anything ave-route doesn't cover:

```js
router.express.get('/raw', (req, res) => res.send('plain express'));
```

Routes added this way are registered before the ave-route routes, which are added when `init()` runs.

## Notes

- Define all routes before calling `init()`. Calling it again returns the same router.
- A missing controller file, controller method or middleware fails `init()` with a clear error, instead of failing on the first request.

## Upgrading from 2.x

- A route's own middleware now runs inside `middleware()` and `group()` blocks. In 2.x it was silently dropped there.
- Nested prefixes that share text (for example `api` and `a`) are now joined correctly.
- Routes are registered without `eval`. Async errors reach your Express error handler.
- `express` is now a peer dependency, so install it in your app.

## License

ISC
