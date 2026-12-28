# Contributing

Bug reports, ideas and pull requests are welcome.

- Open an issue first for anything larger than a small fix, so the direction is agreed before you
  write code.
- Pull requests go to the `main` branch.
- Before you open one, run `npm install`, `npm run typecheck` and `npm test` at the root, then
  `npm install`, `npm run build`, `npm run typecheck` and `npm test` in `plugins/`.

## Submitting a plugin

There are two ways to share a plugin you wrote.

1. **Add it to this repository.** Open a pull request that adds it as a package under `plugins/`, with its own README and tests that run under `npm test` there. It is reviewed before it is merged, and the contribution terms below apply.
2. **Keep it in your own repository.** Open a pull request that adds one line to "Community plugins" in [`plugins/README.md`](plugins/README.md): its name, one line on what it does, and a link. It is not reviewed by Mera Labs; the list says so, and that people should only run plugins they trust.

## Contribution terms

By opening a pull request you confirm that:

1. You wrote the contribution yourself, or you have the right to submit it.
2. If your employer has rights in what you write, you have its permission to contribute.
3. You keep the copyright in your contribution.
4. You grant Mera Labs B.V. a perpetual, worldwide, non-exclusive, royalty-free, irrevocable
   licence to use, copy, modify, publish, distribute and sublicense your contribution, including
   under any patent claims of yours that it would otherwise infringe. Mera Labs B.V. may do so as
   part of this project or of any other Mera Labs product, under this repository's licence or under
   any other licence terms, commercial ones included.

Tick the box in the pull request to say you agree. A pull request without it is not merged.
