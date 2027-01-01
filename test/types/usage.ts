// Compiled by `npm run test:types`, never run.
import express = require('express');
import type { Request, Response } from 'express';
import Router = require('../..');

class UserController {
	index(req: Request, res: Response) { res.send('ok'); }
}
class Auth {
	handle(req: Request, res: Response, next: Router.NextFunction) { next(); }
}

const router = Router<Request, Response>().config({ basePath: __dirname, middleware: { method: 'handle' } });

router.get('/', 'HomeController@index').name('home').middleware(['Auth', 'Throttle:5,1']);
router.post('/users', [UserController, 'index'], [Auth, new Auth()]);
router.get(['/a', /^\/b$/], (req, res) => { res.json({ path: req.path }); }, (req, res, next) => next());
router.match(['GET', 'post'], '/m', 'HomeController@index');
router.redirect('/old', '/new', 301);
router.group({ prefix: 'admin', middleware: 'Auth', as: 'admin.' }, (r) => {
	r.resource('users', UserController, { only: ['index', 'show'], param: 'user' });
	r.apiResource('posts', 'PostController', { except: 'destroy' });
});
router.prefix('api', () => router.get('ping', 'PingController@index'));

const url: string = router.url('home', { id: 1, path: ['a', 'b'] }, { page: 2, q: undefined });
const names: Array<string | null> = router.routes().map((route) => route.name);
const known: boolean = router.has('home');
router.express.get('/raw', () => undefined);

async function start() {
	const app = express();
	app.use(await router.init());
	app.use('/api', (await router.init()) as express.Router);
}

class AppRouter extends Router.aveRoute {}
new AppRouter().get('/', (req, res) => res.anything());

// @ts-expect-error a handler string needs "@method"
router.get('/', 'HomeController');
// @ts-expect-error not a resource action
router.resource('users', 'UserController', { only: ['idnex'] });
// @ts-expect-error routes after an await would leave the group
router.middleware(['Auth'], async () => { router.get('/', 'HomeController@index'); });

void [url, names, known, start];
