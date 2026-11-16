module.exports = class PhotoController {
	index(req, res) { res.send('index'); }
	create(req, res) { res.send('create'); }
	store(req, res) { res.send('store'); }
	show(req, res) { res.send('show ' + req.params.photo); }
	edit(req, res) { res.send('edit ' + req.params.photo); }
	update(req, res) { res.send('update ' + req.params.photo); }
	destroy(req, res) { res.send('destroy ' + req.params.photo); }
};
