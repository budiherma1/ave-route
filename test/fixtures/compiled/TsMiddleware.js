"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = (req, res, next, value) => { res.set('x-ts', value || 'none'); next(); };
