#!/bin/sh
set -eu
DIR=$(CDPATH='' cd -P -- "$(dirname -- "$0")" && pwd)
exec node "$DIR/dist/install.mjs" "$@"
