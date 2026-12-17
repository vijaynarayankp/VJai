# Video Harness

A local AI video production harness powered by [OpenRouter](https://openrouter.ai). Create projects, discover models, and generate video, image, and audio assets from text prompts — through either a web interface or a command-line interface — with built-in job tracking and cost/budget controls.

## Features

- **Web UI** — Local web app for managing projects and generating assets
- **CLI** — Command-line interface for model discovery, project management, and generation
- **Model discovery** — Browse OpenRouter models by category (video, image, audio, music, text) with pricing and context information
- **Generation jobs** — Queue and track video, image, and audio generation jobs
- **File uploads** — Upload reference files for image-to-video, video-to-video, and audio workflows
- **Project management** — Organize assets by project, with per-project settings and comments
- **Cost tracking** — Per-project budgets, daily spend limits, and a cost ledger with CSV export
- **Settings** — Configure API key and default models from the web UI

## Tech Stack

| Technology                   | Purpose                     |
| ---------------------------- | --------------------------- |
| Node.js >= 18 (ES modules)   | Runtime                     |
| Express 4                    | Web server and API          |
| Commander + Inquirer + Chalk | CLI                         |
| Multer                       | File uploads                |
| dotenv                       | Environment configuration   |
| ws                           | WebSocket support           |
| node-fetch                   | OpenRouter API calls        |
| uuid                         | Project, asset, and job IDs |

## Prerequisites

- Node.js 18 or later
- An [OpenRouter](https://openrouter.ai/keys) API key

## Getting Started

### 1. Install dependencies

```bash
cd video-harness
npm install
```

### 2. Configure environment variables

Copy the example environment file and add your OpenRouter API key:

```bash
cp .env.example .env
```

Then edit `.env`:

```env
OPENROUTER_API_KEY=your_openrouter_api_key_here
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
PORT=3000
HOST=localhost
DEFAULT_PROJECT_BUDGET=50.00
DAILY_SPEND_LIMIT=100.00
PROJECTS_DIR=./projects
LOGS_DIR=./logs
```

| Variable                 | Description                                         | Default                        |
| ------------------------ | --------------------------------------------------- | ------------------------------ |
| `OPENROUTER_API_KEY`     | Your OpenRouter API key (required)                  | —                              |
| `OPENROUTER_BASE_URL`    | OpenRouter API base URL                             | `https://openrouter.ai/api/v1` |
| `PORT`                   | Web server port                                     | `3000`                         |
| `HOST`                   | Web server host                                     | `localhost`                    |
| `DEFAULT_PROJECT_BUDGET` | Default per-project budget in USD                   | `50.00`                        |
| `DAILY_SPEND_LIMIT`      | Daily spend limit in USD                            | `100.00`                       |
| `PROJECTS_DIR`           | Directory where project data is stored              | `./projects`                   |
| `LOGS_DIR`               | Directory where logs and the cost ledger are stored | `./logs`                       |

> **Security:** Never commit your real `.env` file. It is excluded via `.gitignore`; only `.env.example` with placeholder values should be committed.

### 3. Run the app

Web interface:

```bash
npm run web
# then open http://localhost:3000
```

CLI:

```bash
npm run cli -- --help
```

Programmatic entry point:

```bash
npm start
```

## CLI Usage

```bash
# Discover available models (optionally filter by category)
node src/cli.js discover
node src/cli.js discover --category video
node src/cli.js models --category image

# Create and list projects
node src/cli.js project "My Video" --budget 25
node src/cli.js projects

# Generate assets from a prompt
node src/cli.js generate "A drone shot over the ocean at sunset"
node src/cli.js image "A minimalist product photo of a coffee mug"
node src/cli.js audio "Calm piano background music"

# Check budget/spend and recent jobs
node src/cli.js budget <projectId>
node src/cli.js jobs
```

## Web API Overview

When running `npm run web`, the server exposes a local API used by the web UI:

- `GET /api/models` — List/discover models; `GET /api/models/categories` — Model categories
- `GET|POST /api/projects` — List and create projects; `GET /api/projects/:id` — Project details
- `GET /api/projects/:id/assets` — List project assets; asset file download and comments endpoints
- `POST /api/upload/:projectId` — Upload a reference file to a project
- `POST /api/generate/video` — Generate video; `POST /api/generate/image` — Generate image; `POST /api/generate/audio` — Generate audio
- `GET /api/jobs` and `GET /api/jobs/:id` — Job queue status
- `GET /api/costs/:projectId` — Project spend; `GET /api/costs/export/csv` — Export cost ledger as CSV
- `GET /api/settings`, `POST /api/settings/api-key`, `POST /api/settings/default-models` — Settings
- `POST /api/chat/completions` — Text/chat completion proxy

## Project Structure

```text
video-harness/
├── src/
│   ├── index.js          # Entry point / shared exports
│   ├── cli.js            # CLI (harness command)
│   ├── config.js         # Environment configuration
│   ├── openrouter.js     # OpenRouter API client
│   ├── storage.js        # Project/asset storage
│   ├── cost.js           # Cost tracking and budgets
│   ├── queue.js          # Job queue
│   ├── jobs/             # video / image / audio generation jobs
│   └── web/
│       ├── server.js     # Express server and API
│       └── public/       # Web UI (index.html, app.js, style.css)
├── projects/             # Generated project data (runtime)
├── logs/                 # Logs and cost ledger (runtime)
├── .env.example          # Example environment configuration
└── package.json
```

## Available Scripts

| Script        | Description                                       |
| ------------- | ------------------------------------------------- |
| `npm start`   | Run the programmatic entry point (`src/index.js`) |
| `npm run web` | Start the web server (`src/web/server.js`)        |
| `npm run cli` | Run the CLI (`src/cli.js`)                        |

## Cost and Budget Controls

Set `DEFAULT_PROJECT_BUDGET` and `DAILY_SPEND_LIMIT` in `.env` to cap spending. Track spend per project from the CLI with `budget <projectId>`, from the web UI, or via the costs API, and export the ledger as CSV for accounting.

## Security Notes

- Keep your OpenRouter API key only in `.env` (git-ignored) — never commit it.
- Commit only `.env.example` with placeholder values.
- Dependencies under `node_modules/` are git-ignored and restored with `npm install`.

## License

Private/local project. No license has been specified yet.
