"use strict";
// Named exports next to a default export: the named ones win, as in 3.0.1.
Object.defineProperty(exports, "__esModule", { value: true });
exports.index = (req, res) => res.send('named');
exports.default = { index: (req, res) => res.send('default'), other: (req, res) => res.send('other') };
