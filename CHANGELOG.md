# Changelog

All notable changes to `@averoa/ave-route` are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [3.0.1] - 2026-11-17

### Added
- `url()` understands Express 5 optional groups, for example `/users/:id{/:tab}` and nested `{/:a{/:b}}`.
- Tests for Express 5 optional groups and ES module controllers.
- `LICENSE` and `CHANGELOG.md`.

### Changed
- Rewrote the README: badges, table of contents, project structure, full API reference, error handling, upgrade guide and FAQ.

## [3.0.0] - 2026-11-17

### Added
- `resource()` and `apiResource()` for Laravel-style CRUD routes, with `only`, `except`, `param`, `name` and `middleware` options.
- Named routes: `.name()`, `url(name, params, query)` and `has(name)`.
- `group({ as })` to add a prefix to route names.
- `redirect()`, `options()` and `head()`.
- Handlers can be closures or `[controller, 'method']` arrays.
- Middleware can be plain functions, and can take parameters: `'Throttle:5,1'`.
- `routes()` lists every defined route.
- `config({ basePath })`. `config()` can now be chained.
- Controller and middleware files can export a class, an instance or an ES module default.

### Fixed
- Nested prefixes that share text (such as `api` and `a`) no longer corrupt each other's paths.
- A route's own middleware is no longer dropped inside `middleware()` and `group()` blocks.
- Leaving a group no longer removes the same middleware from outer groups.
- Controller methods are bound, so `this` works inside them.
- Errors in async handlers and middleware are passed to `next(err)`.
- `config()` no longer crashes when `controller` or `middleware` is left out.
- Calling `init()` twice no longer registers every route twice.

### Changed
- Routes are registered without `eval`.
- A missing controller file, method or middleware now fails `init()` instead of the first request.
- `express` is now a peer dependency (4.x or 5.x).

## [2.0.2] - 2023-03-27

### Changed
- Replaced `??` with a ternary for Node.js 12 support.

## [2.0.0]

### Added
- `config()` for custom controller and middleware folders and the middleware method.

## [1.x]

- First releases: `Controller@method` routes, `middleware()`, `prefix()` and `group()` with nesting, and `match()`, `any()` and `all()`.

[3.0.1]: https://github.com/budiherma1/ave-route/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/budiherma1/ave-route/releases/tag/v3.0.0
