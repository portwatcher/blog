# Blog content

Private content repository for `{{BLOG_APP_REPOSITORY}}`.

This repository stores Markdown content and optional generated translations for a blog created from `{{BLOG_APP_REPOSITORY}}`. Decap CMS writes posts under `posts/`.

## Quick Start

Run the app repo initializer for the most guided setup:

```bash
pnpm content:init
```

The initializer can create this repository, select automation, initialize git, and optionally create/push the private GitHub repo with `gh`.

If this repository was created directly from a GitHub template, configure the repository variables and secrets listed below before enabling automation.

## Repository Shape

```text
categories/
  General.md
links/
  friends.md          # friend links page, edited in Decap under Friend Links
career/
  profile.md          # introduction of the /cv page
  experiences/        # one file per job or course of study
  translations/       # generated translations of the page
posts/
  General/
    welcome.md
translations/
media/
scripts/              # included when automation is selected
.github/workflows/   # included when automation is selected
```

Post frontmatter should include at least:

```md
---
title: My post
description: Short summary
category: General
date: 2026-01-01 09:00
status: public
---
```

Use `status: draft` to keep an article out of listings and direct article responses. Use `status: private` to hide an article behind the blog's article password.

## Runtime Configuration

Configure the blog deployment that runs `{{BLOG_APP_REPOSITORY}}` with these runtime envs:

```env
NUXT_PUBLIC_CMS_CONTENT_REPO={{BLOG_CONTENT_REPOSITORY}}
NUXT_PUBLIC_CMS_CONTENT_BRANCH={{BLOG_CONTENT_BRANCH}}
BLOG_CONTENT_AUTH_TOKEN=github_token_with_read_access_to_this_repo
```

The public app image does not rebuild when content changes. A running app keeps content in memory and exposes a protected refresh endpoint for content-side automation.

Keep real infrastructure credentials in a private deployment repo or in this private content repo. The public app repo should build images only.

## Automation

Generated repositories can be created in one of four modes:

| Mode | What it includes |
| --- | --- |
| `content` | Content files only. No GitHub Actions workflow. |
| `translate` | Generates Markdown translations when `TRANSLATION_OPENAI_API_KEY` is configured. |
| `build` | Translation plus a dispatch to the app repo image workflow. |
| `deploy` | Translation, image build, and either GitOps or direct Kubernetes rollout. |

Set this repository variable when the workflow is included:

```env
BLOG_AUTOMATION_MODE={{BLOG_AUTOMATION_MODE}}
```

### Runtime Refresh

Set these when you want this repository's workflow to refresh the running blog after generated translations are committed:

```env
# secret
BLOG_REFRESH_TOKEN=the_blog_NUXT_CMS_ADMIN_TOKEN

# variable
BLOG_REFRESH_URL=https://your-blog.example.com/api/cms/content/refresh
```

The workflow calls this endpoint with `Authorization: Bearer $BLOG_REFRESH_TOKEN`. This refresh is independent of image builds; use it for the normal content-only path after posts and translations are updated.

### Translation

Translation is optional. If the API key is not set, the workflow skips generated translations and still detects source article language metadata.

```env
# secrets
TRANSLATION_OPENAI_API_KEY=...
TRANSLATION_OPENAI_BASE_URL=https://api.openai.com/v1

# variables
TRANSLATION_OPENAI_MODEL=gpt-4o-mini
TRANSLATION_REASONING_EFFORT=low
TRANSLATION_LANGUAGES=zh,en,ja
TRANSLATION_SOURCE_LANG=zh
TRANSLATION_SOURCE_LANGUAGE=Chinese
TRANSLATION_BODY_CHUNK_CHARS=6000
TRANSLATION_REQUEST_TIMEOUT_MS=180000
TRANSLATION_MAX_RETRIES=3
```

The workflow detects each source post's original language from its title, description, and body whenever posts are published or updated. It writes `lang` for non-default source languages, corrects stale `lang` values, and skips generated translations for the detected source language.

Posts may also include an optional `translationNotes` frontmatter field (editable as **Translation notes** in `/admin`). When present, those notes are appended to the system prompt as supplemental article-specific guidance alongside the built-in translation rules (including across chunked requests) and stripped from generated files under `translations/`. Changing `translationNotes` updates the source hash so translations regenerate automatically.

The `/cv` page is translated by the same script and settings into `career/translations/<lang>/`. Its original language is detected from all of its text, or taken from `lang` in `career/profile.md`. Experiences with `private: true` are never sent to the translation API, and neither is text between `^^` and `^^`, which the page blacks out. `translationNotes` works in these files too.

Run the workflow manually with `force_translate=true` to regenerate translations even when source hashes have not changed. Set `target_paths` (for example, `posts/General/welcome.md` or `career/profile.md`) to restrict a manual run to specific files.

### Image Build Dispatch

Required for `build` and `deploy` modes:

```env
# secret
BLOG_DEPLOY_DISPATCH_TOKEN=github_token_that_can_dispatch_{{BLOG_APP_REPOSITORY}}_and_read_actions

# variables
BLOG_APP_REPOSITORY={{BLOG_APP_REPOSITORY}}
BLOG_APP_WORKFLOW_FILE=build-image.yml
BLOG_DISPATCH_EVENT=blog-content-updated
BLOG_IMAGE={{BLOG_IMAGE}}
```

`BLOG_DEPLOY_DISPATCH_TOKEN` needs permission to call `repository_dispatch` on the app repo and read workflow runs so this repo can wait for the image build result.

### Deployment

Required only for `deploy` mode:

```env
BLOG_DEPLOY_MODE={{BLOG_DEPLOY_MODE}}
```

For GitOps or Argo CD style deployments:

```env
# secret
ARGOCD_REPO_TOKEN=github_token_with_write_access_to_the_deployment_repo

# variables
ARGOCD_REPO=owner/infra
ARGOCD_BRANCH=main
ARGOCD_BLOG_DEPLOYMENT=path/to/deployment.yaml
KUBE_CONTAINER=blog
```

For direct Kubernetes rollout:

```env
# secret
KUBE_CONFIG=plain_or_base64_kubeconfig

# variables
KUBE_NAMESPACE=default
KUBE_DEPLOYMENT=blog
KUBE_CONTAINER=blog
```

Use `BLOG_DEPLOY_MODE=either` to prefer GitOps when `ARGOCD_REPO_TOKEN` is configured and fall back to `KUBE_CONFIG` otherwise.
