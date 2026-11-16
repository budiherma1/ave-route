class MidA {
	handle(req, res, next, ...args) {
		req.seen = (req.seen || []).concat(args.length ? 'MidA:' + args.join(',') : 'MidA');
		next();
	}
}
module.exports = new MidA();
