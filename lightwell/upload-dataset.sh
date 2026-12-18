#!/usr/bin/env bash
# upload-dataset.sh — upload an already-built dataset zip into TPA.
#
# The deploy path builds the archive from lightwell/datasets/osv and
# lightwell/datasets/cve, then uploads it:
#   make -C deploy tpa-dataset-load
#
# This wrapper only uploads the zips you pass. With no path, it asks for one.
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/scripts/tpa-dataset-load.sh" --file "$@"
