# One Beep

Songs rebuilt by summing millions of copies of a single sine beep.

## Song assets

Each song page's data and audio are generated from the original recording and are not committed. Generate them before `pnpm build` or `pnpm dev`, using Python with NumPy and SciPy, and ffmpeg on the PATH:

```sh
python3 scripts/generate_song.py path/to/fastlove-pt1.mp3 fastlove
```

This writes `public/fastlove/generated/` and prints the number of mismatching samples between the rebuild and the recording. Keep the recording itself out of the repo.
