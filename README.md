# One Beep

Songs rebuilt by summing millions of copies of a single sine beep.

## Song assets

Each song page's data and audio are generated from the original recording and are not committed. The Fastlove and Let It Happen pages get levels instead of audio and rebuild the songs in the browser. Generate them before `pnpm build` or `pnpm dev`, using Python with NumPy and SciPy, and ffmpeg on the PATH:

```sh
python3 scripts/generate_song.py path/to/fastlove-pt1.mp3 fastlove
python3 scripts/generate_song.py path/to/let-it-happen.mp3 let-it-happen
python3 scripts/generate_song.py path/to/crazy-train.mp3 crazy-train
```

Each command writes `public/<slug>/generated/` and prints the number of mismatching samples between the rebuild and the recording. Keep the recording itself out of the repo.

## Deploy

The site deploys to Cloudflare Workers as static assets, configured in `wrangler.jsonc`. Because the song assets are generated locally, deploy from a machine that has generated all three songs, not from a Git-connected Cloudflare build:

```sh
pnpm exec wrangler login
pnpm run deploy
```

`pnpm run deploy` builds the site and uploads `dist/`. The build fails if any song's assets are missing.
