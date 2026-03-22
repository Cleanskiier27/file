# Dependabot Automation Architecture

This document outlines how Dependabot is configured and automated within this repository.

## Overview

Dependabot provides automated dependency updates for the repository. The architecture is designed to:

- Automatically scan dependencies across multiple code areas (root + subtrees).
- Create pull requests for dependency bumps.
- Automatically approve and merge safe updates when checks pass.
- Notify stakeholders via Slack/Teams/Discord/Email.
- Maintain a dashboard section in PRs for visibility.

## Key Components

### 1) Dependabot Configuration (`.github/dependabot.yml`)
- Defines package ecosystems to scan (e.g., `npm`, `github-actions`).
- Includes multiple `directory` entries to cover subtrees and related projects.
- Uses daily schedule and versioning strategies.

### 2) GitHub Actions Workflows

#### `dependabot-pr.yml`
- Runs when Dependabot opens or updates a pull request.
- Labels PRs automatically.
- Auto-approves PRs when they match expected criteria.
- Assigns reviewers (including `github-copilot`).
- Updates the PR body with a dashboard section.
- Sends notifications to channels.

#### `dependabot-auto-merge-gate.yml`
- Runs on check suite completion for Dependabot PRs.
- Ensures required labels, approvals, and checks are present.
- Automatically merges PRs that pass criteria.
- Sends notifications about gate status.

#### `dependabot-stale-check.yml`
- Runs on a schedule to update the PR dashboard for stale/open Dependabot PRs.

## Secrets and Integrations

- **Slack / Teams / Discord**: Webhook URLs stored as secrets and used by workflows for notifications.
- **Email**: SMTP credentials stored in secrets.

## Extension Points

- Add additional scanners by updating `.github/dependabot.yml` with new `package-ecosystem` entries.
- Add new notification channels by expanding existing workflow steps.
- Add a merge gating workflow for other types of automation PRs (not just Dependabot).
