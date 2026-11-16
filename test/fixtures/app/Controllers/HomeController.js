class HomeController {
	constructor() { this.greeting = 'hello'; }
	index(req, res) { res.send(this.greeting); }
	show(req, res) { res.send('user ' + req.params.id); }
	async fail() { throw new Error('boom'); }
	who(req, res) { res.json(req.seen || []); }
}
module.exports = new HomeController();
