// Types for @averoa/ave-route. They do not import express types, so @types/express is optional.
// Requests and responses are `any` by default. For typed closures, pass your own types:
//
//   import type { Request, Response } from 'express';
//   const router = Router<Request, Response>();

/** Creates a new router. */
declare function Router<Req = any, Res = any>(): Router.aveRoute<Req, Res>;

declare namespace Router {
	type NextFunction = (err?: any) => void;

	type RequestHandler<Req = any, Res = any> = (req: Req, res: Res, next: NextFunction) => unknown;

	/** `'Controller@method'`, a `[controller, 'method']` pair, or a function. */
	type Handler<Req = any, Res = any> =
		| `${string}@${string}`
		| readonly [controller: object, method: string]
		| RequestHandler<Req, Res>;

	/** A name (`'Auth'`, `'Throttle:5,1'`), a function, or a class or instance with a `handle` method. */
	type Middleware<Req = any, Res = any> = string | RequestHandler<Req, Res> | object;

	type MiddlewareList<Req = any, Res = any> = Middleware<Req, Res> | ReadonlyArray<Middleware<Req, Res>>;

	/** An Express path. RegExp paths cannot be used inside a prefix group. */
	type Path = string | RegExp | ReadonlyArray<string | RegExp>;

	type Method = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'options' | 'head' | 'all';

	type ResourceAction = 'index' | 'create' | 'store' | 'show' | 'edit' | 'update' | 'destroy';

	interface Config {
		/** Folder that the controller and middleware paths start from. Default: the folder that holds `node_modules`. */
		basePath?: string;
		/** Default path: `app/Controllers`. */
		controller?: { path?: string };
		/** Default path: `app/Middleware`. Default method: `handle`. */
		middleware?: { path?: string; method?: string };
	}

	interface GroupOptions<Req = any, Res = any> {
		prefix?: string;
		middleware?: MiddlewareList<Req, Res>;
		/** Added in front of every route name in the group, for example `'admin.'`. */
		as?: string;
	}

	interface ResourceOptions<Req = any, Res = any> {
		only?: ResourceAction | readonly ResourceAction[];
		except?: ResourceAction | readonly ResourceAction[];
		/** Name of the URL parameter. Default: `id`. */
		param?: string;
		/** Replaces the resource name in the route names. */
		name?: string;
		middleware?: MiddlewareList<Req, Res>;
		/** Leaves out `create` and `edit`, like `apiResource()`. */
		api?: boolean;
	}

	interface RouteInfo {
		methods: string[];
		path: string;
		name: string | null;
		handler: string;
		middleware: string[];
	}

	type UrlParam = string | number | boolean | null | undefined;

	/** The values of `undefined` and `null` are left out. */
	type Query =
		| string
		| Iterable<[string, string]>
		| { readonly [key: string]: string | number | boolean | null | undefined };

	/** The `express.Router()` underneath. Cast it to `import('express').Router` for the full Express types. */
	interface ExpressRouter {
		(req: any, res: any, next: NextFunction): void;
		[member: string]: any;
	}

	/** A group callback must be synchronous: routes defined after an `await` are no longer in the group. */
	type GroupCallback<This, Result> = (router: This) => Result extends PromiseLike<unknown> ? never : Result;

	/** Returned by every method that defines routes. */
	interface RouteHandle<Req = any, Res = any> {
		/** Names the route, for `url()` and `has()`. */
		name(name: string): this;
		/** Adds middleware after the group middleware. Call it before `init()`. */
		middleware(middleware: MiddlewareList<Req, Res>): this;
	}

	class aveRoute<Req = any, Res = any> {
		constructor();

		/** The `express.Router()` underneath. */
		express: ExpressRouter;

		config(options?: Config): this;

		get(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		post(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		put(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		patch(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		delete(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		options(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		head(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;

		match(
			methods: Method | Uppercase<Method> | ReadonlyArray<Method | Uppercase<Method>>,
			path: Path,
			handler: Handler<Req, Res>,
			middleware?: MiddlewareList<Req, Res>,
		): RouteHandle<Req, Res>;
		/** GET, POST, PUT, PATCH and DELETE. */
		any(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		/** Every method, like Express `.all()`. */
		all(path: Path, handler: Handler<Req, Res>, middleware?: MiddlewareList<Req, Res>): RouteHandle<Req, Res>;
		redirect(from: Path, to: string, status?: number): RouteHandle<Req, Res>;

		/** `controller` is a name in the controllers folder, or an imported class or instance. */
		resource(name: string, controller: string | object, options?: ResourceOptions<Req, Res>): RouteHandle<Req, Res>;
		apiResource(name: string, controller: string | object, options?: ResourceOptions<Req, Res>): RouteHandle<Req, Res>;

		group<R>(options: GroupOptions<Req, Res>, callback: GroupCallback<this, R>): this;
		prefix<R>(prefix: string, callback: GroupCallback<this, R>): this;
		middleware<R>(middleware: MiddlewareList<Req, Res>, callback: GroupCallback<this, R>): this;

		/** Builds the URL of a named route: `url('user.show', { id: 5 }, { tab: 'info' })` gives `/user/5?tab=info`. */
		url(name: string, params?: { readonly [key: string]: UrlParam | readonly UrlParam[] }, query?: Query): string;
		has(name: string): boolean;
		/** Every defined route. */
		routes(): RouteInfo[];

		/** Loads the controllers and middleware, registers the routes and returns the Express router. */
		init(): Promise<ExpressRouter>;
	}
}

export = Router;
