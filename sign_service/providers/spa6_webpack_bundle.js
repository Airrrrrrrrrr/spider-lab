/**
 * Scrape SPA6 精简版 Webpack 运行时模块包
 *
 * 来源：旧仓库 Airrrrrrrrrr/spider/Scrape/spa/js/spa6_webpack.js (原 49,056 行 / 2.65 MB)
 * 按需裁剪：仅保留 token 计算实际调用的 4 个核心模块 (21bf / df2f / 27ae / c8ba)，体积缩减 ~99%
 *   - 21bf: CryptoJS Core (enc.Hex / WordArray / Hasher 基类)
 *   - df2f: CryptoJS SHA1 实现（挂载到 21bf.SHA1）
 *   - 27ae: js-base64 编码模块 (Base64.encode)
 *   - c8ba: Webpack global 对象探测模块
 */

/* eslint-disable */
const modules = {
  '21bf': function(_0x1ea449, _0x376d84, _0x5d1328) {
        (function(_0x374b0a, _0x3d0fcf) {
            _0x1ea449['exports'] = _0x3d0fcf();
        }(0x0, function() {
            var _0x2458a9 = _0x2458a9 || function(_0x5f1119, _0x592896) {
                var _0x970d98 = Object['create'] || function() {
                    function _0x24a196() {}
                    return function(_0x47e06a) {
                        var _0x12d2e9;
                        return _0x24a196['prototype'] = _0x47e06a,
                        _0x12d2e9 = new _0x24a196(),
                        _0x24a196['prototype'] = null,
                        _0x12d2e9;
                    }
                    ;
                }()
                  , _0x42035f = {}
                  , _0x139bed = _0x42035f['lib'] = {}
                  , _0x21e0fe = _0x139bed['Base'] = function() {
                    return {
                        'extend': function(_0x3a0ad5) {
                            var _0x30e853 = _0x970d98(this);
                            return _0x3a0ad5 && _0x30e853['mixIn'](_0x3a0ad5),
                            _0x30e853['hasOwnProperty']('init') && this['init'] !== _0x30e853['init'] || (_0x30e853['init'] = function() {
                                _0x30e853['$super']['init']['apply'](this, arguments);
                            }
                            ),
                            _0x30e853['init']['prototype'] = _0x30e853,
                            _0x30e853['$super'] = this,
                            _0x30e853;
                        },
                        'create': function() {
                            var _0x1cdcfb = this['extend']();
                            return _0x1cdcfb['init']['apply'](_0x1cdcfb, arguments),
                            _0x1cdcfb;
                        },
                        'init': function() {},
                        'mixIn': function(_0x50a7ef) {
                            for (var _0x3ea751 in _0x50a7ef)
                                _0x50a7ef['hasOwnProperty'](_0x3ea751) && (this[_0x3ea751] = _0x50a7ef[_0x3ea751]);
                            _0x50a7ef['hasOwnProperty']('toString') && (this['toString'] = _0x50a7ef['toString']);
                        },
                        'clone': function() {
                            return this['init']['prototype']['extend'](this);
                        }
                    };
                }()
                  , _0x4c95df = _0x139bed['WordArray'] = _0x21e0fe['extend']({
                    'init': function(_0x38f8c9, _0x3c3cde) {
                        _0x38f8c9 = this['words'] = _0x38f8c9 || [],
                        this['sigBytes'] = _0x3c3cde != _0x592896 ? _0x3c3cde : 0x4 * _0x38f8c9['length'];
                    },
                    'toString': function(_0x466cc7) {
                        return (_0x466cc7 || _0x4fb3bf)['stringify'](this);
                    },
                    'concat': function(_0x16aebe) {
                        var _0x361552 = this['words']
                          , _0x3bebb4 = _0x16aebe['words']
                          , _0x9d2e2a = this['sigBytes']
                          , _0x122646 = _0x16aebe['sigBytes'];
                        if (this['clamp'](),
                        _0x9d2e2a % 0x4)
                            for (var _0x4f2b63 = 0x0; _0x4f2b63 < _0x122646; _0x4f2b63++) {
                                var _0x1e3f63 = _0x3bebb4[_0x4f2b63 >>> 0x2] >>> 0x18 - _0x4f2b63 % 0x4 * 0x8 & 0xff;
                                _0x361552[_0x9d2e2a + _0x4f2b63 >>> 0x2] |= _0x1e3f63 << 0x18 - (_0x9d2e2a + _0x4f2b63) % 0x4 * 0x8;
                            }
                        else
                            for (_0x4f2b63 = 0x0; _0x4f2b63 < _0x122646; _0x4f2b63 += 0x4)
                                _0x361552[_0x9d2e2a + _0x4f2b63 >>> 0x2] = _0x3bebb4[_0x4f2b63 >>> 0x2];
                        return this['sigBytes'] += _0x122646,
                        this;
                    },
                    'clamp': function() {
                        var _0x1699cc = this['words']
                          , _0x262fbe = this['sigBytes'];
                        _0x1699cc[_0x262fbe >>> 0x2] &= 0xffffffff << 0x20 - _0x262fbe % 0x4 * 0x8,
                        _0x1699cc['length'] = _0x5f1119['ceil'](_0x262fbe / 0x4);
                    },
                    'clone': function() {
                        var _0x677697 = _0x21e0fe['clone']['call'](this);
                        return _0x677697['words'] = this['words']['slice'](0x0),
                        _0x677697;
                    },
                    'random': function(_0x239f1b) {
                        for (var _0x108788, _0x8079d7 = [], _0x3bec18 = function(_0x4d234e) {
                            _0x4d234e = _0x4d234e;
                            var _0x2dca1f = 0x3ade68b1
                              , _0x49ee04 = 0xffffffff;
                            return function() {
                                _0x2dca1f = 0x9069 * (0xffff & _0x2dca1f) + (_0x2dca1f >> 0x10) & _0x49ee04,
                                _0x4d234e = 0x4650 * (0xffff & _0x4d234e) + (_0x4d234e >> 0x10) & _0x49ee04;
                                var _0x1e24f8 = (_0x2dca1f << 0x10) + _0x4d234e & _0x49ee04;
                                return _0x1e24f8 /= 0x100000000,
                                _0x1e24f8 += 0.5,
                                _0x1e24f8 * (_0x5f1119['random']() > 0.5 ? 0x1 : -0x1);
                            }
                            ;
                        }, _0xa4f411 = 0x0; _0xa4f411 < _0x239f1b; _0xa4f411 += 0x4) {
                            var _0x1469ac = _0x3bec18(0x100000000 * (_0x108788 || _0x5f1119['random']()));
                            _0x108788 = 0x3ade67b7 * _0x1469ac(),
                            _0x8079d7['push'](0x100000000 * _0x1469ac() | 0x0);
                        }
                        return new _0x4c95df['init'](_0x8079d7,_0x239f1b);
                    }
                })
                  , _0x3d0c70 = _0x42035f['enc'] = {}
                  , _0x4fb3bf = _0x3d0c70['Hex'] = {
                    'stringify': function(_0x1e1ac6) {
                        for (var _0xed1d96 = _0x1e1ac6['words'], _0x261fc7 = _0x1e1ac6['sigBytes'], _0x25fa39 = [], _0x5c53ae = 0x0; _0x5c53ae < _0x261fc7; _0x5c53ae++) {
                            var _0x42cb9a = _0xed1d96[_0x5c53ae >>> 0x2] >>> 0x18 - _0x5c53ae % 0x4 * 0x8 & 0xff;
                            _0x25fa39['push']((_0x42cb9a >>> 0x4)['toString'](0x10)),
                            _0x25fa39['push']((0xf & _0x42cb9a)['toString'](0x10));
                        }
                        return _0x25fa39['join']('');
                    },
                    'parse': function(_0x3f70e9) {
                        for (var _0x936207 = _0x3f70e9['length'], _0xfbc904 = [], _0x5089ce = 0x0; _0x5089ce < _0x936207; _0x5089ce += 0x2)
                            _0xfbc904[_0x5089ce >>> 0x3] |= parseInt(_0x3f70e9['substr'](_0x5089ce, 0x2), 0x10) << 0x18 - _0x5089ce % 0x8 * 0x4;
                        return new _0x4c95df['init'](_0xfbc904,_0x936207 / 0x2);
                    }
                }
                  , _0x4c247c = _0x3d0c70['Latin1'] = {
                    'stringify': function(_0x2ffd1c) {
                        for (var _0x40f9f4 = _0x2ffd1c['words'], _0x459356 = _0x2ffd1c['sigBytes'], _0x2f2d54 = [], _0x10579d = 0x0; _0x10579d < _0x459356; _0x10579d++) {
                            var _0x92f8b1 = _0x40f9f4[_0x10579d >>> 0x2] >>> 0x18 - _0x10579d % 0x4 * 0x8 & 0xff;
                            _0x2f2d54['push'](String['fromCharCode'](_0x92f8b1));
                        }
                        return _0x2f2d54['join']('');
                    },
                    'parse': function(_0x5cf7f1) {
                        for (var _0x41bd9f = _0x5cf7f1['length'], _0x2d0ca7 = [], _0x427403 = 0x0; _0x427403 < _0x41bd9f; _0x427403++)
                            _0x2d0ca7[_0x427403 >>> 0x2] |= (0xff & _0x5cf7f1['charCodeAt'](_0x427403)) << 0x18 - _0x427403 % 0x4 * 0x8;
                        return new _0x4c95df['init'](_0x2d0ca7,_0x41bd9f);
                    }
                }
                  , _0x5d2772 = _0x3d0c70['Utf8'] = {
                    'stringify': function(_0x31c39d) {
                        try {
                            return decodeURIComponent(escape(_0x4c247c['stringify'](_0x31c39d)));
                        } catch (_0x628581) {
                            throw new Error('Malformed\x20UTF-8\x20data');
                        }
                    },
                    'parse': function(_0x3b1921) {
                        return _0x4c247c['parse'](unescape(encodeURIComponent(_0x3b1921)));
                    }
                }
                  , _0x1f2d5e = _0x139bed['BufferedBlockAlgorithm'] = _0x21e0fe['extend']({
                    'reset': function() {
                        this['_data'] = new _0x4c95df['init'](),
                        this['_nDataBytes'] = 0x0;
                    },
                    '_append': function(_0x386fa2) {
                        'string' == typeof _0x386fa2 && (_0x386fa2 = _0x5d2772['parse'](_0x386fa2)),
                        this['_data']['concat'](_0x386fa2),
                        this['_nDataBytes'] += _0x386fa2['sigBytes'];
                    },
                    '_process': function(_0x5a85e2) {
                        var _0x24b14e = this['_data']
                          , _0x411856 = _0x24b14e['words']
                          , _0xf6d078 = _0x24b14e['sigBytes']
                          , _0x4f0cfc = this['blockSize']
                          , _0x18e951 = 0x4 * _0x4f0cfc
                          , _0x4de16e = _0xf6d078 / _0x18e951;
                        _0x4de16e = _0x5a85e2 ? _0x5f1119['ceil'](_0x4de16e) : _0x5f1119['max']((0x0 | _0x4de16e) - this['_minBufferSize'], 0x0);
                        var _0x229cc1 = _0x4de16e * _0x4f0cfc
                          , _0xb08f1 = _0x5f1119['min'](0x4 * _0x229cc1, _0xf6d078);
                        if (_0x229cc1) {
                            for (var _0x2be887 = 0x0; _0x2be887 < _0x229cc1; _0x2be887 += _0x4f0cfc)
                                this['_doProcessBlock'](_0x411856, _0x2be887);
                            var _0xf15233 = _0x411856['splice'](0x0, _0x229cc1);
                            _0x24b14e['sigBytes'] -= _0xb08f1;
                        }
                        return new _0x4c95df['init'](_0xf15233,_0xb08f1);
                    },
                    'clone': function() {
                        var _0x3adda4 = _0x21e0fe['clone']['call'](this);
                        return _0x3adda4['_data'] = this['_data']['clone'](),
                        _0x3adda4;
                    },
                    '_minBufferSize': 0x0
                })
                  , _0x2cbd18 = (_0x139bed['Hasher'] = _0x1f2d5e['extend']({
                    'cfg': _0x21e0fe['extend'](),
                    'init': function(_0x190147) {
                        this['cfg'] = this['cfg']['extend'](_0x190147),
                        this['reset']();
                    },
                    'reset': function() {
                        _0x1f2d5e['reset']['call'](this),
                        this['_doReset']();
                    },
                    'update': function(_0x3fd071) {
                        return this['_append'](_0x3fd071),
                        this['_process'](),
                        this;
                    },
                    'finalize': function(_0xcbc8c9) {
                        _0xcbc8c9 && this['_append'](_0xcbc8c9);
                        var _0x5b1b52 = this['_doFinalize']();
                        return _0x5b1b52;
                    },
                    'blockSize': 0x10,
                    '_createHelper': function(_0x46bc23) {
                        return function(_0x343681, _0x3360f2) {
                            return new _0x46bc23['init'](_0x3360f2)['finalize'](_0x343681);
                        }
                        ;
                    },
                    '_createHmacHelper': function(_0x4b8fca) {
                        return function(_0x9a6df9, _0x517c5f) {
                            return new _0x2cbd18['HMAC']['init'](_0x4b8fca,_0x517c5f)['finalize'](_0x9a6df9);
                        }
                        ;
                    }
                }),
                _0x42035f['algo'] = {});
                return _0x42035f;
            }(Math);
            return _0x2458a9;
        }));
    },
  'df2f': function(_0x28742d, _0x5e7690, _0x37f4f3) {
        (function(_0x42536e, _0x4b3d29) {
            _0x28742d['exports'] = _0x4b3d29(_0x37f4f3('21bf'));
        }(0x0, function(_0x23e72c) {
            return function() {
                var _0x1d0209 = _0x23e72c
                  , _0x5168c7 = _0x1d0209['lib']
                  , _0x1e94c4 = _0x5168c7['WordArray']
                  , _0x5e8caa = _0x5168c7['Hasher']
                  , _0x48329c = _0x1d0209['algo']
                  , _0x352ec6 = []
                  , _0x111211 = _0x48329c['SHA1'] = _0x5e8caa['extend']({
                    '_doReset': function() {
                        this['_hash'] = new _0x1e94c4['init']([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
                    },
                    '_doProcessBlock': function(_0x5bf1ea, _0x8534dc) {
                        for (var _0x3ce8f2 = this['_hash']['words'], _0x261089 = _0x3ce8f2[0x0], _0x1b02d9 = _0x3ce8f2[0x1], _0xbe4c94 = _0x3ce8f2[0x2], _0x5ea3f1 = _0x3ce8f2[0x3], _0x134614 = _0x3ce8f2[0x4], _0x2878b8 = 0x0; _0x2878b8 < 0x50; _0x2878b8++) {
                            if (_0x2878b8 < 0x10)
                                _0x352ec6[_0x2878b8] = 0x0 | _0x5bf1ea[_0x8534dc + _0x2878b8];
                            else {
                                var _0x4cf16a = _0x352ec6[_0x2878b8 - 0x3] ^ _0x352ec6[_0x2878b8 - 0x8] ^ _0x352ec6[_0x2878b8 - 0xe] ^ _0x352ec6[_0x2878b8 - 0x10];
                                _0x352ec6[_0x2878b8] = _0x4cf16a << 0x1 | _0x4cf16a >>> 0x1f;
                            }
                            var _0x3da440 = (_0x261089 << 0x5 | _0x261089 >>> 0x1b) + _0x134614 + _0x352ec6[_0x2878b8];
                            _0x3da440 += _0x2878b8 < 0x14 ? 0x5a827999 + (_0x1b02d9 & _0xbe4c94 | ~_0x1b02d9 & _0x5ea3f1) : _0x2878b8 < 0x28 ? 0x6ed9eba1 + (_0x1b02d9 ^ _0xbe4c94 ^ _0x5ea3f1) : _0x2878b8 < 0x3c ? (_0x1b02d9 & _0xbe4c94 | _0x1b02d9 & _0x5ea3f1 | _0xbe4c94 & _0x5ea3f1) - 0x70e44324 : (_0x1b02d9 ^ _0xbe4c94 ^ _0x5ea3f1) - 0x359d3e2a,
                            _0x134614 = _0x5ea3f1,
                            _0x5ea3f1 = _0xbe4c94,
                            _0xbe4c94 = _0x1b02d9 << 0x1e | _0x1b02d9 >>> 0x2,
                            _0x1b02d9 = _0x261089,
                            _0x261089 = _0x3da440;
                        }
                        _0x3ce8f2[0x0] = _0x3ce8f2[0x0] + _0x261089 | 0x0,
                        _0x3ce8f2[0x1] = _0x3ce8f2[0x1] + _0x1b02d9 | 0x0,
                        _0x3ce8f2[0x2] = _0x3ce8f2[0x2] + _0xbe4c94 | 0x0,
                        _0x3ce8f2[0x3] = _0x3ce8f2[0x3] + _0x5ea3f1 | 0x0,
                        _0x3ce8f2[0x4] = _0x3ce8f2[0x4] + _0x134614 | 0x0;
                    },
                    '_doFinalize': function() {
                        var _0x135766 = this['_data']
                          , _0x883405 = _0x135766['words']
                          , _0x3785b2 = 0x8 * this['_nDataBytes']
                          , _0x298e2b = 0x8 * _0x135766['sigBytes'];
                        return _0x883405[_0x298e2b >>> 0x5] |= 0x80 << 0x18 - _0x298e2b % 0x20,
                        _0x883405[0xe + (_0x298e2b + 0x40 >>> 0x9 << 0x4)] = Math['floor'](_0x3785b2 / 0x100000000),
                        _0x883405[0xf + (_0x298e2b + 0x40 >>> 0x9 << 0x4)] = _0x3785b2,
                        _0x135766['sigBytes'] = 0x4 * _0x883405['length'],
                        this['_process'](),
                        this['_hash'];
                    },
                    'clone': function() {
                        var _0x3af03d = _0x5e8caa['clone']['call'](this);
                        return _0x3af03d['_hash'] = this['_hash']['clone'](),
                        _0x3af03d;
                    }
                });
                _0x1d0209['SHA1'] = _0x5e8caa['_createHelper'](_0x111211),
                _0x1d0209['HmacSHA1'] = _0x5e8caa['_createHmacHelper'](_0x111211);
            }(),
            _0x23e72c['SHA1'];
        }));
    },
  '27ae': function(_0x2bdb8a, _0x349d42, _0x247eec) {
        (function(_0x4ce9f1) {
            var _0x3c6e10, _0xf71c54;
            (function(_0x1d5472, _0x20a839) {
                _0x2bdb8a['exports'] = _0x20a839(_0x1d5472);
            }('undefined' !== typeof self ? self : 'undefined' !== typeof window ? window : 'undefined' !== typeof _0x4ce9f1 ? _0x4ce9f1 : this, function(_0x2931cf) {
                'use strict';
                _0x2931cf = _0x2931cf || {};
                var _0x3fa917 = _0x2931cf['Base64'], _0xc3df37 = '2.5.1', _0x17926;
                if (_0x2bdb8a['exports'])
                    try {
                        _0x17926 = eval('require(\'buffer\')[\'Buffer\'];');
                    } catch (_0x32f0f2) {
                        _0x17926 = void 0x0;
                    }
                var _0x417579 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
                  , _0x4298d9 = function(_0x4640e6) {
                    for (var _0x38803b = {}, _0x1c5d9f = 0x0, _0x5e1277 = _0x4640e6['length']; _0x1c5d9f < _0x5e1277; _0x1c5d9f++)
                        _0x38803b[_0x4640e6['charAt'](_0x1c5d9f)] = _0x1c5d9f;
                    return _0x38803b;
                }(_0x417579)
                  , _0x3139f6 = String['fromCharCode']
                  , _0x2eaa23 = function(_0x4df29c) {
                    if (_0x4df29c['length'] < 0x2) {
                        var _0x560718 = _0x4df29c['charCodeAt'](0x0);
                        return _0x560718 < 0x80 ? _0x4df29c : _0x560718 < 0x800 ? _0x3139f6(0xc0 | _0x560718 >>> 0x6) + _0x3139f6(0x80 | 0x3f & _0x560718) : _0x3139f6(0xe0 | _0x560718 >>> 0xc & 0xf) + _0x3139f6(0x80 | _0x560718 >>> 0x6 & 0x3f) + _0x3139f6(0x80 | 0x3f & _0x560718);
                    }
                    _0x560718 = 0x10000 + 0x400 * (_0x4df29c['charCodeAt'](0x0) - 0xd800) + (_0x4df29c['charCodeAt'](0x1) - 0xdc00);
                    return _0x3139f6(0xf0 | _0x560718 >>> 0x12 & 0x7) + _0x3139f6(0x80 | _0x560718 >>> 0xc & 0x3f) + _0x3139f6(0x80 | _0x560718 >>> 0x6 & 0x3f) + _0x3139f6(0x80 | 0x3f & _0x560718);
                }
                  , _0x1c5ffc = /[\uD800-\uDBFF][\uDC00-\uDFFFF]|[^\x00-\x7F]/g
                  , _0x5d413d = function(_0x5bada1) {
                    return _0x5bada1['replace'](_0x1c5ffc, _0x2eaa23);
                }
                  , _0x3891cc = function(_0x1f0b19) {
                    var _0x520b1f = [0x0, 0x2, 0x1][_0x1f0b19['length'] % 0x3]
                      , _0x5a8abb = _0x1f0b19['charCodeAt'](0x0) << 0x10 | (_0x1f0b19['length'] > 0x1 ? _0x1f0b19['charCodeAt'](0x1) : 0x0) << 0x8 | (_0x1f0b19['length'] > 0x2 ? _0x1f0b19['charCodeAt'](0x2) : 0x0)
                      , _0x29494c = [_0x417579['charAt'](_0x5a8abb >>> 0x12), _0x417579['charAt'](_0x5a8abb >>> 0xc & 0x3f), _0x520b1f >= 0x2 ? '=' : _0x417579['charAt'](_0x5a8abb >>> 0x6 & 0x3f), _0x520b1f >= 0x1 ? '=' : _0x417579['charAt'](0x3f & _0x5a8abb)];
                    return _0x29494c['join']('');
                }
                  , _0x243a2c = _0x2931cf['btoa'] ? function(_0x17bb1d) {
                    return _0x2931cf['btoa'](_0x17bb1d);
                }
                : function(_0x4f379c) {
                    return _0x4f379c['replace'](/[\s\S]{1,3}/g, _0x3891cc);
                }
                  , _0x3b6a4b = _0x17926 ? _0x17926['from'] && Uint8Array && _0x17926['from'] !== Uint8Array['from'] ? function(_0x5ab6f7) {
                    return (_0x5ab6f7['constructor'] === _0x17926['constructor'] ? _0x5ab6f7 : _0x17926['from'](_0x5ab6f7))['toString']('base64');
                }
                : function(_0x6dece9) {
                    return (_0x6dece9['constructor'] === _0x17926['constructor'] ? _0x6dece9 : new _0x17926(_0x6dece9))['toString']('base64');
                }
                : function(_0x3d0c02) {
                    return _0x243a2c(_0x5d413d(_0x3d0c02));
                }
                  , _0x45ae25 = function(_0x53d700, _0x4a7a4c) {
                    return _0x4a7a4c ? _0x3b6a4b(String(_0x53d700))['replace'](/[+\/]/g, function(_0x4f1724) {
                        return '+' == _0x4f1724 ? '-' : '_';
                    })['replace'](/=/g, '') : _0x3b6a4b(String(_0x53d700));
                }
                  , _0x3a12d2 = function(_0xe66ff) {
                    return _0x45ae25(_0xe66ff, !0x0);
                }
                  , _0x2f4f92 = new RegExp(['[À-ß][-¿]', '[à-ï][-¿]{2}', '[ð-÷][-¿]{3}']['join']('|'),'g')
                  , _0x2127af = function(_0x66c788) {
                    switch (_0x66c788['length']) {
                    case 0x4:
                        var _0x19dbbd = (0x7 & _0x66c788['charCodeAt'](0x0)) << 0x12 | (0x3f & _0x66c788['charCodeAt'](0x1)) << 0xc | (0x3f & _0x66c788['charCodeAt'](0x2)) << 0x6 | 0x3f & _0x66c788['charCodeAt'](0x3)
                          , _0x5c417e = _0x19dbbd - 0x10000;
                        return _0x3139f6(0xd800 + (_0x5c417e >>> 0xa)) + _0x3139f6(0xdc00 + (0x3ff & _0x5c417e));
                    case 0x3:
                        return _0x3139f6((0xf & _0x66c788['charCodeAt'](0x0)) << 0xc | (0x3f & _0x66c788['charCodeAt'](0x1)) << 0x6 | 0x3f & _0x66c788['charCodeAt'](0x2));
                    default:
                        return _0x3139f6((0x1f & _0x66c788['charCodeAt'](0x0)) << 0x6 | 0x3f & _0x66c788['charCodeAt'](0x1));
                    }
                }
                  , _0x37c71a = function(_0x3fd6c3) {
                    return _0x3fd6c3['replace'](_0x2f4f92, _0x2127af);
                }
                  , _0x5dc711 = function(_0x5c61cc) {
                    var _0xe9e513 = _0x5c61cc['length']
                      , _0x122bf0 = _0xe9e513 % 0x4
                      , _0x5a1765 = (_0xe9e513 > 0x0 ? _0x4298d9[_0x5c61cc['charAt'](0x0)] << 0x12 : 0x0) | (_0xe9e513 > 0x1 ? _0x4298d9[_0x5c61cc['charAt'](0x1)] << 0xc : 0x0) | (_0xe9e513 > 0x2 ? _0x4298d9[_0x5c61cc['charAt'](0x2)] << 0x6 : 0x0) | (_0xe9e513 > 0x3 ? _0x4298d9[_0x5c61cc['charAt'](0x3)] : 0x0)
                      , _0xf6cf4 = [_0x3139f6(_0x5a1765 >>> 0x10), _0x3139f6(_0x5a1765 >>> 0x8 & 0xff), _0x3139f6(0xff & _0x5a1765)];
                    return _0xf6cf4['length'] -= [0x0, 0x0, 0x2, 0x1][_0x122bf0],
                    _0xf6cf4['join']('');
                }
                  , _0x34c4d2 = _0x2931cf['atob'] ? function(_0x395d84) {
                    return _0x2931cf['atob'](_0x395d84);
                }
                : function(_0x4c9aa6) {
                    return _0x4c9aa6['replace'](/\S{1,4}/g, _0x5dc711);
                }
                  , _0x4a25fc = function(_0x3f8057) {
                    return _0x34c4d2(String(_0x3f8057)['replace'](/[^A-Za-z0-9\+\/]/g, ''));
                }
                  , _0x2586ba = _0x17926 ? _0x17926['from'] && Uint8Array && _0x17926['from'] !== Uint8Array['from'] ? function(_0x336dce) {
                    return (_0x336dce['constructor'] === _0x17926['constructor'] ? _0x336dce : _0x17926['from'](_0x336dce, 'base64'))['toString']();
                }
                : function(_0x29eef9) {
                    return (_0x29eef9['constructor'] === _0x17926['constructor'] ? _0x29eef9 : new _0x17926(_0x29eef9,'base64'))['toString']();
                }
                : function(_0x4cee3c) {
                    return _0x37c71a(_0x34c4d2(_0x4cee3c));
                }
                  , _0x219a63 = function(_0x410f37) {
                    return _0x2586ba(String(_0x410f37)['replace'](/[-_]/g, function(_0x2ab17b) {
                        return '-' == _0x2ab17b ? '+' : '/';
                    })['replace'](/[^A-Za-z0-9\+\/]/g, ''));
                }
                  , _0x3c9d66 = function() {
                    var _0x57d2fc = _0x2931cf['Base64'];
                    return _0x2931cf['Base64'] = _0x3fa917,
                    _0x57d2fc;
                };
                if (_0x2931cf['Base64'] = {
                    'VERSION': _0xc3df37,
                    'atob': _0x4a25fc,
                    'btoa': _0x243a2c,
                    'fromBase64': _0x219a63,
                    'toBase64': _0x45ae25,
                    'utob': _0x5d413d,
                    'encode': _0x45ae25,
                    'encodeURI': _0x3a12d2,
                    'btou': _0x37c71a,
                    'decode': _0x219a63,
                    'noConflict': _0x3c9d66,
                    '__buffer__': _0x17926
                },
                'function' === typeof Object['defineProperty']) {
                    var _0x21e418 = function(_0x3ddc3c) {
                        return {
                            'value': _0x3ddc3c,
                            'enumerable': !0x1,
                            'writable': !0x0,
                            'configurable': !0x0
                        };
                    };
                    _0x2931cf['Base64']['extendString'] = function() {
                        Object['defineProperty'](String['prototype'], 'fromBase64', _0x21e418(function() {
                            return _0x219a63(this);
                        })),
                        Object['defineProperty'](String['prototype'], 'toBase64', _0x21e418(function(_0x12dc48) {
                            return _0x45ae25(this, _0x12dc48);
                        })),
                        Object['defineProperty'](String['prototype'], 'toBase64URI', _0x21e418(function() {
                            return _0x45ae25(this, !0x0);
                        }));
                    }
                    ;
                }
                return _0x2931cf['Meteor'] && (Base64 = _0x2931cf['Base64']),
                _0x2bdb8a['exports'] ? _0x2bdb8a['exports']['Base64'] = _0x2931cf['Base64'] : (_0x3c6e10 = [],
                _0xf71c54 = function() {
                    return _0x2931cf['Base64'];
                }
                ['apply'](_0x349d42, _0x3c6e10),
                void 0x0 === _0xf71c54 || (_0x2bdb8a['exports'] = _0xf71c54)),
                {
                    'Base64': _0x2931cf['Base64']
                };
            }));
        }
        ['call'](this, _0x247eec('c8ba')));
    },
  'c8ba': function(_0x236535, _0x2c0481) {
        var _0x283eed;
        _0x283eed = function() {
            return this;
        }();
        try {
            _0x283eed = _0x283eed || new Function('return\x20this')();
        } catch (_0xbada31) {
            'object' === typeof window && (_0x283eed = window);
        }
        _0x236535['exports'] = _0x283eed;
    }
};

/**
 * 极简版 __webpack_require__ 加载器（带模块缓存，服务启动时仅初始化一次）
 */
function createWebpackRequire() {
  const installedModules = {};

  function __webpack_require__(moduleId) {
    if (installedModules[moduleId]) {
      return installedModules[moduleId].exports;
    }
    const module = (installedModules[moduleId] = {
      i: moduleId,
      l: false,
      exports: {},
    });
    if (!modules[moduleId]) {
      throw new Error(`Webpack 模块缺失: ${moduleId}`);
    }
    modules[moduleId].call(module.exports, module, module.exports, __webpack_require__);
    module.l = true;
    return module.exports;
  }

  return __webpack_require__;
}

module.exports = { createWebpackRequire };
