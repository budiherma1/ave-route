class MidC {
	handle(req, res, next, ...args) {
		req.seen = (req.seen || []).concat(args.length ? 'MidC:' + args.join(',') : 'MidC');
		next();
	}
}
module.exports = new MidC();
