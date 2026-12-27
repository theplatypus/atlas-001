# Tasks

## 1. Early

- [ ] 1.1 Run the short browser suite (design §5) in Firefox and WebKit, and by hand in Safari. Verify by listing what fails here, each with a fix or a "not supported".
- [ ] 1.2 **Owner:** choose the licence, the host and the address. Verify that `LICENSE` is in the repository and `package.json` names it.

## 2. In the app

- [ ] 2.1 Mark planets as a preview in the size control. Verify with "Choosing a planet" on the welcome card and in the World panel.
- [ ] 2.2 Add the About panel and the licence file made at build time (design §3). Verify with "What version is this", that every package in the bundle is in the file, and that the build fails for a package without a licence.
- [ ] 2.3 Keep `/lab` out of the published build. Verify that it works under `npm run dev` and is not found under `npm run preview`.

## 3. Docs

- [ ] 3.1 Move the README's text to `docs/architecture.md` and write the user's README. Verify that no link in either is broken, that the README is under 150 lines, and that someone who has never seen the project gets a world on screen and exported by following it.
- [ ] 3.2 Extend the tag rule of `CLAUDE.md` to 1.x, and write the release checklist: checks, `npm run budget`, a world saved by the version before, browsers, headers.

## 4. Publish

- [ ] 4.1 Add the headers file and publishing from a tag. Verify with "Threads share memory" and "Nothing from elsewhere" on the preview address, and by rolling back once.
- [ ] 4.2 Go through the release checklist on the preview address with a region, a continent and a planet, and record it.
- [ ] 4.3 Run `openspec validate release-v1 --strict`, set the version to 1.0.0, and tag `v1.0.0` once the owner agrees. Verify that the published About panel says 1.0.0.
