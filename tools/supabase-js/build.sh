#!/bin/sh
# Makes app/js/vendor/supabase.js: supabase-js without live updates and file storage, which the apps don't use (223 -> 140 KB).
# To update it, change the version, run this from the repository's root, and try signing in and a sync.
set -e
here=$(cd "$(dirname "$0")" && pwd); work=$(mktemp -d); out="$here/../../app/js/vendor/supabase.js"
cd "$work" && npm init -y >/dev/null && npm i --no-audit --no-fund @supabase/supabase-js@2.120.0 esbuild@0.28.2 >/dev/null
echo 'export { createClient } from "@supabase/supabase-js";' > in.mjs
npx esbuild in.mjs --bundle --minify --format=iife --global-name=supabase --target=es2022 --platform=browser \
  --alias:@supabase/realtime-js="$here/realtime.js" --alias:@supabase/storage-js="$here/storage.js" --outfile="$out"
