# Public repo, hosted web build, Problem Reports as GitHub issues

The web version is played on a phone and must update itself, which a downloaded single HTML file cannot do. We make `genben-sb3/rove-racing` public under the MIT licence so every push to `main` is built and deployed to GitHub Pages at a fixed HTTPS URL. Diagnostics reach the developer only when the player sends a Problem Report, which opens a pre-filled GitHub issue; there is no telemetry backend, because a browser game cannot keep a write token secret and a server is out of proportion for a one-person project.

## Considered Options

- GitHub Pro to keep the repo private: costs money and the Pages site would be public anyway.
- Cloudflare Pages or Netlify: keeps the repo private but adds a second account and deploy pipeline.
- Keep the `play/` download with an "update available" hint: still a manual re-download for every tuning round.
