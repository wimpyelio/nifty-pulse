# Nifty Pulse

Nifty Pulse is a standalone React and Vite website for exploring NSE market
research, model summaries, risk analytics, and strategy simulations. The current
frontend is a static site: it does not require Google AI Studio, a backend
service, or API credentials to run or deploy.

## Run locally

Prerequisite: Node.js 22.

```bash
npm install --no-package-lock
npm run dev
```

Vite prints the local development URL. To create and preview a production build:

```bash
npm run build
npm run preview
```

The production files are written to `dist/`.

## Deploy to Netlify

1. Push this repository to GitHub.
2. In Netlify, choose **Add new site → Import an existing project** and select
   `wimpyelio/nifty-pulse`.
3. Deploy the `main` branch. Netlify reads the included `netlify.toml`, which
   sets the build command to `npm run build` and the publish directory to
   `dist`.

No environment variables are required for the current static frontend. Do not
put private API keys in frontend build variables: values included in a client
build can be read by website visitors.

The same build works on other static-site hosts: run `npm run build` and publish
the contents of `dist/`.
