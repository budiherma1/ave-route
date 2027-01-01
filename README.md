<div align="center">

# ave-route

**Laravel-style routing for Express.js**

Keep all your routes in one readable file. Point each URL at a `Controller@method`, and add groups, prefixes, middleware, resource routes and named URLs, all without giving up plain Express.

[![npm version](https://img.shields.io/npm/v/@averoa/ave-route?color=cb3837&logo=npm)](https://www.npmjs.com/package/@averoa/ave-route)
[![npm downloads](https://img.shields.io/npm/dm/@averoa/ave-route?color=blue)](https://www.npmjs.com/package/@averoa/ave-route)
[![CI](https://github.com/budiherma1/ave-route/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/budiherma1/ave-route/actions/workflows/ci.yml)
[![node](https://img.shields.io/node/v/@averoa/ave-route?logo=node.js&logoColor=white)](https://nodejs.org)
[![express](https://img.shields.io/badge/express-4.x%20%7C%205.x-000000?logo=express)](https://expressjs.com)
[![license](https://img.shields.io/npm/l/@averoa/ave-route)](LICENSE)

</div>

```js
router.get('/', 'HomeController@index').name('home');

router.group({ prefix: 'admin', middleware: ['AuthMiddleware'], as: 'admin.' }, () => {
  router.resource('users', 'Admin/UserController');
});

router.url('admin.users.show', { id: 42 }); // → /admin/users/42
```

---

## Contents

- [Why ave-route](#why-ave-route)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Project structure](#project-structure)
- [Defining routes](#defining-routes)
- [Route handlers](#route-handlers)
- [Middleware](#middleware)
- [Groups and prefixes](#groups-and-prefixes)
- [Resource routes](#resource-routes)
- [Named routes and URL generation](#named-routes-and-url-generation)
- [Listing routes](#listing-routes)
- [Error handling](#error-handling)
- [Configuration](#configuration)
- [Using plain Express routes](#using-plain-express-routes)
- [TypeScript](#typescript)
- [API reference](#api-reference)
- [Upgrading from 2.x](#upgrading-from-2x)
- [FAQ](#faq)
- [License](#license)

## Why ave-route

Express routing is flexible, but in a large app the routes end up spread over many files, and each one needs `require` calls and repeated middleware arrays. ave-route gives you the routing style Laravel developers know:

| Feature | What you get |
| --- | --- |
| 🎯 **`Controller@method` handlers** | Controllers load from your controllers folder. No `require` in every route file. |
| 🧱 **Nested groups** | Combine `prefix`, `middleware` and a name prefix, at any depth. |
| 🛡️ **Middleware with parameters** | `'Throttle:5,1'` passes `5` and `1` to the middleware. |
| 📦 **Resource routes** | One line creates the full set of CRUD routes. |
| 🏷️ **Named routes** | Build URLs by name with `router.url()`. Change a path in one place only. |
| ⚡ **Async-safe** | Errors thrown in async handlers reach your Express error handler. |
| 🔍 **Fails early** | A missing controller, method or middleware stops start-up with a clear error, not a request at runtime. |
| 🧩 **TypeScript types** | Included in the package, with no extra install. |
| 🔌 **Plain Express underneath** | `init()` returns a normal `express.Router()`, so everything else in Express still works. |

## Installation

```bash
npm install @averoa/ave-route express
```

| Requirement | Version |
| --- | --- |
| Node.js | 12.17 or newer (Express 5 needs 18 or newer) |
| Express | 4.x or 5.x (peer dependency) |

## Quick start

**1. Define your routes** in `routes/web.js`:

```js
const Router = require('@averoa/ave-route');

const router = Router();

router.get('/', 'HomeController@index').name('home');
router.get('/users/:id', 'UserController@show', ['AuthMiddleware']).name('users.show');

module.exports = router;
```

**2. Write the controllers.** The first one in `app/Controllers/HomeController.js`:

```js
class HomeController {
  async index(req, res) {
    res.send('Hello from ave-route 👋');
  }
}

module.exports = new HomeController();
```

And the second one in `app/Controllers/UserController.js`:

```js
class UserController {
  async show(req, res) {
    res.json({ id: req.params.id });
  }
}

module.exports = new UserController();
```

**3. Write a middleware** in `app/Middleware/AuthMiddleware.js`:

```js
class AuthMiddleware {
  handle(req, res, next) {
    if (!req.headers.authorization) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    next();
  }
}

module.exports = new AuthMiddleware();
```

**4. Mount the router** in `index.js`:

```js
const express = require('express');
const router = require('./routes/web');

const app = express();

async function start() {
  // init() loads every controller and middleware, then returns an express.Router
  app.use(await router.init());

  app.listen(3000, () => console.log('🚀 http://localhost:3000'));
}

start();
```

## Project structure

By default, ave-route looks for files in these folders, relative to your project root (the folder that holds `node_modules`):

```text
my-app/
├── app/
│   ├── Controllers/
│   │   ├── HomeController.js        → 'HomeController@index'
│   │   ├── UserController.js        → 'UserController@show'
│   │   └── Admin/
│   │       └── UserController.js    → 'Admin/UserController@index'
│   └── Middleware/
│       └── AuthMiddleware.js        → ['AuthMiddleware']
├── routes/
│   └── web.js
└── index.js
```

You can change these folders. See [Configuration](#configuration).

A controller or middleware file can export any of these:

| Export | Example | Notes |
| --- | --- | --- |
| An instance | `module.exports = new HomeController()` | Used as is. |
| A class | `module.exports = HomeController` | Created once, then reused. |
| An ES module default | `export default new HomeController()` | Works with `.js` files that are ES modules, and with TypeScript files compiled to CommonJS. |
| A function (middleware only) | `module.exports = (req, res, next) => next()` | Called as the middleware. |

Controller methods are bound to their controller, so `this` works inside them.

## Defining routes

```js
router.get('/users', 'UserController@index');
router.post('/users', 'UserController@store');
router.put('/users/:id', 'UserController@update');
router.patch('/users/:id', 'UserController@update');
router.delete('/users/:id', 'UserController@destroy');
router.options('/users', 'UserController@options');
router.head('/users', 'UserController@head');
```

Use `match()` for a few methods, `any()` for all the common ones, or `all()` for every method:

```js
router.match(['get', 'post'], '/search', 'SearchController@handle');
router.any('/webhook', 'WebhookController@handle');   // GET, POST, PUT, PATCH, DELETE
router.all('/proxy', 'ProxyController@handle');        // Express .all(), every method
```

Redirects:

```js
router.redirect('/home', '/');              // 302 Found
router.redirect('/old-blog', '/blog', 301); // 301 Moved Permanently
```

A path can also be an array, when several URLs use the same handler, or a `RegExp`:

```js
router.get(['/about', '/about-us'], 'PageController@about');
router.get(/^\/v\d+$/, 'VersionController@show'); // not inside a prefix group
```

Leading and trailing slashes are cleaned up for you, so `'users'`, `'/users'` and `'/users/'` give the same route. Paths use [Express route syntax](https://expressjs.com/en/guide/routing.html), including `:params`. Note that Express 5 changed the wildcard and optional-segment syntax.

## Route handlers

The second argument can be any of these:

```js
// 1. "Controller@method": loaded from your controllers folder
router.get('/', 'HomeController@index');

// 2. A controller in a subfolder
router.get('/admin', 'Admin/DashboardController@index');

// 3. [controller, method]: pass an instance or a class you already imported
const UserController = require('../app/Controllers/UserController');
router.get('/users/:id', [UserController, 'show']);

// 4. A closure, for small routes
router.get('/health', (req, res) => res.json({ status: 'ok' }));
```

## Middleware

Attach middleware with the third argument, or chain `.middleware()`:

```js
router.get('/dashboard', 'DashboardController@index', ['AuthMiddleware']);

router.get('/reports', 'ReportController@index')
  .middleware(['AuthMiddleware', 'AdminMiddleware']);
```

### Middleware parameters

Add values after a colon, separated by commas. They are passed as extra arguments after `next`:

```js
router.post('/login', 'AuthController@login', ['ThrottleMiddleware:5,1']);
```

```js
class ThrottleMiddleware {
  handle(req, res, next, maxAttempts, minutes) {
    // maxAttempts === '5', minutes === '1' (always strings)
    next();
  }
}
```

### Inline and imported middleware

A middleware can also be a function, or a class or instance you already imported. For a class or instance, ave-route calls the `handle` method:

```js
const logRequest = (req, res, next) => {
  console.log(req.method, req.url);
  next();
};
const AuthMiddleware = require('../app/Middleware/AuthMiddleware');

router.get('/debug', 'DebugController@index', [logRequest, AuthMiddleware]);
```

### Execution order

Group middleware runs first, from the outermost group in, then the route's own middleware, then the handler:

```text
outer group → inner group → route middleware → controller
```

Chain `.middleware()` before you call `init()`. Middleware added to a route after `init()` does not run.

## Groups and prefixes

Use `group()` to share a prefix, middleware and a name prefix. Groups can be nested to any depth.

```js
router.group({ prefix: 'api/v1', middleware: ['ApiMiddleware'], as: 'api.' }, () => {
  router.get('status', 'StatusController@index').name('status');   // GET /api/v1/status  → api.status

  router.group({ prefix: 'admin', middleware: ['AdminMiddleware'], as: 'admin.' }, () => {
    router.get('users', 'Admin/UserController@index').name('users'); // GET /api/v1/admin/users → api.admin.users
  });
});
```

| Option | Type | Description |
| --- | --- | --- |
| `prefix` | `string` | Added in front of every path in the group. |
| `middleware` | `Array` | Runs before every route in the group. |
| `as` | `string` | Added in front of every route name in the group, for example `'admin.'`. |

Shortcuts for groups with just one option:

```js
router.prefix('api', () => {
  router.get('ping', 'PingController@index');               // /api/ping
});

router.middleware(['AuthMiddleware'], () => {
  router.get('profile', 'ProfileController@show');          // protected
});
```

On Express 5, a prefix can be optional:

```js
router.prefix('{/:locale}', () => {
  router.get('about', 'PageController@about');              // /about and /en/about
});
```

The callback must be synchronous. With an `async` callback, routes defined after an `await` are no longer in the group, so they miss its prefix and middleware.

## Resource routes

One line registers all the CRUD routes for a controller:

```js
router.resource('photos', 'PhotoController');
```

| Verb | Path | Controller method | Route name |
| --- | --- | --- | --- |
| `GET` | `/photos` | `index` | `photos.index` |
| `GET` | `/photos/create` | `create` | `photos.create` |
| `POST` | `/photos` | `store` | `photos.store` |
| `GET` | `/photos/:id` | `show` | `photos.show` |
| `GET` | `/photos/:id/edit` | `edit` | `photos.edit` |
| `PUT` / `PATCH` | `/photos/:id` | `update` | `photos.update` |
| `DELETE` | `/photos/:id` | `destroy` | `photos.destroy` |

For JSON APIs, `apiResource()` leaves out the HTML form routes (`create`, `edit`):

```js
router.apiResource('posts', 'PostController');
```

You can customize resource routes with these options:

```js
router.resource('photos', 'PhotoController', {
  only: ['index', 'show'],          // register only these actions
  except: ['destroy'],              // or: register everything except these
  param: 'photo',                   // /photos/:photo instead of /photos/:id
  name: 'gallery',                  // names become gallery.index, gallery.show, ...
  middleware: ['AuthMiddleware'],   // added to every resource route
});
```

The controller can also be a class or instance you already imported. For a nested resource, put the parent in the path and set `name`:

```js
router.resource('photos/:photo/comments', CommentController, { name: 'photos.comments' });

router.url('photos.comments.show', { photo: 3, id: 8 }); // → /photos/3/comments/8
```

## Named routes and URL generation

Give a route a name, then build its URL anywhere. If you change the path later, every link still works.

```js
router.get('/users/:id{/:tab}', 'UserController@show').name('users.show');

router.url('users.show', { id: 7 });                       // → /users/7
router.url('users.show', { id: 7, tab: 'posts' });         // → /users/7/posts
router.url('users.show', { id: 7 }, { page: 2, q: 'a b' }); // → /users/7?page=2&q=a+b

router.has('users.show');                                  // → true
```

- Parameter values are URL-encoded.
- Optional parts are dropped when you don't pass their parameters. Both optional syntaxes work: Express 5's `{/:tab}` and Express 4's `:tab?`.
- A wildcard such as Express 5's `/files/*path` takes a string or an array: `{ path: 'a/b' }` or `{ path: ['a', 'b'] }`.
- Query values that are `undefined` or `null` are left out.
- An unknown name, a missing required parameter, or a duplicate name throws an error.
- The URL starts at the router. If you mount the router under a path, as in `app.use('/api', ...)`, `url()` does not include `/api`. Use a `prefix()` group instead to have it included.

**Tip:** to use the URL helper in views, share it through `app.locals`:

```js
app.locals.route = (name, params, query) => router.url(name, params, query);
// in a view: <a href="<%= route('users.show', { id: user.id }) %>">Profile</a>
```

## Listing routes

`routes()` returns every route you defined. Use it for debugging, for docs, or for a `route:list` command:

```js
console.log(router.routes());
```

```js
[
  {
    methods: ['GET'],
    path: '/',
    name: 'home',
    handler: 'HomeController@index',
    middleware: []
  },
  {
    methods: ['GET'],
    path: '/users/:id',
    name: 'users.show',
    handler: 'UserController@show',
    middleware: ['AuthMiddleware']
  }
]
```

## Error handling

When a handler or middleware throws, or returns a rejected promise, ave-route passes the error to `next(err)`. This works on Express 4 as well. One error handler covers everything:

```js
class UserController {
  async show(req, res) {
    const user = await User.findOrFail(req.params.id); // if this throws…
    res.json(user);
  }
}
```

```js
app.use(await router.init());

// …the error ends up here
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ message: err.message });
});
```

A middleware that fails without giving an error, such as `Promise.reject()`, also ends in your error handler instead of continuing to the controller.

`init()` also checks your routes before the server starts. If a controller file is missing, a method is misspelled, or a middleware has no `handle` method, the returned promise rejects with a message that names the problem:

```text
Error: ave-route: controller method "UserController@shwo" not found
```

## Configuration

Call `config()` before `init()`. Every option is optional, and `config()` returns the router, so you can chain it:

```js
const path = require('path');
const Router = require('@averoa/ave-route');

const router = Router().config({
  basePath: path.resolve(__dirname, '..'),             // project root
  controller: { path: 'src/Http/Controllers' },
  middleware: { path: 'src/Http/Middleware', method: 'handle' },
});
```

| Option | Default | Description |
| --- | --- | --- |
| `basePath` | The folder that holds `node_modules`, also with pnpm | The root folder that the controller and middleware paths start from. |
| `controller.path` | `app/Controllers` | The controllers folder. |
| `middleware.path` | `app/Middleware` | The middleware folder. |
| `middleware.method` | `handle` | The method ave-route calls on a middleware object. |

Set `basePath` if your app runs from a monorepo or workspace where `node_modules` is not in your project root, or if you use Yarn Plug'n'Play or `npm link`.

## Using plain Express routes

`router.express` is the underlying `express.Router()`. Use it for anything ave-route doesn't cover:

```js
router.express.get('/raw', (req, res) => res.send('plain Express route'));
router.express.use('/static', express.static('public'));
```

Your ave-route routes are registered when you call `init()`. What you add to `router.express` before that runs before them, and what you add after it runs after them.

## TypeScript

Types are included. Requests and responses are `any` unless you pass your own types:

```ts
import Router from '@averoa/ave-route';
import type { Request, Response } from 'express';

const router = Router<Request, Response>();

router.get('/health', (req, res) => res.json({ path: req.path }));
```

Controllers and middleware are loaded as `.js` files when the app runs, so point ave-route at your compiled output:

```ts
const router = Router<Request, Response>().config({
  controller: { path: 'dist/app/Controllers' },
  middleware: { path: 'dist/app/Middleware' },
});
```

## API reference

### Creating a router

| Method | Returns | Description |
| --- | --- | --- |
| `Router()` | router | Creates a new router. |
| `router.config(options)` | router | Sets folders and the middleware method. See [Configuration](#configuration). |
| `router.init()` | `Promise<express.Router>` | Loads controllers and middleware and registers the routes. Calling it again returns the same router. |

### Registering routes

Each of these returns a route object that you can chain `.name()` and `.middleware()` on. The `middleware` argument is optional.

| Method | Description |
| --- | --- |
| `get / post / put / patch / delete / options / head(path, handler, middleware)` | Registers a route for one HTTP method. |
| `match(methods, path, handler, middleware)` | Registers a route for the listed methods. |
| `any(path, handler, middleware)` | Registers a route for GET, POST, PUT, PATCH and DELETE. |
| `all(path, handler, middleware)` | Registers a route for every method, like Express `.all()`. |
| `redirect(from, to, status = 302)` | Redirects `from` to `to`. A group prefix is added to `from`, not to `to`. |
| `resource(name, controller, options)` | Registers the seven CRUD routes. See [Resource routes](#resource-routes). |
| `apiResource(name, controller, options)` | Same as `resource()`, without `create` and `edit`. |

### Grouping routes

| Method | Description |
| --- | --- |
| `group({ prefix, middleware, as }, callback)` | Applies shared options to every route defined in `callback`. |
| `prefix(prefix, callback)` | A group with only a prefix. |
| `middleware(list, callback)` | A group with only middleware. |

### Chaining on a route

| Method | Description |
| --- | --- |
| `.name(name)` | Names the route. Inside a group, the group's `as` prefix is added in front. |
| `.middleware(list)` | Adds middleware that runs after the group middleware. Call it before `init()`. |

### Reading routes

| Method | Returns | Description |
| --- | --- | --- |
| `url(name, params, query)` | `string` | Builds the URL of a named route. |
| `has(name)` | `boolean` | Whether a route with this name exists. |
| `routes()` | `Array` | Every defined route, with methods, path, name, handler and middleware. |
| `express` | `express.Router` | The underlying Express router. |

## Upgrading from 2.x

Version 3 is a rewrite of the internals. Your existing route files keep working, but check these behaviour changes:

1. **Route middleware now runs inside groups.** In 2.x, a route's own middleware was silently ignored inside `middleware()` and `group()` blocks. Now it runs after the group middleware.
2. **Nested prefixes are joined correctly.** In 2.x, prefixes that share text (for example `api` and `a`) could corrupt each other's paths.
3. **Express is a peer dependency.** Install it in your app: `npm install express`.
4. **No more `eval`.** Async errors now reach your Express error handler, and missing files fail at `init()` instead of on the first request.

See [CHANGELOG.md](CHANGELOG.md) for the full list.

## FAQ

<details>
<summary><b>Can I use it with TypeScript or ES modules?</b></summary>

Yes. You can load ave-route with `import Router from '@averoa/ave-route'`. Controller and middleware files can use `export default`, as long as the files that run end in `.js`. For types and compiled output, see [TypeScript](#typescript).

</details>

<details>
<summary><b>Can I mount several routers?</b></summary>

Yes. Each `Router()` call creates its own independent router:

```js
app.use('/', await webRouter.init());
app.use('/api', await apiRouter.init());
```

`url()` does not include the `/api` that you mount the router on.

</details>

<details>
<summary><b>Why does my controller file not load?</b></summary>

Check that the file is in `<basePath>/app/Controllers/` (or the folder you configured), and that the name in `'Name@method'` matches the file name exactly, including upper and lower case. On Linux, file names are case-sensitive. The error from `init()` shows the full path it tried.

</details>

<details>
<summary><b>Does it work with Express 4 and Express 5?</b></summary>

Yes. The tests run on both. ave-route passes your paths to Express unchanged, so use the path syntax of the Express version you run. Express 5 writes an optional segment as `/users{/:tab}`, while Express 4 writes it as `/users/:tab?`.

</details>

<details>
<summary><b>Does it slow down requests?</b></summary>

No. All controllers and middleware are loaded once, in `init()`. After that, each request goes through a normal Express route.

</details>

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/budiherma1/ave-route).

```bash
git clone https://github.com/budiherma1/ave-route.git
cd ave-route
npm install
npm test
npm run test:types
```

To run the tests on Express 4, run `npm install --no-save express@4` first.

## License

[ISC](LICENSE) © budiherma1
