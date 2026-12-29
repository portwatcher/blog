# Blog

Personal blog implementing the Classify theme of [Farbox](https://github.com/hepochen/FarBox), written with Nuxt 3.

![](./screenshot.png)

## Features

- RSS feed at `/feed`
- Markdown (including clickable footnotes) and MathJax
- Responsive menu with an interface language dropdown (English, 中文, 日本語)
- Interface language saved in localStorage (`blog-ui-locale`), including article list translations and dates
- Generated article translations with an independent per-article language selector (`?lang=`)
- Archive pages grouped by year
- giscus comments
- neodb.social collections
- Friend links page at `/friends`, edited in Decap CMS
- Career page at `/cv`, a vertical Gantt chart of work and education, reachable only by its address and translated like articles
- Git-backed private content repo through Nuxt Content
- Decap CMS at `/admin`
- S3-compatible image/video uploads with multipart upload support
- Quoted posts from X (Twitter), readable even where X is blocked
- Optional Git LFS media backup into the content repo

## Local Development

Prerequisites:

- Node.js 20 or newer
- pnpm through Corepack
- `git`
- `git-lfs` if you enable the optional LFS media backup

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

Open `http://localhost:3000`.

Run `pnpm typecheck` to generate Nuxt types and check the project's TypeScript,
and `pnpm build` to verify the production build.

The app can run against local Markdown under `content/`, but production-style usage expects a separate content repository.

## Web Fonts

Noto Sans, Noto Serif, Noto Serif SC and Noto Serif JP are self-hosted under
`public/fonts/noto/` as woff2 files split into `unicode-range` slices, the way
Google Fonts serves them, so a page downloads only the slices for the
characters it shows. The weight axis stays variable (Latin 100–900, CJK
200–900). `public/fonts.css` is linked as a file from the end of the page
rather than bundled, so its declarations are cached instead of being inlined
into every page's HTML, and they never delay the first paint. The link carries
a fingerprint of the file's contents, so browsers and a CDN in front of the site
pick up regenerated fonts on the next deploy rather than when their caches
expire. It and the slices are generated; do not edit them by hand. To rebuild them, install fonttools with brotli and run the script from
the repository root:

```bash
python3 -m pip install 'fonttools[woff]'
```

```bash
python3 scripts/fonts/build.py
```

The script extracts the original variable TTFs from the git commit named in
`SOURCE_COMMIT` (or reads them from `--src <dir>`), pins the Latin width axis
to 100, and cuts slices with the ranges in `scripts/fonts/slices.json`, which
were taken from the Google Fonts CSS for these families.

## Archive 3D Interaction

The archive opens in 3D by default and, after a beat, brings the newest book out.
The view switch or `/archive?view=list` opens the list.

Browsing is modelled on flipping through cases on a shelf. One number, the
browsing position, drives everything: the camera follows it and each book's pose
is a pure function of how far the position is from that book. Passing a book
therefore always plays its whole movement: straight out of the row, open from the
spine, shut, back in. Neighbouring books overlap, so the outgoing one is still
going back while the incoming one is already on its way out.

Under a pointer the position stays glued to the hand, so the movement is not a
canned animation: a book can be drawn part-way out, held there, and pushed back
by moving the other way. One book is about 240 pixels of mouse travel (a little
more of the screen for a finger). Letting go settles on the book nearest where
the hand left it, so a book drawn less than half-way simply goes back; a release
that is still moving carries on to the neighbour and no further. A wheel or
trackpad scrubs the row the same way, in either direction, but one push can only
carry it as far as the neighbouring book: inertia may finish a flip, never start
another, and a single notch of a wheel is one flip. A press has no hand to
follow, so arrow keys, A / D and the on-screen arrows play an eased flip of about
a fifth of a second, and several presses queue up. Everything shares a speed
limit that eases off as each book passes fully open, so however fast the input,
every book on the way is brought out and put back.
A vertical swipe changes year, the ends of a shelf give a little and spring back,
and a held key keeps pace with the flips rather than running ahead of them.
While browsing a year shelf, the camera pans horizontally with a fixed height and
viewing direction. Only changing the year glides the camera to another shelf
height, and the remembered book of that shelf comes out as the camera arrives.
Escape puts the book back and leaves the shelf unselected.

The look is black-and-white print manga. Every pixel is paper or ink: books are
drawn with an ink outline that is heavier on what is nearer, faces turned from
the light are ruled with fine parallel lines, and page edges are hatched. A cover is a
manga panel with a ruled frame, a caption box naming the category, the title
alone in the middle, and a foot strip with the date. With no colour to
spend, each category is marked by its own sheet of tone (dots, rules, hatching,
checks) on the spine and the cover. Depth is carried by fading rather than
shading: the row behind an open cover dissolves towards the paper, and a soft
bloom of paper-white is laid behind the cover to lift it off the shelf.
Each cover's caption shows its category title from `categories/` (falling back to
the article's category when no category document exists), without a book counter.
Long category titles are shortened to fit.
Cover titles keep Latin words intact when wrapping, including words next to
Chinese or Japanese text. Unusually long words reduce the title size to fit.

The scene is built to open quickly on slow connections and modest devices. It is
drawn by a small purpose-built WebGL2 renderer instead of a general 3D library:
about 15 kB of JavaScript gzipped (down from about 145 kB), shipped with the page
so the shelf does not wait on a second request, with two short shaders to compile.
Until it is ready the plain article list is shown. Each book is one instanced
box; a year row is one draw call and one texture. Artwork is stored as one byte
per pixel, a quarter of the memory and upload of a colour texture. Nothing is
painted before it is needed: a row's spines when the row first comes into view
(the rest while the browser is idle), a cover or a close-up spine when its book
comes out, at most one upload per frame and none for a book passed at speed.
Titles are drawn at once in whatever font is available and redrawn when a web
font arrives. Lines and tone are antialiased in the shader, so multisampling is
only requested on low-density screens. Retina phones keep their native pixel
density within a four-million-pixel framebuffer budget (two million on devices
reporting at most 2 GB of memory), and if frames keep arriving late the
resolution steps down so the motion stays smooth. Rendering is on demand: nothing
is drawn while the scene is still.

Books and spine sheets are batched by year. Each row's bounding box is checked
against the camera frustum before drawing, so rows outside the view do not submit
their geometry to the GPU. Partially visible rows remain rendered during year
changes, and the two books that can be out of the row at once are drawn apart
from it.

Click a spine to select it, then click the presented book to open the article.
Arrow keys / A D select articles, Up / Down / W S change year shelves, and Escape
puts the book back. Reduced motion, forced colors, save-data and unavailable WebGL
fall back to the article list.

Run the interaction and rendering checks with Node.js 22.18+:

```bash
pnpm --package=tsx@4.23.15 dlx tsx --test tests/archive-*.test.mjs
```

## Content Repo

Content lives in a separate Git repository. This app repo owns Nuxt, Decap, media upload endpoints, the Docker image recipe, and reusable deployment examples. Each site owner should keep real deployment credentials and infrastructure state in their own private repo.

To bootstrap a content repository from the bundled template, run the guided initializer:

```bash
pnpm content:init
```

The initializer copies `templates/content-repo`, fills repository-specific placeholders, creates an initial git commit by default, and prints the next steps for creating the private repo and configuring runtime envs. In interactive mode it asks for:

- target directory
- app repository and content repository
- content branch
- initial post title
- automation mode: content only, translations, image build dispatch, or deployment
- optional GitHub repository creation through `gh`

For non-interactive setup:

```bash
pnpm content:init \
  --yes \
  --target ../my-blog-content \
  --app-repo owner/blog \
  --content-repo owner/blog-content \
  --automation content
```

To generate a private content repo with translation and deployment automation:

```bash
pnpm content:init \
  --target ../my-blog-content \
  --app-repo owner/blog \
  --content-repo owner/blog-content \
  --automation deploy \
  --deploy-mode gitops \
  --github
```

After creating the generated repository, set these envs in local dev and in the deployment that runs the image:

```env
NUXT_PUBLIC_CMS_CONTENT_REPO=owner/private-blog-content
NUXT_PUBLIC_CMS_CONTENT_BRANCH=main
BLOG_CONTENT_AUTH_TOKEN=github_pat_or_deploy_token_with_read_access
BLOG_CONTENT_CACHE_TTL_MS=60000
```

`BLOG_CONTENT_AUTH_TOKEN` can be omitted when `NUXT_CMS_GITHUB_AUTH_TOKEN` is already set and can read the content repo.

If your content repo is not a GitHub `owner/repo` HTTPS repo, set the full source URL:

```env
BLOG_CONTENT_REPOSITORY=https://git.example.com/owner/private-blog-content.git
```

Expected content repo shape:

```text
categories/
  Technology.md
links/
  friends.md
career/
  profile.md
  experiences/
    2019-07-example.md
  translations/            # generated
    en/
      profile.md
      experiences/
        2019-07-example.md
posts/
  Technology/
    2026-05-23-example.md
translations/
  en/
    Technology/
      2026-05-23-example.md
```

Articles edited by Decap are stored under `posts/`. Use the `category` frontmatter field for category pages.

```md
---
title: Your Title
description: Short summary
category: Technology
date: 2026-05-23 20:31
status: draft
cover:
  provider: s3
  key: blog-media/2026/05/23/example.webp
---

Your content goes here.
```

Set `status: draft` to keep an article out of listings and direct article responses. Set `status: private` to hide an article behind the article password, or `status: public` to publish it.

Optionally add `translationNotes` in frontmatter (or via **Translation notes** in `/admin`) to pass supplemental article-specific guidance—such as terminology, tone, terms to keep untranslated, or cultural context—to the translation LLM alongside the built-in translation rules. `translationNotes` is omitted from public article responses and generated translation files, and editing it invalidates cached translations on the next run.

Friend links shown at `/friends` are read from `links/friends.md`. Edit them in `/admin` under **Friend Links**, or write the frontmatter directly:

```md
---
title: Friends
description: Optional introduction shown above the list.
links:
  - name: Example Blog
    url: https://example.com
    description: Short note about the site
    avatar: https://example.com/avatar.png
---
```

`title` is optional and falls back to the localized menu title. Links without a name or an `http(s)` URL are skipped, and an avatar that is not an `http(s)` URL is ignored. A link without an avatar shows the linked site's own icon instead: the server reads the page's `<link rel="icon">` / `apple-touch-icon` tags (falling back to `/favicon.ico`) when content is refreshed, keeps a copy of the icon in memory for a day, and serves it from `/api/friends/icon/<hash>` so sites that forbid hotlinking still show up. A site that does not answer is asked again in the background for a few hours, and the pages pick up its icon once it does. If no icon is found or it fails to load, the first letter of the name is shown. Include `links/**` in the content repo workflow's `paths` so saving friend links also refreshes the running site.

### Career Page

`/cv` shows an introduction and a vertical Gantt chart: time runs down to the present and each column is one job or course of study. It is not in the menu and asks search engines not to index it, but anyone who has the address can open it.

Pointing at a column shows its description beside the chart; clicking keeps it open until the column is clicked again, the close button is pressed, or Escape. On narrow screens a tap opens the description in a sheet at the bottom.

Edit the introduction in `/admin` under **Career Profile** (`career/profile.md`, with an optional `heading` in frontmatter) and the columns under **Career**, one file each in `career/experiences/`:

```md
---
kind: work
organization: Example Inc.
location: Tokyo
position: Engineer
start: 2019-07
current: false
end: 2022-03
private: false
---

What I did there. Markdown, images, videos and quoted posts work as in articles.
```

`kind` is `work` or `education`. `start` and `end` are months. An entry with `current: true`, or without an `end`, lasts until now. Entries without an `organization` or a valid `start` are skipped with a warning in the server log.

The scale of the chart is not even: a month is as tall as the longest name around it needs, so names always fit inside their bars.

Entries in the same `location` share a color, so write a place the same way each time; translations keep the colors of the original. There are eight colors, given out from the oldest entry on; later locations, entries without one and private entries are gray.

With `private: true` the name, location, position and description are blacked out, one block for each character, while the dates and the shape of the description stay visible. This happens on the server when content is loaded: the original text, link addresses and media never reach the browser.

To hide only part of a public experience, or of the introduction, select the words in the admin editor and press **Make private**. They are stored between `^^` and `^^`, which can also be typed by hand, and blacked out on the server in the same way. A link with private words in it loses its address. A marker without its partner hides the whole paragraph, and two such paragraphs hide everything between them. The markers only work in `career/`, not in articles.

External links on this page show the linked site's icon, looked up and served the same way as friend link icons. Include `career/**` in the content repo workflow's `paths` so saving also refreshes the running site.

The page has the same language tabs as articles, with the original marked, and the same `?lang=<code>` addresses. Without `?lang=` it opens in the interface language, or in the original if there is no translation into that. Dates and labels on it follow the language being read. `scripts/translate-posts.mjs` in the content repo translates it together with the articles, through the same API and settings, into `career/translations/<lang>/`; the workflow has to commit `career` as well as `posts` and `translations`.

- The whole page counts as written in one language, which is detected from all of its text. Set `lang` in `career/profile.md` (**Original language** in `/admin`) if that gets it wrong.
- Private experiences are never sent to the translation API, and making one private deletes its translations.
- Private words inside `^^` markers are not sent either; the script puts them back into the translation, where the site blacks them out. After they change, the original is shown in place of a translation until that has been made anew.
- Names, locations, positions, the heading and the Markdown are translated; dates and other settings always come from the original file. Editing only those does not translate anything again.
- `translationNotes` works as in articles, for instance to give a company's name in another language. A generated file can also be corrected by hand: it is kept until the original text changes.
- A part without a translation is shown in the original language.

Generated translations of articles are read from `translations/**/*.md`. Configure visible/generated languages with:

```env
NUXT_PUBLIC_TRANSLATION_LANGUAGES=zh,en,ja
NUXT_PUBLIC_ORIGINAL_LANGUAGE=zh
```

Translated article pages are available with `?lang=<code>` on the original article URL, for example `/articles/Your%20Title?lang=en`. In-page anchor and Markdown footnote links preserve the active `?lang=` query parameter and scroll to/from the bottom notes without remounting the page.

### GitHub Template Onboarding

For teams, the lowest-friction onboarding path is to create each private content repo from the sanitized content template: [portwatcher/blog-content-template](https://github.com/portwatcher/blog-content-template). Keep each developer's real content repo private.

Recommended repository split:

1. App repo: create from [portwatcher/blog](https://github.com/portwatcher/blog) or fork it if you want an upstream update path.
2. Content template repo: [portwatcher/blog-content-template](https://github.com/portwatcher/blog-content-template), generated from `templates/content-repo`.
3. Content repo: private repo created from the content template or from `pnpm content:init`.
4. Infrastructure repo or platform: stores runtime secrets, image pull secrets, and deployment manifests.

GitHub template repositories are best for initial scaffolding. They do not provide an easy upstream update path, so keep reusable app behavior in this app repo and keep content-template files small and generic.

## Decap CMS Auth

Open `/admin` to use Decap CMS.

This project supports two CMS auth modes. The default preserves the current production behavior.

### Server Token Proxy

This is the default:

```env
NUXT_PUBLIC_CMS_AUTH_MODE=proxy-token
NUXT_CMS_ADMIN_TOKEN=replace-with-a-long-random-admin-token
NUXT_CMS_GITHUB_AUTH_TOKEN=github_pat_or_deploy_token_with_write_access
```

Decap prompts for the CMS admin token. The server-side GitHub proxy then commits to `NUXT_PUBLIC_CMS_CONTENT_REPO` using `NUXT_CMS_GITHUB_AUTH_TOKEN`.

For compatibility, `CMS_ADMIN_TOKEN`, `CMS_GITHUB_AUTH_TOKEN`, `BLOG_CONTENT_WRITE_AUTH_TOKEN`, and `BLOG_CONTENT_AUTH_TOKEN` are also read as fallbacks.

### Login With GitHub

Use this mode when each editor should authenticate with GitHub and GitHub should decide whether they can write to the content repo:

```env
NUXT_PUBLIC_CMS_AUTH_MODE=github-oauth
NUXT_CMS_GITHUB_OAUTH_CLIENT_ID=...
NUXT_CMS_GITHUB_OAUTH_CLIENT_SECRET=...
NUXT_CMS_GITHUB_OAUTH_SCOPE=repo
```

Create a GitHub OAuth app with this callback URL:

```text
https://your-blog.example.com/admin/auth/callback
```

Editors must have write access to `NUXT_PUBLIC_CMS_CONTENT_REPO`. In this mode Decap uses the editor's GitHub OAuth token directly for content edits. Media upload endpoints also accept that GitHub token after verifying write access to the content repo.

For private content repos, keep `NUXT_CMS_GITHUB_OAUTH_SCOPE=repo`. For public-only repos, `public_repo` can be enough.

## Media Uploads

Images and videos are served from S3-compatible storage. Custom Decap widgets upload files through this Nuxt app and write object references into Markdown/frontmatter.

Set media envs:

```env
NUXT_PUBLIC_MEDIA_BASE_URL=https://media.example.com
NUXT_CMS_UPLOAD_TOKEN=replace-with-a-long-random-token
NUXT_S3_BUCKET=blog-media
NUXT_S3_REGION=us-east-1
NUXT_S3_ACCESS_KEY_ID=...
NUXT_S3_SECRET_ACCESS_KEY=...
NUXT_S3_KEY_PREFIX=blog-media
```

`NUXT_CMS_UPLOAD_TOKEN` is required in production unless `NUXT_PUBLIC_CMS_AUTH_MODE=github-oauth` is enabled and editors authenticate with a GitHub token that can write to the content repo.

For R2, MinIO, or other S3-compatible stores, also set:

```env
NUXT_S3_ENDPOINT=https://...
NUXT_S3_FORCE_PATH_STYLE=true
```

Multipart uploads are always used. The browser uploads each part directly to S3 with presigned URLs; S3 credentials never leave the server.

Configure bucket CORS for the admin origin:

```bash
S3_CORS_ALLOWED_ORIGINS=http://localhost:3000 pnpm cms:s3-cors
```

The required S3 CORS rule exposes the `ETag` header, which multipart completion needs.

In Markdown body content, use the Decap editor components, paste/drop an image or video in Markdown mode, or write MDC manually:

```md
::s3-image{objectKey="blog-media/2026/05/23/diagram.webp" alt="Diagram"}
::

::s3-video{objectKey="blog-media/2026/05/23/demo.mp4" posterKey="blog-media/2026/05/23/poster.webp"}
::
```

### Optional Git LFS Backup

S3 remains the serving source. The Git LFS mirror only keeps a recovery copy in the content repo.

```env
NUXT_CMS_LFS_BACKUP_ENABLED=true
NUXT_CMS_LFS_REPOSITORY=https://github.com/owner/private-blog-content.git
NUXT_CMS_LFS_BRANCH=main
NUXT_CMS_LFS_MEDIA_DIR=media
NUXT_CMS_LFS_AUTH_USERNAME=x-access-token
NUXT_CMS_LFS_AUTH_TOKEN=github_pat_or_deploy_token_with_write_access
```

The deployment runtime must have `git` and `git-lfs` installed. After S3 multipart completion, the server clones the content repo, ensures `media/**` is tracked by Git LFS, downloads the S3 object, commits it under `NUXT_CMS_LFS_MEDIA_DIR`, and pushes it back.

## Quoting Posts From X

In the Decap rich text editor choose **Tweet** from the add-component menu and
paste a link to the post (`x.com` or `twitter.com`), or write MDC manually:

```md
::tweet{url="https://x.com/jack/status/20"}
::
```

The server reads the post's author, text and date from X's public oEmbed
endpoint, keeps them in memory for a day, and renders them as a plain card. No
API key is needed. As the reader approaches the card, the official X embed is
loaded and takes its place, adding pictures, video and quoted posts. If X is
blocked or fails to load, the card stays; if the post itself cannot be read, a
link to it is shown.

## Deploy Your Own Blog

Production deployment has three separate pieces:

1. This public app repo builds a reusable Nuxt Docker image.
2. Your private content repo stores Markdown.
3. Your infrastructure repo or platform deploys the image and provides runtime envs/secrets.

The image is not content-bound. It reads `NUXT_PUBLIC_CMS_CONTENT_REPO` or `BLOG_CONTENT_REPOSITORY` at runtime and keeps content in memory.

## Docker Build

The Docker image uses Node.js 24.

The Docker build does not read private content and does not need content credentials.

```bash
docker build -t ghcr.io/owner/blog:main .
```

Run the image with the runtime envs from `.env.example`:

```bash
docker run --rm -p 3000:3000 --env-file .env ghcr.io/owner/blog:main
```

## GitHub Actions Image Build

The app repo includes `.github/workflows/build-image.yml`. It builds and pushes a Docker image, but does not deploy to any specific infrastructure.

App repo variables:

| Variable | Default |
| --- | --- |
| `IMAGE` | `ghcr.io/${{ github.repository }}` |
| `IMAGE_TAG` | current ref name |

No app repo secret is required for image builds. Content tokens, CMS tokens, S3 credentials, OAuth secrets, upload tokens, and NeoDB keys belong on the server or Kubernetes deployment that runs the image.

The runtime must have `git` available so it can clone the configured content repo. The provided Docker image includes `git` and `git-lfs`.

For Kubernetes, keep manifests, image-pull secrets, runtime secrets, and rollout credentials in a private infra repo or private content/site repo. Do not put live cluster defaults in this public app repo.

## Publishing Content

Publishing or updating a post is just a commit to the content repo. After content-side automation finishes any generated translation commits, call the refresh endpoint to update the running app without rebuilding the image:

```bash
curl -fsS -X POST \
  -H "Authorization: Bearer $NUXT_CMS_ADMIN_TOKEN" \
  https://your-blog.example.com/api/cms/content/refresh
```

Normal page and API requests do not wait for a Git refresh. On startup or cache miss, the server starts a background refresh and serves the current in-memory content immediately. By default, content is refreshed manually by the endpoint above. Set `BLOG_CONTENT_CACHE_TTL_MS` to a positive value only if you also want stale-while-revalidate background polling.

If your content repo has extra automation, such as generated translations or an infrastructure-specific rollout hook, keep that workflow in the private content or infra repo. Do not put live deployment credentials in this public app repo.
