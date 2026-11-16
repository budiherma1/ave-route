class MidB {
	handle(req, res, next, ...args) {
		req.seen = (req.seen || []).concat(args.length ? 'MidB:' + args.join(',') : 'MidB');
		next();
	}
}
module.exports = new MidB();
