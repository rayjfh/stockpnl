#!/bin/sh
set -eu
BASE_PATH=./ npm run build
sed 's@\./sw.js@./sw.js?v=relay1@' dist/registerSW.js > dist/register-relay.js
sed 's@\./registerSW.js@./register-relay.js@' dist/index.html > dist/index.tmp
mv dist/index.tmp dist/index.html
