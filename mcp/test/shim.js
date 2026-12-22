// Test-only: send the server's HTTPS calls to the local stand-in API (K_CAP_TEST_PORT).
const https = require('https'), http = require('http');
const port = +process.env.K_CAP_TEST_PORT;
https.request = (opts, cb) => http.request(Object.assign({}, opts, { hostname: '127.0.0.1', host: undefined, port, protocol: 'http:', agent: undefined }), cb);
