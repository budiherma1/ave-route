"use strict";
// What TypeScript writes for `export default class TsController` with "module": "commonjs".
Object.defineProperty(exports, "__esModule", { value: true });
class TsController {
	index(req, res) { res.send('ts'); }
}
exports.default = TsController;
