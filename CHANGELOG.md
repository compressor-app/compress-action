# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.2](https://github.com/compressor-app/compress-action/compare/v1.0.1...v1.0.2) (2026-12-10)


### Bug Fixes

* run the Go build of cmpsr instead of the bundled JavaScript one ([f0edaf0](https://github.com/compressor-app/compress-action/commit/f0edaf00e2f360d1d2e46d0adfb07823477c084a))

## [1.0.1](https://github.com/compressor-app/compress-action/compare/v1.0.0...v1.0.1) (2026-12-07)


### Bug Fixes

* name the action Compress Images with Compressor ([f71dbaf](https://github.com/compressor-app/compress-action/commit/f71dbaf80886f5702c68d85ad7700d0838ebea3b))

## [1.0.0] - 2026-12-07

### Added

- Compresses the images a pull request adds or changes, commits the smaller files to its branch and comments with
  the savings. After a push to the pull request, only the images of that push are sent.
- Inputs for the paths and extensions to look at, the compression level, the smallest saving worth a commit, and
  for turning the commit or the comment off.
- Works outside pull requests too (on a push, a schedule or by hand), for every matching file in the repository.
- A job summary, and outputs with the number of files, the bytes saved and the commit.
